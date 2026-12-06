// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/profil_saya.rs`.

//! Profil akun yang sedang login dan data staff/guru yang terkunci ke sesi.
//!
//! Cerminan `src/lib/validations/profil-saya.ts` dan `src/lib/services/profil-saya.ts`.
//! Keempat konstanta SQL di bawah HARUS identik secara harfiah dengan pasangan TS-nya
//! (diperiksa oleh `profil-saya.test.ts`).

use rusqlite::{params, Connection};
use serde_json::{json, Value};

use super::hris::rows_json_with;
use super::{config::MobileState, models::CommandError, models::OperatorUser, storage};

pub const PROFIL_PERSONIL_SQL: &str = "SELECT m.id_unik, COALESCE(m.kode_karyawan, '') AS kode_karyawan, m.nama, COALESCE(m.jenis_personil, '') AS jenis_personil, COALESCE(m.status_aktif, 'Aktif') AS status_aktif, COALESCE(m.id_keluar, '') AS id_keluar, COALESCE(m.unit, '') AS unit, COALESCE(m.divisi, '') AS divisi, COALESCE(b.nama, '') AS nama_bagian, COALESCE(m.jabatan_status, '') AS jabatan_status, COALESCE(j.nama, '') AS nama_jabatan, COALESCE(atasan.nama, '') AS atasan_nama, COALESCE(m.no_hp, '') AS no_hp, COALESCE(m.email, '') AS email, COALESCE(m.lp, '') AS lp, COALESCE(m.tanggal_daftar, '') AS tanggal_daftar, COALESCE(s.nama_shift, '') AS nama_shift, COALESCE(s.jam_masuk, '') AS jam_masuk, COALESCE(s.jam_pulang, '') AS jam_pulang, COALESCE(s.hari_kerja, '1,2,3,4,5,6,7') AS hari_kerja, COALESCE(g.id_guru, '') AS id_guru, COALESCE(g.nip, '') AS nip, COALESCE(g.nuptk, '') AS nuptk, COALESCE(g.gelar, '') AS gelar, COALESCE(g.spesialisasi_mapel, '') AS spesialisasi_mapel, COALESCE((SELECT k.status FROM hr_kontrak k WHERE k.id_karyawan = m.id_unik AND k.status <> 'Pembatalan' AND k.tanggal_mulai <= date('now', '+7 hours') AND NOT EXISTS (SELECT 1 FROM hr_kontrak kb WHERE kb.status = 'Pembatalan' AND kb.id_ref = k.id_kontrak) ORDER BY k.tanggal_mulai DESC, k.id_kontrak DESC LIMIT 1), g.status_kepegawaian, '') AS status_kepegawaian FROM master_data m LEFT JOIN tbl_shift s ON s.id_shift = m.id_shift LEFT JOIN hr_bagian b ON b.id_bagian = m.id_bagian LEFT JOIN hr_jabatan j ON j.id_jabatan = m.id_jabatan LEFT JOIN master_data atasan ON atasan.id_unik = m.id_atasan LEFT JOIN guru_data g ON g.id_guru = m.id_unik WHERE m.id_unik = ?1 LIMIT 1;";

pub const PROFIL_TUGAS_SQL: &str = "SELECT COALESCE(j.nama, t.id_jenis) AS nama_tugas, COALESCE(t.unit, '') AS unit, COALESCE(t.nomor_sk, '') AS keterangan FROM hr_tugas_tambahan t LEFT JOIN hr_tugas_jenis j ON j.id_jenis = t.id_jenis WHERE t.id_karyawan = ?1 AND t.dibatalkan_pada IS NULL AND t.id_jenis <> 'tgs-wali-kelas' AND t.tanggal_mulai <= date('now', '+7 hours') AND (COALESCE(t.tanggal_selesai, '') = '' OR t.tanggal_selesai >= date('now', '+7 hours')) UNION ALL SELECT COALESCE(j.nama, 'Wali Kelas') AS nama_tugas, COALESCE(u.nama_unit, '') AS unit, COALESCE(r.nama_rombel, '') AS keterangan FROM akademik_rombel r JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = r.id_tahun_ajaran LEFT JOIN hr_tugas_jenis j ON j.id_jenis = 'tgs-wali-kelas' LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit WHERE r.id_wali_kelas = ?1 AND r.is_aktif = 1 AND ta.tanggal_mulai <= date('now', '+7 hours') AND ta.tanggal_selesai >= date('now', '+7 hours') ORDER BY 1, 3 LIMIT 50;";

