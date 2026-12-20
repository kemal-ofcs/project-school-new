// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/attendance_dashboard.rs`.

use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::params;
use serde_json::{json, Value};

use super::{
    administration::{validate_rentang_laporan, MAKS_HARI_LAPORAN},
    config::MobileState,
    hari_kerja,
    models::CommandError,
    nilai_akhir,
    scanner::{evaluate_holiday_scan, HolidayWhitelistEntry},
    storage, time_policy,
};

const GATE_SUMMARY_RANGE_SUBQUERY: &str = r#"(
    SELECT
        id_karyawan,
        tanggal,
        MIN(NULLIF(TRIM(jam_masuk), '')) AS jam_masuk,
        MAX(NULLIF(TRIM(jam_pulang), '')) AS jam_pulang,
        MAX(CASE
            WHEN COALESCE(status_kehadiran, '') IN ('Hadir', 'Terlambat')
              OR (COALESCE(TRIM(jam_masuk), '') <> '' AND COALESCE(status_kehadiran, '') <> 'Alfa')
            THEN 1 ELSE 0
        END) AS hadir_gerbang,
        CASE
            WHEN MAX(CASE
                WHEN COALESCE(status_kehadiran, '') IN ('Hadir', 'Terlambat')
                  OR (COALESCE(TRIM(jam_masuk), '') <> '' AND COALESCE(status_kehadiran, '') <> 'Alfa')
                THEN 1 ELSE 0
            END) = 1 THEN 'Hadir'
            WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Sakit' THEN 1 ELSE 0 END) = 1 THEN 'Sakit'
            WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Izin' THEN 1 ELSE 0 END) = 1 THEN 'Izin'
            WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') IN ('Dispen', 'Dispensasi') THEN 1 ELSE 0 END) = 1 THEN 'Dispen'
            WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Alfa' THEN 1 ELSE 0 END) = 1 THEN 'Alfa'
            ELSE ''
        END AS status_kehadiran,
        MAX(COALESCE(menit_terlambat, 0)) AS menit_terlambat
    FROM absensi_harian
    WHERE tanggal BETWEEN ?1 AND ?2
    GROUP BY id_karyawan, tanggal
)"#;

fn db_error(error: rusqlite::Error) -> CommandError {
    CommandError::new("DB_ERROR", error.to_string())
}

