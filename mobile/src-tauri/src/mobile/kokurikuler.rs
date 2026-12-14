// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/kokurikuler.rs`.

//! Layanan Kokurikuler / Projek P5 (Fase 2A, FR-15..FR-16).
//!
//! Cerminan aturan murni ada di `src/lib/validations/kokurikuler.ts`
//! dan layanan Web di `src/lib/services/kokurikuler.ts`.

use std::collections::{HashMap, HashSet};

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::class_attendance::PESAN_GURU_BELUM_TERTAUT;
use super::grades::{semester_terkunci, semua_guru, KUNCI_NILAI_TERKUNCI, PESAN_NILAI_TERKUNCI};
use super::{
    config::MobileState,
    models::{CommandError, OperatorUser},
    storage, sync,
};

pub const SKALA_KOKURIKULER: [&str; 4] = ["MB", "SB", "BSH", "SAB"];
pub const MAKS_JUDUL_PROJEK: usize = 160;
pub const MAKS_DESKRIPSI_PROJEK: usize = 500;
pub const MAKS_CATATAN_PROSES: usize = 400;
pub const MAKS_SUB_ELEMEN_PROJEK: usize = 12;

const DIMENSI_BAWAAN_JSON: &str =
    include_str!("../../../src/lib/validations/dimensi-kokurikuler-bawaan.json");

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct SubElemenKokurikuler {
    pub kode: String,
    pub rumusan: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ElemenKokurikuler {
    pub kode_elemen: String,
    pub nama_elemen: String,
    pub sub_elemen: Vec<SubElemenKokurikuler>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DimensiKokurikuler {
    pub kode_dimensi: String,
    pub nama_dimensi: String,
    pub elemen: Vec<ElemenKokurikuler>,
}

pub fn dimensi_bawaan() -> Vec<DimensiKokurikuler> {
    serde_json::from_str(DIMENSI_BAWAAN_JSON).expect("dimensi-kokurikuler-bawaan.json tidak valid")
}

pub fn semua_kode_sub_elemen_sah() -> HashSet<String> {
    let mut set = HashSet::new();
    for dim in dimensi_bawaan() {
        for el in dim.elemen {
            for sub in el.sub_elemen {
                set.insert(sub.kode);
            }
        }
    }
    set
}

pub fn id_kokurikuler_nilai(id_projek: &str, id_siswa: &str) -> String {
    format!("kkn-{}-{}", id_projek.trim(), id_siswa.trim())
}

pub fn validasi_sub_elemen_projek(kode_list: &[String]) -> Result<Vec<String>, String> {
    let sah = semua_kode_sub_elemen_sah();
    let mut bersih = Vec::new();
    let mut unik = HashSet::new();
    for raw in kode_list {
        let kode = raw.trim();
        if kode.is_empty() {
            continue;
        }
        if !sah.contains(kode) {
            return Err(format!(
                "Kode sub-elemen kokurikuler tidak dikenali: {kode}."
            ));
        }
        if unik.insert(kode.to_owned()) {
            bersih.push(kode.to_owned());
        }
    }
    if bersih.is_empty() {
        return Err("Pilih minimal 1 sub-elemen target projek.".to_owned());
    }
    if bersih.len() > MAKS_SUB_ELEMEN_PROJEK {
        return Err(format!(
            "Maksimal {MAKS_SUB_ELEMEN_PROJEK} sub-elemen per projek."
        ));
    }
    Ok(bersih)
}

pub fn validasi_capaian_json(
    capaian: &serde_json::Map<String, Value>,
    sub_elemen_target: &[String],
) -> Result<serde_json::Map<String, Value>, String> {
    let target_set: HashSet<&str> = sub_elemen_target.iter().map(String::as_str).collect();
    let mut hasil = serde_json::Map::new();
    for (raw_kode, raw_val) in capaian {
        let kode = raw_kode.trim();
        let val = raw_val.as_str().unwrap_or("").trim();
        if kode.is_empty() || val.is_empty() {
            continue;
        }
        if !target_set.contains(kode) {
            return Err(format!("Sub-elemen '{kode}' bukan target projek ini."));
        }
        if !SKALA_KOKURIKULER.contains(&val) {
            return Err(format!(
                "Skala capaian kokurikuler harus MB, SB, BSH, atau SAB (diterima: {val})."
            ));
        }
        hasil.insert(kode.to_owned(), Value::String(val.to_owned()));
    }
    Ok(hasil)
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

pub fn list_dimensions() -> Value {
    json!({ "items": dimensi_bawaan() })
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProjekFilter {
    pub id_tahun_ajaran: String,
    pub semester: String,
    #[serde(default)]
    pub id_rombel: Option<String>,
    #[serde(default)]
    pub id_unit: Option<String>,
}

pub fn list_projects(
    state: &MobileState,
    _operator: &OperatorUser,
    raw_filter: Value,
) -> Result<Value, CommandError> {
    let filter: ProjekFilter =
        serde_json::from_value(raw_filter).map_err(|_| invalid("Filter projek tidak valid."))?;
    let ta = filter.id_tahun_ajaran.trim();
    let sem = filter.semester.trim();
    if ta.is_empty() || !matches!(sem, "Ganjil" | "Genap") {
        return Err(invalid("Tahun ajaran dan semester wajib diisi."));
    }
    let rombel = filter
        .id_rombel
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let unit = filter
        .id_unit
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);

    let connection = storage::database(&state.data_dir)?;
    let mut stmt = connection
        .prepare(
            "SELECT p.id_projek, p.id_tahun_ajaran, p.semester, p.id_unit, p.id_rombel,
                    p.fase, p.tema, p.judul, p.deskripsi, p.id_koordinator,
                    p.sub_elemen_json, p.urutan, p.is_aktif, p.created_at, p.updated_at,
                    (SELECT COUNT(*) FROM kokurikuler_nilai n WHERE n.id_projek = p.id_projek) AS jumlah_dinilai
             FROM kokurikuler_projek p
             WHERE p.id_tahun_ajaran = ?1
               AND p.semester = ?2
               AND (?3 IS NULL OR p.id_rombel = ?3)
               AND (?4 IS NULL OR p.id_unit = ?4)
             ORDER BY p.urutan ASC, p.created_at ASC
             LIMIT 200;",
        )
        .map_err(db_error)?;
    let rows = stmt
        .query_map(params![ta, sem, rombel, unit], |row| {
            let sub_raw: String = row.get(10)?;
            let sub_elemen: Vec<String> = serde_json::from_str(&sub_raw).unwrap_or_default();
            Ok(json!({
                "id_projek": row.get::<_, String>(0)?,
                "id_tahun_ajaran": row.get::<_, String>(1)?,
                "semester": row.get::<_, String>(2)?,
                "id_unit": row.get::<_, Option<String>>(3)?,
                "id_rombel": row.get::<_, String>(4)?,
                "fase": row.get::<_, Option<String>>(5)?,
                "tema": row.get::<_, String>(6)?,
                "judul": row.get::<_, String>(7)?,
                "deskripsi": row.get::<_, Option<String>>(8)?,
                "id_koordinator": row.get::<_, Option<String>>(9)?,
                "sub_elemen": sub_elemen,
                "urutan": row.get::<_, i64>(11)?,
                "is_aktif": row.get::<_, i64>(12)?,
                "created_at": row.get::<_, String>(13)?,
                "updated_at": row.get::<_, String>(14)?,
                "jumlah_dinilai": row.get::<_, i64>(15)?,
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
pub struct SimpanProjekDraft {
    #[serde(default)]
    pub id_projek: Option<String>,
    pub id_tahun_ajaran: String,
    pub semester: String,
    #[serde(default)]
    pub id_unit: Option<String>,
    pub id_rombel: String,
    #[serde(default)]
    pub fase: Option<String>,
    pub tema: String,
    pub judul: String,
    #[serde(default)]
    pub deskripsi: Option<String>,
    #[serde(default)]
    pub id_koordinator: Option<String>,
    pub sub_elemen: Vec<String>,
    #[serde(default)]
    pub urutan: i64,
    #[serde(default = "default_true")]
    pub is_aktif: bool,
}

fn default_true() -> bool {
    true
}

pub fn save_project(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanProjekDraft = serde_json::from_value(raw_draft)
        .map_err(|_| invalid("Data projek kokurikuler tidak valid."))?;
    let ta = draft.id_tahun_ajaran.trim().to_owned();
    let sem = draft.semester.trim().to_owned();
    let id_rombel = draft.id_rombel.trim().to_owned();
    let tema = draft.tema.trim().to_owned();
    let judul = draft.judul.trim().to_owned();
    if ta.is_empty() || !matches!(sem.as_str(), "Ganjil" | "Genap") || id_rombel.is_empty() {
        return Err(invalid("Tahun ajaran, semester, dan rombel wajib diisi."));
    }
    if tema.is_empty() || tema.chars().count() > 120 {
        return Err(invalid("Tema projek wajib diisi (maksimal 120 karakter)."));
    }
    if judul.is_empty() || judul.chars().count() > MAKS_JUDUL_PROJEK {
        return Err(invalid(format!(
            "Judul projek wajib diisi (maksimal {MAKS_JUDUL_PROJEK} karakter)."
        )));
    }
    let deskripsi = draft
        .deskripsi
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    if let Some(d) = deskripsi.as_deref() {
        if d.chars().count() > MAKS_DESKRIPSI_PROJEK {
            return Err(invalid(format!(
                "Deskripsi projek maksimal {MAKS_DESKRIPSI_PROJEK} karakter."
            )));
        }
    }
    let fase = draft
        .fase
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    if let Some(f) = fase.as_deref() {
        if !matches!(f, "Fondasi" | "A" | "B" | "C" | "D" | "E" | "F") {
            return Err(invalid("Fase projek tidak valid."));
        }
    }
    let sub_elemen = validasi_sub_elemen_projek(&draft.sub_elemen).map_err(invalid)?;
    let sub_elemen_json =
        serde_json::to_string(&sub_elemen).map_err(|_| CommandError::internal())?;

    let mut connection = storage::database(&state.data_dir)?;
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;

    let mut id_koordinator = draft
        .id_koordinator
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    if !semua_guru(operator) && id_koordinator.is_none() {
        let id_guru = operator
            .id_karyawan
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| forbidden(PESAN_GURU_BELUM_TERTAUT))?;
        id_koordinator = Some(id_guru.to_owned());
    }

    let id_unit = draft
        .id_unit
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    let is_aktif_int: i64 = if draft.is_aktif { 1 } else { 0 };
    let id_projek = draft
        .id_projek
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| new_id("kkp-"));

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;

    let existing_koord: Option<Option<String>> = tx
        .query_row(
            "SELECT id_koordinator FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;",
            params![id_projek],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_error)?;
    if let Some(koord_opt) = existing_koord {
        if !semua_guru(operator) {
            let id_guru = operator
                .id_karyawan
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .ok_or_else(|| forbidden(PESAN_GURU_BELUM_TERTAUT))?;
            if let Some(koord) = koord_opt.as_deref() {
                if !koord.is_empty() && koord != id_guru {
                    return Err(forbidden(
                        "Projek kokurikuler ini dikelola oleh koordinator lain.",
                    ));
                }
            }
        }
    }

    tx.execute(
        "INSERT INTO kokurikuler_projek (
            id_projek, id_tahun_ajaran, semester, id_unit, id_rombel, fase,
            tema, judul, deskripsi, id_koordinator, sub_elemen_json, urutan,
            is_aktif, created_by, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15)
        ON CONFLICT(id_projek) DO UPDATE SET
            id_unit = excluded.id_unit,
            id_rombel = excluded.id_rombel,
            fase = excluded.fase,
            tema = excluded.tema,
            judul = excluded.judul,
            deskripsi = excluded.deskripsi,
            id_koordinator = excluded.id_koordinator,
            sub_elemen_json = excluded.sub_elemen_json,
            urutan = excluded.urutan,
            is_aktif = excluded.is_aktif,
            updated_at = excluded.updated_at;",
        params![
            id_projek,
            ta,
            sem,
            id_unit,
            id_rombel,
            fase,
            tema,
            judul,
            deskripsi,
            id_koordinator,
            sub_elemen_json,
            draft.urutan,
            is_aktif_int,
            operator.username,
            now
        ],
    )
    .map_err(db_error)?;

    sync::enqueue(
        &tx,
        &client_id,
        "cocurricular-project",
        "save",
        &id_projek,
        &json!({
            "id_projek": id_projek,
            "id_tahun_ajaran": ta,
            "semester": sem,
            "id_unit": id_unit,
            "id_rombel": id_rombel,
            "fase": fase,
            "tema": tema,
            "judul": judul,
            "deskripsi": deskripsi,
            "id_koordinator": id_koordinator,
            "sub_elemen_json": sub_elemen_json,
            "urutan": draft.urutan,
            "is_aktif": is_aktif_int,
            "created_by": operator.username,
            "created_at": now,
            "updated_at": now,
        }),
        None,
    )?;

    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true, "id_projek": id_projek }))
}

pub fn delete_project(
    state: &MobileState,
    operator: &OperatorUser,
    id_projek: &str,
) -> Result<Value, CommandError> {
    let id = id_projek.trim();
    if id.is_empty() {
        return Err(invalid("ID projek wajib diisi."));
    }
    let mut connection = storage::database(&state.data_dir)?;
    let row: Option<(String, String, Option<String>)> = connection
        .query_row(
            "SELECT id_tahun_ajaran, semester, id_koordinator FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(db_error)?;
    let Some((ta, sem, koord_opt)) = row else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Projek kokurikuler tidak ditemukan.",
        ));
    };
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;
    if !semua_guru(operator) {
        let id_guru = operator
            .id_karyawan
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| forbidden(PESAN_GURU_BELUM_TERTAUT))?;
        if let Some(koord) = koord_opt.as_deref() {
            if !koord.is_empty() && koord != id_guru {
                return Err(forbidden(
                    "Projek kokurikuler ini dikelola oleh koordinator lain.",
                ));
            }
        }
    }

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    tx.execute(
        "DELETE FROM kokurikuler_nilai WHERE id_projek = ?1;",
        params![id],
    )
    .map_err(db_error)?;
    tx.execute(
        "DELETE FROM kokurikuler_projek WHERE id_projek = ?1;",
        params![id],
    )
    .map_err(db_error)?;
    sync::enqueue(
        &tx,
        &client_id,
        "cocurricular-project",
        "delete",
        id,
        &json!({ "id_projek": id }),
        None,
    )?;
    tx.commit().map_err(db_error)?;
    Ok(json!({ "sukses": true }))
}