pub const PROFIL_WAJAH_SQL: &str = "SELECT COALESCE(jumlah_sampel, 0) AS jumlah_sampel, COALESCE(updated_at, '') AS updated_at FROM personil_wajah WHERE id_unik = ?1 LIMIT 1;";

pub const PROFIL_ABSENSI_HARI_INI_SQL: &str = "SELECT tanggal, MIN(NULLIF(TRIM(jam_masuk), '')) AS jam_masuk, MAX(NULLIF(TRIM(jam_pulang), '')) AS jam_pulang, MAX(COALESCE(menit_terlambat, 0)) AS menit_terlambat, COALESCE((SELECT a2.status_kehadiran FROM absensi_harian a2 WHERE a2.id_karyawan = ?1 AND a2.tanggal = absensi_harian.tanggal ORDER BY CASE WHEN NULLIF(TRIM(a2.jam_masuk), '') IS NOT NULL THEN 0 ELSE 1 END, a2.id_absensi DESC LIMIT 1), '') AS status_kehadiran FROM absensi_harian WHERE id_karyawan = ?1 AND tanggal = date('now', '+7 hours') GROUP BY tanggal LIMIT 1;";

pub const PROFIL_MENGAJAR_SQL: &str = "SELECT gm.id_mapel, m.nama_mapel, COALESCE(m.kode_mapel, '') AS kode_mapel, COALESCE(m.beban_jam, 0) AS beban_jam, r.nama_rombel, COALESCE(r.tingkat, 0) AS tingkat, ta.nama_tahun, ta.semester FROM akademik_guru_mapel gm JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel JOIN akademik_rombel r ON r.id_rombel = gm.id_rombel JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = gm.id_tahun_ajaran WHERE gm.id_guru = ?1 AND ta.is_aktif = 1 ORDER BY m.nama_mapel ASC, r.tingkat ASC, r.nama_rombel ASC LIMIT 100;";

fn teks(nilai: Option<&Value>) -> String {
    match nilai {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        _ => String::new(),
    }
}

fn teks_opsional(nilai: Option<&Value>) -> Value {
    let hasil = teks(nilai);
    if hasil.is_empty() {
        Value::Null
    } else {
        Value::String(hasil)
    }
}

fn opsional_str(nilai: Option<&str>) -> String {
    nilai.unwrap_or("").trim().to_string()
}

pub fn klasifikasi_tautan_profil(id_karyawan: Option<&str>, personil_ada: bool) -> &'static str {
    if opsional_str(id_karyawan).is_empty() {
        return "belum_tertaut";
    }
    if personil_ada {
        "tertaut"
    } else {
        "belum_tersinkron"
    }
}

pub fn format_nama_tampil(nama: &str, gelar: Option<&str>) -> String {
    let nama_bersih = nama.trim();
    let gelar_bersih = opsional_str(gelar);
    if gelar_bersih.is_empty() {
        return nama_bersih.to_string();
    }
    if nama_bersih.is_empty() {
        return gelar_bersih;
    }
    if nama_bersih
        .to_lowercase()
        .contains(&gelar_bersih.to_lowercase())
    {
        return nama_bersih.to_string();
    }
    format!("{nama_bersih}, {gelar_bersih}")
}

pub fn normalisasi_jenis_personil(raw: Option<&str>, ada_guru_data: bool) -> String {
    let bersih = opsional_str(raw);
    let kecil = bersih.to_lowercase();
    if kecil == "guru" || ada_guru_data {
        return "Guru".to_string();
    }
    if kecil == "siswa" {
        return "Siswa".to_string();
    }
    if !bersih.is_empty() {
        return bersih;
    }
    "Karyawan".to_string()
}

