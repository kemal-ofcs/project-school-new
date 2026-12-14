// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/master_tp.rs`.

//! Master Tujuan Pembelajaran (Fase 1C, FR-08..FR-10) dan validator
//! `tp_ids` untuk Jurnal Mengajar (FR-11).
//!
//! Cerminan aturan murni ada di `src/lib/validations/master-tp.ts` dan
//! layanan Web di `src/lib/services/master-tp.ts`.

use std::collections::HashSet;

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::academic::FASE_ROMBEL;
use super::class_attendance::PESAN_GURU_BELUM_TERTAUT;
use super::{
    config::MobileState,
    models::{CommandError, OperatorUser},
    storage, sync,
};

pub const MAKS_KODE_TP: usize = 40;
pub const BATAS_PERINGATAN_LUNAK_TP: usize = 100;
pub const BATAS_PERINGATAN_KERAS_TP: usize = 150;
pub const MAKS_RUMUSAN_TP: usize = 250;
pub const BATAS_IMPOR_TP: usize = 300;
pub const BATAS_DAFTAR_TP: usize = 500;
pub const MAKS_TP_PER_JURNAL: usize = 50;

pub const PESAN_CAKUPAN_TP_MAPEL: &str =
    "Anda hanya dapat mengelola Master TP pada mata pelajaran yang Anda ampu.";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EvaluasiPanjangTp {
    pub panjang: usize,
    pub status: &'static str,
    pub pesan: Option<&'static str>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MasterTpDraft {
    #[serde(default)]
    pub id_tp: Option<String>,
    pub id_tahun_ajaran: String,
    pub semester: String,
    #[serde(default)]
    pub id_unit: Option<String>,
    #[serde(default)]
    pub fase: Option<String>,
    #[serde(default)]
    pub tingkat: Option<i64>,
    pub id_mapel: String,
    pub kode_tp: String,
    pub rumusan: String,
    #[serde(default)]
    pub urutan: Option<i64>,
    #[serde(default)]
    pub is_aktif: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidMasterTp {
    pub id_tahun_ajaran: String,
    pub semester: String,
    pub id_unit: Option<String>,
    pub fase: Option<String>,
    pub tingkat: Option<i64>,
    pub id_mapel: String,
    pub kode_tp: String,
    pub rumusan: String,
    pub urutan: i64,
    pub is_aktif: i64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MasterTpFilter {
    #[serde(default)]
    pub id_tahun_ajaran: Option<String>,
    #[serde(default)]
    pub semester: Option<String>,
    #[serde(default)]
    pub id_unit: Option<String>,
    #[serde(default)]
    pub fase: Option<String>,
    #[serde(default)]
    pub id_mapel: Option<String>,
    #[serde(default)]
    pub hanya_aktif: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SalinMasterTpDraft {
    pub sumber_id_tahun_ajaran: String,
    pub sumber_semester: String,
    pub target_id_tahun_ajaran: String,
    pub target_semester: String,
    #[serde(default)]
    pub id_unit: Option<String>,
    #[serde(default)]
    pub fase: Option<String>,
    #[serde(default)]
    pub id_mapel: Option<String>,
    #[serde(default)]
    pub hanya_aktif: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImporMasterTpItem {
    pub kode_tp: String,
    pub rumusan: String,
    #[serde(default)]
    pub urutan: Option<i64>,
    #[serde(default)]
    pub fase: Option<String>,
    #[serde(default)]
    pub tingkat: Option<i64>,
    #[serde(default)]
    pub is_aktif: Option<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImporMasterTpDraft {
    pub id_tahun_ajaran: String,
    pub semester: String,
    #[serde(default)]
    pub id_unit: Option<String>,
    #[serde(default)]
    pub fase: Option<String>,
    #[serde(default)]
    pub tingkat: Option<i64>,
    pub id_mapel: String,
    pub items: Vec<ImporMasterTpItem>,
}

fn invalid(message: impl Into<String>) -> CommandError {
    CommandError::new("VALIDATION_ERROR", message.into())
}

fn db_error(err: rusqlite::Error) -> CommandError {
    CommandError::new("DB_ERROR", err.to_string())
}

fn new_id(prefix: &str) -> String {
    let mut bytes = [0u8; 8];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
    let mut out = String::with_capacity(prefix.len() + 16);
    out.push_str(prefix);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn parse_status_aktif(value: Option<&Value>) -> Result<i64, String> {
    let Some(v) = value else {
        return Ok(1);
    };
    if let Some(b) = v.as_bool() {
        return Ok(if b { 1 } else { 0 });
    }
    if let Some(n) = v.as_i64() {
        if n == 0 || n == 1 {
            return Ok(n);
        }
    }
    Err("Status aktif TP tidak valid.".to_owned())
}

pub fn evaluasi_panjang_rumusan_tp(rumusan: &str) -> EvaluasiPanjangTp {
    let panjang = rumusan.trim().chars().count();
    if panjang > MAKS_RUMUSAN_TP {
        return EvaluasiPanjangTp {
            panjang,
            status: "melebihi_batas",
            pesan: Some("Rumusan TP maksimal 250 karakter."),
        };
    }
    if panjang > BATAS_PERINGATAN_KERAS_TP {
        return EvaluasiPanjangTp {
            panjang,
            status: "peringatan_keras",
            pesan: Some(
                "Rumusan TP melebihi 150 karakter; ringkas agar muat rapi di deskripsi rapor.",
            ),
        };
    }
    if panjang > BATAS_PERINGATAN_LUNAK_TP {
        return EvaluasiPanjangTp {
            panjang,
            status: "peringatan_lunak",
            pesan: Some(
                "Rumusan TP di atas 100 karakter; disarankan singkat diawali kata kerja operasional.",
            ),
        };
    }
    EvaluasiPanjangTp {
        panjang,
        status: "aman",
        pesan: None,
    }
}

pub fn validate_master_tp_draft(draft: &MasterTpDraft) -> Result<ValidMasterTp, String> {
    let id_tahun_ajaran = draft.id_tahun_ajaran.trim().to_owned();
    if id_tahun_ajaran.is_empty() || id_tahun_ajaran.chars().count() > 120 {
        return Err("Tahun ajaran wajib dipilih.".to_owned());
    }
    let semester = draft.semester.trim().to_owned();
    if semester != "Ganjil" && semester != "Genap" {
        return Err("Semester harus Ganjil atau Genap.".to_owned());
    }
    let id_unit_raw = draft.id_unit.as_deref().unwrap_or("").trim();
    if id_unit_raw.chars().count() > 120 {
        return Err("Unit tidak valid.".to_owned());
    }
    let id_unit = if id_unit_raw.is_empty() {
        None
    } else {
        Some(id_unit_raw.to_owned())
    };

    let fase_raw = draft.fase.as_deref().unwrap_or("").trim();
    let fase = if fase_raw.is_empty() {
        None
    } else {
        if !FASE_ROMBEL.contains(&fase_raw) {
            return Err("Fase tidak valid.".to_owned());
        }
        Some(fase_raw.to_owned())
    };

    if let Some(t) = draft.tingkat {
        if !(0..=13).contains(&t) {
            return Err("Tingkat kelas harus bilangan bulat 0 sampai 13.".to_owned());
        }
    }

    let id_mapel = draft.id_mapel.trim().to_owned();
    if id_mapel.is_empty() || id_mapel.chars().count() > 120 {
        return Err("Mata pelajaran wajib dipilih.".to_owned());
    }

    let kode_tp = draft.kode_tp.trim().to_owned();
    if kode_tp.is_empty() || kode_tp.chars().count() > MAKS_KODE_TP {
        return Err("Kode TP wajib diisi (maksimal 40 karakter).".to_owned());
    }

    let rumusan = draft.rumusan.trim().to_owned();
    if rumusan.is_empty() {
        return Err("Rumusan TP wajib diisi.".to_owned());
    }
    if rumusan.chars().count() > MAKS_RUMUSAN_TP {
        return Err("Rumusan TP maksimal 250 karakter.".to_owned());
    }

    let urutan = draft.urutan.unwrap_or(0);
    if !(0..=999).contains(&urutan) {
        return Err("Urutan TP harus bilangan bulat 0 sampai 999.".to_owned());
    }

    let is_aktif = parse_status_aktif(draft.is_aktif.as_ref())?;

    Ok(ValidMasterTp {
        id_tahun_ajaran,
        semester,
        id_unit,
        fase,
        tingkat: draft.tingkat,
        id_mapel,
        kode_tp,
        rumusan,
        urutan,
        is_aktif,
    })
}

pub fn validate_tp_ids(raw: Option<&Value>) -> Result<Vec<String>, String> {
    let Some(val) = raw else {
        return Ok(Vec::new());
    };
    if val.is_null() {
        return Ok(Vec::new());
    }
    let Some(arr) = val.as_array() else {
        return Err("Daftar TP jurnal tidak valid (maksimal 50 TP).".to_owned());
    };
    if arr.len() > MAKS_TP_PER_JURNAL {
        return Err("Daftar TP jurnal tidak valid (maksimal 50 TP).".to_owned());
    }
    let mut seen = HashSet::new();
    let mut hasil = Vec::new();
    for item in arr {
        let Some(text) = item.as_str() else {
            return Err("ID TP pada jurnal tidak valid.".to_owned());
        };
        let clean = text.trim();
        if clean.is_empty() || clean.chars().count() > 120 {
            return Err("ID TP pada jurnal tidak valid.".to_owned());
        }
        if seen.insert(clean.to_owned()) {
            hasil.push(clean.to_owned());
        }
    }
    Ok(hasil)
}

pub fn parse_tp_ids_json(raw: Option<&str>) -> Vec<String> {
    let Some(text) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    validate_tp_ids(Some(&val)).unwrap_or_default()
}

fn boleh_semua_mapel_tp(operator: &OperatorUser) -> bool {
    operator.is_superadmin
        || operator
            .permissions
            .iter()
            .any(|p| p == "grades.manage_all" || p == "grades.configure")
}

fn periksa_cakupan_mapel_tp(
    conn: &rusqlite::Connection,
    operator: &OperatorUser,
    id_mapel: &str,
    id_tahun_ajaran: &str,
) -> Result<(), CommandError> {
    if boleh_semua_mapel_tp(operator) {
        return Ok(());
    }
    let id_guru = operator.id_karyawan.as_deref().unwrap_or("").trim();
    if id_guru.is_empty() {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            PESAN_GURU_BELUM_TERTAUT,
        ));
    }
    let diampu: bool = conn
        .query_row(
            "SELECT EXISTS(
                SELECT 1 FROM akademik_guru_mapel
                WHERE id_guru = ?1 AND id_mapel = ?2 AND (?3 = '' OR id_tahun_ajaran = ?3)
            );",
            params![id_guru, id_mapel.trim(), id_tahun_ajaran.trim()],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if !diampu {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            PESAN_CAKUPAN_TP_MAPEL,
        ));
    }
    Ok(())
}

pub fn list_master_tp(state: &MobileState, filter: Value) -> Result<Value, CommandError> {
    let f: MasterTpFilter = if filter.is_null() {
        MasterTpFilter::default()
    } else {
        serde_json::from_value(filter).map_err(|_| invalid("Filter Master TP tidak valid."))?
    };
    let conn = storage::database(&state.data_dir)?;
    let ta = f.id_tahun_ajaran.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let sem = f.semester.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let unit = f.id_unit.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let fase = f.fase.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let mapel = f.id_mapel.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let hanya_aktif: i64 = if f.hanya_aktif == Some(true) { 1 } else { 0 };

    let mut stmt = conn
        .prepare(
            "SELECT t.id_tp, t.id_tahun_ajaran, t.semester, t.id_unit, t.fase, t.tingkat,
                    t.id_mapel, t.kode_tp, t.rumusan, t.urutan, t.is_aktif,
                    t.created_by, t.created_at, t.updated_at,
                    COALESCE(m.nama_mapel, '') AS nama_mapel,
                    COALESCE(u.nama_unit, '') AS nama_unit
             FROM master_tp t
             LEFT JOIN akademik_mapel m ON m.id_mapel = t.id_mapel
             LEFT JOIN akademik_unit u ON u.id_unit = t.id_unit
             WHERE (?1 IS NULL OR t.id_tahun_ajaran = ?1)
               AND (?2 IS NULL OR t.semester = ?2)
               AND (?3 IS NULL OR t.id_unit = ?3 OR t.id_unit IS NULL)
               AND (?4 IS NULL OR t.fase = ?4 OR t.fase IS NULL)
               AND (?5 IS NULL OR t.id_mapel = ?5)
               AND (?6 = 0 OR t.is_aktif = 1)
             ORDER BY t.urutan ASC, t.kode_tp ASC, t.id_tp ASC
             LIMIT 500;",
        )
        .map_err(db_error)?;
    let items: Vec<Value> = stmt
        .query_map(
            params![ta, sem, unit, fase, mapel, hanya_aktif],
            |row| {
                Ok(json!({
                    "id_tp": row.get::<_, String>(0)?,
                    "id_tahun_ajaran": row.get::<_, String>(1)?,
                    "semester": row.get::<_, String>(2)?,
                    "id_unit": row.get::<_, Option<String>>(3)?,
                    "fase": row.get::<_, Option<String>>(4)?,
                    "tingkat": row.get::<_, Option<i64>>(5)?,
                    "id_mapel": row.get::<_, String>(6)?,
                    "kode_tp": row.get::<_, String>(7)?,
                    "rumusan": row.get::<_, String>(8)?,
                    "urutan": row.get::<_, i64>(9)?,
                    "is_aktif": row.get::<_, i64>(10)?,
                    "created_by": row.get::<_, Option<String>>(11)?,
                    "created_at": row.get::<_, String>(12)?,
                    "updated_at": row.get::<_, String>(13)?,
                    "nama_mapel": row.get::<_, String>(14)?,
                    "nama_unit": row.get::<_, String>(15)?,
                }))
            },
        )
        .map_err(db_error)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    Ok(json!({ "items": items }))
}

fn verifikasi_referensi_tp(
    tx: &rusqlite::Transaction<'_>,
    id_tahun_ajaran: &str,
    id_mapel: &str,
    id_unit: Option<&str>,
) -> Result<(), CommandError> {
    let ta_ada: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?);",
            params![id_tahun_ajaran],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if !ta_ada {
        return Err(invalid("Tahun ajaran tidak ditemukan."));
    }
    let mapel_ada: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM akademik_mapel WHERE id_mapel = ?);",
            params![id_mapel],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if !mapel_ada {
        return Err(invalid("Mata pelajaran tidak ditemukan."));
    }
    if let Some(u) = id_unit {
        let unit_ada: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM akademik_unit WHERE id_unit = ?);",
                params![u],
                |row| row.get(0),
            )
            .map_err(db_error)?;
        if !unit_ada {
            return Err(invalid("Unit tidak ditemukan."));
        }
    }
    Ok(())
}

