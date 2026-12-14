// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/non_intrakurikuler.rs`.

//! Layanan Ekstrakurikuler, Prestasi, PKL SMK & Fisik/Kesehatan SD (Fase 2B, FR-17..FR-20).
//!
//! Cerminan aturan murni ada di `src/lib/validations/non-intrakurikuler.ts`
//! dan layanan Web di `src/lib/services/non-intrakurikuler.ts`.

use std::collections::HashMap;

use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use super::class_attendance::PESAN_GURU_BELUM_TERTAUT;
use super::grades::{semester_terkunci, semua_guru, KUNCI_NILAI_TERKUNCI, PESAN_NILAI_TERKUNCI};
use super::inventory::is_valid_date;
use super::{
    config::MobileState,
    models::{CommandError, OperatorUser},
    storage, sync,
};

pub const PREDIKAT_NON_INTRA: [&str; 4] = ["Sangat Baik", "Baik", "Cukup", "Kurang"];
pub const KATEGORI_PRESTASI: [&str; 2] = ["Akademik", "Non-Akademik"];
pub const TINGKAT_PRESTASI: [&str; 6] = [
    "Sekolah",
    "Kecamatan",
    "Kabupaten/Kota",
    "Provinsi",
    "Nasional",
    "Internasional",
];

pub const MIN_TINGGI_CM: f64 = 30.0;
pub const MAX_TINGGI_CM: f64 = 250.0;
pub const MIN_BERAT_KG: f64 = 5.0;
pub const MAX_BERAT_KG: f64 = 250.0;

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/// Hitung durasi PKL dalam bulan (1 angka desimal half-up, minimal 0.1).
/// Cermin persis `hitungDurasiPklBulan` di `non-intrakurikuler.ts`.
pub fn hitung_durasi_pkl_bulan(tanggal_mulai: &str, tanggal_selesai: &str) -> Result<f64, String> {
    let mulai = tanggal_mulai.trim();
    let selesai = tanggal_selesai.trim();
    if !is_valid_date(mulai) || !is_valid_date(selesai) {
        return Err("Format tanggal PKL harus YYYY-MM-DD yang valid.".to_owned());
    }
    if selesai < mulai {
        return Err("Tanggal selesai PKL tidak boleh lebih awal dari tanggal mulai.".to_owned());
    }
    let p1: Vec<i64> = mulai.split('-').filter_map(|s| s.parse().ok()).collect();
    let p2: Vec<i64> = selesai.split('-').filter_map(|s| s.parse().ok()).collect();
    if p1.len() != 3 || p2.len() != 3 {
        return Err("Format tanggal PKL tidak valid.".to_owned());
    }
    let d1 = days_from_civil(p1[0], p1[1], p1[2]);
    let d2 = days_from_civil(p2[0], p2[1], p2[2]);
    let hari = (d2 - d1) + 1;
    let bulan = ((hari as f64 / 30.0) * 10.0 + 0.5 + 1e-9).floor() / 10.0;
    Ok(if bulan < 0.1 { 0.1 } else { bulan })
}

pub fn id_ekskul_anggota(
    id_tahun_ajaran: &str,
    semester: &str,
    id_ekskul: &str,
    id_siswa: &str,
) -> String {
    format!(
        "eka-{}-{}-{}-{}",
        id_tahun_ajaran.trim(),
        semester.trim(),
        id_ekskul.trim(),
        id_siswa.trim()
    )
}

pub fn id_fisik_sd(id_tahun_ajaran: &str, semester: &str, id_siswa: &str) -> String {
    format!(
        "fsd-{}-{}-{}",
        id_tahun_ajaran.trim(),
        semester.trim(),
        id_siswa.trim()
    )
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

fn new_id(prefix: &str) -> String {
    let mut bytes = [0u8; 12];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    let mut out = String::from(prefix);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn cek_kunci_semester_lokal(
    connection: &rusqlite::Connection,
    operator: &OperatorUser,
    id_tahun_ajaran: &str,
    semester: &str,
) -> Result<(), CommandError> {
    if semua_guru(operator) {
        return Ok(());
    }
    let raw: Option<String> = connection
        .query_row(
            "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
            params![KUNCI_NILAI_TERKUNCI],
            |row| row.get(0),
        )
        .optional()
        .map_err(db_error)?;
    if semester_terkunci(raw.as_deref(), id_tahun_ajaran, semester) {
        return Err(forbidden(PESAN_NILAI_TERKUNCI));
    }
    Ok(())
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

// ── Ekstrakurikuler Master ──────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EkskulMasterFilter {
    #[serde(default)]
    pub id_unit: Option<String>,
    #[serde(default)]
    pub hanya_aktif: Option<bool>,
}

pub fn list_ekskul_master(state: &MobileState, raw_filter: Value) -> Result<Value, CommandError> {
    let filter: EkskulMasterFilter =
        serde_json::from_value(raw_filter).unwrap_or(EkskulMasterFilter {
            id_unit: None,
            hanya_aktif: None,
        });
    let unit = filter
        .id_unit
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let hanya_aktif: Option<i64> = filter
        .hanya_aktif
        .and_then(|v| if v { Some(1) } else { None });

    let connection = storage::database(&state.data_dir)?;
    let mut stmt = connection
        .prepare(
            "SELECT e.id_ekskul, e.id_unit, e.nama_ekskul, e.id_pembina, m.nama AS nama_pembina,
                    e.is_aktif, e.created_at, e.updated_at
             FROM ekskul_master e
             LEFT JOIN master_data m ON m.id_unik = e.id_pembina
             WHERE (?1 IS NULL OR e.id_unit IS NULL OR e.id_unit = ?1)
               AND (?2 IS NULL OR e.is_aktif = ?2)
             ORDER BY e.nama_ekskul ASC
             LIMIT 200;",
        )
        .map_err(db_error)?;
    let rows = stmt
        .query_map(params![unit, hanya_aktif], |r| {
            Ok(json!({
                "id_ekskul": r.get::<_, String>(0)?,
                "id_unit": r.get::<_, Option<String>>(1)?,
                "nama_ekskul": r.get::<_, String>(2)?,
                "id_pembina": r.get::<_, Option<String>>(3)?,
                "nama_pembina": r.get::<_, Option<String>>(4)?,
                "is_aktif": r.get::<_, i64>(5)?,
                "created_at": r.get::<_, String>(6)?,
                "updated_at": r.get::<_, String>(7)?,
            }))
        })
        .map_err(db_error)?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item.map_err(db_error)?);
    }
    Ok(json!({ "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimpanEkskulMasterDraft {
    #[serde(default)]
    pub id_ekskul: Option<String>,
    #[serde(default)]
    pub id_unit: Option<String>,
    pub nama_ekskul: String,
    #[serde(default)]
    pub id_pembina: Option<String>,
    #[serde(default = "default_true")]
    pub is_aktif: bool,
}

fn default_true() -> bool {
    true
}

pub fn save_ekskul_master(
    state: &MobileState,
    _operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanEkskulMasterDraft =
        serde_json::from_value(raw_draft).map_err(|_| invalid("Data ekskul tidak valid."))?;
    let nama = draft.nama_ekskul.trim().to_owned();
    if nama.is_empty() || nama.chars().count() > 100 {
        return Err(invalid(
            "Nama ekstrakurikuler wajib diisi (maksimal 100 karakter).",
        ));
    }
    let id_unit = draft
        .id_unit
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let id_pembina = draft
        .id_pembina
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let id_ekskul = draft
        .id_ekskul
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| new_id("eks-"));
    let is_aktif_int: i64 = if draft.is_aktif { 1 } else { 0 };

    let mut connection = storage::database(&state.data_dir)?;
    let duplikat: i64 = connection
        .query_row(
            "SELECT EXISTS(
                SELECT 1 FROM ekskul_master
                WHERE LOWER(TRIM(nama_ekskul)) = LOWER(?1)
                  AND COALESCE(id_unit, '') = COALESCE(?2, '')
                  AND id_ekskul != ?3
                  AND is_aktif = 1
            );",
            params![nama, id_unit, id_ekskul],
            |r| r.get(0),
        )
        .map_err(db_error)?;
    if duplikat == 1 && is_aktif_int == 1 {
        return Err(invalid("Nama ekstrakurikuler sudah ada pada unit ini."));
    }

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;
    tx.execute(
        "INSERT INTO ekskul_master (id_ekskul, id_unit, nama_ekskul, id_pembina, is_aktif, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT(id_ekskul) DO UPDATE SET
            id_unit = excluded.id_unit,
            nama_ekskul = excluded.nama_ekskul,
            id_pembina = excluded.id_pembina,
            is_aktif = excluded.is_aktif,
            updated_at = excluded.updated_at;",
        params![id_ekskul, id_unit, nama, id_pembina, is_aktif_int, now],
    )
    .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "extracurricular-master",
        "save",
        &id_ekskul,
        &json!({
            "id_ekskul": id_ekskul,
            "id_unit": id_unit,
            "nama_ekskul": nama,
            "id_pembina": id_pembina,
            "is_aktif": is_aktif_int,
            "created_at": now,
            "updated_at": now,
        }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "id_ekskul": id_ekskul }))
}