pub fn get_project_scores(
    state: &MobileState,
    _operator: &OperatorUser,
    id_projek: &str,
) -> Result<Value, CommandError> {
    let id = id_projek.trim();
    if id.is_empty() {
        return Err(invalid("ID projek wajib diisi."));
    }
    let connection = storage::database(&state.data_dir)?;
    let projek = connection
        .query_row(
            "SELECT id_projek, id_tahun_ajaran, semester, id_unit, id_rombel, fase,
                    tema, judul, deskripsi, id_koordinator, sub_elemen_json, urutan,
                    is_aktif, created_at, updated_at
             FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;",
            params![id],
            |row| {
                let sub_raw: String = row.get(10)?;
                let sub_elemen: Vec<String> = serde_json::from_str(&sub_raw).unwrap_or_default();
                Ok(json!({
                    "id_projek": row.get::<_, String>(0)?,
                    "id_tahun_ajaran": row.get::<_, String>(1)?,
                    "semester": row.get::<_, String>(2)?,
                    "id_unit": row.get::<_, Option<String>>(3)?,
                    "id_rombel": row.get::<_, String>(4)?,
                    "fase": row.get::<_, Option<String>>(5)?,
                    "tema": row.get::<_, String>(6)?,
                    "judul": row.get::<_, String>(7)?,
                    "deskripsi": row.get::<_, Option<String>>(8)?,
                    "id_koordinator": row.get::<_, Option<String>>(9)?,
                    "sub_elemen": sub_elemen,
                    "urutan": row.get::<_, i64>(11)?,
                    "is_aktif": row.get::<_, i64>(12)?,
                    "created_at": row.get::<_, String>(13)?,
                    "updated_at": row.get::<_, String>(14)?,
                    "jumlah_dinilai": 0
                }))
            },
        )
        .optional()
        .map_err(db_error)?
        .ok_or_else(|| CommandError::new("NOT_FOUND", "Projek kokurikuler tidak ditemukan."))?;

    let id_rombel = projek
        .get("id_rombel")
        .and_then(Value::as_str)
        .unwrap_or("");

    let mut nilai_map: HashMap<String, (String, Value, Option<String>, String)> = HashMap::new();
    let mut nstmt = connection
        .prepare(
            "SELECT id_nilai_projek, id_siswa, capaian_json, catatan_proses, updated_at
             FROM kokurikuler_nilai
             WHERE id_projek = ?1
             LIMIT 300;",
        )
        .map_err(db_error)?;
    let nrows = nstmt
        .query_map(params![id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, String>(4)?,
            ))
        })
        .map_err(db_error)?;
    for row in nrows {
        let (id_np, id_siswa, cap_raw, catatan, updated_at) = row.map_err(db_error)?;
        let cap_val: Value = serde_json::from_str(&cap_raw).unwrap_or_else(|_| json!({}));
        nilai_map.insert(id_siswa, (id_np, cap_val, catatan, updated_at));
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
        .query_map(params![id_rombel], |r| {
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
        let existing = nilai_map.get(&id_siswa);
        items.push(json!({
            "id_siswa": id_siswa,
            "nis": nis,
            "nama_lengkap": nama,
            "id_nilai_projek": existing.map(|e| e.0.clone()),
            "capaian": existing.map(|e| e.1.clone()).unwrap_or_else(|| json!({})),
            "catatan_proses": existing.and_then(|e| e.2.clone()),
            "updated_at": existing.map(|e| e.3.clone()),
        }));
    }

    Ok(json!({ "projek": projek, "items": items }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NilaiProjekItemDraft {
    pub id_siswa: String,
    pub capaian: serde_json::Map<String, Value>,
    #[serde(default)]
    pub catatan_proses: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SimpanNilaiProjekBatchDraft {
    pub id_projek: String,
    pub items: Vec<NilaiProjekItemDraft>,
}

pub fn save_project_scores(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    let draft: SimpanNilaiProjekBatchDraft = serde_json::from_value(raw_draft)
        .map_err(|_| invalid("Data capaian kokurikuler tidak valid."))?;
    let id_projek = draft.id_projek.trim();
    if id_projek.is_empty() || draft.items.len() > 200 {
        return Err(invalid(
            "ID projek wajib diisi dan maksimal 200 siswa per simpan.",
        ));
    }

    let mut connection = storage::database(&state.data_dir)?;
    let row: Option<(String, String, Option<String>, String)> = connection
        .query_row(
            "SELECT id_tahun_ajaran, semester, id_koordinator, sub_elemen_json
             FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;",
            params![id_projek],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(db_error)?;
    let Some((ta, sem, koord_opt, sub_raw)) = row else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Projek kokurikuler tidak ditemukan.",
        ));
    };
    cek_kunci_semester_lokal(&connection, operator, &ta, &sem)?;
    if !semua_guru(operator) {
        let id_guru = operator
            .id_karyawan
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| forbidden(PESAN_GURU_BELUM_TERTAUT))?;
        if let Some(koord) = koord_opt.as_deref() {
            if !koord.is_empty() && koord != id_guru {
                return Err(forbidden(
                    "Projek kokurikuler ini dikelola oleh koordinator lain.",
                ));
            }
        }
    }
    let sub_target: Vec<String> = serde_json::from_str(&sub_raw).unwrap_or_default();

    let mut siap = Vec::with_capacity(draft.items.len());
    for item in &draft.items {
        let id_siswa = item.id_siswa.trim();
        if id_siswa.is_empty() {
            return Err(invalid("ID siswa wajib diisi."));
        }
        let valid_cap = validasi_capaian_json(&item.capaian, &sub_target).map_err(invalid)?;
        let catatan = item
            .catatan_proses
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
        if let Some(c) = catatan.as_deref() {
            if c.chars().count() > MAKS_CATATAN_PROSES {
                return Err(invalid(format!(
                    "Catatan proses maksimal {MAKS_CATATAN_PROSES} karakter."
                )));
            }
        }
        siap.push((
            id_kokurikuler_nilai(id_projek, id_siswa),
            id_siswa.to_owned(),
            serde_json::to_string(&valid_cap).map_err(|_| CommandError::internal())?,
            catatan,
        ));
    }

    let client_id = sync::ensure_client_id(state)?;
    let tx = connection.transaction().map_err(db_error)?;
    let now: String = tx
        .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
        .map_err(db_error)?;

    let mut tersimpan = 0usize;
    for (id_np, id_siswa, cap_json, catatan) in siap {
        tx.execute(
            "INSERT INTO kokurikuler_nilai (
                id_nilai_projek, id_projek, id_siswa, capaian_json, catatan_proses,
                updated_by, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
            ON CONFLICT(id_nilai_projek) DO UPDATE SET
                capaian_json = excluded.capaian_json,
                catatan_proses = excluded.catatan_proses,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at;",
            params![
                id_np,
                id_projek,
                id_siswa,
                cap_json,
                catatan,
                operator.username,
                now
            ],
        )
        .map_err(db_error)?;

        sync::enqueue(
            &tx,
            &client_id,
            "cocurricular-score",
            "save",
            &id_np,
            &json!({
                "id_nilai_projek": id_np,
                "id_projek": id_projek,
                "id_siswa": id_siswa,
                "capaian_json": cap_json,
                "catatan_proses": catatan,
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

// ── Helper Cloud Push untuk `turso.rs` ─────────────────────────────────────

pub const CLOUD_UPSERT_PROJEK_SQL: &str = "INSERT INTO kokurikuler_projek (
    id_projek, id_tahun_ajaran, semester, id_unit, id_rombel, fase,
    tema, judul, deskripsi, id_koordinator, sub_elemen_json, urutan,
    is_aktif, created_by, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_projek) DO UPDATE SET
    id_unit = excluded.id_unit,
    id_rombel = excluded.id_rombel,
    fase = excluded.fase,
    tema = excluded.tema,
    judul = excluded.judul,
    deskripsi = excluded.deskripsi,
    id_koordinator = excluded.id_koordinator,
    sub_elemen_json = excluded.sub_elemen_json,
    urutan = excluded.urutan,
    is_aktif = excluded.is_aktif,
    updated_at = excluded.updated_at;";

pub fn cloud_projek_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_projek")
        .and_then(Value::as_str)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(entity_key);
    let ta = row.get("id_tahun_ajaran").and_then(Value::as_str)?;
    let sem = row.get("semester").and_then(Value::as_str)?;
    let rombel = row.get("id_rombel").and_then(Value::as_str)?;
    let tema = row.get("tema").and_then(Value::as_str)?;
    let judul = row.get("judul").and_then(Value::as_str)?;
    let sub_json = row.get("sub_elemen_json").and_then(Value::as_str)?;
    if id.trim().is_empty() || !matches!(sem, "Ganjil" | "Genap") {
        return None;
    }
    Some(vec![
        json!(id),
        json!(ta),
        json!(sem),
        json!(row.get("id_unit").and_then(Value::as_str)),
        json!(rombel),
        json!(row.get("fase").and_then(Value::as_str)),
        json!(tema),
        json!(judul),
        json!(row.get("deskripsi").and_then(Value::as_str)),
        json!(row.get("id_koordinator").and_then(Value::as_str)),
        json!(sub_json),
        json!(row.get("urutan").and_then(Value::as_i64).unwrap_or(0)),
        json!(row.get("is_aktif").and_then(Value::as_i64).unwrap_or(1)),
        json!(row.get("created_by").and_then(Value::as_str)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

pub const CLOUD_UPSERT_NILAI_PROJEK_SQL: &str = "INSERT INTO kokurikuler_nilai (
    id_nilai_projek, id_projek, id_siswa, capaian_json, catatan_proses,
    updated_by, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))
ON CONFLICT(id_nilai_projek) DO UPDATE SET
    capaian_json = excluded.capaian_json,
    catatan_proses = excluded.catatan_proses,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;";

pub fn cloud_nilai_projek_values(row: &Value, entity_key: &str) -> Option<Vec<Value>> {
    let id = row
        .get("id_nilai_projek")
        .and_then(Value::as_str)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or(entity_key);
    let id_projek = row.get("id_projek").and_then(Value::as_str)?;
    let id_siswa = row.get("id_siswa").and_then(Value::as_str)?;
    let capaian_json = row.get("capaian_json").and_then(Value::as_str)?;
    if id.trim().is_empty() {
        return None;
    }
    Some(vec![
        json!(id),
        json!(id_projek),
        json!(id_siswa),
        json!(capaian_json),
        json!(row.get("catatan_proses").and_then(Value::as_str)),
        json!(row.get("updated_by").and_then(Value::as_str)),
        json!(row.get("created_at").and_then(Value::as_str)),
        json!(row.get("updated_at").and_then(Value::as_str)),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dimensi_bawaan_terdiri_dari_6_dimensi_p5() {
        let dims = dimensi_bawaan();
        assert_eq!(dims.len(), 6);
        let sah = semua_kode_sub_elemen_sah();
        assert!(sah.contains("D1.E1.S1"));
        assert!(sah.contains("D6.E2.S2"));
    }

    #[test]
    fn validasi_sub_elemen_dan_capaian_vektor_kembar() {
        let valid = validasi_sub_elemen_projek(&[
            "D1.E1.S1".to_owned(),
            "D3.E1.S1".to_owned(),
            "D1.E1.S1".to_owned(),
        ])
        .expect("harus valid");
        assert_eq!(valid, vec!["D1.E1.S1", "D3.E1.S1"]);

        assert!(validasi_sub_elemen_projek(&["D9.E9.S9".to_owned()]).is_err());
        assert!(validasi_sub_elemen_projek(&[]).is_err());

        let mut map = serde_json::Map::new();
        map.insert("D1.E1.S1".to_owned(), json!("BSH"));
        map.insert("D3.E1.S1".to_owned(), json!("SAB"));
        let ok_cap = validasi_capaian_json(&map, &valid).expect("capaian sah");
        assert_eq!(ok_cap.get("D1.E1.S1").and_then(Value::as_str), Some("BSH"));

        let mut bad_scale = serde_json::Map::new();
        bad_scale.insert("D1.E1.S1".to_owned(), json!("A+"));
        assert!(validasi_capaian_json(&bad_scale, &valid).is_err());

        let mut bad_sub = serde_json::Map::new();
        bad_sub.insert("D6.E1.S1".to_owned(), json!("MB"));
        assert!(validasi_capaian_json(&bad_sub, &valid).is_err());
        assert_eq!(id_kokurikuler_nilai("kkp-1", "sis-2"), "kkn-kkp-1-sis-2");
    }
}