pub fn save_master_tp(
    state: &MobileState,
    operator: &OperatorUser,
    draft: Value,
) -> Result<Value, CommandError> {
    let parsed: MasterTpDraft =
        serde_json::from_value(draft).map_err(|_| invalid("Data Master TP tidak valid."))?;
    let valid = validate_master_tp_draft(&parsed).map_err(invalid)?;
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    periksa_cakupan_mapel_tp(&conn, operator, &valid.id_mapel, &valid.id_tahun_ajaran)?;

    let tx = conn.transaction().map_err(db_error)?;
    verifikasi_referensi_tp(
        &tx,
        &valid.id_tahun_ajaran,
        &valid.id_mapel,
        valid.id_unit.as_deref(),
    )?;

    let id_tp = parsed
        .id_tp
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| new_id("tp-"));

    let duplikat: bool = tx
        .query_row(
            "SELECT EXISTS(
                SELECT 1 FROM master_tp
                WHERE id_tahun_ajaran = ?1
                  AND semester = ?2
                  AND COALESCE(id_unit, '') = COALESCE(?3, '')
                  AND COALESCE(fase, '') = COALESCE(?4, '')
                  AND id_mapel = ?5
                  AND LOWER(TRIM(kode_tp)) = LOWER(?6)
                  AND id_tp <> ?7
            );",
            params![
                valid.id_tahun_ajaran,
                valid.semester,
                valid.id_unit,
                valid.fase,
                valid.id_mapel,
                valid.kode_tp,
                id_tp,
            ],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if duplikat {
        return Err(invalid(
            "Kode TP sudah dipakai pada mapel dan periode ini.",
        ));
    }

    let created_by = operator.username.clone();
    tx.execute(
        "INSERT INTO master_tp (
            id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
            id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
            created_at, updated_at
         ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now')
         )
         ON CONFLICT(id_tp) DO UPDATE SET
            id_tahun_ajaran = excluded.id_tahun_ajaran,
            semester = excluded.semester,
            id_unit = excluded.id_unit,
            fase = excluded.fase,
            tingkat = excluded.tingkat,
            id_mapel = excluded.id_mapel,
            kode_tp = excluded.kode_tp,
            rumusan = excluded.rumusan,
            urutan = excluded.urutan,
            is_aktif = excluded.is_aktif,
            updated_at = datetime('now');",
        params![
            id_tp,
            valid.id_tahun_ajaran,
            valid.semester,
            valid.id_unit,
            valid.fase,
            valid.tingkat,
            valid.id_mapel,
            valid.kode_tp,
            valid.rumusan,
            valid.urutan,
            valid.is_aktif,
            created_by,
        ],
    )
    .map_err(db_error)?;

    let (created_at, updated_at, stored_created_by): (String, String, Option<String>) = tx
        .query_row(
            "SELECT created_at, updated_at, created_by FROM master_tp WHERE id_tp = ?;",
            params![id_tp],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(db_error)?;

    let row_json = json!({
        "id_tp": id_tp,
        "id_tahun_ajaran": valid.id_tahun_ajaran,
        "semester": valid.semester,
        "id_unit": valid.id_unit,
        "fase": valid.fase,
        "tingkat": valid.tingkat,
        "id_mapel": valid.id_mapel,
        "kode_tp": valid.kode_tp,
        "rumusan": valid.rumusan,
        "urutan": valid.urutan,
        "is_aktif": valid.is_aktif,
        "created_by": stored_created_by,
        "created_at": created_at,
        "updated_at": updated_at,
    });
    sync::enqueue(
        &tx,
        &client_id,
        "grade-tp",
        "save",
        &id_tp,
        &row_json,
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "id_tp": id_tp, "item": row_json }))
}

