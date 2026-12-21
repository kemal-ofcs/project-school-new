// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/siswa_kredensial.rs`.

//! Pengelolaan kredensial ujian siswa (`siswa_kredensial`, cloud-only, v81).
//!
//! Kembaran TS: `src/lib/validations/siswa-kredensial.ts` dan
//! `src/app/api/academic/student-credentials/route.ts`.

use serde_json::{json, Value};

use super::models::CommandError;
use super::turso::{Statement, TursoClient};

pub const SISWA_KREDENSIAL_STATUS_SQL: &str = "SELECT s.id_siswa, k.password_hash, k.updated_at FROM siswa_data s LEFT JOIN siswa_kredensial k ON k.id_siswa = s.id_siswa WHERE s.id_siswa = ?1 LIMIT 1;";
pub const SISWA_KREDENSIAL_CEK_SISWA_SQL: &str =
    "SELECT id_siswa FROM siswa_data WHERE id_siswa = ?1 LIMIT 1;";
pub const SISWA_KREDENSIAL_UPSERT_SQL: &str = "INSERT INTO siswa_kredensial (id_siswa, password_hash, changed_at, created_at, updated_at) VALUES (?1, ?2, NULL, datetime('now'), datetime('now')) ON CONFLICT(id_siswa) DO UPDATE SET password_hash = excluded.password_hash, changed_at = NULL, updated_at = datetime('now');";
pub const SISWA_KREDENSIAL_CABUT_SESI_SQL: &str = "UPDATE siswa_portal_session SET revoked_at = datetime('now'), revoked_reason = 'admin_reset' WHERE id_siswa = ?1 AND revoked_at IS NULL;";

const UKURAN_BATCH: usize = 50;

fn status_kredensial_siswa(has_hash: bool) -> &'static str {
    if has_hash {
        "terbit"
    } else {
        "belum_ada"
    }
}

pub async fn get_status(turso: &TursoClient, id_siswa: &str) -> Result<Value, CommandError> {
    let id = id_siswa.trim();
    if id.is_empty() {
        return Err(CommandError::new("VALIDATION_ERROR", "ID siswa wajib disertakan."));
    }
    turso.ensure_schema_current().await?;

    let hasil = turso
        .query_one(SISWA_KREDENSIAL_STATUS_SQL, vec![json!(id)])
        .await?;
    let baris = hasil
        .to_objects()
        .into_iter()
        .next()
        .ok_or_else(|| CommandError::new("NOT_FOUND", "Data siswa tidak ditemukan."))?;

    let has_hash = baris
        .get("password_hash")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.is_empty());
    let updated_at = baris
        .get("updated_at")
        .and_then(|v| v.as_str())
        .map(|s| s.to_owned());

    Ok(json!({
        "idSiswa": id,
        "status": status_kredensial_siswa(has_hash),
        "updatedAt": updated_at,
    }))
}

pub async fn reset_password(turso: &TursoClient, id_siswa: &str) -> Result<Value, CommandError> {
    let id = id_siswa.trim();
    if id.is_empty() {
        return Err(CommandError::new("VALIDATION_ERROR", "ID siswa wajib disertakan."));
    }
    turso.ensure_schema_current().await?;

    let cek = turso
        .query_one(SISWA_KREDENSIAL_CEK_SISWA_SQL, vec![json!(id)])
        .await?;
    if cek.to_objects().is_empty() {
        return Err(CommandError::new("NOT_FOUND", "Data siswa tidak ditemukan."));
    }

    let password = super::academic::password_wali_acak();
    let password_hash = super::turso::hash_password_pbkdf2(&password);

    turso
        .execute_atomic(vec![
            Statement::new(
                SISWA_KREDENSIAL_UPSERT_SQL,
                vec![json!(id), json!(password_hash)],
            ),
            Statement::new(SISWA_KREDENSIAL_CABUT_SESI_SQL, vec![json!(id)]),
        ])
        .await?;

    Ok(json!({ "sukses": true, "password": password }))
}

