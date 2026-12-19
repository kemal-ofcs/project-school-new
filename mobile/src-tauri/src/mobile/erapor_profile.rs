// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/erapor_profile.rs`.

//! Profil Mapper Ekspor e-Rapor 4 Jenjang (Fase 3B, FR-26),
//! cermin `src/lib/validations/erapor-profile.ts` & `src/lib/services/erapor-profile.ts`.

use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

use super::models::{CommandError, OperatorUser};
use super::storage;
use super::sync;
use super::MobileState;

fn invalid(message: impl Into<String>) -> CommandError {
    CommandError::new("INVALID_ARGUMENT", message)
}

const E_RAPOR_PROFILES_JSON: &str =
    include_str!("../../../src/lib/validations/erapor-profiles-bawaan.json");

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KolomProfileErapor {
    pub judul: String,
    pub sumber: String,
    pub tipe: String,
    pub lebar: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EraporProfileConfig {
    pub nama_sheet: String,
    pub baris_header: i64,
    pub baris_mulai_data: i64,
    pub maks_karakter_deskripsi: i64,
    pub prefix_rows: Vec<Vec<String>>,
    pub kolom: Vec<KolomProfileErapor>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RawSeedProfile {
    kode_profile: String,
    nama_profile: String,
    jenjang: String,
    versi_template: String,
    nama_sheet: String,
    baris_header: i64,
    baris_mulai_data: i64,
    maks_karakter_deskripsi: i64,
    prefix_rows: Vec<Vec<String>>,
    kolom: Vec<KolomProfileErapor>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EraporExportProfileItem {
    pub id_profile: String,
    pub kode_profile: String,
    pub nama_profile: String,
    pub jenjang: String,
    pub versi_template: String,
    pub nama_sheet: String,
    pub baris_header: i64,
    pub baris_mulai_data: i64,
    pub maks_karakter_deskripsi: i64,
    pub prefix_rows: Vec<Vec<String>>,
    pub kolom: Vec<KolomProfileErapor>,
    pub is_bawaan: i64,
    pub is_aktif: i64,
    pub updated_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

pub fn id_profile_erapor(kode: &str) -> String {
    format!("erp-{}", kode.trim())
}

pub fn default_erapor_profiles() -> Vec<EraporExportProfileItem> {
    let raw: Vec<RawSeedProfile> =
        serde_json::from_str(E_RAPOR_PROFILES_JSON).unwrap_or_default();
    raw.into_iter()
        .map(|item| EraporExportProfileItem {
            id_profile: id_profile_erapor(&item.kode_profile),
            kode_profile: item.kode_profile,
            nama_profile: item.nama_profile,
            jenjang: item.jenjang,
            versi_template: item.versi_template,
            nama_sheet: item.nama_sheet,
            baris_header: item.baris_header,
            baris_mulai_data: item.baris_mulai_data,
            maks_karakter_deskripsi: item.maks_karakter_deskripsi,
            prefix_rows: item.prefix_rows,
            kolom: item.kolom,
            is_bawaan: 1,
            is_aktif: 1,
            updated_by: None,
            created_at: String::new(),
            updated_at: String::new(),
        })
        .collect()
}

pub fn pilih_profil_untuk_jenjang<'a>(
    profiles: &'a [EraporExportProfileItem],
    jenjang: Option<&str>,
) -> Option<&'a EraporExportProfileItem> {
    let j = jenjang.unwrap_or("").trim().to_uppercase();
    if matches!(j.as_str(), "SD" | "SMP" | "SMA" | "SMK") {
        if let Some(found) = profiles.iter().find(|p| p.is_aktif == 1 && p.jenjang == j) {
            return Some(found);
        }
    }
    profiles
        .iter()
        .find(|p| p.is_aktif == 1 && p.kode_profile == "erapor_generik_v1")
        .or_else(|| profiles.iter().find(|p| p.is_aktif == 1 && p.jenjang == "UMUM"))
        .or_else(|| profiles.iter().find(|p| p.is_aktif == 1))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SaveEraporProfileInput {
    pub id_profile: Option<String>,
    pub kode_profile: String,
    pub nama_profile: String,
    pub jenjang: String,
    pub versi_template: Option<String>,
    pub is_aktif: Option<Value>,
    pub config: EraporProfileConfig,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeleteEraporProfileInput {
    pub id_profile: String,
}

pub fn validate_erapor_profile_draft(
    raw: Value,
) -> Result<(SaveEraporProfileInput, String, String, i64), String> {
    let parsed: SaveEraporProfileInput =
        serde_json::from_value(raw).map_err(|_| "Data profil mapper e-Rapor tidak valid.".to_owned())?;
    let kode = parsed.kode_profile.trim();
    if kode.chars().count() < 2
        || kode.chars().count() > 64
        || !kode.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err("Kode profil hanya boleh berisi huruf, angka, dan garis bawah.".to_owned());
    }
    let nama = parsed.nama_profile.trim();
    if nama.chars().count() < 2 || nama.chars().count() > 120 {
        return Err("Nama profil wajib diisi (2-120 karakter).".to_owned());
    }
    if !matches!(
        parsed.jenjang.trim(),
        "SD" | "SMP" | "SMA" | "SMK" | "UMUM"
    ) {
        return Err("Jenjang profil e-Rapor tidak valid.".to_owned());
    }
    if parsed.config.nama_sheet.trim().is_empty() || parsed.config.nama_sheet.chars().count() > 31 {
        return Err("Nama sheet wajib diisi (maksimal 31 karakter).".to_owned());
    }
    if parsed.config.kolom.is_empty() {
        return Err("Profil mapper wajib memiliki minimal 1 kolom.".to_owned());
    }
    if parsed.config.baris_mulai_data <= parsed.config.baris_header {
        return Err("Baris mulai data harus lebih besar dari baris header.".to_owned());
    }
    if parsed.config.prefix_rows.len() as i64 >= parsed.config.baris_header {
        return Err(
            "Jumlah baris pengantar harus lebih sedikit dari nomor baris header.".to_owned(),
        );
    }

    let id_profile = parsed
        .id_profile
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| id_profile_erapor(kode));
    let config_json =
        serde_json::to_string(&parsed.config).map_err(|_| "Gagal menyusun JSON konfigurasi.".to_owned())?;
    let is_aktif = match parsed.is_aktif.as_ref() {
        Some(Value::Bool(false)) => 0,
        Some(Value::Number(n)) if n.as_i64() == Some(0) => 0,
        _ => 1,
    };

    Ok((parsed, id_profile, config_json, is_aktif))
}

pub fn list_erapor_profiles(state: &MobileState) -> Result<Value, CommandError> {
    let connection = storage::database(&state.data_dir)?;
    let bawaan = default_erapor_profiles();
    let mut by_kode: BTreeMap<String, EraporExportProfileItem> = BTreeMap::new();
    for item in bawaan {
        by_kode.insert(item.kode_profile.clone(), item);
    }

    let mut stmt = connection
        .prepare(
            "SELECT id_profile, kode_profile, nama_profile, jenjang, versi_template,
                    config_json, is_bawaan, is_aktif, updated_by, created_at, updated_at
             FROM erapor_export_profile
             ORDER BY jenjang ASC, kode_profile ASC
             LIMIT 100;",
        )
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;

    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, i64>(6)?,
                row.get::<_, i64>(7)?,
                row.get::<_, Option<String>>(8)?,
                row.get::<_, String>(9)?,
                row.get::<_, String>(10)?,
            ))
        })
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;

    for row in rows {
        let (
            id_profile,
            kode_profile,
            nama_profile,
            jenjang,
            versi_template,
            config_json,
            is_bawaan,
            is_aktif,
            updated_by,
            created_at,
            updated_at,
        ) = row.map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
        if let Ok(cfg) = serde_json::from_str::<EraporProfileConfig>(&config_json) {
            by_kode.insert(
                kode_profile.clone(),
                EraporExportProfileItem {
                    id_profile,
                    kode_profile,
                    nama_profile,
                    jenjang,
                    versi_template,
                    nama_sheet: cfg.nama_sheet,
                    baris_header: cfg.baris_header,
                    baris_mulai_data: cfg.baris_mulai_data,
                    maks_karakter_deskripsi: cfg.maks_karakter_deskripsi,
                    prefix_rows: cfg.prefix_rows,
                    kolom: cfg.kolom,
                    is_bawaan,
                    is_aktif,
                    updated_by,
                    created_at,
                    updated_at,
                },
            );
        }
    }

    let items: Vec<EraporExportProfileItem> = by_kode.into_values().collect();
    Ok(json!({ "items": items }))
}