pub fn delete_master_tp(
    state: &MobileState,
    operator: &OperatorUser,
    id_tp: &str,
) -> Result<Value, CommandError> {
    let clean_id = id_tp.trim();
    if clean_id.is_empty() {
        return Err(invalid("ID TP wajib diisi."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    let existing: Option<(String, String)> = conn
        .query_row(
            "SELECT id_mapel, id_tahun_ajaran FROM master_tp WHERE id_tp = ? LIMIT 1;",
            params![clean_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(db_error)?;
    let Some((id_mapel, id_tahun_ajaran)) = existing else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Tujuan pembelajaran tidak ditemukan.",
        ));
    };
    periksa_cakupan_mapel_tp(&conn, operator, &id_mapel, &id_tahun_ajaran)?;

    let tx = conn.transaction().map_err(db_error)?;
    let dipakai: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM nilai_penilaian_tp WHERE id_tp = ?1)
                 OR EXISTS(SELECT 1 FROM nilai_formatif_tp WHERE id_tp = ?1);",
            params![clean_id],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if dipakai {
        return Err(invalid(
            "TP sudah dipakai pada penilaian; nonaktifkan saja agar riwayat tetap utuh.",
        ));
    }
    tx.execute("DELETE FROM master_tp WHERE id_tp = ?;", params![clean_id])
        .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "grade-tp",
        "delete",
        clean_id,
        &json!({ "id_tp": clean_id }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

pub fn copy_master_tp(
    state: &MobileState,
    operator: &OperatorUser,
    draft: Value,
) -> Result<Value, CommandError> {
    let parsed: SalinMasterTpDraft =
        serde_json::from_value(draft).map_err(|_| invalid("Data salin Master TP tidak valid."))?;
    let sumber_ta = parsed.sumber_id_tahun_ajaran.trim();
    let sumber_sem = parsed.sumber_semester.trim();
    let target_ta = parsed.target_id_tahun_ajaran.trim();
    let target_sem = parsed.target_semester.trim();
    if sumber_ta.is_empty() || target_ta.is_empty() {
        return Err(invalid("Tahun ajaran sumber dan tujuan wajib dipilih."));
    }
    if !matches!(sumber_sem, "Ganjil" | "Genap") || !matches!(target_sem, "Ganjil" | "Genap") {
        return Err(invalid("Semester harus Ganjil atau Genap."));
    }
    if sumber_ta == target_ta && sumber_sem == target_sem {
        return Err(invalid("Periode sumber dan tujuan tidak boleh sama."));
    }

    let id_unit = parsed.id_unit.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let fase = parsed.fase.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if let Some(f) = fase {
        if !FASE_ROMBEL.contains(&f) {
            return Err(invalid("Fase tidak valid."));
        }
    }
    let id_mapel = parsed.id_mapel.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let hanya_aktif: i64 = if parsed.hanya_aktif.unwrap_or(true) { 1 } else { 0 };

    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    if !boleh_semua_mapel_tp(operator) {
        let Some(m) = id_mapel else {
            return Err(CommandError::new(
                "DESKTOP_ACCESS_DENIED",
                PESAN_CAKUPAN_TP_MAPEL,
            ));
        };
        periksa_cakupan_mapel_tp(&conn, operator, m, target_ta)?;
    }

    let tx = conn.transaction().map_err(db_error)?;
    let target_ada: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?);",
            params![target_ta],
            |row| row.get(0),
        )
        .map_err(db_error)?;
    if !target_ada {
        return Err(invalid("Tahun ajaran tujuan tidak ditemukan."));
    }

    let sumber_rows: Vec<(Option<String>, Option<String>, Option<i64>, String, String, String, i64, i64)> = {
        let mut stmt = tx
            .prepare(
                "SELECT id_unit, fase, tingkat, id_mapel, kode_tp, rumusan, urutan, is_aktif
                 FROM master_tp
                 WHERE id_tahun_ajaran = ?1
                   AND semester = ?2
                   AND (?3 IS NULL OR id_unit = ?3 OR id_unit IS NULL)
                   AND (?4 IS NULL OR fase = ?4 OR fase IS NULL)
                   AND (?5 IS NULL OR id_mapel = ?5)
                   AND (?6 = 0 OR is_aktif = 1)
                 ORDER BY urutan ASC, kode_tp ASC, id_tp ASC
                 LIMIT 500;",
            )
            .map_err(db_error)?;
        let rows = stmt
            .query_map(
                params![sumber_ta, sumber_sem, id_unit, fase, id_mapel, hanya_aktif],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                    ))
                },
            )
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        rows
    };

    let mut disalin = 0i64;
    let mut dilewati = 0i64;
    let created_by = operator.username.clone();
    for (row_unit, row_fase, row_tingkat, row_mapel, kode_tp, rumusan, urutan, is_aktif) in
        sumber_rows
    {
        let sudah_ada: bool = tx
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM master_tp
                    WHERE id_tahun_ajaran = ?1
                      AND semester = ?2
                      AND COALESCE(id_unit, '') = COALESCE(?3, '')
                      AND COALESCE(fase, '') = COALESCE(?4, '')
                      AND id_mapel = ?5
                      AND LOWER(TRIM(kode_tp)) = LOWER(?6)
                );",
                params![target_ta, target_sem, row_unit, row_fase, row_mapel, kode_tp],
                |row| row.get(0),
            )
            .map_err(db_error)?;
        if sudah_ada {
            dilewati += 1;
            continue;
        }
        let id_tp = new_id("tp-");
        tx.execute(
            "INSERT INTO master_tp (
                id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
                id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
                created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'));",
            params![
                id_tp,
                target_ta,
                target_sem,
                row_unit,
                row_fase,
                row_tingkat,
                row_mapel,
                kode_tp,
                rumusan,
                urutan,
                is_aktif,
                created_by,
            ],
        )
        .map_err(db_error)?;
        let (created_at, updated_at): (String, String) = tx
            .query_row(
                "SELECT created_at, updated_at FROM master_tp WHERE id_tp = ?;",
                params![id_tp],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(db_error)?;
        sync::enqueue(
            &tx,
            &client_id,
            "grade-tp",
            "save",
            &id_tp,
            &json!({
                "id_tp": id_tp,
                "id_tahun_ajaran": target_ta,
                "semester": target_sem,
                "id_unit": row_unit,
                "fase": row_fase,
                "tingkat": row_tingkat,
                "id_mapel": row_mapel,
                "kode_tp": kode_tp,
                "rumusan": rumusan,
                "urutan": urutan,
                "is_aktif": is_aktif,
                "created_by": created_by,
                "created_at": created_at,
                "updated_at": updated_at,
            }),
            None,
        )?;
        disalin += 1;
    }

    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "disalin": disalin, "dilewati": dilewati }))
}