async fn daftar_kredensial_siswa(
    turso: &TursoClient,
    id_siswa_list: Option<&[String]>,
) -> Result<Vec<Value>, CommandError> {
    let dasar = r#"SELECT s.id_siswa, COALESCE(s.nis, '') AS nis, COALESCE(s.nisn, '') AS nisn,
                          s.nama_lengkap, r.nama_rombel, COALESCE(r.tingkat, '') AS tingkat,
                          COALESCE(m.unit, '') AS unit, k.password_hash
                     FROM siswa_data s
                     JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
                LEFT JOIN master_data m ON m.id_unik = s.id_siswa
                LEFT JOIN siswa_kredensial k ON k.id_siswa = s.id_siswa
                    WHERE s.status = 'Aktif'"#;

    let (sql, args): (String, Vec<Value>) = match id_siswa_list {
        Some(list) if !list.is_empty() => {
            let placeholders = vec!["?"; list.len()].join(", ");
            (
                format!(
                    "{dasar} AND s.id_siswa IN ({placeholders}) ORDER BY r.nama_rombel, s.nama_lengkap LIMIT 5000;"
                ),
                list.iter().map(|s| json!(s)).collect(),
            )
        }
        Some(_) => return Ok(Vec::new()),
        None => (
            format!("{dasar} ORDER BY r.nama_rombel, s.nama_lengkap LIMIT 5000;"),
            Vec::new(),
        ),
    };

    let hasil = turso.query_one(&sql, args).await?;
    let rows = hasil.to_objects();
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let str_col = |k: &str| {
            row.get(k)
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
        };
        let tingkat = str_col("tingkat").unwrap_or_default();
        let nama_rombel = str_col("nama_rombel").unwrap_or_default();
        let rombel = if !tingkat.is_empty() && !nama_rombel.is_empty() {
            Some(format!("Kelas {tingkat} - {nama_rombel}"))
        } else if !nama_rombel.is_empty() {
            Some(nama_rombel)
        } else {
            None
        };
        let has_hash = row
            .get("password_hash")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.is_empty());

        out.push(json!({
            "idSiswa": str_col("id_siswa").unwrap_or_default(),
            "namaSiswa": str_col("nama_lengkap").unwrap_or_default(),
            "nis": str_col("nis"),
            "nisn": str_col("nisn"),
            "rombel": rombel,
            "unit": str_col("unit"),
            "password": Value::Null,
            "status": status_kredensial_siswa(has_hash),
        }));
    }
    Ok(out)
}

pub async fn bulk_issue(
    turso: &TursoClient,
    id_siswa_list: Option<Vec<String>>,
    terbitkan_ulang: bool,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;

    let semua = daftar_kredensial_siswa(turso, id_siswa_list.as_deref()).await?;
    let mut terbit: Vec<Value> = if terbitkan_ulang {
        semua
    } else {
        semua
            .into_iter()
            .filter(|baris| baris["status"] == "belum_ada")
            .collect()
    };

    for chunk in terbit.chunks_mut(UKURAN_BATCH) {
        let mut statements = Vec::with_capacity(chunk.len() * 2);
        for baris in chunk.iter_mut() {
            let id_siswa = baris["idSiswa"].as_str().unwrap_or_default().to_owned();
            let password = super::academic::password_wali_acak();
            let password_hash = super::turso::hash_password_pbkdf2(&password);

            if let Some(obj) = baris.as_object_mut() {
                obj.insert("password".to_string(), json!(password));
                obj.insert("status".to_string(), json!("terbit"));
            }

            statements.push(Statement::new(
                SISWA_KREDENSIAL_UPSERT_SQL,
                vec![json!(id_siswa), json!(password_hash)],
            ));
            statements.push(Statement::new(
                SISWA_KREDENSIAL_CABUT_SESI_SQL,
                vec![json!(id_siswa)],
            ));
        }
        if !statements.is_empty() {
            turso.execute_atomic(statements).await?;
        }
    }

    Ok(json!({
        "sukses": true,
        "count": terbit.len(),
        "credentials": terbit,
    }))
}