pub fn delete_ekskul_master(
    state: &MobileState,
    _operator: &OperatorUser,
    id_ekskul: &str,
) -> Result<Value, CommandError> {
    let id = id_ekskul.trim();
    if id.is_empty() {
        return Err(invalid("ID ekskul wajib diisi."));
    }
    let mut connection = storage::database(&state.data_dir)?;
    let dipakai: i64 = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM ekskul_anggota_nilai WHERE id_ekskul = ?1);",
            params![id],
            |r| r.get(0),
        )
        .map_err(db_error)?;
    if dipakai == 1 {
        return Err(invalid(
            "Ekstrakurikuler sudah memiliki nilai siswa. Nonaktifkan saja alih-alih menghapus.",
        ));
    }
    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    tx.execute(
        "DELETE FROM ekskul_master WHERE id_ekskul = ?1;",
        params![id],
    )
    .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "extracurricular-master",
        "delete",
        id,
        &json!({ "id_ekskul": id }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

// ── Ekstrakurikuler Anggota & Nilai ─────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EkskulScoresFilter {
    pub id_tahun_ajaran: String,
    pub semester: String,
    #[serde(default)]
    pub id_ekskul: Option<String>,
    #[serde(default)]
    pub id_rombel: Option<String>,
}

pub fn list_ekskul_scores(state: &MobileState, raw_filter: Value) -> Result<Value, CommandError> {
    let filter: EkskulScoresFilter = serde_json::from_value(raw_filter)
        .map_err(|_| invalid("Filter nilai ekstrakurikuler tidak valid."))?;
    let ta = filter.id_tahun_ajaran.trim();
    let sem = filter.semester.trim();
    if ta.is_empty() || !matches!(sem, "Ganjil" | "Genap") {
        return Err(invalid("Tahun ajaran dan semester wajib diisi."));
    }
    let id_ekskul = filter
        .id_ekskul
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let id_rombel = filter
        .id_rombel
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);

    let connection = storage::database(&state.data_dir)?;
    let mut stmt = connection
        .prepare(
            "SELECT a.id_anggota, a.id_tahun_ajaran, a.semester, a.id_ekskul,
                    COALESCE(e.nama_ekskul, '-') AS nama_ekskul,
                    a.id_rombel, a.id_siswa, s.nis, COALESCE(s.nama_lengkap, a.id_siswa) AS nama_lengkap,
                    a.predikat, a.keterangan, a.updated_at
             FROM ekskul_anggota_nilai a
             LEFT JOIN ekskul_master e ON e.id_ekskul = a.id_ekskul
             LEFT JOIN siswa_data s ON s.id_siswa = a.id_siswa
             WHERE a.id_tahun_ajaran = ?1
               AND a.semester = ?2
               AND (?3 IS NULL OR a.id_ekskul = ?3)
               AND (?4 IS NULL OR a.id_rombel = ?4)
             ORDER BY nama_ekskul ASC, nama_lengkap ASC
             LIMIT 500;",
        )
        .map_err(db_error)?;
    let rows = stmt
        .query_map(params![ta, sem, id_ekskul, id_rombel], |r| {
            Ok(json!({
                "id_anggota": r.get::<_, String>(0)?,
                "id_tahun_ajaran": r.get::<_, String>(1)?,
                "semester": r.get::<_, String>(2)?,
                "id_ekskul": r.get::<_, String>(3)?,
                "nama_ekskul": r.get::<_, String>(4)?,
                "id_rombel": r.get::<_, String>(5)?,
                "id_siswa": r.get::<_, String>(6)?,
                "nis": r.get::<_, Option<String>>(7)?,
                "nama_lengkap": r.get::<_, String>(8)?,
                "predikat": r.get::<_, Option<String>>(9)?,
                "keterangan": r.get::<_, Option<String>>(10)?,
                "updated_at": r.get::<_, String>(11)?,
            }))
        })
        .map_err(db_error)?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item.map_err(db_error)?);
    }
    Ok(json!({ "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EkskulScoreItemDraft {
    pub id_siswa: String,
    #[serde(default)]
    pub predikat: Option<String>,
    #[serde(default)]
    pub keterangan: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimpanEkskulScoresBatchDraft {
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_ekskul: String,
    pub id_rombel: String,
    pub items: Vec<EkskulScoreItemDraft>,
}

pub fn save_ekskul_scores(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanEkskulScoresBatchDraft = serde_json::from_value(raw_draft)
        .map_err(|_| invalid("Data nilai ekstrakurikuler tidak valid."))?;
    let ta = draft.id_tahun_ajaran.trim().to_owned();
    let sem = draft.semester.trim().to_owned();
    let id_ekskul = draft.id_ekskul.trim().to_owned();
    let id_rombel = draft.id_rombel.trim().to_owned();
    if ta.is_empty()
        || !matches!(sem.as_str(), "Ganjil" | "Genap")
        || id_ekskul.is_empty()
        || id_rombel.is_empty()
        || draft.items.is_empty()
        || draft.items.len() > 200
    {
        return Err(invalid(
            "Periode, ekskul, rombel, dan minimal 1 siswa wajib diisi.",
        ));
    }

    let mut connection = storage::database(&state.data_dir)?;
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;

    let pembina_opt: Option<Option<String>> = connection
        .query_row(
            "SELECT id_pembina FROM ekskul_master WHERE id_ekskul = ?1 LIMIT 1;",
            params![id_ekskul],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_error)?;
    let Some(pembina) = pembina_opt else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Master ekstrakurikuler tidak ditemukan.",
        ));
    };
    if !semua_guru(operator) {
        if let Some(p) = pembina.as_deref().filter(|v| !v.is_empty()) {
            let id_guru = operator
                .id_karyawan
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .ok_or_else(|| forbidden(PESAN_GURU_BELUM_TERTAUT))?;
            if p != id_guru {
                return Err(forbidden("Ekstrakurikuler ini dibina oleh pembina lain."));
            }
        }
    }

    let mut siap = Vec::with_capacity(draft.items.len());
    for item in &draft.items {
        let id_siswa = item.id_siswa.trim().to_owned();
        if id_siswa.is_empty() {
            return Err(invalid("ID siswa wajib diisi."));
        }
        let predikat = item
            .predikat
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        if let Some(p) = predikat.as_deref() {
            if !PREDIKAT_NON_INTRA.contains(&p) {
                return Err(invalid(format!("Predikat ekskul tidak valid: {p}.")));
            }
        }
        let keterangan = item
            .keterangan
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        if let Some(k) = keterangan.as_deref() {
            if k.chars().count() > 400 {
                return Err(invalid("Keterangan ekskul maksimal 400 karakter."));
            }
        }
        siap.push((
            id_ekskul_anggota(&ta, &sem, &id_ekskul, &id_siswa),
            id_siswa,
            predikat,
            keterangan,
        ));
    }

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;
    let mut tersimpan = 0usize;
    for (id_anggota, id_siswa, predikat, keterangan) in siap {
        tx.execute(
            "INSERT INTO ekskul_anggota_nilai (
                id_anggota, id_tahun_ajaran, semester, id_ekskul, id_rombel, id_siswa,
                predikat, keterangan, updated_by, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
            ON CONFLICT(id_anggota) DO UPDATE SET
                id_rombel = excluded.id_rombel,
                predikat = excluded.predikat,
                keterangan = excluded.keterangan,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at;",
            params![
                id_anggota,
                ta,
                sem,
                id_ekskul,
                id_rombel,
                id_siswa,
                predikat,
                keterangan,
                operator.username,
                now
            ],
        )
        .map_err(db_error)?;
        sync::enqueue(
            &tx,
            &client_id,
            "extracurricular-score",
            "save",
            &id_anggota,
            &json!({
                "id_anggota": id_anggota,
                "id_tahun_ajaran": ta,
                "semester": sem,
                "id_ekskul": id_ekskul,
                "id_rombel": id_rombel,
                "id_siswa": id_siswa,
                "predikat": predikat,
                "keterangan": keterangan,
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

pub fn delete_ekskul_score(
    state: &MobileState,
    operator: &OperatorUser,
    id_anggota: &str,
) -> Result<Value, CommandError> {
    let id = id_anggota.trim();
    if id.is_empty() {
        return Err(invalid("ID keanggotaan ekskul wajib diisi."));
    }
    let mut connection = storage::database(&state.data_dir)?;
    let row: Option<(String, String)> = connection
        .query_row(
            "SELECT id_tahun_ajaran, semester FROM ekskul_anggota_nilai WHERE id_anggota = ?1 LIMIT 1;",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    let Some((ta, sem)) = row else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Data anggota ekskul tidak ditemukan.",
        ));
    };
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    tx.execute(
        "DELETE FROM ekskul_anggota_nilai WHERE id_anggota = ?1;",
        params![id],
    )
    .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "extracurricular-score",
        "delete",
        id,
        &json!({ "id_anggota": id }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

// ── Prestasi Siswa ──────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RombelPeriodeFilter {
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_rombel: String,
}

pub fn list_prestasi(state: &MobileState, raw_filter: Value) -> Result<Value, CommandError> {
    let filter: RombelPeriodeFilter =
        serde_json::from_value(raw_filter).map_err(|_| invalid("Filter prestasi tidak valid."))?;
    let ta = filter.id_tahun_ajaran.trim();
    let sem = filter.semester.trim();
    let rombel = filter.id_rombel.trim();
    if ta.is_empty() || !matches!(sem, "Ganjil" | "Genap") || rombel.is_empty() {
        return Err(invalid("Tahun ajaran, semester, dan rombel wajib diisi."));
    }
    let connection = storage::database(&state.data_dir)?;
    let mut stmt = connection
        .prepare(
            "SELECT p.id_prestasi, p.id_tahun_ajaran, p.semester, p.id_rombel, p.id_siswa,
                    s.nis, COALESCE(s.nama_lengkap, p.id_siswa) AS nama_lengkap,
                    p.kategori, p.tingkat, p.nama_prestasi, p.penyelenggara, p.tanggal,
                    p.keterangan, p.updated_at
             FROM prestasi_siswa p
             LEFT JOIN siswa_data s ON s.id_siswa = p.id_siswa
             WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3
             ORDER BY nama_lengkap ASC, p.created_at DESC
             LIMIT 300;",
        )
        .map_err(db_error)?;
    let rows = stmt
        .query_map(params![ta, sem, rombel], |r| {
            Ok(json!({
                "id_prestasi": r.get::<_, String>(0)?,
                "id_tahun_ajaran": r.get::<_, String>(1)?,
                "semester": r.get::<_, String>(2)?,
                "id_rombel": r.get::<_, String>(3)?,
                "id_siswa": r.get::<_, String>(4)?,
                "nis": r.get::<_, Option<String>>(5)?,
                "nama_lengkap": r.get::<_, String>(6)?,
                "kategori": r.get::<_, String>(7)?,
                "tingkat": r.get::<_, String>(8)?,
                "nama_prestasi": r.get::<_, String>(9)?,
                "penyelenggara": r.get::<_, Option<String>>(10)?,
                "tanggal": r.get::<_, Option<String>>(11)?,
                "keterangan": r.get::<_, Option<String>>(12)?,
                "updated_at": r.get::<_, String>(13)?,
            }))
        })
        .map_err(db_error)?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item.map_err(db_error)?);
    }
    Ok(json!({ "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimpanPrestasiDraft {
    #[serde(default)]
    pub id_prestasi: Option<String>,
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_rombel: String,
    pub id_siswa: String,
    pub kategori: String,
    pub tingkat: String,
    pub nama_prestasi: String,
    #[serde(default)]
    pub penyelenggara: Option<String>,
    #[serde(default)]
    pub tanggal: Option<String>,
    #[serde(default)]
    pub keterangan: Option<String>,
}

pub fn save_prestasi(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanPrestasiDraft =
        serde_json::from_value(raw_draft).map_err(|_| invalid("Data prestasi tidak valid."))?;
    let ta = draft.id_tahun_ajaran.trim().to_owned();
    let sem = draft.semester.trim().to_owned();
    let id_rombel = draft.id_rombel.trim().to_owned();
    let id_siswa = draft.id_siswa.trim().to_owned();
    let kategori = draft.kategori.trim().to_owned();
    let tingkat = draft.tingkat.trim().to_owned();
    let nama_prestasi = draft.nama_prestasi.trim().to_owned();
    if ta.is_empty()
        || !matches!(sem.as_str(), "Ganjil" | "Genap")
        || id_rombel.is_empty()
        || id_siswa.is_empty()
    {
        return Err(invalid("Periode, rombel, dan siswa wajib diisi."));
    }
    if !KATEGORI_PRESTASI.contains(&kategori.as_str()) {
        return Err(invalid("Kategori prestasi tidak valid."));
    }
    if !TINGKAT_PRESTASI.contains(&tingkat.as_str()) {
        return Err(invalid("Tingkat prestasi tidak valid."));
    }
    if nama_prestasi.is_empty() || nama_prestasi.chars().count() > 200 {
        return Err(invalid(
            "Nama prestasi wajib diisi (maksimal 200 karakter).",
        ));
    }
    let tanggal = draft
        .tanggal
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    if let Some(tgl) = tanggal.as_deref() {
        if !is_valid_date(tgl) {
            return Err(invalid("Format tanggal prestasi harus YYYY-MM-DD."));
        }
    }
    let penyelenggara = draft
        .penyelenggara
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let keterangan = draft
        .keterangan
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);

    let mut connection = storage::database(&state.data_dir)?;
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;

    let id_prestasi = draft
        .id_prestasi
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| new_id("prs-"));

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;
    tx.execute(
        "INSERT INTO prestasi_siswa (
            id_prestasi, id_tahun_ajaran, semester, id_rombel, id_siswa,
            kategori, tingkat, nama_prestasi, penyelenggara, tanggal, keterangan,
            updated_by, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)
        ON CONFLICT(id_prestasi) DO UPDATE SET
            id_siswa = excluded.id_siswa,
            kategori = excluded.kategori,
            tingkat = excluded.tingkat,
            nama_prestasi = excluded.nama_prestasi,
            penyelenggara = excluded.penyelenggara,
            tanggal = excluded.tanggal,
            keterangan = excluded.keterangan,
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at;",
        params![
            id_prestasi,
            ta,
            sem,
            id_rombel,
            id_siswa,
            kategori,
            tingkat,
            nama_prestasi,
            penyelenggara,
            tanggal,
            keterangan,
            operator.username,
            now
        ],
    )
    .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "achievement",
        "save",
        &id_prestasi,
        &json!({
            "id_prestasi": id_prestasi,
            "id_tahun_ajaran": ta,
            "semester": sem,
            "id_rombel": id_rombel,
            "id_siswa": id_siswa,
            "kategori": kategori,
            "tingkat": tingkat,
            "nama_prestasi": nama_prestasi,
            "penyelenggara": penyelenggara,
            "tanggal": tanggal,
            "keterangan": keterangan,
            "updated_by": operator.username,
            "created_at": now,
            "updated_at": now,
        }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "id_prestasi": id_prestasi }))
}