pub async fn save_erapor_profile(
    state: &MobileState,
    operator: &OperatorUser,
    raw_draft: Value,
) -> Result<Value, CommandError> {
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "FORBIDDEN",
            "Hanya Superadmin yang berwenang memperbarui profil mapper e-Rapor.",
        ));
    }
    let (draft, id_profile_raw, config_json, is_aktif) =
        validate_erapor_profile_draft(raw_draft).map_err(invalid)?;
    let kode = draft.kode_profile.trim().to_owned();
    let is_bawaan = if default_erapor_profiles()
        .iter()
        .any(|b| b.kode_profile == kode)
    {
        1
    } else {
        0
    };
    let id_profile = if is_bawaan == 1 {
        id_profile_erapor(&kode)
    } else {
        id_profile_raw
    };
    let versi = draft
        .versi_template
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("2026")
        .to_owned();
    let client_id = sync::ensure_client_id(state)?;
    {
        let mut connection = storage::database(&state.data_dir)?;
        let tx = connection
            .transaction()
            .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
        let now: String = tx
            .query_row("SELECT datetime('now', '+7 hours');", [], |r| r.get(0))
            .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
        tx.execute(
            "INSERT INTO erapor_export_profile (
                id_profile, kode_profile, nama_profile, jenjang, versi_template,
                config_json, is_bawaan, is_aktif, updated_by, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
             ON CONFLICT(id_profile) DO UPDATE SET
                kode_profile = excluded.kode_profile,
                nama_profile = excluded.nama_profile,
                jenjang = excluded.jenjang,
                versi_template = excluded.versi_template,
                config_json = excluded.config_json,
                is_bawaan = excluded.is_bawaan,
                is_aktif = excluded.is_aktif,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at;",
            params![
                id_profile,
                kode,
                draft.nama_profile.trim(),
                draft.jenjang.trim(),
                versi,
                config_json,
                is_bawaan,
                is_aktif,
                operator.username,
                now,
            ],
        )
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;

        let payload = json!({
            "id_profile": id_profile,
            "kode_profile": kode,
            "nama_profile": draft.nama_profile.trim(),
            "jenjang": draft.jenjang.trim(),
            "versi_template": versi,
            "config_json": config_json,
            "is_bawaan": is_bawaan,
            "is_aktif": is_aktif,
            "updated_by": operator.username,
            "created_at": now,
            "updated_at": now,
        });
        sync::enqueue(
            &tx,
            &client_id,
            "erapor-profile",
            "save",
            &id_profile,
            &payload,
            None,
        )?;
        tx.commit()
            .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
    }

    if let Ok(turso) = state.get_turso_client() {
        let id_log = format!("ral-{}", sync::new_local_id());
        let _ = turso
            .query_one(
                "INSERT INTO rapor_audit_log (
                    id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel,
                    versi, aksi, aktor, alasan, waktu_wib
                 ) VALUES (?1, NULL, 'GLOBAL', 'Ganjil', ?2, NULL, 'update_erapor_mapper', ?3, ?4, datetime('now', '+7 hours'));",
                vec![
                    json!(id_log),
                    json!(kode),
                    json!(operator.username),
                    json!(format!("Memperbarui profil mapper {} ({})", kode, draft.jenjang.trim())),
                ],
            )
            .await;
    }

    Ok(json!({ "sukses": true, "id_profile": id_profile }))
}