pub fn rakit_bagian_personil(row: Option<&Value>) -> Value {
    let Some(obj) = row.and_then(Value::as_object) else {
        return json!({
            "personil": Value::Null,
            "shift": Value::Null,
            "guru": Value::Null,
        });
    };

    let id_guru = teks(obj.get("id_guru"));
    let nip = teks_opsional(obj.get("nip"));
    let nuptk = teks_opsional(obj.get("nuptk"));
    let gelar = teks_opsional(obj.get("gelar"));
    let spesialisasi_mapel = teks_opsional(obj.get("spesialisasi_mapel"));
    let ada_guru_data = !id_guru.is_empty()
        || !nip.is_null()
        || !nuptk.is_null()
        || !gelar.is_null()
        || !spesialisasi_mapel.is_null();

    let nama = teks(obj.get("nama"));
    let divisi = teks(obj.get("divisi"));
    let nama_bagian = teks_opsional(obj.get("nama_bagian"));
    let bagian = if !nama_bagian.is_null() {
        nama_bagian
    } else if divisi.is_empty() {
        Value::Null
    } else {
        Value::String(divisi.clone())
    };

    let nama_jabatan = teks_opsional(obj.get("nama_jabatan"));
    let jabatan_status = teks_opsional(obj.get("jabatan_status"));
    let jabatan = if !nama_jabatan.is_null() {
        nama_jabatan
    } else {
        jabatan_status
    };

    let status_aktif_raw = teks(obj.get("status_aktif"));
    let status_aktif = if status_aktif_raw.is_empty() {
        "Aktif".to_string()
    } else {
        status_aktif_raw
    };
    let jenis_personil_raw = teks(obj.get("jenis_personil"));
    let jenis_personil = normalisasi_jenis_personil(
        if jenis_personil_raw.is_empty() {
            None
        } else {
            Some(jenis_personil_raw.as_str())
        },
        ada_guru_data,
    );

    let personil = json!({
        "idUnik": teks(obj.get("id_unik")),
        "kodeKaryawan": teks(obj.get("kode_karyawan")),
        "nama": nama,
        "namaTampil": format_nama_tampil(&nama, gelar.as_str()),
        "jenisPersonil": jenis_personil,
        "statusAktif": status_aktif,
        "sudahKeluar": !teks(obj.get("id_keluar")).is_empty(),
        "unit": teks_opsional(obj.get("unit")),
        "bagian": bagian,
        "divisi": divisi,
        "jabatan": jabatan,
        "statusKepegawaian": teks_opsional(obj.get("status_kepegawaian")),
        "atasanNama": teks_opsional(obj.get("atasan_nama")),
        "noHp": teks_opsional(obj.get("no_hp")),
        "email": teks_opsional(obj.get("email")),
        "jenisKelamin": teks_opsional(obj.get("lp")),
        "tanggalDaftar": teks_opsional(obj.get("tanggal_daftar")),
    });

    let nama_shift = teks(obj.get("nama_shift"));
    let shift = if nama_shift.is_empty() {
        Value::Null
    } else {
        let hari_kerja_raw = teks(obj.get("hari_kerja"));
        json!({
            "namaShift": nama_shift,
            "jamMasuk": teks(obj.get("jam_masuk")),
            "jamPulang": teks(obj.get("jam_pulang")),
            "hariKerja": if hari_kerja_raw.is_empty() {
                "1,2,3,4,5,6,7".to_string()
            } else {
                hari_kerja_raw
            },
        })
    };

    let guru = if ada_guru_data {
        json!({
            "nip": nip,
            "nuptk": nuptk,
            "gelar": gelar,
            "spesialisasiMapel": spesialisasi_mapel,
        })
    } else {
        Value::Null
    };

    json!({
        "personil": personil,
        "shift": shift,
        "guru": guru,
    })
}