pub async fn get_for_printing(
    turso: &TursoClient,
    id_siswa_list: Option<Vec<String>>,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    Ok(json!(
        daftar_kredensial_siswa(turso, id_siswa_list.as_deref()).await?
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::Client;
    use url::Url;

    async fn siapkan_db_uji() -> (tempfile::TempDir, TursoClient, std::path::PathBuf) {
        let dir = tempfile::tempdir().expect("dir sementara");
        let hub = dir.path().join("sppg-hub.db");
        let client = TursoClient::local_file(
            Url::parse("https://siswa-kredensial.sppg.invalid").expect("origin"),
            &hub,
            Client::new(),
        );
        client.ensure_schema().await.expect("ensure_schema");

        let conn = crate::mobile::sql_backend::open_local_hub(&hub).expect("open hub");
        conn.execute_batch(
            "INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel)
             VALUES ('R-1', 'TA-1', 7, 'VII-A');
             INSERT INTO siswa_data (id_siswa, nis, nisn, nama_lengkap, id_rombel, angkatan, status, created_at, updated_at)
             VALUES
               ('S-1', '1001', '001001', 'Budi Santoso', 'R-1', 2026, 'Aktif', datetime('now'), datetime('now')),
               ('S-2', '1002', '001002', 'Siti Aminah', 'R-1', 2026, 'Aktif', datetime('now'), datetime('now'));
             INSERT INTO siswa_portal_session (session_id, token_hash, id_siswa, created_at, expires_at, last_seen_at)
             VALUES ('SES-1', 'hash-1', 'S-1', datetime('now'), datetime('now', '+12 hours'), datetime('now'));",
        )
        .expect("seed siswa");

        (dir, client, hub)
    }

    #[test]
    fn reset_dan_bulk_issue_mencabut_sesi_aktif() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .expect("rt");
        rt.block_on(async {
            let (_dir, client, hub) = siapkan_db_uji().await;

            // Awalnya belum_ada
            let st1 = get_status(&client, "S-1").await.expect("status awal");
            assert_eq!(st1["status"], "belum_ada");

            // Reset tunggal menerbitkan sandi dan mencabut sesi aktif S-1
            let res = reset_password(&client, "S-1").await.expect("reset S-1");
            assert_eq!(res["sukses"], true);
            assert_eq!(res["password"].as_str().unwrap().len(), 10);

            let st1_after = get_status(&client, "S-1").await.expect("status sesudah");
            assert_eq!(st1_after["status"], "terbit");

            let conn = crate::mobile::sql_backend::open_local_hub(&hub).expect("reopen hub");
            let revoked: Option<String> = conn
                .query_row(
                    "SELECT revoked_reason FROM siswa_portal_session WHERE session_id = 'SES-1';",
                    [],
                    |r| r.get(0),
                )
                .expect("cek revoke");
            assert_eq!(revoked.as_deref(), Some("admin_reset"));

            // Bulk issue tanpa terbitkan_ulang hanya menerbitkan S-2
            let bulk1 = bulk_issue(&client, None, false).await.expect("bulk1");
            assert_eq!(bulk1["count"], 1);
            assert_eq!(bulk1["credentials"][0]["idSiswa"], "S-2");

            // Bulk issue dengan terbitkan_ulang menerbitkan keduanya
            let bulk2 = bulk_issue(&client, None, true).await.expect("bulk2");
            assert_eq!(bulk2["count"], 2);

            // Daftar cetak selalu menyembunyikan password
            let cetak = get_for_printing(&client, None).await.expect("cetak");
            let list = cetak.as_array().expect("array");
            assert_eq!(list.len(), 2);
            assert!(list[0]["password"].is_null());
            assert_eq!(list[0]["status"], "terbit");
        });
    }
}