fn validation_error(message: impl Into<String>) -> CommandError {
    CommandError::new("OPERATIONAL_VALIDATION_FAILED", message.into())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum KategoriPersonil {
    PesertaDidik,
    Guru,
    Karyawan,
}

fn klasifikasi_personil(
    jenis_personil: &str,
    jabatan_status: &str,
    ada_siswa: bool,
    ada_guru: bool,
) -> KategoriPersonil {
    if jenis_personil.trim().eq_ignore_ascii_case("siswa")
        || jabatan_status.trim().eq_ignore_ascii_case("siswa")
        || ada_siswa
    {
        KategoriPersonil::PesertaDidik
    } else if jenis_personil.trim().eq_ignore_ascii_case("guru") || ada_guru {
        KategoriPersonil::Guru
    } else {
        KategoriPersonil::Karyawan
    }
}

#[derive(Default)]
struct CategoryBucket {
    total: i64,
    hadir: i64,
    terlambat: i64,
    sakit: i64,
    izin: i64,
    dispen: i64,
    alfa: i64,
    hari_wajib: i64,
}

impl CategoryBucket {
    fn to_json(&self, is_rentang: bool) -> Value {
        let pembagi = if is_rentang {
            self.hari_wajib
        } else {
            self.total
        };
        json!({
            "total": self.total,
            "hadir": self.hadir,
            "terlambat": self.terlambat,
            "sakit": self.sakit,
            "izin": self.izin,
            "dispen": self.dispen,
            "alfa": self.alfa,
            "hari_wajib": self.hari_wajib,
            "persentase": persentase(self.hadir, pembagi),
        })
    }
}

struct RombelBucket {
    id_rombel: String,
    nama_rombel: String,
    total_siswa: i64,
    hadir: i64,
    sakit_izin: i64,
    alfa: i64,
    hari_wajib: i64,
}

struct DailySummary {
    jam_masuk: String,
    jam_pulang: String,
    hadir_gerbang: i64,
    status_kehadiran: String,
    menit_terlambat: i64,
}

fn persentase(hadir: i64, pembagi: i64) -> i64 {
    if pembagi > 0 {
        (((hadir as f64 / pembagi as f64) * 100.0).round() as i64).min(100)
    } else {
        0
    }
}

fn daftar_tanggal(mulai: &str, selesai: &str) -> Vec<String> {
    let mut hasil = Vec::new();
    for i in 0..=MAKS_HARI_LAPORAN {
        match time_policy::add_days(mulai, i) {
            Ok(tgl) => {
                if tgl.as_str() > selesai {
                    break;
                }
                hasil.push(tgl);
            }
            Err(_) => break,
        }
    }
    hasil
}

fn resolve_rentang(
    connection: &rusqlite::Connection,
    tanggal: Option<&str>,
    tanggal_mulai: Option<&str>,
    tanggal_selesai: Option<&str>,
) -> Result<(String, String, String), CommandError> {
    let hari_ini_wib: String = connection
        .query_row("SELECT date('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;
    let mulai_raw = tanggal_mulai.map(str::trim).unwrap_or("");
    let selesai_raw = tanggal_selesai.map(str::trim).unwrap_or("");
    if mulai_raw.is_empty() != selesai_raw.is_empty() {
        return Err(validation_error(
            "Tanggal mulai dan tanggal selesai wajib diisi bersama.",
        ));
    }
    if !mulai_raw.is_empty() && !selesai_raw.is_empty() {
        validate_rentang_laporan(mulai_raw, selesai_raw).map_err(validation_error)?;
        return Ok((mulai_raw.to_owned(), selesai_raw.to_owned(), hari_ini_wib));
    }
    let single_raw = tanggal.map(str::trim).unwrap_or("");
    if !single_raw.is_empty() {
        if !hari_kerja::tanggal_valid(single_raw) {
            return Err(validation_error("Tanggal laporan tidak valid."));
        }
        return Ok((single_raw.to_owned(), single_raw.to_owned(), hari_ini_wib));
    }
    Ok((hari_ini_wib.clone(), hari_ini_wib.clone(), hari_ini_wib))
}

fn sql_personil() -> &'static str {
    r#"
    SELECT
        m.id_unik,
        m.nama,
        COALESCE(m.divisi, '') AS divisi,
        COALESCE(m.jabatan_status, '') AS jabatan_status,
        COALESCE(m.jenis_personil, '') AS jenis_personil,
        CASE WHEN s.id_siswa IS NOT NULL THEN 1 ELSE 0 END AS ada_siswa,
        CASE WHEN g.id_guru IS NOT NULL THEN 1 ELSE 0 END AS ada_guru,
        COALESCE(s.id_rombel, '') AS id_rombel,
        sh.hari_kerja,
        sh.kode_shift,
        (SELECT u.id_unit FROM akademik_unit u
          WHERE LOWER(TRIM(u.nama_unit)) = LOWER(TRIM(m.unit))
          ORDER BY u.id_unit LIMIT 1) AS id_unit_siswa
    FROM master_data m
    LEFT JOIN siswa_data s ON s.id_siswa = m.id_unik
    LEFT JOIN guru_data g ON g.id_guru = m.id_unik
    LEFT JOIN tbl_shift sh ON sh.id_shift = m.id_shift
    WHERE m.status_aktif = 'Aktif'
    ORDER BY m.nama ASC;
    "#
}

fn sql_absensi_range() -> String {
    format!(
        r#"
        SELECT id_karyawan, tanggal, COALESCE(jam_masuk, ''), COALESCE(jam_pulang, ''),
               hadir_gerbang, COALESCE(status_kehadiran, ''), COALESCE(menit_terlambat, 0)
        FROM {GATE_SUMMARY_RANGE_SUBQUERY} ah;
        "#
    )
}

fn sql_rombel_master() -> &'static str {
    r#"
    SELECT r.id_rombel, r.nama_rombel
    FROM akademik_rombel r
    INNER JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = r.id_tahun_ajaran AND ta.is_aktif = 1
    WHERE r.is_aktif = 1
    ORDER BY r.nama_rombel ASC;
    "#
}

fn sql_anomali_bolos_count() -> String {
    format!(
        r#"
        SELECT
            COUNT(DISTINCT ah.id_karyawan || '|' || ah.tanggal) AS total_kasus,
            COUNT(DISTINCT ah.id_karyawan) AS siswa_unik
        FROM {GATE_SUMMARY_RANGE_SUBQUERY} ah
        JOIN presensi_mapel pm ON pm.tanggal = ah.tanggal
        JOIN presensi_mapel_detail pmd ON pmd.id_presensi_mapel = pm.id_presensi_mapel
             AND pmd.id_siswa = ah.id_karyawan
        WHERE ah.hadir_gerbang = 1
          AND pmd.status = 'Alfa';
        "#
    )
}