pub fn delete_prestasi(
    state: &MobileState,
    operator: &OperatorUser,
    id_prestasi: &str,
) -> Result<Value, CommandError> {
    let id = id_prestasi.trim();
    if id.is_empty() {
        return Err(invalid("ID prestasi wajib diisi."));
    }
    let mut connection = storage::database(&state.data_dir)?;
    let row: Option<(String, String)> = connection
        .query_row(
            "SELECT id_tahun_ajaran, semester FROM prestasi_siswa WHERE id_prestasi = ?1 LIMIT 1;",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    let Some((ta, sem)) = row else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Data prestasi tidak ditemukan.",
        ));
    };
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    tx.execute(
        "DELETE FROM prestasi_siswa WHERE id_prestasi = ?1;",
        params![id],
    )
    .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "achievement",
        "delete",
        id,
        &json!({ "id_prestasi": id }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

// ── PKL SMK ─────────────────────────────────────────────────────────────────

pub fn list_pkl_smk(state: &MobileState, raw_filter: Value) -> Result<Value, CommandError> {
    let filter: RombelPeriodeFilter =
        serde_json::from_value(raw_filter).map_err(|_| invalid("Filter PKL tidak valid."))?;
    let ta = filter.id_tahun_ajaran.trim();
    let sem = filter.semester.trim();
    let rombel = filter.id_rombel.trim();
    if ta.is_empty() || !matches!(sem, "Ganjil" | "Genap") || rombel.is_empty() {
        return Err(invalid("Tahun ajaran, semester, dan rombel wajib diisi."));
    }
    let connection = storage::database(&state.data_dir)?;
    let mut stmt = connection
        .prepare(
            "SELECT p.id_pkl, p.id_tahun_ajaran, p.semester, p.id_rombel, p.id_siswa,
                    s.nis, COALESCE(s.nama_lengkap, p.id_siswa) AS nama_lengkap,
                    p.id_pembimbing, p.mitra_dudi, p.lokasi, p.tanggal_mulai, p.tanggal_selesai,
                    p.durasi_bulan, p.nilai_angka, p.predikat, p.keterangan, p.updated_at
             FROM pkl_nilai_smk p
             LEFT JOIN siswa_data s ON s.id_siswa = p.id_siswa
             WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3
             ORDER BY nama_lengkap ASC, p.tanggal_mulai DESC
             LIMIT 300;",
        )
        .map_err(db_error)?;
    let rows = stmt
        .query_map(params![ta, sem, rombel], |r| {
            Ok(json!({
                "id_pkl": r.get::<_, String>(0)?,
                "id_tahun_ajaran": r.get::<_, String>(1)?,
                "semester": r.get::<_, String>(2)?,
                "id_rombel": r.get::<_, String>(3)?,
                "id_siswa": r.get::<_, String>(4)?,
                "nis": r.get::<_, Option<String>>(5)?,
                "nama_lengkap": r.get::<_, String>(6)?,
                "id_pembimbing": r.get::<_, Option<String>>(7)?,
                "mitra_dudi": r.get::<_, String>(8)?,
                "lokasi": r.get::<_, Option<String>>(9)?,
                "tanggal_mulai": r.get::<_, String>(10)?,
                "tanggal_selesai": r.get::<_, String>(11)?,
                "durasi_bulan": r.get::<_, f64>(12)?,
                "nilai_angka": r.get::<_, Option<f64>>(13)?,
                "predikat": r.get::<_, Option<String>>(14)?,
                "keterangan": r.get::<_, Option<String>>(15)?,
                "updated_at": r.get::<_, String>(16)?,
            }))
        })
        .map_err(db_error)?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item.map_err(db_error)?);
    }
    Ok(json!({ "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimpanPklDraft {
    #[serde(default)]
    pub id_pkl: Option<String>,
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_rombel: String,
    pub id_siswa: String,
    #[serde(default)]
    pub id_pembimbing: Option<String>,
    pub mitra_dudi: String,
    #[serde(default)]
    pub lokasi: Option<String>,
    pub tanggal_mulai: String,
    pub tanggal_selesai: String,
    #[serde(default)]
    pub nilai_angka: Option<f64>,
    #[serde(default)]
    pub predikat: Option<String>,
    #[serde(default)]
    pub keterangan: Option<String>,
}

pub fn save_pkl_smk(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanPklDraft =
        serde_json::from_value(raw_draft).map_err(|_| invalid("Data PKL tidak valid."))?;
    let ta = draft.id_tahun_ajaran.trim().to_owned();
    let sem = draft.semester.trim().to_owned();
    let id_rombel = draft.id_rombel.trim().to_owned();
    let id_siswa = draft.id_siswa.trim().to_owned();
    let mitra_dudi = draft.mitra_dudi.trim().to_owned();
    if ta.is_empty()
        || !matches!(sem.as_str(), "Ganjil" | "Genap")
        || id_rombel.is_empty()
        || id_siswa.is_empty()
    {
        return Err(invalid("Periode, rombel, dan siswa wajib diisi."));
    }
    if mitra_dudi.is_empty() || mitra_dudi.chars().count() > 160 {
        return Err(invalid(
            "Nama mitra DUDI wajib diisi (maksimal 160 karakter).",
        ));
    }
    let durasi_bulan =
        hitung_durasi_pkl_bulan(&draft.tanggal_mulai, &draft.tanggal_selesai).map_err(invalid)?;
    if let Some(nilai) = draft.nilai_angka {
        if !(0.0..=100.0).contains(&nilai) {
            return Err(invalid("Nilai angka PKL harus antara 0 sampai 100."));
        }
    }
    let predikat = draft
        .predikat
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    if let Some(p) = predikat.as_deref() {
        if !PREDIKAT_NON_INTRA.contains(&p) {
            return Err(invalid("Predikat PKL tidak valid."));
        }
    }

    let mut connection = storage::database(&state.data_dir)?;
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;

    let jenjang: Option<String> = connection
        .query_row(
            "SELECT u.jenjang FROM akademik_rombel r
             LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
             WHERE r.id_rombel = ?1 LIMIT 1;",
            params![id_rombel],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_error)?
        .flatten();
    if jenjang.as_deref() != Some("SMK") {
        return Err(invalid(
            "Modul PKL hanya berlaku untuk unit pendidikan jenjang SMK.",
        ));
    }

    let mut id_pembimbing = draft
        .id_pembimbing
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    if !semua_guru(operator) && id_pembimbing.is_none() {
        id_pembimbing = operator
            .id_karyawan
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
    }
    let lokasi = draft
        .lokasi
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let keterangan = draft
        .keterangan
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let id_pkl = draft
        .id_pkl
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| new_id("pkl-"));

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;
    tx.execute(
        "INSERT INTO pkl_nilai_smk (
            id_pkl, id_tahun_ajaran, semester, id_rombel, id_siswa, id_pembimbing,
            mitra_dudi, lokasi, tanggal_mulai, tanggal_selesai, durasi_bulan,
            nilai_angka, predikat, keterangan, updated_by, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)
        ON CONFLICT(id_pkl) DO UPDATE SET
            id_siswa = excluded.id_siswa,
            id_pembimbing = excluded.id_pembimbing,
            mitra_dudi = excluded.mitra_dudi,
            lokasi = excluded.lokasi,
            tanggal_mulai = excluded.tanggal_mulai,
            tanggal_selesai = excluded.tanggal_selesai,
            durasi_bulan = excluded.durasi_bulan,
            nilai_angka = excluded.nilai_angka,
            predikat = excluded.predikat,
            keterangan = excluded.keterangan,
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at;",
        params![
            id_pkl,
            ta,
            sem,
            id_rombel,
            id_siswa,
            id_pembimbing,
            mitra_dudi,
            lokasi,
            draft.tanggal_mulai.trim(),
            draft.tanggal_selesai.trim(),
            durasi_bulan,
            draft.nilai_angka,
            predikat,
            keterangan,
            operator.username,
            now
        ],
    )
    .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "pkl-score",
        "save",
        &id_pkl,
        &json!({
            "id_pkl": id_pkl,
            "id_tahun_ajaran": ta,
            "semester": sem,
            "id_rombel": id_rombel,
            "id_siswa": id_siswa,
            "id_pembimbing": id_pembimbing,
            "mitra_dudi": mitra_dudi,
            "lokasi": lokasi,
            "tanggal_mulai": draft.tanggal_mulai.trim(),
            "tanggal_selesai": draft.tanggal_selesai.trim(),
            "durasi_bulan": durasi_bulan,
            "nilai_angka": draft.nilai_angka,
            "predikat": predikat,
            "keterangan": keterangan,
            "updated_by": operator.username,
            "created_at": now,
            "updated_at": now,
        }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "id_pkl": id_pkl, "durasi_bulan": durasi_bulan }))
}