pub fn muat_profil_dari_koneksi(
    conn: &Connection,
    actor: &OperatorUser,
) -> Result<Value, CommandError> {
    let akun = json!({
        "id": actor.id,
        "kodeOperator": actor.kode_operator,
        "namaOperator": actor.nama_operator,
        "username": actor.username,
        "role": actor.role,
        "roleKey": actor.role_key,
        "isSuperadmin": actor.is_superadmin,
        "totpEnabled": actor.totp_enabled,
        "loginAt": actor.login_at,
    });

    let id_tertaut = actor
        .id_karyawan
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);

    let Some(id_karyawan) = id_tertaut else {
        return Ok(json!({
            "akun": akun,
            "statusTautan": "belum_tertaut",
            "idKaryawanTertaut": Value::Null,
            "personil": Value::Null,
            "shift": Value::Null,
            "guru": Value::Null,
            "tugasTambahan": [],
            "mengajar": [],
            "wajah": {
                "terdaftar": false,
                "jumlahSampel": 0,
                "updatedAt": Value::Null,
            },
            "foto": Value::Null,
            "absensiHariIni": Value::Null,
        }));
    };

    let personil_rows = rows_json_with(conn, PROFIL_PERSONIL_SQL, params![id_karyawan])?;
    let personil_row = personil_rows.first();
    let status_tautan = klasifikasi_tautan_profil(Some(&id_karyawan), personil_row.is_some());

    let Some(row) = personil_row else {
        return Ok(json!({
            "akun": akun,
            "statusTautan": status_tautan,
            "idKaryawanTertaut": id_karyawan,
            "personil": Value::Null,
            "shift": Value::Null,
            "guru": Value::Null,
            "tugasTambahan": [],
            "mengajar": [],
            "wajah": {
                "terdaftar": false,
                "jumlahSampel": 0,
                "updatedAt": Value::Null,
            },
            "foto": Value::Null,
            "absensiHariIni": Value::Null,
        }));
    };

    let bagian = rakit_bagian_personil(Some(row));

    let tugas_rows = rows_json_with(conn, PROFIL_TUGAS_SQL, params![id_karyawan])?;
    let tugas_tambahan: Vec<Value> = tugas_rows
        .iter()
        .map(|r| {
            json!({
                "namaTugas": teks(r.get("nama_tugas")),
                "unit": teks_opsional(r.get("unit")),
                "keterangan": teks_opsional(r.get("keterangan")),
            })
        })
        .collect();

    let mengajar_rows = rows_json_with(conn, PROFIL_MENGAJAR_SQL, params![id_karyawan])?;
    let mengajar: Vec<Value> = mengajar_rows
        .iter()
        .map(|r| {
            json!({
                "idMapel": teks(r.get("id_mapel")),
                "namaMapel": teks(r.get("nama_mapel")),
                "kodeMapel": teks(r.get("kode_mapel")),
                "bebanJam": r.get("beban_jam").and_then(Value::as_i64).unwrap_or(0),
                "namaRombel": teks(r.get("nama_rombel")),
                "tingkat": r.get("tingkat").and_then(Value::as_i64).unwrap_or(0),
                "namaTahun": teks(r.get("nama_tahun")),
                "semester": teks(r.get("semester")),
            })
        })
        .collect();

    let wajah_rows = rows_json_with(conn, PROFIL_WAJAH_SQL, params![id_karyawan])?;
    let wajah = match wajah_rows.first() {
        Some(w) => {
            let jumlah_sampel = w.get("jumlah_sampel").and_then(Value::as_i64).unwrap_or(0);
            json!({
                "terdaftar": jumlah_sampel > 0,
                "jumlahSampel": jumlah_sampel,
                "updatedAt": teks_opsional(w.get("updated_at")),
            })
        }
        None => json!({
            "terdaftar": false,
            "jumlahSampel": 0,
            "updatedAt": Value::Null,
        }),
    };

    let absensi_rows = rows_json_with(conn, PROFIL_ABSENSI_HARI_INI_SQL, params![id_karyawan])?;
    let absensi_hari_ini = match absensi_rows.first() {
        Some(a) => {
            let status_kehadiran = teks(a.get("status_kehadiran"));
            json!({
                "tanggal": teks(a.get("tanggal")),
                "jamMasuk": teks_opsional(a.get("jam_masuk")),
                "jamPulang": teks_opsional(a.get("jam_pulang")),
                "statusKehadiran": if status_kehadiran.is_empty() {
                    "-".to_string()
                } else {
                    status_kehadiran
                },
                "menitTerlambat": a.get("menit_terlambat").and_then(Value::as_i64).unwrap_or(0),
            })
        }
        None => Value::Null,
    };

    Ok(json!({
        "akun": akun,
        "statusTautan": status_tautan,
        "idKaryawanTertaut": id_karyawan,
        "personil": bagian["personil"],
        "shift": bagian["shift"],
        "guru": bagian["guru"],
        "tugasTambahan": tugas_tambahan,
        "mengajar": mengajar,
        "wajah": wajah,
        "foto": Value::Null,
        "absensiHariIni": absensi_hari_ini,
    }))
}