fn sql_anomali_bolos_list() -> String {
    format!(
        r#"
        SELECT
            ah.tanggal,
            ah.id_karyawan AS id_siswa,
            COALESCE(m.nama, ah.id_karyawan) AS nama_siswa,
            COALESCE(r.nama_rombel, '-') AS nama_rombel,
            COALESCE(ah.jam_masuk, '') AS jam_masuk_gerbang,
            COALESCE(GROUP_CONCAT(DISTINCT COALESCE(NULLIF(TRIM(mp.nama_mapel), ''), pm.id_mapel)), '-') AS mapel_alfa,
            COUNT(DISTINCT pm.id_presensi_mapel) AS jumlah_mapel_alfa
        FROM {GATE_SUMMARY_RANGE_SUBQUERY} ah
        JOIN presensi_mapel pm ON pm.tanggal = ah.tanggal
        JOIN presensi_mapel_detail pmd ON pmd.id_presensi_mapel = pm.id_presensi_mapel
             AND pmd.id_siswa = ah.id_karyawan
        LEFT JOIN master_data m ON m.id_unik = ah.id_karyawan
        LEFT JOIN akademik_rombel r ON r.id_rombel = pm.id_rombel
        LEFT JOIN akademik_mapel mp ON mp.id_mapel = pm.id_mapel
        WHERE ah.hadir_gerbang = 1
          AND pmd.status = 'Alfa'
        GROUP BY ah.tanggal, ah.id_karyawan, m.nama, r.nama_rombel, ah.jam_masuk
        ORDER BY ah.tanggal DESC, nama_siswa ASC
        LIMIT 200;
        "#
    )
}

#[cfg(test)]
fn semua_query_dasbor() -> Vec<(&'static str, String, usize)> {
    vec![
        ("personil", sql_personil().to_owned(), 0),
        ("absensi_range", sql_absensi_range(), 2),
        ("rombel_master", sql_rombel_master().to_owned(), 0),
        ("anomali_bolos_count", sql_anomali_bolos_count(), 2),
        ("anomali_bolos_list", sql_anomali_bolos_list(), 2),
    ]
}

/// Wrapper kompatibel untuk pemanggil satu tanggal.
#[cfg(test)]
pub fn get_attendance_dashboard_metrics(
    state: &MobileState,
    tanggal: Option<&str>,
) -> Result<Value, CommandError> {
    get_attendance_dashboard_metrics_range(state, tanggal, None, None)
}

