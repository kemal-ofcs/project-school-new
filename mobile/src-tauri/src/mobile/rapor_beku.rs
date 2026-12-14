// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/rapor_beku.rs`.

//! Konsolidasi Wali Kelas, Referensi BK Online-Only & Rapor Beku (Fase 2C–2D, FR-21..FR-24).
//!
//! Cerminan aturan murni ada di `src/lib/validations/rapor-beku.ts`
//! dan layanan Web di `src/lib/services/rapor-beku.ts`.

use std::collections::HashMap;

use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::class_attendance::PESAN_GURU_BELUM_TERTAUT;
use super::grades::semua_guru;
use super::turso::{Statement, TursoClient};
use super::{
    config::MobileState,
    models::{CommandError, OperatorUser},
    storage, sync,
};

pub const KEPUTUSAN_SEMESTER_GENAP: [&str; 4] =
    ["Naik Kelas", "Tinggal Kelas", "Lulus", "Tidak Lulus"];
pub const MIN_ALASAN_UNFREEZE: usize = 10;
pub const MAKS_ALASAN_UNFREEZE: usize = 400;
pub const MAKS_CATATAN_WALI: usize = 600;
pub const PESAN_RAPOR_BEKU: &str =
    "Rapor rombel ini sudah dibekukan (Rapor Beku). Perubahan tidak diizinkan; hubungi Superadmin jika perlu membuka kunci (Unfreeze).";

pub fn id_catatan_wali(
    id_tahun_ajaran: &str,
    semester: &str,
    id_rombel: &str,
    id_siswa: &str,
) -> String {
    format!(
        "cwk-{}-{}-{}-{}",
        id_tahun_ajaran.trim(),
        semester.trim(),
        id_rombel.trim(),
        id_siswa.trim()
    )
}

pub fn validasi_keputusan_semester(
    semester: &str,
    keputusan: Option<&str>,
) -> Result<Option<String>, String> {
    let bersih = keputusan.map(str::trim).filter(|v| !v.is_empty());
    let Some(val) = bersih else {
        return Ok(None);
    };
    if semester != "Genap" {
        return Err(
            "Keputusan kenaikan kelas atau kelulusan hanya diisi pada semester Genap.".to_owned(),
        );
    }
    if !KEPUTUSAN_SEMESTER_GENAP.contains(&val) {
        return Err(format!("Keputusan tidak valid: {val}."));
    }
    Ok(Some(val.to_owned()))
}

pub fn validasi_alasan_unfreeze(alasan: &str) -> Result<String, String> {
    let bersih = alasan.trim();
    let len = bersih.chars().count();
    if len < MIN_ALASAN_UNFREEZE {
        return Err(format!(
            "Alasan membuka kunci Rapor Beku minimal {MIN_ALASAN_UNFREEZE} karakter."
        ));
    }
    if len > MAKS_ALASAN_UNFREEZE {
        return Err(format!(
            "Alasan membuka kunci Rapor Beku maksimal {MAKS_ALASAN_UNFREEZE} karakter."
        ));
    }
    Ok(bersih.to_owned())
}

pub fn tentukan_status_siklus_rombel(
    snapshot_status: Option<&str>,
    semua_mapel_siap: bool,
    ada_catatan_terverifikasi_wali: bool,
) -> &'static str {
    match snapshot_status {
        Some("Dipublikasikan") => "Dipublikasikan",
        Some("Dibekukan") => "Dibekukan",
        _ if ada_catatan_terverifikasi_wali => "Terverifikasi Wali",
        _ if semua_mapel_siap => "Siap Verifikasi",
        _ => "Draft",
    }
}

fn invalid(msg: impl Into<String>) -> CommandError {
    CommandError::new("VALIDATION_ERROR", msg.into())
}

fn db_error(err: rusqlite::Error) -> CommandError {
    CommandError::new("DB_ERROR", err.to_string())
}

fn forbidden(msg: impl Into<String>) -> CommandError {
    CommandError::new("FORBIDDEN", msg.into())
}

fn conflict(msg: impl Into<String>) -> CommandError {
    CommandError::new("RAPOR_BEKU", msg.into())
}

fn offline_error(msg: impl Into<String>) -> CommandError {
    CommandError::new("OFFLINE_REQUIRED", msg.into())
}