pub fn delete_erapor_profile(
    state: &MobileState,
    operator: &OperatorUser,
    raw_body: Value,
) -> Result<Value, CommandError> {
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "FORBIDDEN",
            "Hanya Superadmin yang berwenang menghapus profil mapper e-Rapor.",
        ));
    }
    let body: DeleteEraporProfileInput = serde_json::from_value(raw_body)
        .map_err(|_| invalid("ID profil mapper tidak valid."))?;
    let id_profile = body.id_profile.trim();
    if id_profile.is_empty() {
        return Err(invalid("ID profil mapper tidak valid."));
    }

    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let tx = connection
        .transaction()
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
    let affected = tx
        .execute(
            "DELETE FROM erapor_export_profile WHERE id_profile = ?1;",
            params![id_profile],
        )
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
    if affected == 0 {
        return Err(invalid(
            "Profil bawaan tidak dapat dihapus (hanya profil kustom yang dapat dihapus).",
        ));
    }
    sync::enqueue(
        &tx,
        &client_id,
        "erapor-profile",
        "delete",
        id_profile,
        &json!({ "id_profile": id_profile }),
        None,
    )?;
    tx.commit()
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
    Ok(json!({ "sukses": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vektor_kembar_erapor_profile() {
        let list = default_erapor_profiles();
        let codes: Vec<&str> = list.iter().map(|p| p.kode_profile.as_str()).collect();
        assert_eq!(
            codes,
            vec![
                "erapor_sd_2026",
                "erapor_smp_2026",
                "erapor_sma_2026",
                "erapor_smk_2026",
                "erapor_generik_v1",
                "erapor_kemendikdasmen_2026",
            ]
        );
        assert_eq!(
            pilih_profil_untuk_jenjang(&list, Some("SMK")).map(|p| p.kode_profile.as_str()),
            Some("erapor_smk_2026")
        );
        assert_eq!(
            pilih_profil_untuk_jenjang(&list, Some("PAUD")).map(|p| p.kode_profile.as_str()),
            Some("erapor_generik_v1")
        );
        assert_eq!(
            pilih_profil_untuk_jenjang(&list, None).map(|p| p.kode_profile.as_str()),
            Some("erapor_generik_v1")
        );

        let bad_row = validate_erapor_profile_draft(json!({
            "kode_profile": "erapor_sd_custom",
            "nama_profile": "e-Rapor SD Kustom",
            "jenjang": "SD",
            "versi_template": "2026",
            "config": {
                "nama_sheet": "Nilai",
                "baris_header": 2,
                "baris_mulai_data": 2,
                "maks_karakter_deskripsi": 300,
                "prefix_rows": [["Header"]],
                "kolom": [{ "judul": "NISN", "sumber": "nisn", "tipe": "teks", "lebar": 14 }]
            }
        }));
        assert!(bad_row.is_err());

        let bad_code = validate_erapor_profile_draft(json!({
            "kode_profile": "invalid-code!",
            "nama_profile": "e-Rapor SD Kustom",
            "jenjang": "SD",
            "versi_template": "2026",
            "config": {
                "nama_sheet": "Nilai",
                "baris_header": 2,
                "baris_mulai_data": 3,
                "maks_karakter_deskripsi": 300,
                "prefix_rows": [["Header"]],
                "kolom": [{ "judul": "NISN", "sumber": "nisn", "tipe": "teks", "lebar": 14 }]
            }
        }));
        assert!(bad_code.is_err());

        let ok = validate_erapor_profile_draft(json!({
            "kode_profile": "erapor_sd_custom",
            "nama_profile": "e-Rapor SD Kustom",
            "jenjang": "SD",
            "versi_template": "2026",
            "config": {
                "nama_sheet": "Nilai",
                "baris_header": 2,
                "baris_mulai_data": 3,
                "maks_karakter_deskripsi": 300,
                "prefix_rows": [["Header"]],
                "kolom": [{ "judul": "NISN", "sumber": "nisn", "tipe": "teks", "lebar": 14 }]
            }
        }));
        assert_eq!(ok.unwrap().1, "erp-erapor_sd_custom");
    }
}