/// Menghitung ringkasan metrik audit kehadiran komprehensif (3 kategori:
/// Peserta Didik, Guru, Karyawan) untuk satu tanggal atau rentang tanggal.
pub fn get_attendance_dashboard_metrics_range(
    state: &MobileState,
    tanggal: Option<&str>,
    tanggal_mulai: Option<&str>,
    tanggal_selesai: Option<&str>,
) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    let (mulai, selesai, hari_ini_wib) =
        resolve_rentang(&connection, tanggal, tanggal_mulai, tanggal_selesai)?;
    let is_rentang = mulai != selesai;
    let daftar_tgl = daftar_tanggal(&mulai, &selesai);

    let hari_sekolah_raw: Option<String> = connection
        .query_row(
            "SELECT value FROM setting_gex_system WHERE key = ?1;",
            params![nilai_akhir::KUNCI_HARI_SEKOLAH],
            |r| r.get(0),
        )
        .ok();
    let hari_sekolah = nilai_akhir::parse_hari_sekolah(hari_sekolah_raw.as_deref());

    let mut libur_set = HashSet::<String>::new();
    let mut whitelist = Vec::<HolidayWhitelistEntry>::new();
    if is_rentang {
        let mut stmt_libur = connection
            .prepare(
                "SELECT tanggal FROM tbl_hari_libur WHERE status_aktif = 1 AND tanggal BETWEEN ?1 AND ?2;",
            )
            .map_err(db_error)?;
        for t in stmt_libur
            .query_map(params![mulai, selesai], |r| r.get::<_, String>(0))
            .map_err(db_error)?
        {
            libur_set.insert(t.map_err(db_error)?);
        }

        let mut stmt_wl = connection
            .prepare(
                "SELECT id, scope_type, scope_value, tanggal_libur, status_aktif
                 FROM hari_libur_whitelist
                 WHERE status_aktif = 1
                   AND (COALESCE(TRIM(tanggal_libur), '') = '' OR tanggal_libur BETWEEN ?1 AND ?2);",
            )
            .map_err(db_error)?;
        for w in stmt_wl
            .query_map(params![mulai, selesai], |r| {
                Ok(HolidayWhitelistEntry {
                    id: r.get(0)?,
                    scope_type: r.get(1)?,
                    scope_value: r.get(2)?,
                    tanggal_libur: r.get(3)?,
                    status_aktif: r.get(4)?,
                })
            })
            .map_err(db_error)?
        {
            whitelist.push(w.map_err(db_error)?);
        }
    }

    let mut absensi_map = HashMap::<String, DailySummary>::new();
    {
        let mut stmt_abs = connection.prepare(&sql_absensi_range()).map_err(db_error)?;
        let rows = stmt_abs
            .query_map(params![mulai, selesai], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    DailySummary {
                        jam_masuk: r.get(2)?,
                        jam_pulang: r.get(3)?,
                        hadir_gerbang: r.get(4)?,
                        status_kehadiran: r.get(5)?,
                        menit_terlambat: r.get(6)?,
                    },
                ))
            })
            .map_err(db_error)?;
        for item in rows {
            let (id, tgl, summary) = item.map_err(db_error)?;
            absensi_map.insert(format!("{id}|{tgl}"), summary);
        }
    }

    let mut rombel_map = BTreeMap::<String, RombelBucket>::new();
    let mut rombel_order = Vec::<String>::new();
    {
        let mut stmt_rombel = connection.prepare(sql_rombel_master()).map_err(db_error)?;
        let rows = stmt_rombel
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(db_error)?;
        for item in rows {
            let (id, nama) = item.map_err(db_error)?;
            rombel_order.push(id.clone());
            rombel_map.insert(
                id.clone(),
                RombelBucket {
                    id_rombel: id,
                    nama_rombel: nama,
                    total_siswa: 0,
                    hadir: 0,
                    sakit_izin: 0,
                    alfa: 0,
                    hari_wajib: 0,
                },
            );
        }
    }

    let mut siswa = CategoryBucket::default();
    let mut guru = CategoryBucket::default();
    let mut karyawan = CategoryBucket::default();
    let mut rekap_guru = Vec::<Value>::new();

    {
        let mut stmt_p = connection.prepare(sql_personil()).map_err(db_error)?;
        let rows = stmt_p
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, Option<i64>>(9)?,
                    r.get::<_, Option<String>>(10)?,
                ))
            })
            .map_err(db_error)?;

        for item in rows {
            let (
                id_unik,
                nama,
                divisi,
                jabatan_raw,
                jenis_p,
                ada_siswa,
                ada_guru,
                id_rombel,
                hari_kerja_raw,
                kode_shift,
                id_unit_siswa,
            ) = item.map_err(db_error)?;

            let kategori = klasifikasi_personil(
                &jenis_p,
                &jabatan_raw,
                ada_siswa == 1,
                ada_guru == 1,
            );
            let hari_masuk_vec: Vec<i64> = match kategori {
                KategoriPersonil::PesertaDidik => {
                    nilai_akhir::hari_sekolah_untuk(&hari_sekolah, id_unit_siswa.as_deref())
                        .to_vec()
                }
                _ => hari_kerja::parse_hari_kerja(hari_kerja_raw.as_deref()),
            };

            let bucket = match kategori {
                KategoriPersonil::PesertaDidik => &mut siswa,
                KategoriPersonil::Guru => &mut guru,
                KategoriPersonil::Karyawan => &mut karyawan,
            };
            bucket.total += 1;

            let is_siswa = kategori == KategoriPersonil::PesertaDidik;
            let mut rombel_opt = if is_siswa && !id_rombel.is_empty() {
                rombel_map.get_mut(&id_rombel)
            } else {
                None
            };
            if let Some(ref mut r) = rombel_opt {
                r.total_siswa += 1;
            }

            let mut p_hadir = 0i64;
            let mut p_telat = 0i64;
            let mut p_menit_telat = 0i64;
            let mut p_sakit = 0i64;
            let mut p_izin = 0i64;
            let mut p_dispen = 0i64;
            let mut p_alfa = 0i64;
            let mut p_wajib = 0i64;
            let mut jam_masuk_single = String::new();
            let mut jam_pulang_single = String::new();
            let mut status_single = "Belum Hadir".to_owned();

            if !is_rentang {
                bucket.hari_wajib += 1;
                p_wajib = 1;
                if let Some(ref mut r) = rombel_opt {
                    r.hari_wajib += 1;
                }
                if let Some(rec) = absensi_map.get(&format!("{id_unik}|{mulai}")) {
                    jam_masuk_single = rec.jam_masuk.clone();
                    jam_pulang_single = rec.jam_pulang.clone();
                    status_single = if rec.status_kehadiran.is_empty() {
                        "Belum Hadir".to_owned()
                    } else {
                        rec.status_kehadiran.clone()
                    };
                    p_menit_telat = rec.menit_terlambat;
                    let is_hadir = rec.hadir_gerbang == 1 || rec.status_kehadiran == "Hadir";
                    if is_hadir {
                        bucket.hadir += 1;
                        p_hadir += 1;
                        if let Some(ref mut r) = rombel_opt {
                            r.hadir += 1;
                        }
                    }
                    if rec.menit_terlambat > 0 {
                        bucket.terlambat += 1;
                        p_telat += 1;
                    }
                    match rec.status_kehadiran.as_str() {
                        "Sakit" => {
                            bucket.sakit += 1;
                            p_sakit += 1;
                            if let Some(ref mut r) = rombel_opt {
                                r.sakit_izin += 1;
                            }
                        }
                        "Izin" => {
                            bucket.izin += 1;
                            p_izin += 1;
                            if let Some(ref mut r) = rombel_opt {
                                r.sakit_izin += 1;
                            }
                        }
                        "Dispen" => {
                            bucket.dispen += 1;
                            p_dispen += 1;
                            if let Some(ref mut r) = rombel_opt {
                                r.sakit_izin += 1;
                            }
                        }
                        "Alfa" => {
                            bucket.alfa += 1;
                            p_alfa += 1;
                            if let Some(ref mut r) = rombel_opt {
                                r.alfa += 1;
                            }
                        }
                        _ => {}
                    }
                }
            } else {
                for t in &daftar_tgl {
                    if t.as_str() > hari_ini_wib.as_str() {
                        continue;
                    }
                    let rec = absensi_map.get(&format!("{id_unik}|{t}"));
                    let is_libur = libur_set.contains(t);
                    let masuk_saat_libur = is_libur
                        && evaluate_holiday_scan(&whitelist, t, &divisi, kode_shift).is_some();
                    let masuk_jadwal =
                        hari_kerja::wajib_masuk(t, &hari_masuk_vec, is_libur, masuk_saat_libur);

                    if let Some(rec) = rec {
                        bucket.hari_wajib += 1;
                        p_wajib += 1;
                        if let Some(ref mut r) = rombel_opt {
                            r.hari_wajib += 1;
                        }
                        let is_hadir = rec.hadir_gerbang == 1 || rec.status_kehadiran == "Hadir";
                        if is_hadir {
                            bucket.hadir += 1;
                            p_hadir += 1;
                            if let Some(ref mut r) = rombel_opt {
                                r.hadir += 1;
                            }
                        }
                        if rec.menit_terlambat > 0 {
                            bucket.terlambat += 1;
                            p_telat += 1;
                            p_menit_telat += rec.menit_terlambat;
                        }
                        match rec.status_kehadiran.as_str() {
                            "Sakit" => {
                                bucket.sakit += 1;
                                p_sakit += 1;
                                if let Some(ref mut r) = rombel_opt {
                                    r.sakit_izin += 1;
                                }
                            }
                            "Izin" => {
                                bucket.izin += 1;
                                p_izin += 1;
                                if let Some(ref mut r) = rombel_opt {
                                    r.sakit_izin += 1;
                                }
                            }
                            "Dispen" => {
                                bucket.dispen += 1;
                                p_dispen += 1;
                                if let Some(ref mut r) = rombel_opt {
                                    r.sakit_izin += 1;
                                }
                            }
                            "Alfa" => {
                                bucket.alfa += 1;
                                p_alfa += 1;
                                if let Some(ref mut r) = rombel_opt {
                                    r.alfa += 1;
                                }
                            }
                            _ => {}
                        }
                    } else if masuk_jadwal {
                        bucket.hari_wajib += 1;
                        p_wajib += 1;
                        if let Some(ref mut r) = rombel_opt {
                            r.hari_wajib += 1;
                        }
                    }
                }
            }

            if !is_siswa {
                let jenis_label = if kategori == KategoriPersonil::Guru {
                    "Guru"
                } else {
                    "Karyawan"
                };
                let jabatan = if jabatan_raw.trim().is_empty() {
                    jenis_label.to_owned()
                } else {
                    jabatan_raw.trim().to_owned()
                };
                rekap_guru.push(json!({
                    "id_karyawan": id_unik,
                    "nama_lengkap": nama,
                    "jabatan": jabatan,
                    "jenis_personil": jenis_label,
                    "jam_masuk": jam_masuk_single,
                    "jam_pulang": jam_pulang_single,
                    "status_kehadiran": if is_rentang { "Rekap Rentang".to_owned() } else { status_single },
                    "menit_terlambat": p_menit_telat,
                    "hadir": p_hadir,
                    "terlambat": p_telat,
                    "sakit": p_sakit,
                    "izin": p_izin,
                    "dispen": p_dispen,
                    "alfa": p_alfa,
                    "hari_wajib": p_wajib,
                    "persentase": persentase(p_hadir, if is_rentang { p_wajib } else { 1 }),
                }));
            }
        }
    }

    let rekap_rombel: Vec<Value> = rombel_order
        .into_iter()
        .filter_map(|id| rombel_map.remove(&id))
        .map(|r| {
            let pembagi = if is_rentang {
                r.hari_wajib
            } else {
                r.total_siswa
            };
            json!({
                "id_rombel": r.id_rombel,
                "nama_rombel": r.nama_rombel,
                "total_siswa": r.total_siswa,
                "hadir": r.hadir,
                "sakit_izin": r.sakit_izin,
                "alfa": r.alfa,
                "hari_wajib": r.hari_wajib,
                "persentase": persentase(r.hadir, pembagi),
            })
        })
        .collect();

    let (anomali_bolos, anomali_bolos_siswa_unik): (i64, i64) = connection
        .query_row(&sql_anomali_bolos_count(), params![mulai, selesai], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(db_error)?;

    let mut daftar_anomali_bolos = Vec::<Value>::new();
    {
        let mut stmt_b = connection
            .prepare(&sql_anomali_bolos_list())
            .map_err(db_error)?;
        let rows = stmt_b
            .query_map(params![mulai, selesai], |r| {
                Ok(json!({
                    "tanggal": r.get::<_, String>(0)?,
                    "id_siswa": r.get::<_, String>(1)?,
                    "nama_siswa": r.get::<_, String>(2)?,
                    "nama_rombel": r.get::<_, String>(3)?,
                    "jam_masuk_gerbang": r.get::<_, String>(4)?,
                    "mapel_alfa": r.get::<_, String>(5)?,
                    "jumlah_mapel_alfa": r.get::<_, i64>(6)?,
                }))
            })
            .map_err(db_error)?;
        for item in rows {
            daftar_anomali_bolos.push(item.map_err(db_error)?);
        }
    }

    Ok(json!({
        "tanggal": mulai,
        "tanggal_mulai": mulai,
        "tanggal_selesai": selesai,
        "is_rentang": is_rentang,
        "jumlah_hari": daftar_tgl.len(),
        "siswa": siswa.to_json(is_rentang),
        "guru": guru.to_json(is_rentang),
        "karyawan": karyawan.to_json(is_rentang),
        "rekapRombel": rekap_rombel,
        "rekapGuru": rekap_guru,
        "anomaliBolos": anomali_bolos,
        "anomaliBolosSiswaUnik": anomali_bolos_siswa_unik,
        "daftarAnomaliBolos": daftar_anomali_bolos,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    const TANGGAL_UJI: &str = "2026-09-07";

    fn setup_test_state() -> (tempfile::TempDir, MobileState) {
        let dir = tempdir().expect("create tempdir");
        storage::initialize(dir.path()).expect("init db");
        let state = MobileState {
            server_origin: std::sync::RwLock::new("http://localhost:3000".to_string()),
            offline_max_age_hours: 24,
            data_dir: dir.path().to_path_buf(),
            http: reqwest::Client::new(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };
        (dir, state)
    }

    #[test]
    fn setiap_query_dasbor_valid_terhadap_skema_asli() {
        let (_dir, state) = setup_test_state();
        let connection = storage::database(&state.data_dir).expect("open db");

        for (nama, sql, jumlah_parameter) in semua_query_dasbor() {
            let statement = connection.prepare(&sql).unwrap_or_else(|error| {
                panic!("query dasbor `{nama}` ditolak SQLite: {error}\n--- SQL ---\n{sql}")
            });
            assert_eq!(
                statement.parameter_count(),
                jumlah_parameter,
                "query dasbor `{nama}` menuntut jumlah parameter yang berbeda dari yang diikat pemanggilnya",
            );
        }
    }

    fn seed_data_uji(state: &MobileState) {
        let connection = storage::database(&state.data_dir).expect("open db");
        connection
            .execute_batch(
                r#"
            INSERT INTO akademik_tahun_ajaran (
                id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai,
                is_aktif, created_at, updated_at
            ) VALUES ('ta_2026', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1,
                      '2026-07-01', '2026-07-01');

            INSERT INTO akademik_rombel (
                id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif
            ) VALUES ('rombel_10a', 'ta_2026', 10, 'X-A', 36, 1);

            INSERT INTO akademik_mapel (
                id_mapel, kode_mapel, nama_mapel, kelompok, beban_jam, kkm, is_aktif
            ) VALUES ('mapel_mtk', 'MTK', 'Matematika', 'Wajib', 4, 75, 1);

            INSERT INTO master_data (
                id_unik, kode_karyawan, nama, divisi, jabatan_status, jenis_personil,
                id_shift, status_aktif, tanggal_daftar
            ) VALUES
                ('sis_01', 'S-01', 'Siti Rahma', 'Peserta Didik', NULL, 'Siswa',
                 1, 'Aktif', '2026-07-01'),
                ('sis_02', 'S-02', 'Ahmad Fadil', 'Peserta Didik', 'Siswa', NULL,
                 1, 'Aktif', '2026-07-01'),
                ('gur_01', 'G-01', 'Budi Santoso', 'Kurikulum', 'Guru Mapel', 'Guru',
                 1, 'Aktif', '2026-07-01'),
                ('gur_02', 'G-02', 'Rina Lestari', 'Kurikulum', 'Guru Mapel', 'Guru',
                 1, 'Nonaktif', '2026-07-01'),
                ('kar_01', 'K-01', 'Dedi Kurniawan', 'Tata Usaha', 'Staf TU', 'Pegawai',
                 1, 'Aktif', '2026-07-01');

            INSERT INTO siswa_data (
                id_siswa, nis, nisn, nama_lengkap, jenis_kelamin, id_rombel, angkatan,
                status, created_at, updated_at
            ) VALUES
                ('sis_01', '1001', '00123', 'Siti Rahma', 'P', 'rombel_10a', 2026,
                 'Aktif', '2026-07-01', '2026-07-01'),
                ('sis_02', '1002', '00124', 'Ahmad Fadil', 'L', 'rombel_10a', 2026,
                 'Aktif', '2026-07-01', '2026-07-01');

            INSERT INTO absensi_harian (
                tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
                status_kehadiran, status_absen, sumber, update_terakhir,
                menit_terlambat, id_shift, bulan, tahun, id_sesi
            ) VALUES
                ('2026-09-07', 'sis_01', 'Siti Rahma', 'X-A', '07:05', '',
                 'Hadir', 'Masuk', 'Scanner', '2026-09-07 07:05:00',
                 5, 1, '09', 2026, 'sesi_sis01_a'),
                ('2026-09-07', 'sis_01', 'Siti Rahma', 'X-A', '', '15:00',
                 'Hadir', 'Pulang', 'Scanner', '2026-09-07 15:00:00',
                 0, 1, '09', 2026, 'sesi_sis01_b'),
                ('2026-09-07', 'gur_01', 'Budi Santoso', 'Kurikulum', '06:50', '16:00',
                 'Hadir', 'Masuk', 'Scanner', '2026-09-07 06:50:00',
                 0, 1, '09', 2026, 'sesi_gur01_a'),
                ('2026-09-08', 'gur_01', 'Budi Santoso', 'Kurikulum', '07:10', '16:00',
                 'Hadir', 'Masuk', 'Scanner', '2026-09-08 07:10:00',
                 10, 1, '09', 2026, 'sesi_gur01_b');

            INSERT INTO tbl_hari_libur (tanggal, nama_libur, status_aktif)
            VALUES ('2026-09-09', 'Libur Nasional Uji', 1);

            INSERT INTO presensi_mapel (
                id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
                tanggal, jam_ke, total_hadir, total_alfa, created_at, updated_at
            ) VALUES ('pm_01', 'ta_2026', 'rombel_10a', 'mapel_mtk', 'gur_01',
                      '2026-09-07', '3', 0, 1, '2026-09-07', '2026-09-07');

            INSERT INTO presensi_mapel_detail (
                id_detail, id_presensi_mapel, id_siswa, status, created_at, updated_at
            ) VALUES ('pmd_01', 'pm_01', 'sis_01', 'Alfa', '2026-09-07', '2026-09-07');
            "#,
            )
            .expect("seed data");
    }

    #[test]
    fn metrik_dasbor_dihitung_dari_data_nyata() {
        let (_dir, state) = setup_test_state();
        seed_data_uji(&state);

        let hasil = get_attendance_dashboard_metrics(&state, Some(TANGGAL_UJI))
            .expect("dasbor wajib berhasil pada skema yang benar");

        assert_eq!(hasil["tanggal"], TANGGAL_UJI);
        assert_eq!(hasil["is_rentang"], false);

        assert_eq!(hasil["siswa"]["total"], 2);
        assert_eq!(hasil["siswa"]["hadir"], 1);
        assert_eq!(hasil["siswa"]["terlambat"], 1);
        assert_eq!(hasil["siswa"]["persentase"], 50);

        assert_eq!(hasil["guru"]["total"], 1);
        assert_eq!(hasil["guru"]["hadir"], 1);
        assert_eq!(hasil["guru"]["persentase"], 100);

        assert_eq!(hasil["karyawan"]["total"], 1);
        assert_eq!(hasil["karyawan"]["hadir"], 0);
        assert_eq!(hasil["karyawan"]["persentase"], 0);

        let rombel = hasil["rekapRombel"]
            .as_array()
            .expect("rekap rombel berupa array");
        assert_eq!(rombel.len(), 1);
        assert_eq!(rombel[0]["nama_rombel"], "X-A");
        assert_eq!(rombel[0]["total_siswa"], 2);
        assert_eq!(rombel[0]["hadir"], 1);

        let staff = hasil["rekapGuru"]
            .as_array()
            .expect("rekap guru berupa array");
        assert_eq!(staff.len(), 2);

        assert_eq!(hasil["anomaliBolos"], 1);
        assert_eq!(hasil["anomaliBolosSiswaUnik"], 1);
        let bolos = hasil["daftarAnomaliBolos"]
            .as_array()
            .expect("daftar anomali");
        assert_eq!(bolos.len(), 1);
        assert_eq!(bolos[0]["mapel_alfa"], "Matematika");
    }

    #[test]
    fn metrik_rentang_mengecualikan_libur_dan_menghitung_hari_wajib() {
        let (_dir, state) = setup_test_state();
        seed_data_uji(&state);

        // 2026-09-07 (Sen) s/d 2026-09-09 (Rab, libur) -> 2 hari wajib per orang.
        let hasil = get_attendance_dashboard_metrics_range(
            &state,
            None,
            Some("2026-09-07"),
            Some("2026-09-09"),
        )
        .expect("rentang valid");

        assert_eq!(hasil["is_rentang"], true);
        assert_eq!(hasil["jumlah_hari"], 3);
        assert_eq!(hasil["guru"]["hari_wajib"], 2);
        assert_eq!(hasil["guru"]["hadir"], 2);
        assert_eq!(hasil["guru"]["terlambat"], 1);
        assert_eq!(hasil["guru"]["persentase"], 100);
        assert_eq!(hasil["karyawan"]["hari_wajib"], 2);
        assert_eq!(hasil["karyawan"]["hadir"], 0);
        assert_eq!(hasil["siswa"]["hari_wajib"], 4);
        assert_eq!(hasil["siswa"]["hadir"], 1);
        assert_eq!(hasil["siswa"]["persentase"], 25);

        assert!(get_attendance_dashboard_metrics_range(
            &state,
            None,
            Some("2026-09-09"),
            Some("2026-09-07"),
        )
        .is_err());
        assert!(get_attendance_dashboard_metrics_range(
            &state,
            None,
            Some("2026-01-01"),
            Some("2026-06-01"),
        )
        .is_err());
    }

    #[test]
    fn dasbor_kosong_tetap_berhasil() {
        let (_dir, state) = setup_test_state();
        let hasil = get_attendance_dashboard_metrics(&state, Some(TANGGAL_UJI))
            .expect("dasbor kosong bukan error");
        assert_eq!(hasil["siswa"]["total"], 0);
        assert_eq!(hasil["siswa"]["persentase"], 0);
        assert_eq!(hasil["karyawan"]["total"], 0);
        assert_eq!(hasil["anomaliBolos"], 0);
        assert_eq!(hasil["anomaliBolosSiswaUnik"], 0);
        assert_eq!(
            hasil["rekapGuru"].as_array().map(Vec::len),
            Some(0),
            "rekap guru wajib berupa array kosong, bukan null",
        );
        assert_eq!(
            hasil["daftarAnomaliBolos"].as_array().map(Vec::len),
            Some(0),
        );
    }
}