pub fn delete_pkl_smk(
    state: &MobileState,
    operator: &OperatorUser,
    id_pkl: &str,
) -> Result<Value, CommandError> {
    let id = id_pkl.trim();
    if id.is_empty() {
        return Err(invalid("ID PKL wajib diisi."));
    }
    let mut connection = storage::database(&state.data_dir)?;
    let row: Option<(String, String)> = connection
        .query_row(
            "SELECT id_tahun_ajaran, semester FROM pkl_nilai_smk WHERE id_pkl = ?1 LIMIT 1;",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    let Some((ta, sem)) = row else {
        return Err(CommandError::new("NOT_FOUND", "Data PKL tidak ditemukan."));
    };
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    tx.execute("DELETE FROM pkl_nilai_smk WHERE id_pkl = ?1;", params![id])
        .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "pkl-score",
        "delete",
        id,
        &json!({ "id_pkl": id }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

// ── Fisik & Kesehatan SD ────────────────────────────────────────────────────

pub fn list_fisik_sd(state: &MobileState, raw_filter: Value) -> Result<Value, CommandError> {
    let filter: RombelPeriodeFilter =
        serde_json::from_value(raw_filter).map_err(|_| invalid("Filter fisik SD tidak valid."))?;
    let ta = filter.id_tahun_ajaran.trim();
    let sem = filter.semester.trim();
    let rombel = filter.id_rombel.trim();
    if ta.is_empty() || !matches!(sem, "Ganjil" | "Genap") || rombel.is_empty() {
        return Err(invalid("Tahun ajaran, semester, dan rombel wajib diisi."));
    }
    let connection = storage::database(&state.data_dir)?;
    let mut fstmt = connection
        .prepare(
            "SELECT id_fisik, id_siswa, tinggi_cm, berat_kg, pendengaran, penglihatan,
                    gigi, catatan, sumber_uks_at, updated_at
             FROM fisik_kesehatan_sd
             WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
             LIMIT 300;",
        )
        .map_err(db_error)?;
    let frows = fstmt
        .query_map(params![ta, sem, rombel], |r| {
            Ok((
                r.get::<_, String>(1)?,
                json!({
                    "id_fisik": r.get::<_, String>(0)?,
                    "tinggi_cm": r.get::<_, Option<f64>>(2)?,
                    "berat_kg": r.get::<_, Option<f64>>(3)?,
                    "pendengaran": r.get::<_, Option<String>>(4)?,
                    "penglihatan": r.get::<_, Option<String>>(5)?,
                    "gigi": r.get::<_, Option<String>>(6)?,
                    "catatan": r.get::<_, Option<String>>(7)?,
                    "sumber_uks_at": r.get::<_, Option<String>>(8)?,
                    "updated_at": r.get::<_, String>(9)?,
                }),
            ))
        })
        .map_err(db_error)?;
    let mut map = HashMap::new();
    for frow in frows {
        let (id_siswa, val) = frow.map_err(db_error)?;
        map.insert(id_siswa, val);
    }

    let mut sstmt = connection
        .prepare(
            "SELECT id_siswa, nis, nama_lengkap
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
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(db_error)?;
    let mut items = Vec::new();
    for srow in srows {
        let (id_siswa, nis, nama) = srow.map_err(db_error)?;
        let ex = map.get(&id_siswa);
        items.push(json!({
            "id_fisik": ex.and_then(|v| v.get("id_fisik").cloned()).unwrap_or(Value::Null),
            "id_tahun_ajaran": ta,
            "semester": sem,
            "id_rombel": rombel,
            "id_siswa": id_siswa,
            "nis": nis,
            "nama_lengkap": nama,
            "tinggi_cm": ex.and_then(|v| v.get("tinggi_cm").cloned()).unwrap_or(Value::Null),
            "berat_kg": ex.and_then(|v| v.get("berat_kg").cloned()).unwrap_or(Value::Null),
            "pendengaran": ex.and_then(|v| v.get("pendengaran").cloned()).unwrap_or(Value::Null),
            "penglihatan": ex.and_then(|v| v.get("penglihatan").cloned()).unwrap_or(Value::Null),
            "gigi": ex.and_then(|v| v.get("gigi").cloned()).unwrap_or(Value::Null),
            "catatan": ex.and_then(|v| v.get("catatan").cloned()).unwrap_or(Value::Null),
            "sumber_uks_at": ex.and_then(|v| v.get("sumber_uks_at").cloned()).unwrap_or(Value::Null),
            "updated_at": ex.and_then(|v| v.get("updated_at").cloned()).unwrap_or(Value::Null),
        }));
    }
    Ok(json!({ "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FisikItemDraft {
    pub id_siswa: String,
    #[serde(default)]
    pub tinggi_cm: Option<f64>,
    #[serde(default)]
    pub berat_kg: Option<f64>,
    #[serde(default)]
    pub pendengaran: Option<String>,
    #[serde(default)]
    pub penglihatan: Option<String>,
    #[serde(default)]
    pub gigi: Option<String>,
    #[serde(default)]
    pub catatan: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimpanFisikBatchDraft {
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_rombel: String,
    pub items: Vec<FisikItemDraft>,
}

pub fn save_fisik_sd(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanFisikBatchDraft =
        serde_json::from_value(raw_draft).map_err(|_| invalid("Data fisik SD tidak valid."))?;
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
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;
    cek_wali_atau_semua(&connection, operator, &rombel)?;

    for item in &draft.items {
        if let Some(t) = item.tinggi_cm {
            if !(MIN_TINGGI_CM..=MAX_TINGGI_CM).contains(&t) {
                return Err(invalid("Tinggi badan harus antara 30 sampai 250 cm."));
            }
        }
        if let Some(b) = item.berat_kg {
            if !(MIN_BERAT_KG..=MAX_BERAT_KG).contains(&b) {
                return Err(invalid("Berat badan harus antara 5 sampai 250 kg."));
            }
        }
    }

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;
    let mut tersimpan = 0usize;
    for item in &draft.items {
        let id_siswa = item.id_siswa.trim();
        if id_siswa.is_empty() {
            continue;
        }
        let id_fisik = id_fisik_sd(&ta, &sem, id_siswa);
        let pend = item
            .pendengaran
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        let peng = item
            .penglihatan
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        let gigi = item
            .gigi
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        let cat = item
            .catatan
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        tx.execute(
            "INSERT INTO fisik_kesehatan_sd (
                id_fisik, id_tahun_ajaran, semester, id_rombel, id_siswa,
                tinggi_cm, berat_kg, pendengaran, penglihatan, gigi, catatan,
                updated_by, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)
            ON CONFLICT(id_fisik) DO UPDATE SET
                id_rombel = excluded.id_rombel,
                tinggi_cm = excluded.tinggi_cm,
                berat_kg = excluded.berat_kg,
                pendengaran = excluded.pendengaran,
                penglihatan = excluded.penglihatan,
                gigi = excluded.gigi,
                catatan = excluded.catatan,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at;",
            params![
                id_fisik,
                ta,
                sem,
                rombel,
                id_siswa,
                item.tinggi_cm,
                item.berat_kg,
                pend,
                peng,
                gigi,
                cat,
                operator.username,
                now
            ],
        )
        .map_err(db_error)?;
        sync::enqueue(
            &tx,
            &client_id,
            "physical-health",
            "save",
            &id_fisik,
            &json!({
                "id_fisik": id_fisik,
                "id_tahun_ajaran": ta,
                "semester": sem,
                "id_rombel": rombel,
                "id_siswa": id_siswa,
                "tinggi_cm": item.tinggi_cm,
                "berat_kg": item.berat_kg,
                "pendengaran": pend,
                "penglihatan": peng,
                "gigi": gigi,
                "catatan": cat,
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

/// Tarik pengukuran tinggi/berat terbaru dari `uks_kunjungan` di database cloud (online-only).
/// Hanya mengisi kolom yang masih kosong di `fisik_kesehatan_sd` agar tidak menimpa isian manual wali kelas.
pub async fn pull_fisik_dari_uks(
    state: &MobileState,
    operator: &OperatorUser,
    raw_filter: Value,
) -> Result<Value, CommandError> {
    let filter: RombelPeriodeFilter = serde_json::from_value(raw_filter)
        .map_err(|_| invalid("Parameter tarik UKS tidak valid."))?;
    let ta = filter.id_tahun_ajaran.trim().to_owned();
    let sem = filter.semester.trim().to_owned();
    let rombel = filter.id_rombel.trim().to_owned();
    if ta.is_empty() || !matches!(sem.as_str(), "Ganjil" | "Genap") || rombel.is_empty() {
        return Err(invalid("Tahun ajaran, semester, dan rombel wajib diisi."));
    }

    let siswa_ids: Vec<String> = {
        let connection = storage::database(&state.data_dir)?;
        cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;
        cek_wali_atau_semua(&connection, operator, &rombel)?;
        let mut stmt = connection
            .prepare(
                "SELECT id_siswa FROM siswa_data WHERE id_rombel = ?1 AND status = 'Aktif' LIMIT 200;",
            )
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
        return Ok(
            json!({ "sukses": true, "diperbarui": 0, "dilewati": 0, "total_ditemukan_uks": 0 }),
        );
    }

    let turso = state.get_turso_client().map_err(|_| {
        CommandError::new(
            "OFFLINE_REQUIRED",
            "Tarik data dari UKS membutuhkan koneksi ke database pusat.",
        )
    })?;
    let placeholders = vec!["?"; siswa_ids.len()].join(", ");
    let sql = format!(
        "SELECT id_personil, tinggi_cm, berat_kg, tanggal, updated_at
         FROM uks_kunjungan
         WHERE id_personil IN ({placeholders})
           AND (tinggi_cm IS NOT NULL OR berat_kg IS NOT NULL)
         ORDER BY tanggal DESC, updated_at DESC
         LIMIT 1000;"
    );
    let args: Vec<Value> = siswa_ids.iter().map(|id| json!(id)).collect();
    let uks_rows = turso
        .query_one(&sql, args)
        .await
        .map_err(|_| {
            CommandError::new(
                "CLOUD_QUERY_ERROR",
                "Gagal membaca data pengukuran UKS dari server.",
            )
        })?
        .to_objects();

    let mut uks_map: HashMap<String, (Option<f64>, Option<f64>)> = HashMap::new();
    for row in uks_rows {
        let Some(id_personil) = row.get("id_personil").and_then(Value::as_str) else {
            continue;
        };
        let entry = uks_map
            .entry(id_personil.to_owned())
            .or_insert((None, None));
        if entry.0.is_none() {
            entry.0 = row.get("tinggi_cm").and_then(Value::as_f64);
        }
        if entry.1.is_none() {
            entry.1 = row.get("berat_kg").and_then(Value::as_f64);
        }
    }

    let total_ditemukan_uks = uks_map.len();
    let mut connection = storage::database(&state.data_dir)?;
    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;

    let mut diperbarui = 0usize;
    let mut dilewati = 0usize;
    for (id_siswa, (uks_tinggi, uks_berat)) in uks_map {
        let id_fisik = id_fisik_sd(&ta, &sem, &id_siswa);
        let existing: Option<(
            Option<f64>,
            Option<f64>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
        )> = tx
            .query_row(
                "SELECT tinggi_cm, berat_kg, pendengaran, penglihatan, gigi, catatan
                 FROM fisik_kesehatan_sd WHERE id_fisik = ?1 LIMIT 1;",
                params![id_fisik],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                    ))
                },
            )
            .optional()
            .map_err(db_error)?;
        let (cur_t, cur_b, pend, peng, gigi, cat) =
            existing.unwrap_or((None, None, None, None, None, None));
        let next_t = cur_t.or(uks_tinggi);
        let next_b = cur_b.or(uks_berat);
        if next_t == cur_t && next_b == cur_b {
            dilewati += 1;
            continue;
        }

        tx.execute(
            "INSERT INTO fisik_kesehatan_sd (
                id_fisik, id_tahun_ajaran, semester, id_rombel, id_siswa,
                tinggi_cm, berat_kg, pendengaran, penglihatan, gigi, catatan,
                sumber_uks_at, updated_by, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?12, ?12)
            ON CONFLICT(id_fisik) DO UPDATE SET
                tinggi_cm = excluded.tinggi_cm,
                berat_kg = excluded.berat_kg,
                sumber_uks_at = excluded.sumber_uks_at,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at;",
            params![
                id_fisik,
                ta,
                sem,
                rombel,
                id_siswa,
                next_t,
                next_b,
                pend,
                peng,
                gigi,
                cat,
                now,
                operator.username
            ],
        )
        .map_err(db_error)?;
        sync::enqueue(
            &tx,
            &client_id,
            "physical-health",
            "save",
            &id_fisik,
            &json!({
                "id_fisik": id_fisik,
                "id_tahun_ajaran": ta,
                "semester": sem,
                "id_rombel": rombel,
                "id_siswa": id_siswa,
                "tinggi_cm": next_t,
                "berat_kg": next_b,
                "pendengaran": pend,
                "penglihatan": peng,
                "gigi": gigi,
                "catatan": cat,
                "sumber_uks_at": now,
                "updated_by": operator.username,
                "created_at": now,
                "updated_at": now,
            }),
            None,
        )?;
        diperbarui += 1;
    }

    tx.commit().map_err(db_error)?;
    Ok(json!({
        "sukses": true,
        "diperbarui": diperbarui,
        "dilewati": dilewati,
        "total_ditemukan_uks": total_ditemukan_uks
    }))
}

// ── Helper Cloud Push untuk `turso.rs` ─────────────────────────────────────

pub const CLOUD_UPSERT_EKSKUL_MASTER_SQL: &str = "INSERT INTO ekskul_master (
    id_ekskul, id_unit, nama_ekskul, id_pembina, is_aktif, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_ekskul) DO UPDATE SET
    id_unit = excluded.id_unit,
    nama_ekskul = excluded.nama_ekskul,
    id_pembina = excluded.id_pembina,
    is_aktif = excluded.is_aktif,
    updated_at = excluded.updated_at;";

pub fn cloud_ekskul_master_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_ekskul")
        .and_then(Value::as_str)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(entity_key);
    let nama = row.get("nama_ekskul").and_then(Value::as_str)?;
    if id.trim().is_empty() {
        return None;
    }
    Some(vec![
        json!(id),
        json!(row.get("id_unit").and_then(Value::as_str)),
        json!(nama),
        json!(row.get("id_pembina").and_then(Value::as_str)),
        json!(row.get("is_aktif").and_then(Value::as_i64).unwrap_or(1)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

pub const CLOUD_UPSERT_EKSKUL_SCORE_SQL: &str = "INSERT INTO ekskul_anggota_nilai (
    id_anggota, id_tahun_ajaran, semester, id_ekskul, id_rombel, id_siswa,
    predikat, keterangan, updated_by, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_anggota) DO UPDATE SET
    id_rombel = excluded.id_rombel,
    predikat = excluded.predikat,
    keterangan = excluded.keterangan,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;";

pub fn cloud_ekskul_score_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_anggota")
        .and_then(Value::as_str)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(entity_key);
    let ta = row.get("id_tahun_ajaran").and_then(Value::as_str)?;
    let sem = row.get("semester").and_then(Value::as_str)?;
    let id_ekskul = row.get("id_ekskul").and_then(Value::as_str)?;
    let id_rombel = row.get("id_rombel").and_then(Value::as_str)?;
    let id_siswa = row.get("id_siswa").and_then(Value::as_str)?;
    if id.trim().is_empty() || !matches!(sem, "Ganjil" | "Genap") {
        return None;
    }
    Some(vec![
        json!(id),
        json!(ta),
        json!(sem),
        json!(id_ekskul),
        json!(id_rombel),
        json!(id_siswa),
        json!(row.get("predikat").and_then(Value::as_str)),
        json!(row.get("keterangan").and_then(Value::as_str)),
        json!(row.get("updated_by").and_then(Value::as_str)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

pub const CLOUD_UPSERT_PRESTASI_SQL: &str = "INSERT INTO prestasi_siswa (
    id_prestasi, id_tahun_ajaran, semester, id_rombel, id_siswa,
    kategori, tingkat, nama_prestasi, penyelenggara, tanggal, keterangan,
    updated_by, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_prestasi) DO UPDATE SET
    id_siswa = excluded.id_siswa,
    kategori = excluded.kategori,
    tingkat = excluded.tingkat,
    nama_prestasi = excluded.nama_prestasi,
    penyelenggara = excluded.penyelenggara,
    tanggal = excluded.tanggal,
    keterangan = excluded.keterangan,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;";

pub fn cloud_prestasi_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_prestasi")
        .and_then(Value::as_str)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(entity_key);
    let ta = row.get("id_tahun_ajaran").and_then(Value::as_str)?;
    let sem = row.get("semester").and_then(Value::as_str)?;
    let id_rombel = row.get("id_rombel").and_then(Value::as_str)?;
    let id_siswa = row.get("id_siswa").and_then(Value::as_str)?;
    let kategori = row.get("kategori").and_then(Value::as_str)?;
    let tingkat = row.get("tingkat").and_then(Value::as_str)?;
    let nama = row.get("nama_prestasi").and_then(Value::as_str)?;
    if id.trim().is_empty() || !matches!(sem, "Ganjil" | "Genap") {
        return None;
    }
    Some(vec![
        json!(id),
        json!(ta),
        json!(sem),
        json!(id_rombel),
        json!(id_siswa),
        json!(kategori),
        json!(tingkat),
        json!(nama),
        json!(row.get("penyelenggara").and_then(Value::as_str)),
        json!(row.get("tanggal").and_then(Value::as_str)),
        json!(row.get("keterangan").and_then(Value::as_str)),
        json!(row.get("updated_by").and_then(Value::as_str)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

pub const CLOUD_UPSERT_PKL_SQL: &str = "INSERT INTO pkl_nilai_smk (
    id_pkl, id_tahun_ajaran, semester, id_rombel, id_siswa, id_pembimbing,
    mitra_dudi, lokasi, tanggal_mulai, tanggal_selesai, durasi_bulan,
    nilai_angka, predikat, keterangan, updated_by, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_pkl) DO UPDATE SET
    id_siswa = excluded.id_siswa,
    id_pembimbing = excluded.id_pembimbing,
    mitra_dudi = excluded.mitra_dudi,
    lokasi = excluded.lokasi,
    tanggal_mulai = excluded.tanggal_mulai,
    tanggal_selesai = excluded.tanggal_selesai,
    durasi_bulan = excluded.durasi_bulan,
    nilai_angka = excluded.nilai_angka,
    predikat = excluded.predikat,
    keterangan = excluded.keterangan,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;";

pub fn cloud_pkl_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_pkl")
        .and_then(Value::as_str)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(entity_key);
    let ta = row.get("id_tahun_ajaran").and_then(Value::as_str)?;
    let sem = row.get("semester").and_then(Value::as_str)?;
    let id_rombel = row.get("id_rombel").and_then(Value::as_str)?;
    let id_siswa = row.get("id_siswa").and_then(Value::as_str)?;
    let mitra = row.get("mitra_dudi").and_then(Value::as_str)?;
    let mulai = row.get("tanggal_mulai").and_then(Value::as_str)?;
    let selesai = row.get("tanggal_selesai").and_then(Value::as_str)?;
    let durasi = row.get("durasi_bulan").and_then(Value::as_f64)?;
    if id.trim().is_empty() || !matches!(sem, "Ganjil" | "Genap") {
        return None;
    }
    Some(vec![
        json!(id),
        json!(ta),
        json!(sem),
        json!(id_rombel),
        json!(id_siswa),
        json!(row.get("id_pembimbing").and_then(Value::as_str)),
        json!(mitra),
        json!(row.get("lokasi").and_then(Value::as_str)),
        json!(mulai),
        json!(selesai),
        json!(durasi),
        json!(row.get("nilai_angka").and_then(Value::as_f64)),
        json!(row.get("predikat").and_then(Value::as_str)),
        json!(row.get("keterangan").and_then(Value::as_str)),
        json!(row.get("updated_by").and_then(Value::as_str)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

pub const CLOUD_UPSERT_FISIK_SQL: &str = "INSERT INTO fisik_kesehatan_sd (
    id_fisik, id_tahun_ajaran, semester, id_rombel, id_siswa,
    tinggi_cm, berat_kg, pendengaran, penglihatan, gigi, catatan,
    sumber_uks_at, updated_by, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_fisik) DO UPDATE SET
    id_rombel = excluded.id_rombel,
    tinggi_cm = excluded.tinggi_cm,
    berat_kg = excluded.berat_kg,
    pendengaran = excluded.pendengaran,
    penglihatan = excluded.penglihatan,
    gigi = excluded.gigi,
    catatan = excluded.catatan,
    sumber_uks_at = excluded.sumber_uks_at,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;";

pub fn cloud_fisik_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_fisik")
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
        json!(row.get("tinggi_cm").and_then(Value::as_f64)),
        json!(row.get("berat_kg").and_then(Value::as_f64)),
        json!(row.get("pendengaran").and_then(Value::as_str)),
        json!(row.get("penglihatan").and_then(Value::as_str)),
        json!(row.get("gigi").and_then(Value::as_str)),
        json!(row.get("catatan").and_then(Value::as_str)),
        json!(row.get("sumber_uks_at").and_then(Value::as_str)),
        json!(row.get("updated_by").and_then(Value::as_str)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hitung_durasi_pkl_bulan_vektor_kembar() {
        // Vektor kembar dengan `non-intrakurikuler.test.ts`
        assert_eq!(
            hitung_durasi_pkl_bulan("2026-01-01", "2026-01-01").unwrap(),
            0.1
        );
        assert_eq!(
            hitung_durasi_pkl_bulan("2026-01-01", "2026-01-30").unwrap(),
            1.0
        );
        assert_eq!(
            hitung_durasi_pkl_bulan("2026-01-01", "2026-03-31").unwrap(),
            3.0
        );
        // Tahun kabisat 2024 (Februari 29 hari): 1 Jan - 31 Mar = 91 hari -> 3.0 bulan
        assert_eq!(
            hitung_durasi_pkl_bulan("2024-01-01", "2024-03-31").unwrap(),
            3.0
        );
        // 15 hari -> 0.5 bulan
        assert_eq!(
            hitung_durasi_pkl_bulan("2026-05-01", "2026-05-15").unwrap(),
            0.5
        );
        // Terbalik harus ditolak
        assert!(hitung_durasi_pkl_bulan("2026-03-10", "2026-03-01").is_err());
        assert!(hitung_durasi_pkl_bulan("2026-02-30", "2026-03-01").is_err());
    }
}