pub fn import_master_tp(
    state: &MobileState,
    operator: &OperatorUser,
    draft: Value,
) -> Result<Value, CommandError> {
    let parsed: ImporMasterTpDraft =
        serde_json::from_value(draft).map_err(|_| invalid("Data impor Master TP tidak valid."))?;
    if parsed.items.len() > BATAS_IMPOR_TP {
        return Err(invalid("Maksimal 300 TP dalam satu impor."));
    }
    let client_id = sync::ensure_client_id(state)?;
    let mut conn = storage::database(&state.data_dir)?;
    periksa_cakupan_mapel_tp(&conn, operator, &parsed.id_mapel, &parsed.id_tahun_ajaran)?;

    let tx = conn.transaction().map_err(db_error)?;
    let default_unit = parsed
        .id_unit
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    verifikasi_referensi_tp(
        &tx,
        parsed.id_tahun_ajaran.trim(),
        parsed.id_mapel.trim(),
        default_unit.as_deref(),
    )?;

    let mut tersimpan = 0i64;
    let mut dilewati = 0i64;
    let created_by = operator.username.clone();
    for (idx, item) in parsed.items.iter().enumerate() {
        let item_draft = MasterTpDraft {
            id_tp: None,
            id_tahun_ajaran: parsed.id_tahun_ajaran.clone(),
            semester: parsed.semester.clone(),
            id_unit: parsed.id_unit.clone(),
            fase: item.fase.clone().or_else(|| parsed.fase.clone()),
            tingkat: item.tingkat.or(parsed.tingkat),
            id_mapel: parsed.id_mapel.clone(),
            kode_tp: item.kode_tp.clone(),
            rumusan: item.rumusan.clone(),
            urutan: Some(item.urutan.unwrap_or((idx + 1) as i64)),
            is_aktif: item.is_aktif.clone(),
        };
        let valid = validate_master_tp_draft(&item_draft).map_err(invalid)?;

        let sudah_ada: bool = tx
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM master_tp
                    WHERE id_tahun_ajaran = ?1
                      AND semester = ?2
                      AND COALESCE(id_unit, '') = COALESCE(?3, '')
                      AND COALESCE(fase, '') = COALESCE(?4, '')
                      AND id_mapel = ?5
                      AND LOWER(TRIM(kode_tp)) = LOWER(?6)
                );",
                params![
                    valid.id_tahun_ajaran,
                    valid.semester,
                    valid.id_unit,
                    valid.fase,
                    valid.id_mapel,
                    valid.kode_tp,
                ],
                |row| row.get(0),
            )
            .map_err(db_error)?;
        if sudah_ada {
            dilewati += 1;
            continue;
        }
        let id_tp = new_id("tp-");
        tx.execute(
            "INSERT INTO master_tp (
                id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
                id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
                created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'));",
            params![
                id_tp,
                valid.id_tahun_ajaran,
                valid.semester,
                valid.id_unit,
                valid.fase,
                valid.tingkat,
                valid.id_mapel,
                valid.kode_tp,
                valid.rumusan,
                valid.urutan,
                valid.is_aktif,
                created_by,
            ],
        )
        .map_err(db_error)?;
        let (created_at, updated_at): (String, String) = tx
            .query_row(
                "SELECT created_at, updated_at FROM master_tp WHERE id_tp = ?;",
                params![id_tp],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(db_error)?;
        sync::enqueue(
            &tx,
            &client_id,
            "grade-tp",
            "save",
            &id_tp,
            &json!({
                "id_tp": id_tp,
                "id_tahun_ajaran": valid.id_tahun_ajaran,
                "semester": valid.semester,
                "id_unit": valid.id_unit,
                "fase": valid.fase,
                "tingkat": valid.tingkat,
                "id_mapel": valid.id_mapel,
                "kode_tp": valid.kode_tp,
                "rumusan": valid.rumusan,
                "urutan": valid.urutan,
                "is_aktif": valid.is_aktif,
                "created_by": created_by,
                "created_at": created_at,
                "updated_at": updated_at,
            }),
            None,
        )?;
        tersimpan += 1;
    }

    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "tersimpan": tersimpan, "dilewati": dilewati }))
}