pub fn muat_profil_lokal(
    state: &MobileState,
    actor: &OperatorUser,
) -> Result<Value, CommandError> {
    let conn = storage::database(&state.data_dir)?;
    muat_profil_dari_koneksi(&conn, actor)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn actor_sample(id_karyawan: Option<&str>) -> OperatorUser {
        OperatorUser {
            id: 7,
            kode_operator: "OP-07".to_string(),
            nama_operator: "Operator Uji".to_string(),
            username: "uji".to_string(),
            role: "Guru".to_string(),
            role_id: 2,
            role_key: "operator".to_string(),
            is_superadmin: false,
            permissions: vec!["home.view".to_string()],
            permission_revision: 1,
            require_scan_photo: false,
            totp_enabled: true,
            require_totp: false,
            password_fingerprint: String::new(),
            require_scan_ip_allowlist: false,
            id_karyawan: id_karyawan.map(str::to_string),
            login_at: Some("2026-12-06T08:00:00Z".to_string()),
        }
    }

    #[test]
    fn profil_saya_vektor_kembar() {
        let vektor: Value = serde_json::from_str(include_str!(
            "../../../src/lib/validations/profil-saya.vektor.json"
        ))
        .expect("vektor json");

        for kasus in vektor["klasifikasiTautan"].as_array().expect("klasifikasi") {
            let id_k = kasus["idKaryawan"].as_str();
            let ada = kasus["personilAda"].as_bool().expect("bool");
            let hasil = klasifikasi_tautan_profil(id_k, ada);
            assert_eq!(hasil, kasus["hasil"].as_str().expect("hasil"));
        }

        for kasus in vektor["formatNamaTampil"].as_array().expect("nama") {
            let nama = kasus["nama"].as_str().expect("nama");
            let gelar = kasus["gelar"].as_str();
            assert_eq!(
                format_nama_tampil(nama, gelar),
                kasus["hasil"].as_str().expect("hasil")
            );
        }

        for kasus in vektor["normalisasiJenisPersonil"]
            .as_array()
            .expect("jenis")
        {
            let raw = kasus["raw"].as_str();
            let guru = kasus["adaGuruData"].as_bool().expect("bool");
            assert_eq!(
                normalisasi_jenis_personil(raw, guru),
                kasus["hasil"].as_str().expect("hasil")
            );
        }

        for kasus in vektor["rakitBagianPersonil"].as_array().expect("rakit") {
            let row = if kasus["row"].is_null() {
                None
            } else {
                Some(&kasus["row"])
            };
            let hasil = rakit_bagian_personil(row);
            assert_eq!(
                hasil["personil"], kasus["personil"],
                "{}",
                kasus["namaKasus"]
            );
            assert_eq!(hasil["shift"], kasus["shift"], "{}", kasus["namaKasus"]);
            assert_eq!(hasil["guru"], kasus["guru"], "{}", kasus["namaKasus"]);
        }
    }

    #[test]
    fn profil_saya_sqlite_nyata() {
        let dir = tempfile::tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("schema");
        let conn = storage::database(dir.path()).expect("db");

        conn.execute_batch(
            "INSERT INTO tbl_shift (id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang, jam_kerja_normal_menit, hari_kerja)
             VALUES (1, 1, 'Shift Pagi', '07:00', '15:00', 480, '1,2,3,4,5');
             INSERT INTO hr_bagian (id_bagian, nama) VALUES ('bag-1', 'Kurikulum');
             INSERT INTO hr_jabatan (id_jabatan, nama) VALUES ('jab-1', 'Guru Mata Pelajaran');
             INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, jabatan_status, no_hp, lp, id_shift, status_aktif, tanggal_daftar, jenis_personil, unit, email, id_bagian, id_jabatan, id_atasan)
             VALUES
               ('AT-1', 'A01', 'Kepala Sekolah', 'Pimpinan', 'Kepala Sekolah', '', 'L', 1, 'Aktif', '2020-01-01', 'Guru', 'SMA', '', NULL, NULL, NULL),
               ('G-1', 'G01', 'Budi Santoso', 'Pendidik', 'Guru', '0811111111', 'L', 1, 'Aktif', '2021-07-01', 'guru', 'SMA', 'budi@sekolah.id', 'bag-1', 'jab-1', 'AT-1'),
               ('S-1', 'K01', 'Rina Wati', 'TU', 'Staf Administrasi', '0822222222', 'P', 1, 'Aktif', '2023-02-01', 'Karyawan', '', 'rina@sekolah.id', NULL, NULL, NULL);
             INSERT INTO guru_data (id_guru, nip, nuptk, gelar, spesialisasi_mapel, status_kepegawaian, created_at, updated_at)
             VALUES ('G-1', '198501012010011001', '9988776655443322', 'S.Pd.', 'Fisika', 'Honorer', 'x', 'x');
             INSERT INTO hr_kontrak (id_kontrak, id_karyawan, status, tanggal_mulai)
             VALUES ('kon-1', 'G-1', 'GTY', '2022-01-01');
             INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
             VALUES ('ta-1', '2026/2027', 'Ganjil', '2020-01-01', '2099-12-31', 1, 'x', 'x');
             INSERT INTO akademik_unit (id_unit, nama_unit) VALUES ('u-1', 'SMA');
             INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel, id_wali_kelas, is_aktif, id_unit)
             VALUES ('r-1', 'ta-1', 10, 'X IPA 1', 'G-1', 1, 'u-1');
             INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel, kelompok, beban_jam, kkm, is_aktif)
             VALUES ('m-1', 'FIS', 'Fisika', 'Peminatan', 4, 75, 1);
             INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
             VALUES ('gm-1', 'ta-1', 'r-1', 'm-1', 'G-1');
             INSERT INTO personil_wajah (id_unik, model, vektor, jumlah_sampel, sumber)
             VALUES ('G-1', 'face-v1', '[]', 3, 'kamera');
             INSERT INTO absensi_harian (tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang, status_kehadiran, status_absen, sumber, update_terakhir, menit_terlambat, id_shift, bulan, tahun, id_sesi)
             VALUES
               (date('now', '+7 hours'), 'G-1', 'Budi Santoso', 'Pendidik', '06:55', '12:00', 'Hadir', 'Hadir', 'Scanner', 'x', 0, 1, '12', 2026, 'sesi-1'),
               (date('now', '+7 hours'), 'G-1', 'Budi Santoso', 'Pendidik', '12:30', '15:05', 'Hadir', 'Hadir', 'Scanner', 'x', 0, 1, '12', 2026, 'sesi-2');",
        )
        .expect("seed");

        let belum = muat_profil_dari_koneksi(&conn, &actor_sample(None)).expect("belum");
        assert_eq!(belum["statusTautan"], "belum_tertaut");

        let tak_ada =
            muat_profil_dari_koneksi(&conn, &actor_sample(Some("TIDAK-ADA"))).expect("tak_ada");
        assert_eq!(tak_ada["statusTautan"], "belum_tersinkron");

        let guru = muat_profil_dari_koneksi(&conn, &actor_sample(Some("G-1"))).expect("guru");
        assert_eq!(guru["statusTautan"], "tertaut");
        assert_eq!(guru["personil"]["namaTampil"], "Budi Santoso, S.Pd.");
        assert_eq!(guru["personil"]["statusKepegawaian"], "GTY");
        assert_eq!(guru["personil"]["bagian"], "Kurikulum");
        assert_eq!(guru["personil"]["jabatan"], "Guru Mata Pelajaran");
        assert_eq!(guru["personil"]["atasanNama"], "Kepala Sekolah");
        assert_eq!(guru["guru"]["nip"], "198501012010011001");
        assert_eq!(guru["wajah"]["terdaftar"], true);
        assert_eq!(guru["wajah"]["jumlahSampel"], 3);
        assert_eq!(guru["tugasTambahan"][0]["namaTugas"], "Wali Kelas");
        assert_eq!(guru["tugasTambahan"][0]["keterangan"], "X IPA 1");
        assert_eq!(guru["mengajar"][0]["namaMapel"], "Fisika");
        assert_eq!(guru["mengajar"][0]["namaRombel"], "X IPA 1");
        assert_eq!(guru["absensiHariIni"]["jamMasuk"], "06:55");
        assert_eq!(guru["absensiHariIni"]["jamPulang"], "15:05");

        let staff = muat_profil_dari_koneksi(&conn, &actor_sample(Some("S-1"))).expect("staff");
        assert_eq!(staff["statusTautan"], "tertaut");
        assert!(staff["guru"].is_null());
        assert_eq!(staff["personil"]["bagian"], "TU");
        assert_eq!(staff["personil"]["jabatan"], "Staf Administrasi");
    }
}