fn new_id(prefix: &str) -> String {
    let mut bytes = [0u8; 12];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    let mut out = String::from(prefix);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn cek_wali_atau_semua(
    connection: &rusqlite::Connection,
    operator: &OperatorUser,
    id_rombel: &str,
) -> Result<(), CommandError> {
    if semua_guru(operator) {
        return Ok(());
    }
    let id_guru = operator
        .id_karyawan
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .ok_or_else(|| forbidden(PESAN_GURU_BELUM_TERTAUT))?;
    let boleh: i64 = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM akademik_rombel WHERE id_rombel = ?1 AND id_wali_kelas = ?2);",
            params![id_rombel.trim(), id_guru],
            |r| r.get(0),
        )
        .map_err(db_error)?;
    if boleh != 1 {
        return Err(forbidden(
            "Hanya wali kelas rombel ini atau admin yang berwenang.",
        ));
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RombelPeriodeQuery {
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_rombel: String,
}

async fn ambil_snapshot_dan_audit_cloud(
    turso: &TursoClient,
    ta: &str,
    sem: &str,
    rombel: &str,
) -> Result<(Vec<Value>, Vec<Value>), CommandError> {
    let snap_rows = turso
        .query_one(
            "SELECT id_snapshot, id_tahun_ajaran, semester, id_rombel, versi, status,
                    sha256_hash, dibekukan_oleh, dibekukan_at, dipublikasikan_oleh,
                    dipublikasikan_at, dibatalkan_oleh, dibatalkan_at, alasan_batal
             FROM rapor_snapshot
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             ORDER BY versi DESC
             LIMIT 20;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();

    let audit_rows = turso
        .query_one(
            "SELECT id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel,
                    versi, aksi, aktor, alasan, waktu_wib
             FROM rapor_audit_log
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             ORDER BY waktu_wib DESC
             LIMIT 100;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();

    Ok((
        snap_rows.into_iter().map(|m| json!(m)).collect(),
        audit_rows.into_iter().map(|m| json!(m)).collect(),
    ))
}

pub async fn get_homeroom_workspace(
    state: &MobileState,
    operator: &OperatorUser,
    raw_query: Value,
) -> Result<Value, CommandError> {
    let query: RombelPeriodeQuery = serde_json::from_value(raw_query)
        .map_err(|_| invalid("Parameter rekap wali tidak valid."))?;
    let ta = query.id_tahun_ajaran.trim().to_owned();
    let sem = query.semester.trim().to_owned();
    let rombel = query.id_rombel.trim().to_owned();
    if ta.is_empty() || !matches!(sem.as_str(), "Ganjil" | "Genap") || rombel.is_empty() {
        return Err(invalid("Tahun ajaran, semester, dan rombel wajib diisi."));
    }

    let (
        rombel_info,
        jumlah_siswa,
        progres_mapel,
        ringkasan_non_intra,
        leger_items,
        dibekukan_at,
        catatan_wali,
    ) = {
        let connection = storage::database(&state.data_dir)?;
        if !semua_guru(operator)
            && operator.permissions.iter().any(|p| p == "grades.homeroom")
            && !operator.permissions.iter().any(|p| p == "grades.view")
        {
            cek_wali_atau_semua(&connection, operator, &rombel)?;
        }

        let rombel_info = connection
            .query_row(
                "SELECT r.id_rombel, r.nama_rombel, r.tingkat, r.fase, r.id_unit,
                        u.nama_unit, u.jenjang, r.id_wali_kelas, m.nama AS nama_wali_kelas
                 FROM akademik_rombel r
                 LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
                 LEFT JOIN master_data m ON m.id_unik = r.id_wali_kelas
                 WHERE r.id_rombel = ?1 LIMIT 1;",
                params![rombel],
                |r| {
                    Ok(json!({
                        "id_rombel": r.get::<_, String>(0)?,
                        "nama_rombel": r.get::<_, String>(1)?,
                        "tingkat": r.get::<_, i64>(2)?,
                        "fase": r.get::<_, Option<String>>(3)?,
                        "id_unit": r.get::<_, Option<String>>(4)?,
                        "nama_unit": r.get::<_, Option<String>>(5)?,
                        "jenjang": r.get::<_, Option<String>>(6)?,
                        "id_wali_kelas": r.get::<_, Option<String>>(7)?,
                        "nama_wali_kelas": r.get::<_, Option<String>>(8)?,
                    }))
                },
            )
            .optional()
            .map_err(db_error)?
            .ok_or_else(|| CommandError::new("NOT_FOUND", "Rombel tidak ditemukan."))?;

        let mut sstmt = connection
            .prepare(
                "SELECT id_siswa, nis, nisn, nama_lengkap
                 FROM siswa_data
                 WHERE id_rombel = ?1 AND status = 'Aktif'
                 ORDER BY nama_lengkap ASC
                 LIMIT 200;",
            )
            .map_err(db_error)?;
        let srows = sstmt
            .query_map(params![rombel], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })
            .map_err(db_error)?;
        let mut siswa_list = Vec::new();
        for s in srows {
            siswa_list.push(s.map_err(db_error)?);
        }
        let jumlah_siswa = siswa_list.len() as i64;

        let mut mstmt = connection
            .prepare(
                "SELECT DISTINCT m.id_mapel, m.nama_mapel, m.urutan_cetak_rapor,
                        (SELECT md.nama FROM akademik_guru_mapel agm
                         LEFT JOIN master_data md ON md.id_unik = agm.id_guru
                         WHERE agm.id_tahun_ajaran = ?1 AND agm.id_rombel = ?2 AND agm.id_mapel = m.id_mapel
                         LIMIT 1) AS nama_guru
                 FROM akademik_mapel m
                 WHERE m.id_mapel IN (
                     SELECT id_mapel FROM akademik_guru_mapel WHERE id_tahun_ajaran = ?1 AND id_rombel = ?2
                     UNION
                     SELECT id_mapel FROM nilai_penilaian WHERE id_tahun_ajaran = ?1 AND semester = ?3 AND id_rombel = ?2
                 )
                 ORDER BY m.urutan_cetak_rapor ASC, m.nama_mapel ASC
                 LIMIT 100;",
            )
            .map_err(db_error)?;
        let mrows = mstmt
            .query_map(params![ta, rombel, sem], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(3)?,
                ))
            })
            .map_err(db_error)?;
        let mut progres_mapel = Vec::new();
        for mrow in mrows {
            let (id_mapel, nama_mapel, nama_guru) = mrow.map_err(db_error)?;
            let jumlah_dinilai: i64 = connection
                .query_row(
                    "SELECT COUNT(DISTINCT ns.id_siswa)
                     FROM nilai_siswa ns
                     JOIN nilai_penilaian np ON np.id_penilaian = ns.id_penilaian
                     WHERE np.id_tahun_ajaran = ?1 AND np.semester = ?2 AND np.id_rombel = ?3
                       AND np.id_mapel = ?4 AND ns.skor IS NOT NULL;",
                    params![ta, sem, rombel, id_mapel],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let jumlah_deskripsi: i64 = connection
                .query_row(
                    "SELECT COUNT(*) FROM nilai_deskripsi_mapel
                     WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4
                       AND (COALESCE(TRIM(deskripsi_tertinggi), '') != '' OR COALESCE(TRIM(deskripsi_terendah), '') != '');",
                    params![ta, sem, rombel, id_mapel],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let siap_count: i64 = connection
                .query_row(
                    "SELECT COUNT(*) FROM nilai_deskripsi_mapel
                     WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4
                       AND status_verifikasi = 'siap_verifikasi';",
                    params![ta, sem, rombel, id_mapel],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let status_verifikasi = if jumlah_siswa > 0 && siap_count >= jumlah_siswa {
                "siap_verifikasi"
            } else {
                "draft"
            };
            progres_mapel.push(json!({
                "id_mapel": id_mapel,
                "nama_mapel": nama_mapel,
                "nama_guru": nama_guru,
                "jumlah_siswa": jumlah_siswa,
                "jumlah_dinilai": jumlah_dinilai,
                "jumlah_deskripsi": jumlah_deskripsi,
                "status_verifikasi": status_verifikasi,
            }));
        }

        let jml_projek: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM kokurikuler_projek WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
                params![ta, sem, rombel],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let jml_nilai_kk: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM kokurikuler_nilai kn
                 JOIN kokurikuler_projek kp ON kp.id_projek = kn.id_projek
                 WHERE kp.id_tahun_ajaran = ?1 AND kp.semester = ?2 AND kp.id_rombel = ?3;",
                params![ta, sem, rombel],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let jml_ekskul: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM ekskul_anggota_nilai WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
                params![ta, sem, rombel],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let jml_prestasi: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM prestasi_siswa WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
                params![ta, sem, rombel],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let jml_pkl: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM pkl_nilai_smk WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
                params![ta, sem, rombel],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let jml_fisik: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM fisik_kesehatan_sd WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
                params![ta, sem, rombel],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let ringkasan_non_intra = json!({
            "jumlah_projek_kokurikuler": jml_projek,
            "jumlah_nilai_kokurikuler": jml_nilai_kk,
            "jumlah_nilai_ekskul": jml_ekskul,
            "jumlah_prestasi": jml_prestasi,
            "jumlah_pkl": jml_pkl,
            "jumlah_fisik_sd": jml_fisik,
        });

        let mut lstmt = connection
            .prepare(
                "SELECT l.id_siswa, s.nis, COALESCE(s.nama_lengkap, l.id_siswa) AS nama_lengkap,
                        l.total_hari_efektif, l.hadir, l.sakit, l.izin, l.alfa, l.dispensasi, l.dibekukan_at
                 FROM leger_kehadiran l
                 LEFT JOIN siswa_data s ON s.id_siswa = l.id_siswa
                 WHERE l.id_tahun_ajaran = ?1 AND l.semester = ?2 AND l.id_rombel = ?3
                 ORDER BY nama_lengkap ASC
                 LIMIT 250;",
            )
            .map_err(db_error)?;
        let lrows = lstmt
            .query_map(params![ta, sem, rombel], |r| {
                Ok((
                    json!({
                        "id_siswa": r.get::<_, String>(0)?,
                        "nis": r.get::<_, Option<String>>(1)?,
                        "nama_lengkap": r.get::<_, String>(2)?,
                        "total_hari_efektif": r.get::<_, i64>(3)?,
                        "hadir": r.get::<_, i64>(4)?,
                        "sakit": r.get::<_, i64>(5)?,
                        "izin": r.get::<_, i64>(6)?,
                        "alfa": r.get::<_, i64>(7)?,
                        "dispensasi": r.get::<_, i64>(8)?,
                    }),
                    r.get::<_, String>(9)?,
                ))
            })
            .map_err(db_error)?;
        let mut leger_items = Vec::new();
        let mut dibekukan_at: Option<String> = None;
        for lrow in lrows {
            let (item, tgl) = lrow.map_err(db_error)?;
            if dibekukan_at.is_none() {
                dibekukan_at = Some(tgl);
            }
            leger_items.push(item);
        }

        let mut cstmt = connection
            .prepare(
                "SELECT id_catatan, id_siswa, catatan_wali, tanggapan_ortu, keputusan,
                        tujuan_kelas, status_verifikasi, updated_at
                 FROM catatan_wali_kelas
                 WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
                 LIMIT 250;",
            )
            .map_err(db_error)?;
        let crows = cstmt
            .query_map(params![ta, sem, rombel], |r| {
                Ok((
                    r.get::<_, String>(1)?,
                    (
                        r.get::<_, String>(0)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, Option<String>>(4)?,
                        r.get::<_, Option<String>>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, String>(7)?,
                    ),
                ))
            })
            .map_err(db_error)?;
        let mut cat_map = HashMap::new();
        for crow in crows {
            let (id_s, tuple) = crow.map_err(db_error)?;
            cat_map.insert(id_s, tuple);
        }
        let mut catatan_wali = Vec::new();
        for (id_siswa, nis, nisn, nama) in siswa_list {
            let ex = cat_map.get(&id_siswa);
            catatan_wali.push(json!({
                "id_catatan": ex.map(|e| e.0.clone()),
                "id_siswa": id_siswa,
                "nis": nis,
                "nisn": nisn,
                "nama_lengkap": nama,
                "catatan_wali": ex.and_then(|e| e.1.clone()),
                "tanggapan_ortu": ex.and_then(|e| e.2.clone()),
                "keputusan": ex.and_then(|e| e.3.clone()),
                "tujuan_kelas": ex.and_then(|e| e.4.clone()),
                "status_verifikasi": ex.map(|e| e.5.clone()).unwrap_or_else(|| "draft".to_owned()),
                "updated_at": ex.map(|e| e.6.clone()),
            }));
        }

        (
            rombel_info,
            jumlah_siswa,
            progres_mapel,
            ringkasan_non_intra,
            leger_items,
            dibekukan_at,
            catatan_wali,
        )
    };

    let (cloud_offline, riwayat_snapshot, audit_log) = match state.get_turso_client() {
        Ok(turso) => match ambil_snapshot_dan_audit_cloud(&turso, &ta, &sem, &rombel).await {
            Ok((snaps, audits)) => (false, snaps, audits),
            Err(_) => (true, Vec::new(), Vec::new()),
        },
        Err(_) => (true, Vec::new(), Vec::new()),
    };

    let snapshot_aktif = riwayat_snapshot
        .iter()
        .find(|s| {
            matches!(
                s.get("status").and_then(Value::as_str),
                Some("Dibekukan" | "Dipublikasikan")
            )
        })
        .cloned();
    let semua_mapel_siap = !progres_mapel.is_empty()
        && progres_mapel
            .iter()
            .all(|m| m.get("status_verifikasi").and_then(Value::as_str) == Some("siap_verifikasi"));
    let ada_catatan_terverifikasi = !catatan_wali.is_empty()
        && catatan_wali.iter().any(|c| {
            c.get("status_verifikasi").and_then(Value::as_str) == Some("terverifikasi_wali")
        });

    let status_siklus = tentukan_status_siklus_rombel(
        snapshot_aktif
            .as_ref()
            .and_then(|s| s.get("status").and_then(Value::as_str)),
        semua_mapel_siap,
        ada_catatan_terverifikasi,
    );

    Ok(json!({
        "rombel": rombel_info,
        "jumlah_siswa": jumlah_siswa,
        "progres_mapel": progres_mapel,
        "ringkasan_non_intra": ringkasan_non_intra,
        "leger_kehadiran": {
            "sudah_dibekukan": !leger_items.is_empty(),
            "dibekukan_at": dibekukan_at,
            "items": leger_items,
        },
        "catatan_wali": catatan_wali,
        "status_siklus": status_siklus,
        "cloud_offline": cloud_offline,
        "snapshot_aktif": snapshot_aktif,
        "riwayat_snapshot": riwayat_snapshot,
        "audit_log": audit_log,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CatatanWaliItemDraft {
    pub id_siswa: String,
    #[serde(default)]
    pub catatan_wali: Option<String>,
    #[serde(default)]
    pub tanggapan_ortu: Option<String>,
    #[serde(default)]
    pub keputusan: Option<String>,
    #[serde(default)]
    pub tujuan_kelas: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimpanCatatanWaliBatchDraft {
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_rombel: String,
    #[serde(default)]
    pub tandai_terverifikasi: bool,
    pub items: Vec<CatatanWaliItemDraft>,
}

pub fn save_homeroom_notes(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanCatatanWaliBatchDraft = serde_json::from_value(raw_draft)
        .map_err(|_| invalid("Data catatan wali kelas tidak valid."))?;
    let ta = draft.id_tahun_ajaran.trim().to_owned();
    let sem = draft.semester.trim().to_owned();
    let rombel = draft.id_rombel.trim().to_owned();
    if ta.is_empty()
        || !matches!(sem.as_str(), "Ganjil" | "Genap")
        || rombel.is_empty()
        || draft.items.len() > 200
    {
        return Err(invalid(
            "Periode, rombel, dan maksimal 200 siswa wajib valid.",
        ));
    }

    let mut connection = storage::database(&state.data_dir)?;
    cek_wali_atau_semua(&connection, operator, &rombel)?;

    let mut siap = Vec::with_capacity(draft.items.len());
    for item in &draft.items {
        let id_siswa = item.id_siswa.trim().to_owned();
        if id_siswa.is_empty() {
            return Err(invalid("ID siswa wajib diisi."));
        }
        let cat = item
            .catatan_wali
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        if let Some(c) = cat.as_deref() {
            if c.chars().count() > MAKS_CATATAN_WALI {
                return Err(invalid(format!(
                    "Catatan wali maksimal {MAKS_CATATAN_WALI} karakter."
                )));
            }
        }
        let tanggapan = item
            .tanggapan_ortu
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        let keputusan =
            validasi_keputusan_semester(&sem, item.keputusan.as_deref()).map_err(invalid)?;
        let tujuan = item
            .tujuan_kelas
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        siap.push((
            id_catatan_wali(&ta, &sem, &rombel, &id_siswa),
            id_siswa,
            cat,
            tanggapan,
            keputusan,
            tujuan,
        ));
    }

    let status_verifikasi = if draft.tandai_terverifikasi {
        "terverifikasi_wali"
    } else {
        "draft"
    };
    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;
    let mut tersimpan = 0usize;
    for (id_catatan, id_siswa, cat, tanggapan, keputusan, tujuan) in siap {
        tx.execute(
            "INSERT INTO catatan_wali_kelas (
                id_catatan, id_tahun_ajaran, semester, id_rombel, id_siswa,
                catatan_wali, tanggapan_ortu, keputusan, tujuan_kelas,
                status_verifikasi, updated_by, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)
            ON CONFLICT(id_catatan) DO UPDATE SET
                catatan_wali = excluded.catatan_wali,
                tanggapan_ortu = excluded.tanggapan_ortu,
                keputusan = excluded.keputusan,
                tujuan_kelas = excluded.tujuan_kelas,
                status_verifikasi = excluded.status_verifikasi,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at;",
            params![
                id_catatan,
                ta,
                sem,
                rombel,
                id_siswa,
                cat,
                tanggapan,
                keputusan,
                tujuan,
                status_verifikasi,
                operator.username,
                now
            ],
        )
        .map_err(db_error)?;
        sync::enqueue(
            &tx,
            &client_id,
            "homeroom-note",
            "save",
            &id_catatan,
            &json!({
                "id_catatan": id_catatan,
                "id_tahun_ajaran": ta,
                "semester": sem,
                "id_rombel": rombel,
                "id_siswa": id_siswa,
                "catatan_wali": cat,
                "tanggapan_ortu": tanggapan,
                "keputusan": keputusan,
                "tujuan_kelas": tujuan,
                "status_verifikasi": status_verifikasi,
                "updated_by": operator.username,
                "created_at": now,
                "updated_at": now,
            }),
            None,
        )?;
        tersimpan += 1;
    }
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "tersimpan": tersimpan }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BkSummaryQuery {
    pub id_tahun_ajaran: String,
    pub id_rombel: String,
}

/// Panel Referensi BK (Online-Only, ROP-06): hanya mengembalikan agregat jumlah kasus
/// per siswa/kategori/status dari database cloud. Tidak pernah mengembalikan kronologi atau catatan konseling.
pub async fn get_bk_reference_summary(
    state: &MobileState,
    operator: &OperatorUser,
    raw_query: Value,
) -> Result<Value, CommandError> {
    let query: BkSummaryQuery = serde_json::from_value(raw_query)
        .map_err(|_| invalid("Parameter referensi BK tidak valid."))?;
    let ta = query.id_tahun_ajaran.trim().to_owned();
    let rombel = query.id_rombel.trim().to_owned();
    if ta.is_empty() || rombel.is_empty() {
        return Err(invalid("Tahun ajaran dan rombel wajib diisi."));
    }

    let siswa_ids: Vec<String> = {
        let connection = storage::database(&state.data_dir)?;
        cek_wali_atau_semua(&connection, operator, &rombel)?;
        let mut stmt = connection
            .prepare("SELECT id_siswa FROM siswa_data WHERE id_rombel = ?1 AND status = 'Aktif' LIMIT 200;")
            .map_err(db_error)?;
        let rows = stmt
            .query_map(params![rombel], |r| r.get::<_, String>(0))
            .map_err(db_error)?;
        let mut ids = Vec::new();
        for id in rows {
            ids.push(id.map_err(db_error)?);
        }
        ids
    };

    if siswa_ids.is_empty() {
        return Ok(json!({ "items": [] }));
    }

    let turso = state.get_turso_client().map_err(|_| {
        offline_error("Panel Referensi BK hanya tersedia saat terhubung ke server.")
    })?;
    let placeholders = vec!["?"; siswa_ids.len()].join(", ");
    let sql = format!(
        "SELECT id_siswa, kategori, status, COUNT(*) AS jumlah
         FROM bk_kasus
         WHERE id_tahun_ajaran = ? AND id_siswa IN ({placeholders})
         GROUP BY id_siswa, kategori, status
         LIMIT 2000;"
    );
    let mut args = vec![json!(ta)];
    args.extend(siswa_ids.iter().map(|id| json!(id)));
    let rows = turso.query_one(&sql, args).await?.to_objects();

    let mut per_siswa: HashMap<String, (i64, i64, i64, i64, HashMap<String, i64>)> = HashMap::new();
    for row in rows {
        let Some(id_siswa) = row.get("id_siswa").and_then(Value::as_str) else {
            continue;
        };
        let kategori = row
            .get("kategori")
            .and_then(Value::as_str)
            .unwrap_or("lainnya");
        let status = row.get("status").and_then(Value::as_str).unwrap_or("");
        let jumlah = row.get("jumlah").and_then(Value::as_i64).unwrap_or(0);
        let entry = per_siswa
            .entry(id_siswa.to_owned())
            .or_insert_with(|| (0, 0, 0, 0, HashMap::new()));
        entry.0 += jumlah;
        match status {
            "Terbuka" => entry.1 += jumlah,
            "Dalam Bimbingan" => entry.2 += jumlah,
            "Selesai" => entry.3 += jumlah,
            _ => {}
        }
        *entry.4.entry(kategori.to_owned()).or_insert(0) += jumlah;
    }

    let items: Vec<Value> = per_siswa
        .into_iter()
        .map(|(id_siswa, (total, terbuka, bimbingan, selesai, kat))| {
            json!({
                "id_siswa": id_siswa,
                "total": total,
                "terbuka": terbuka,
                "dalam_bimbingan": bimbingan,
                "selesai": selesai,
                "per_kategori": kat,
            })
        })
        .collect();
    Ok(json!({ "items": items }))
}

// ── Rapor Beku (Wajib Online) ───────────────────────────────────────────────

pub async fn freeze_rapor_rombel(
    state: &MobileState,
    operator: &OperatorUser,
    raw_body: Value,
) -> Result<Value, CommandError> {
    let body: RombelPeriodeQuery = serde_json::from_value(raw_body)
        .map_err(|_| invalid("Parameter pembekuan rapor tidak valid."))?;
    let ta = body.id_tahun_ajaran.trim().to_owned();
    let sem = body.semester.trim().to_owned();
    let rombel = body.id_rombel.trim().to_owned();
    if ta.is_empty() || !matches!(sem.as_str(), "Ganjil" | "Genap") || rombel.is_empty() {
        return Err(invalid("Tahun ajaran, semester, dan rombel wajib diisi."));
    }

    let turso = state
        .get_turso_client()
        .map_err(|_| offline_error("Pembekuan Rapor Beku wajib terhubung ke server."))?;

    let aktif_rows = turso
        .query_one(
            "SELECT id_snapshot, status FROM rapor_snapshot
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
               AND status IN ('Dibekukan', 'Dipublikasikan')
             LIMIT 1;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();
    if !aktif_rows.is_empty() {
        return Err(conflict(PESAN_RAPOR_BEKU));
    }

    let rombel_row = turso
        .query_one(
            "SELECT r.id_rombel, r.nama_rombel, r.tingkat, r.fase, r.id_unit,
                    u.nama_unit, u.jenjang, r.id_wali_kelas, m.nama AS nama_wali_kelas
             FROM akademik_rombel r
             LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
             LEFT JOIN master_data m ON m.id_unik = r.id_wali_kelas
             WHERE r.id_rombel = ?1 LIMIT 1;",
            vec![json!(rombel)],
        )
        .await?
        .to_objects()
        .into_iter()
        .next()
        .ok_or_else(|| CommandError::new("NOT_FOUND", "Rombel tidak ditemukan di server."))?;

    let jenjang = rombel_row
        .get("jenjang")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .ok_or_else(|| {
            invalid("Jenjang unit pendidikan belum diatur. Lengkapi jenjang unit di menu Akademik sebelum membekukan rapor.")
        })?
        .to_owned();

    let leger_rows = turso
        .query_one(
            "SELECT id_siswa, total_hari_efektif, hadir, sakit, izin, alfa, dispensasi, dibekukan_at
             FROM leger_kehadiran
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             LIMIT 250;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();
    if leger_rows.is_empty() {
        return Err(invalid(
            "Leger Kehadiran beku belum tersedia untuk rombel dan semester ini. Bekukan di /leger-kehadiran terlebih dahulu.",
        ));
    }

    let siswa_rows = turso
        .query_one(
            "SELECT id_siswa, nis, nisn, nama_lengkap, jenis_kelamin
             FROM siswa_data
             WHERE id_rombel = ?1 AND status = 'Aktif'
             ORDER BY nama_lengkap ASC
             LIMIT 200;",
            vec![json!(rombel)],
        )
        .await?
        .to_objects();
    if siswa_rows.is_empty() {
        return Err(invalid("Rombel tidak memiliki siswa aktif."));
    }

    let catatan_rows = turso
        .query_one(
            "SELECT id_siswa, catatan_wali, tanggapan_ortu, keputusan, tujuan_kelas
             FROM catatan_wali_kelas
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             LIMIT 250;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();
    if sem == "Genap" {
        let mut keputusan_map = HashMap::new();
        for c in &catatan_rows {
            if let (Some(id_s), Some(kep)) = (
                c.get("id_siswa").and_then(Value::as_str),
                c.get("keputusan")
                    .and_then(Value::as_str)
                    .filter(|v| !v.trim().is_empty()),
            ) {
                keputusan_map.insert(id_s.to_owned(), kep.to_owned());
            }
        }
        let belum = siswa_rows.iter().any(|s| {
            s.get("id_siswa")
                .and_then(Value::as_str)
                .map(|id| !keputusan_map.contains_key(id))
                .unwrap_or(true)
        });
        if belum {
            return Err(invalid(
                "Pada semester Genap, keputusan kenaikan kelas/kelulusan wajib diisi untuk seluruh siswa sebelum membekukan rapor.",
            ));
        }
    }

    let company = turso
        .query_one(
            "SELECT company_name, address, leader_name, leader_nip FROM company_profile LIMIT 1;",
            vec![],
        )
        .await?
        .to_objects()
        .into_iter()
        .next()
        .unwrap_or_default();

    let deskripsi_rows = turso
        .query_one(
            "SELECT id_mapel, id_siswa, deskripsi_tertinggi, deskripsi_terendah
             FROM nilai_deskripsi_mapel
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             LIMIT 5000;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();

    let kokurikuler_rows = turso
        .query_one(
            "SELECT kp.id_projek, kp.tema, kp.judul, kn.id_siswa, kn.capaian_json, kn.catatan_proses
             FROM kokurikuler_projek kp
             LEFT JOIN kokurikuler_nilai kn ON kn.id_projek = kp.id_projek
             WHERE kp.id_tahun_ajaran = ?1 AND kp.semester = ?2 AND kp.id_rombel = ?3
             LIMIT 2000;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();

    let ekskul_rows = turso
        .query_one(
            "SELECT e.nama_ekskul, a.id_siswa, a.predikat, a.keterangan
             FROM ekskul_anggota_nilai a
             LEFT JOIN ekskul_master e ON e.id_ekskul = a.id_ekskul
             WHERE a.id_tahun_ajaran = ?1 AND a.semester = ?2 AND a.id_rombel = ?3
             LIMIT 1000;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();

    let prestasi_rows = turso
        .query_one(
            "SELECT id_siswa, kategori, tingkat, nama_prestasi, penyelenggara, tanggal, keterangan
             FROM prestasi_siswa
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             LIMIT 500;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();

    let pkl_rows = if jenjang == "SMK" {
        turso
            .query_one(
                "SELECT id_siswa, mitra_dudi, lokasi, tanggal_mulai, tanggal_selesai, durasi_bulan, nilai_angka, predikat, keterangan
                 FROM pkl_nilai_smk
                 WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
                 LIMIT 500;",
                vec![json!(ta), json!(sem), json!(rombel)],
            )
            .await?
            .to_objects()
    } else {
        Vec::new()
    };

    let fisik_rows = turso
        .query_one(
            "SELECT id_siswa, tinggi_cm, berat_kg, pendengaran, penglihatan, gigi, catatan
             FROM fisik_kesehatan_sd
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             LIMIT 300;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects();

    let payload = json!({
        "payload_version": 1,
        "id_tahun_ajaran": ta,
        "semester": sem,
        "jenjang": jenjang,
        "sekolah": company,
        "rombel": rombel_row,
        "siswa": siswa_rows,
        "deskripsi_mapel": deskripsi_rows,
        "kokurikuler": kokurikuler_rows,
        "ekskul": ekskul_rows,
        "prestasi": prestasi_rows,
        "pkl": pkl_rows,
        "fisik_sd": fisik_rows,
        "kehadiran": leger_rows,
        "catatan_wali": catatan_rows,
    });
    let payload_json = serde_json::to_string(&payload).map_err(|_| CommandError::internal())?;
    let sha256_hash = hex::encode(Sha256::digest(payload_json.as_bytes()));

    let max_versi: i64 = turso
        .query_one(
            "SELECT COALESCE(MAX(versi), 0) AS max_v FROM rapor_snapshot
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects()
        .into_iter()
        .next()
        .and_then(|r| r.get("max_v").and_then(Value::as_i64))
        .unwrap_or(0);
    let versi = max_versi + 1;
    let id_snapshot = new_id("rps-");
    let id_log = new_id("ral-");

    turso
        .execute_atomic(vec![
            Statement::new(
                "INSERT INTO rapor_snapshot (
                    id_snapshot, id_tahun_ajaran, semester, id_rombel, versi, status,
                    payload_version, payload_json, sha256_hash, dibekukan_oleh, dibekukan_at,
                    created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, 'Dibekukan', 1, ?, ?, ?, datetime('now', '+7 hours'), datetime('now', '+7 hours'), datetime('now', '+7 hours'));",
                vec![
                    json!(id_snapshot),
                    json!(ta),
                    json!(sem),
                    json!(rombel),
                    json!(versi),
                    json!(payload_json),
                    json!(sha256_hash),
                    json!(operator.username),
                ],
            ),
            Statement::new(
                "INSERT INTO rapor_audit_log (
                    id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel, versi,
                    aksi, aktor, alasan, waktu_wib
                 ) VALUES (?, ?, ?, ?, ?, ?, 'freeze', ?, NULL, datetime('now', '+7 hours'));",
                vec![
                    json!(id_log),
                    json!(id_snapshot),
                    json!(ta),
                    json!(sem),
                    json!(rombel),
                    json!(versi),
                    json!(operator.username),
                ],
            ),
        ])
        .await?;

    Ok(json!({
        "sukses": true,
        "id_snapshot": id_snapshot,
        "versi": versi,
        "sha256_hash": sha256_hash,
    }))
}

pub async fn publish_rapor_rombel(
    state: &MobileState,
    operator: &OperatorUser,
    raw_body: Value,
    publik: bool,
) -> Result<Value, CommandError> {
    let body: RombelPeriodeQuery = serde_json::from_value(raw_body)
        .map_err(|_| invalid("Parameter publikasi rapor tidak valid."))?;
    let ta = body.id_tahun_ajaran.trim().to_owned();
    let sem = body.semester.trim().to_owned();
    let rombel = body.id_rombel.trim().to_owned();
    let turso = state
        .get_turso_client()
        .map_err(|_| offline_error("Publikasi Rapor Beku wajib terhubung ke server."))?;

    let target_status = if publik {
        "Dibekukan"
    } else {
        "Dipublikasikan"
    };
    let next_status = if publik {
        "Dipublikasikan"
    } else {
        "Dibekukan"
    };
    let aksi = if publik { "publish" } else { "unpublish" };

    let snap = turso
        .query_one(
            "SELECT id_snapshot, versi FROM rapor_snapshot
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND status = ?4
             ORDER BY versi DESC LIMIT 1;",
            vec![json!(ta), json!(sem), json!(rombel), json!(target_status)],
        )
        .await?
        .to_objects()
        .into_iter()
        .next()
        .ok_or_else(|| {
            invalid(if publik {
                "Rombel belum memiliki Rapor Beku untuk dipublikasikan."
            } else {
                "Tidak ada Rapor Dipublikasikan yang aktif."
            })
        })?;
    let id_snapshot = snap
        .get("id_snapshot")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let versi = snap.get("versi").and_then(Value::as_i64).unwrap_or(1);
    let id_log = new_id("ral-");

    let update_stmt = if publik {
        Statement::new(
            "UPDATE rapor_snapshot SET status = ?2, dipublikasikan_oleh = ?3, dipublikasikan_at = datetime('now', '+7 hours'), updated_at = datetime('now', '+7 hours') WHERE id_snapshot = ?1;",
            vec![json!(id_snapshot), json!(next_status), json!(operator.username)],
        )
    } else {
        Statement::new(
            "UPDATE rapor_snapshot SET status = ?2, updated_at = datetime('now', '+7 hours') WHERE id_snapshot = ?1;",
            vec![json!(id_snapshot), json!(next_status)],
        )
    };

    turso
        .execute_atomic(vec![
            update_stmt,
            Statement::new(
                "INSERT INTO rapor_audit_log (
                    id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel, versi,
                    aksi, aktor, alasan, waktu_wib
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, datetime('now', '+7 hours'));",
                vec![
                    json!(id_log),
                    json!(id_snapshot),
                    json!(ta),
                    json!(sem),
                    json!(rombel),
                    json!(versi),
                    json!(aksi),
                    json!(operator.username),
                ],
            ),
        ])
        .await?;

    Ok(json!({ "sukses": true, "status": next_status }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UnfreezeRaporDraft {
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_rombel: String,
    pub alasan: String,
}

pub async fn unfreeze_rapor_rombel(
    state: &MobileState,
    operator: &OperatorUser,
    raw_body: Value,
) -> Result<Value, CommandError> {
    if !operator.is_superadmin {
        return Err(forbidden(
            "Hanya Superadmin yang berwenang membuka kunci Rapor Beku.",
        ));
    }
    let body: UnfreezeRaporDraft =
        serde_json::from_value(raw_body).map_err(|_| invalid("Parameter unfreeze tidak valid."))?;
    let alasan = validasi_alasan_unfreeze(&body.alasan).map_err(invalid)?;
    let ta = body.id_tahun_ajaran.trim().to_owned();
    let sem = body.semester.trim().to_owned();
    let rombel = body.id_rombel.trim().to_owned();

    let turso = state
        .get_turso_client()
        .map_err(|_| offline_error("Pembukaan kunci Rapor Beku wajib terhubung ke server."))?;
    let snap = turso
        .query_one(
            "SELECT id_snapshot, versi FROM rapor_snapshot
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
               AND status IN ('Dibekukan', 'Dipublikasikan')
             ORDER BY versi DESC LIMIT 1;",
            vec![json!(ta), json!(sem), json!(rombel)],
        )
        .await?
        .to_objects()
        .into_iter()
        .next()
        .ok_or_else(|| invalid("Tidak ada Rapor Beku aktif untuk rombel ini."))?;
    let id_snapshot = snap
        .get("id_snapshot")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let versi = snap.get("versi").and_then(Value::as_i64).unwrap_or(1);
    let id_log = new_id("ral-");

    turso
        .execute_atomic(vec![
            Statement::new(
                "UPDATE rapor_snapshot SET status = 'Dibatalkan', dibatalkan_oleh = ?2, dibatalkan_at = datetime('now', '+7 hours'), alasan_batal = ?3, updated_at = datetime('now', '+7 hours') WHERE id_snapshot = ?1;",
                vec![json!(id_snapshot), json!(operator.username), json!(alasan)],
            ),
            Statement::new(
                "INSERT INTO rapor_audit_log (
                    id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel, versi,
                    aksi, aktor, alasan, waktu_wib
                 ) VALUES (?, ?, ?, ?, ?, ?, 'unfreeze', ?, ?, datetime('now', '+7 hours'));",
                vec![
                    json!(id_log),
                    json!(id_snapshot),
                    json!(ta),
                    json!(sem),
                    json!(rombel),
                    json!(versi),
                    json!(operator.username),
                    json!(alasan),
                ],
            ),
        ])
        .await?;

    Ok(json!({ "sukses": true }))
}

pub async fn list_rapor_snapshots(
    state: &MobileState,
    raw_query: Value,
) -> Result<Value, CommandError> {
    let query: RombelPeriodeQuery = serde_json::from_value(raw_query)
        .map_err(|_| invalid("Parameter daftar arsip rapor tidak valid."))?;
    let turso = state
        .get_turso_client()
        .map_err(|_| offline_error("Arsip Rapor Beku hanya tersedia saat terhubung ke server."))?;
    let (snapshots, audit_log) = ambil_snapshot_dan_audit_cloud(
        &turso,
        query.id_tahun_ajaran.trim(),
        query.semester.trim(),
        query.id_rombel.trim(),
    )
    .await?;
    Ok(json!({ "snapshots": snapshots, "audit_log": audit_log }))
}

// ── Helper Cloud Push untuk `turso.rs` ─────────────────────────────────────

pub const CLOUD_UPSERT_CATATAN_WALI_SQL: &str = "INSERT INTO catatan_wali_kelas (
    id_catatan, id_tahun_ajaran, semester, id_rombel, id_siswa,
    catatan_wali, tanggapan_ortu, keputusan, tujuan_kelas,
    status_verifikasi, updated_by, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_catatan) DO UPDATE SET
    catatan_wali = excluded.catatan_wali,
    tanggapan_ortu = excluded.tanggapan_ortu,
    keputusan = excluded.keputusan,
    tujuan_kelas = excluded.tujuan_kelas,
    status_verifikasi = excluded.status_verifikasi,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;";

pub fn cloud_catatan_wali_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_catatan")
        .and_then(Value::as_str)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(entity_key);
    let ta = row.get("id_tahun_ajaran").and_then(Value::as_str)?;
    let sem = row.get("semester").and_then(Value::as_str)?;
    let id_rombel = row.get("id_rombel").and_then(Value::as_str)?;
    let id_siswa = row.get("id_siswa").and_then(Value::as_str)?;
    if id.trim().is_empty() || !matches!(sem, "Ganjil" | "Genap") {
        return None;
    }
    Some(vec![
        json!(id),
        json!(ta),
        json!(sem),
        json!(id_rombel),
        json!(id_siswa),
        json!(row.get("catatan_wali").and_then(Value::as_str)),
        json!(row.get("tanggapan_ortu").and_then(Value::as_str)),
        json!(row.get("keputusan").and_then(Value::as_str)),
        json!(row.get("tujuan_kelas").and_then(Value::as_str)),
        json!(row
            .get("status_verifikasi")
            .and_then(Value::as_str)
            .unwrap_or("draft")),
        json!(row.get("updated_by").and_then(Value::as_str)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validasi_rapor_beku_vektor_kembar() {
        assert_eq!(
            id_catatan_wali("ta-1", "Genap", "rmb-1", "sis-1"),
            "cwk-ta-1-Genap-rmb-1-sis-1"
        );
        assert!(validasi_keputusan_semester("Ganjil", Some("Naik Kelas")).is_err());
        assert_eq!(validasi_keputusan_semester("Ganjil", None).unwrap(), None);
        assert_eq!(
            validasi_keputusan_semester("Genap", Some("Naik Kelas")).unwrap(),
            Some("Naik Kelas".to_owned())
        );
        assert!(validasi_keputusan_semester("Genap", Some("Bebas")).is_err());
        assert!(validasi_alasan_unfreeze("kurang").is_err());
        assert!(validasi_alasan_unfreeze("Perbaikan nilai mapel matematika").is_ok());

        assert_eq!(
            tentukan_status_siklus_rombel(Some("Dipublikasikan"), true, true),
            "Dipublikasikan"
        );
        assert_eq!(
            tentukan_status_siklus_rombel(Some("Dibekukan"), false, false),
            "Dibekukan"
        );
        assert_eq!(
            tentukan_status_siklus_rombel(Some("Dibatalkan"), true, true),
            "Terverifikasi Wali"
        );
        assert_eq!(
            tentukan_status_siklus_rombel(None, true, false),
            "Siap Verifikasi"
        );
        assert_eq!(tentukan_status_siklus_rombel(None, false, false), "Draft");
    }
}