// ── Penerapan event di cloud ─────────────────────────────────────────────────

pub const CLOUD_UPSERT_MASTER_TP_SQL: &str = "INSERT INTO master_tp (
        id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
        id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
        created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
    ON CONFLICT(id_tp) DO UPDATE SET
        id_tahun_ajaran = excluded.id_tahun_ajaran,
        semester = excluded.semester,
        id_unit = excluded.id_unit,
        fase = excluded.fase,
        tingkat = excluded.tingkat,
        id_mapel = excluded.id_mapel,
        kode_tp = excluded.kode_tp,
        rumusan = excluded.rumusan,
        urutan = excluded.urutan,
        is_aktif = excluded.is_aktif,
        updated_at = excluded.updated_at;";

fn payload_text(row: &Value, key: &str) -> Option<String> {
    row.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

pub fn cloud_master_tp_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id_tp = payload_text(row, "id_tp").unwrap_or_else(|| entity_key.trim().to_owned());
    let id_tahun_ajaran = payload_text(row, "id_tahun_ajaran")?;
    let semester = payload_text(row, "semester")?;
    if id_tp.is_empty() || (semester != "Ganjil" && semester != "Genap") {
        return None;
    }
    let fase = payload_text(row, "fase");
    if let Some(ref f) = fase {
        if !FASE_ROMBEL.contains(&f.as_str()) {
            return None;
        }
    }
    let id_mapel = payload_text(row, "id_mapel")?;
    let kode_tp = payload_text(row, "kode_tp")?;
    let rumusan = payload_text(row, "rumusan")?;
    if kode_tp.chars().count() > MAKS_KODE_TP || rumusan.chars().count() > MAKS_RUMUSAN_TP {
        return None;
    }
    Some(vec![
        json!(id_tp),
        json!(id_tahun_ajaran),
        json!(semester),
        json!(payload_text(row, "id_unit")),
        json!(fase),
        json!(row.get("tingkat").and_then(Value::as_i64)),
        json!(id_mapel),
        json!(kode_tp),
        json!(rumusan),
        json!(row.get("urutan").and_then(Value::as_i64).unwrap_or(0)),
        json!(if row.get("is_aktif").and_then(Value::as_i64) == Some(0) {
            0
        } else {
            1
        }),
        json!(payload_text(row, "created_by")),
        json!(payload_text(row, "created_at")),
        json!(payload_text(row, "updated_at")),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state_uji() -> (tempfile::TempDir, MobileState) {
        let dir = tempfile::tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("skema lokal");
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

    fn operator_admin() -> OperatorUser {
        OperatorUser {
            id: 1,
            kode_operator: "ADM1".to_owned(),
            nama_operator: "Admin".to_owned(),
            username: "admin".to_owned(),
            role: "ADMIN".to_owned(),
            role_id: 1,
            role_key: "ADMIN".to_owned(),
            is_superadmin: true,
            permissions: vec![],
            permission_revision: 1,
            require_scan_photo: false,
            totp_enabled: false,
            require_totp: false,
            password_fingerprint: String::new(),
            require_scan_ip_allowlist: false,
            id_karyawan: None,
            login_at: None,
        }
    }

    fn operator_guru(id_guru: &str) -> OperatorUser {
        OperatorUser {
            id: 2,
            kode_operator: "GRU1".to_owned(),
            nama_operator: "Guru Satu".to_owned(),
            username: "guru1".to_owned(),
            role: "GURU".to_owned(),
            role_id: 2,
            role_key: "GURU".to_owned(),
            is_superadmin: false,
            permissions: vec!["grades.view".to_owned(), "grades.manage".to_owned()],
            permission_revision: 1,
            require_scan_photo: false,
            totp_enabled: false,
            require_totp: false,
            password_fingerprint: String::new(),
            require_scan_ip_allowlist: false,
            id_karyawan: Some(id_guru.to_owned()),
            login_at: None,
        }
    }

    // Vektor kembar `src/lib/validations/master-tp.test.ts`.
    #[test]
    fn aturan_master_tp_dan_tp_ids_kembar() {
        assert_eq!(evaluasi_panjang_rumusan_tp(&"a".repeat(100)).status, "aman");
        assert_eq!(
            evaluasi_panjang_rumusan_tp(&"a".repeat(101)).status,
            "peringatan_lunak"
        );
        assert_eq!(
            evaluasi_panjang_rumusan_tp(&"a".repeat(150)).status,
            "peringatan_lunak"
        );
        assert_eq!(
            evaluasi_panjang_rumusan_tp(&"a".repeat(151)).status,
            "peringatan_keras"
        );
        assert_eq!(
            evaluasi_panjang_rumusan_tp(&"a".repeat(250)).status,
            "peringatan_keras"
        );
        assert_eq!(
            evaluasi_panjang_rumusan_tp(&"a".repeat(251)).status,
            "melebihi_batas"
        );
        assert_eq!(
            evaluasi_panjang_rumusan_tp(&"😀".repeat(101)),
            EvaluasiPanjangTp {
                panjang: 101,
                status: "peringatan_lunak",
                pesan: Some(
                    "Rumusan TP di atas 100 karakter; disarankan singkat diawali kata kerja operasional."
                ),
            }
        );

        let sah: MasterTpDraft = serde_json::from_value(json!({
            "id_tahun_ajaran": "ta1",
            "semester": "Ganjil",
            "id_unit": " u1 ",
            "fase": "D",
            "tingkat": 7,
            "id_mapel": "mtk",
            "kode_tp": " TP-01 ",
            "rumusan": " Menyelesaikan persamaan linear satu variabel ",
            "urutan": 1,
            "is_aktif": true
        }))
        .expect("draft");
        assert_eq!(
            validate_master_tp_draft(&sah).expect("valid"),
            ValidMasterTp {
                id_tahun_ajaran: "ta1".to_owned(),
                semester: "Ganjil".to_owned(),
                id_unit: Some("u1".to_owned()),
                fase: Some("D".to_owned()),
                tingkat: Some(7),
                id_mapel: "mtk".to_owned(),
                kode_tp: "TP-01".to_owned(),
                rumusan: "Menyelesaikan persamaan linear satu variabel".to_owned(),
                urutan: 1,
                is_aktif: 1,
            }
        );

        assert_eq!(
            validate_master_tp_draft(&MasterTpDraft {
                id_tp: None,
                id_tahun_ajaran: "ta1".to_owned(),
                semester: "Pendek".to_owned(),
                id_unit: None,
                fase: None,
                tingkat: None,
                id_mapel: "mtk".to_owned(),
                kode_tp: "TP-01".to_owned(),
                rumusan: "Uji".to_owned(),
                urutan: None,
                is_aktif: None,
            })
            .unwrap_err(),
            "Semester harus Ganjil atau Genap."
        );

        assert_eq!(
            validate_master_tp_draft(&MasterTpDraft {
                id_tp: None,
                id_tahun_ajaran: "ta1".to_owned(),
                semester: "Ganjil".to_owned(),
                id_unit: None,
                fase: Some("Z".to_owned()),
                tingkat: None,
                id_mapel: "mtk".to_owned(),
                kode_tp: "TP-01".to_owned(),
                rumusan: "Uji".to_owned(),
                urutan: None,
                is_aktif: None,
            })
            .unwrap_err(),
            "Fase tidak valid."
        );

        assert_eq!(
            validate_master_tp_draft(&MasterTpDraft {
                id_tp: None,
                id_tahun_ajaran: "ta1".to_owned(),
                semester: "Ganjil".to_owned(),
                id_unit: None,
                fase: None,
                tingkat: Some(14),
                id_mapel: "mtk".to_owned(),
                kode_tp: "TP-01".to_owned(),
                rumusan: "Uji".to_owned(),
                urutan: None,
                is_aktif: None,
            })
            .unwrap_err(),
            "Tingkat kelas harus bilangan bulat 0 sampai 13."
        );

        assert_eq!(validate_tp_ids(None).expect("none"), Vec::<String>::new());
        assert_eq!(
            validate_tp_ids(Some(&json!([" tp1 ", "tp2", "tp1"]))).expect("dedup"),
            vec!["tp1".to_owned(), "tp2".to_owned()]
        );
        assert_eq!(
            validate_tp_ids(Some(&json!([""]))).unwrap_err(),
            "ID TP pada jurnal tidak valid."
        );
        let terlalu_banyak: Vec<String> = (0..51).map(|i| format!("tp-{i}")).collect();
        assert_eq!(
            validate_tp_ids(Some(&json!(terlalu_banyak))).unwrap_err(),
            "Daftar TP jurnal tidak valid (maksimal 50 TP)."
        );
        assert_eq!(
            parse_tp_ids_json(Some(r#"["tp1","tp2","tp1"]"#)),
            vec!["tp1".to_owned(), "tp2".to_owned()]
        );
        assert_eq!(parse_tp_ids_json(Some("rusak")), Vec::<String>::new());
    }

    #[test]
    fn crud_salin_impor_master_tp_dan_outbox() {
        let (_dir, state) = state_uji();
        let conn = storage::database(&state.data_dir).expect("db");
        conn.execute_batch(
            "INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
               VALUES ('ta1', '2026/2027', 'Ganjil', '2026-07-13', '2026-12-20', 1, 'x', 'x');
             INSERT INTO akademik_unit (id_unit, nama_unit, jenjang, created_at, updated_at) VALUES ('u1', 'SMP', 'SMP', 'x', 'x');
             INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, id_unit, tingkat, nama_rombel) VALUES ('r7', 'ta1', 'u1', 7, 'VII A');
             INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel) VALUES ('mtk', 'MTK', 'Matematika'), ('ipa', 'IPA', 'IPA');
             INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
               VALUES ('g1', 'G1', 'Guru Satu', 'Guru', 1, 'GURU', 'Aktif');
             INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
               VALUES ('p1', 'ta1', 'r7', 'mtk', 'g1');",
        )
        .expect("seed");

        let guru = operator_guru("g1");
        let admin = operator_admin();

        // Guru tidak bisa menambah TP untuk mapel yang tidak diampu.
        let tolak = save_master_tp(
            &state,
            &guru,
            json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_mapel": "ipa",
                "kode_tp": "TP-01",
                "rumusan": "Mengamati sel"
            }),
        )
        .expect_err("bukan mapel ampu");
        assert_eq!(tolak.message, PESAN_CAKUPAN_TP_MAPEL);

        let saved = save_master_tp(
            &state,
            &guru,
            json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_unit": "u1",
                "fase": "D",
                "tingkat": 7,
                "id_mapel": "mtk",
                "kode_tp": "TP-01",
                "rumusan": "Menyelesaikan persamaan linear satu variabel",
                "urutan": 1
            }),
        )
        .expect("simpan tp");
        let id_tp = saved["id_tp"].as_str().expect("id_tp").to_owned();

        // Duplikat kode_tp (case-insensitive) ditolak.
        let dup = save_master_tp(
            &state,
            &guru,
            json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_unit": "u1",
                "fase": "D",
                "id_mapel": "mtk",
                "kode_tp": "tp-01",
                "rumusan": "Rumusan lain"
            }),
        )
        .expect_err("duplikat");
        assert_eq!(
            dup.message,
            "Kode TP sudah dipakai pada mapel dan periode ini."
        );

        // Impor batch melewati TP-01 yang sudah ada dan menyimpan TP-02.
        let impor = import_master_tp(
            &state,
            &guru,
            json!({
                "id_tahun_ajaran": "ta1",
                "semester": "Ganjil",
                "id_unit": "u1",
                "fase": "D",
                "tingkat": 7,
                "id_mapel": "mtk",
                "items": [
                    { "kode_tp": "TP-01", "rumusan": "Duplikat" },
                    { "kode_tp": "TP-02", "rumusan": "Menghitung keliling dan luas bangun datar", "urutan": 2 }
                ]
            }),
        )
        .expect("impor");
        assert_eq!(impor["tersimpan"], json!(1));
        assert_eq!(impor["dilewati"], json!(1));

        // Salin ke semester Genap.
        let salin = copy_master_tp(
            &state,
            &guru,
            json!({
                "sumber_id_tahun_ajaran": "ta1",
                "sumber_semester": "Ganjil",
                "target_id_tahun_ajaran": "ta1",
                "target_semester": "Genap",
                "id_mapel": "mtk"
            }),
        )
        .expect("salin");
        assert_eq!(salin["disalin"], json!(2));
        assert_eq!(salin["dilewati"], json!(0));

        // Daftar TP terfilter semester Genap.
        let daftar_genap = list_master_tp(
            &state,
            json!({ "id_tahun_ajaran": "ta1", "semester": "Genap", "id_mapel": "mtk" }),
        )
        .expect("list");
        assert_eq!(daftar_genap["items"].as_array().expect("items").len(), 2);

        // Jika TP sudah dipakai di nilai_penilaian_tp, hapus ditolak.
        conn.execute(
            "INSERT INTO nilai_penilaian_tp (id_tautan, id_penilaian, id_tp, created_at) VALUES ('rel1', 'p1', ?1, 'x');",
            params![id_tp],
        )
        .expect("relasi");
        let gagal_hapus = delete_master_tp(&state, &admin, &id_tp).expect_err("dipakai");
        assert_eq!(
            gagal_hapus.message,
            "TP sudah dipakai pada penilaian; nonaktifkan saja agar riwayat tetap utuh."
        );

        conn.execute("DELETE FROM nilai_penilaian_tp WHERE id_tautan = 'rel1';", [])
            .expect("bersihkan");
        delete_master_tp(&state, &admin, &id_tp).expect("hapus tp");

        let outbox_save: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox WHERE domain = 'grade-tp' AND operation = 'save';",
                [],
                |row| row.get(0),
            )
            .expect("outbox save");
        assert_eq!(outbox_save, 4);
        assert!(cloud_master_tp_values(&saved["item"], &id_tp).is_some());
    }
}
