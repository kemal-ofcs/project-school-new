// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/keamanan_canary.rs`.

//! Pengamanan akun jebakan (Canary / Silent Trap) & kejadian keamanan.
//!
//! Kembar `validations/keamanan-canary.ts` dan `services/keamanan.ts`.
//! Aturan murninya diuji terhadap vektor yang sama
//! (`src/lib/validations/keamanan-canary.vektor.json`).

use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use super::{models::CommandError, telegram, turso::TursoClient};

pub const MAKS_CANARY_AKTIF: i64 = 5;
pub const MAKS_CATATAN_CANARY: usize = 120;
pub const MAKS_RINGKASAN_KEAMANAN: usize = 300;
pub const COOLDOWN_KEAMANAN_DETIK: i64 = 900;

pub const KEJADIAN_KEAMANAN: [&str; 6] = [
    "keamanan_canary",
    "keamanan_brute_force",
    "keamanan_login_superadmin",
    "keamanan_ubah_akses",
    "keamanan_perangkat",
    "keamanan_db_lisensi",
];

pub const KEJADIAN_KEAMANAN_MENDESAK: [&str; 4] = [
    "keamanan_canary",
    "keamanan_brute_force",
    "keamanan_login_superadmin",
    "keamanan_db_lisensi",
];

// SQL konstan kembar dengan `validations/keamanan-canary.ts`.
pub const SQL_LIST_CANARY: &str = "SELECT username_norm, catatan, aktif, dibuat_oleh, datetime(created_at, '+7 hours') AS dibuat_wib, created_at FROM app_security_canary ORDER BY created_at DESC, username_norm ASC LIMIT 20;";
pub const SQL_CEK_CANARY_AKTIF: &str =
    "SELECT username_norm FROM app_security_canary WHERE username_norm = ? AND aktif = 1 LIMIT 1;";
pub const SQL_LIST_LOG_KEAMANAN: &str = "SELECT id_kejadian, jenis, tingkat, username_target, pelaku, ip_klien, perangkat, jalur, ringkasan, datetime(created_at, '+7 hours') AS waktu_wib, created_at FROM keamanan_log_kejadian ORDER BY created_at DESC, id_kejadian DESC LIMIT 20;";
pub const SQL_INSERT_LOG_KEAMANAN: &str = "INSERT OR IGNORE INTO keamanan_log_kejadian (id_kejadian, jenis, tingkat, username_target, pelaku, ip_klien, perangkat, jalur, ringkasan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);";

pub fn label_kejadian_keamanan(jenis: &str) -> &'static str {
    match jenis {
        "keamanan_canary" => "Sentuhan akun jebakan (Canary)",
        "keamanan_brute_force" => "Brute force / lockout / gagal 2FA berulang",
        "keamanan_login_superadmin" => "Login Superadmin dari IP atau perangkat baru",
        "keamanan_ubah_akses" => "Perubahan operator, role, atau izin",
        "keamanan_perangkat" => "Perangkat baru menunggu atau dicabut",
        "keamanan_db_lisensi" => "Ekspor/restore database atau perubahan lisensi",
        _ => "Kejadian keamanan",
    }
}

pub fn is_kejadian_keamanan_mendesak(jenis: &str) -> bool {
    KEJADIAN_KEAMANAN_MENDESAK.contains(&jenis)
}

fn potong_teks(teks: &str, maks: usize) -> String {
    let trimmed = teks.trim();
    if trimmed.chars().count() <= maks {
        trimmed.to_owned()
    } else {
        format!("{}…", trimmed.chars().take(maks - 1).collect::<String>())
    }
}

fn bersihkan_satu_baris(teks: &str, maks: usize) -> String {
    let mut cleaned = String::with_capacity(teks.len());
    let mut last_space = false;
    for ch in teks.chars() {
        if ch == '\r' || ch == '\n' {
            if !last_space {
                cleaned.push(' ');
                last_space = true;
            }
        } else {
            cleaned.push(ch);
            last_space = false;
        }
    }
    potong_teks(&cleaned, maks)
}

/// Cermin `normalisasiUsernameCanary`.
pub fn normalisasi_username_canary(raw: &str) -> String {
    raw.trim().to_ascii_lowercase()
}

/// Cermin `validasiUsernameCanary`.
pub fn validasi_username_canary(raw: &str) -> Result<String, CommandError> {
    let norm = normalisasi_username_canary(raw);
    if !(3..=64).contains(&norm.len()) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Username Canary harus 3-64 karakter.",
        ));
    }
    if !norm
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Username Canary hanya boleh berisi huruf kecil, angka, titik, garis bawah, atau tanda minus.",
        ));
    }
    Ok(norm)
}

/// Cermin `validasiCatatanCanary`.
pub fn validasi_catatan_canary(raw: &str) -> Result<String, CommandError> {
    let bersih = raw.trim();
    if bersih.chars().count() > MAKS_CATATAN_CANARY {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            format!("Catatan Canary maksimal {MAKS_CATATAN_CANARY} karakter."),
        ));
    }
    Ok(bersih.to_owned())
}

/// Hash FNV-1a 32-bit atas UTF-8 bytes, 8 digit hex lowercase.
/// Cermin `hashPendek8`.
pub fn hash_pendek_8(teks: &str) -> String {
    let mut hash: u32 = 0x811c_9dc5;
    for byte in teks.as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    format!("{hash:08x}")
}

/// Cermin `slotCooldown15Menit`.
pub fn slot_cooldown_15_menit(epoch_detik: i64) -> i64 {
    epoch_detik.div_euclid(COOLDOWN_KEAMANAN_DETIK)
}

/// Cermin `idAntreanKeamananCooldown`.
pub fn id_antrean_keamanan_cooldown(jenis: &str, kunci_entitas: &str, epoch_detik: i64) -> String {
    format!(
        "sec-{jenis}:{}:{}",
        hash_pendek_8(kunci_entitas),
        slot_cooldown_15_menit(epoch_detik)
    )
}

/// Cermin `idAntreanKeamananTunggal`.
pub fn id_antrean_keamanan_tunggal(jenis: &str, id_kejadian: &str) -> String {
    format!("sec-{jenis}:{id_kejadian}")
}

/// Cermin `formatLogKeamananJson`: 1 baris JSON valid dengan tepat 5 field
/// berurutan (`event`, `ip`, `jalur`, `username`, `ts`).
pub fn format_log_keamanan_json(
    event: &str,
    ip: &str,
    jalur: &str,
    username: &str,
    ts: &str,
) -> String {
    format!(
        "{{\"event\":{},\"ip\":{},\"jalur\":{},\"username\":{},\"ts\":{}}}",
        json!(event),
        json!(bersihkan_satu_baris(ip, 80)),
        json!(bersihkan_satu_baris(jalur, 32)),
        json!(bersihkan_satu_baris(username, 64)),
        json!(bersihkan_satu_baris(ts, 40)),
    )
}

pub struct IsiPesanKeamanan<'a> {
    pub jenis: &'a str,
    pub tingkat: &'a str,
    pub username_target: &'a str,
    pub pelaku: &'a str,
    pub ip_klien: &'a str,
    pub perangkat: &'a str,
    pub jalur: &'a str,
    pub ringkasan: &'a str,
}

/// Cermin `pesanKeamanan`. Teks polos tanpa rahasia.
pub fn pesan_keamanan(isi: &IsiPesanKeamanan<'_>) -> String {
    let (ikon, label_tingkat) = match isi.tingkat {
        "kritis" => ("🚨", "KRITIS"),
        "tinggi" => ("⚠️", "TINGGI"),
        _ => ("🛡️", "INFO"),
    };
    let mut baris = vec![format!(
        "{ikon} [{label_tingkat}] {}",
        label_kejadian_keamanan(isi.jenis)
    )];
    let target = isi.username_target.trim();
    let pelaku = isi.pelaku.trim();
    let ip = isi.ip_klien.trim();
    let perangkat = isi.perangkat.trim();
    let jalur = isi.jalur.trim();
    if !target.is_empty() {
        baris.push(format!("Target: {}", bersihkan_satu_baris(target, 64)));
    }
    if !pelaku.is_empty() {
        baris.push(format!("Pelaku: {}", bersihkan_satu_baris(pelaku, 64)));
    }
    if !ip.is_empty() {
        baris.push(format!("IP: {}", bersihkan_satu_baris(ip, 80)));
    }
    if !perangkat.is_empty() {
        baris.push(format!("Perangkat: {}", bersihkan_satu_baris(perangkat, 80)));
    }
    if !jalur.is_empty() {
        baris.push(format!("Jalur: {}", bersihkan_satu_baris(jalur, 32)));
    }
    let ringkasan = bersihkan_satu_baris(isi.ringkasan, MAKS_RINGKASAN_KEAMANAN);
    if !ringkasan.is_empty() {
        baris.push(format!("Ringkasan: {ringkasan}"));
    }
    baris.join("\n")
}

fn now_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn text_field(row: &std::collections::HashMap<String, Value>, key: &str) -> String {
    match row.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

fn int_field(row: &std::collections::HashMap<String, Value>, key: &str) -> i64 {
    match row.get(key) {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse().unwrap_or(0),
        _ => 0,
    }
}

pub async fn is_canary_username(turso: &TursoClient, username: &str) -> bool {
    let norm = normalisasi_username_canary(username);
    if norm.len() < 3 || norm.len() > 64 {
        return false;
    }
    match turso.query_one(SQL_CEK_CANARY_AKTIF, vec![json!(norm)]).await {
        Ok(res) => !res.to_objects().is_empty(),
        Err(_) => false,
    }
}

pub async fn assert_not_canary_username(
    turso: &TursoClient,
    username: &str,
) -> Result<(), CommandError> {
    let norm = normalisasi_username_canary(username);
    if norm.is_empty() {
        return Ok(());
    }
    let rows = turso
        .query_one(
            "SELECT username_norm FROM app_security_canary WHERE username_norm = ? LIMIT 1;",
            vec![json!(norm)],
        )
        .await?
        .to_objects();
    if !rows.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Username tersebut sedang dipakai sebagai akun jebakan (Canary).",
        ));
    }
    Ok(())
}

pub struct InputKejadianKeamanan<'a> {
    pub id_kejadian: Option<&'a str>,
    pub jenis: &'a str,
    pub tingkat: &'a str,
    pub username_target: &'a str,
    pub pelaku: &'a str,
    pub ip_klien: &'a str,
    pub perangkat: &'a str,
    pub jalur: &'a str,
    pub ringkasan: &'a str,
}

/// Catat kejadian keamanan ke `keamanan_log_kejadian` dan kirim/antrekan ke
/// grup Telegram `keamanan` secara best-effort (tidak pernah menggagalkan alur
/// pemanggil).
pub async fn catat_kejadian_keamanan(turso: &TursoClient, input: InputKejadianKeamanan<'_>) {
    let epoch = now_epoch_secs();
    let ringkasan = bersihkan_satu_baris(input.ringkasan, MAKS_RINGKASAN_KEAMANAN);
    let id_kejadian = match input.id_kejadian {
        Some(id) if !id.trim().is_empty() => id.trim().to_owned(),
        _ => {
            let suffix = rand_hex_8();
            format!("sec-{}-{epoch}-{suffix}", input.jenis)
        }
    };
    let _ = turso
        .query_one(
            SQL_INSERT_LOG_KEAMANAN,
            vec![
                json!(id_kejadian),
                json!(input.jenis),
                json!(input.tingkat),
                json!(bersihkan_satu_baris(input.username_target, 64)),
                json!(bersihkan_satu_baris(input.pelaku, 64)),
                json!(bersihkan_satu_baris(input.ip_klien, 80)),
                json!(bersihkan_satu_baris(input.perangkat, 80)),
                json!(bersihkan_satu_baris(input.jalur, 32)),
                json!(ringkasan),
            ],
        )
        .await;

    let id_notifikasi = match input.jenis {
        "keamanan_canary" | "keamanan_brute_force" => {
            let kunci = format!(
                "{}|{}",
                if input.ip_klien.trim().is_empty() {
                    input.perangkat.trim()
                } else {
                    input.ip_klien.trim()
                },
                normalisasi_username_canary(input.username_target)
            );
            id_antrean_keamanan_cooldown(input.jenis, &kunci, epoch)
        }
        "keamanan_login_superadmin" => {
            let kunci = format!(
                "{}|{}",
                normalisasi_username_canary(input.username_target),
                if input.perangkat.trim().is_empty() {
                    input.ip_klien.trim()
                } else {
                    input.perangkat.trim()
                }
            );
            id_antrean_keamanan_cooldown(input.jenis, &kunci, epoch)
        }
        _ => id_antrean_keamanan_tunggal(input.jenis, &id_kejadian),
    };

    let isi = pesan_keamanan(&IsiPesanKeamanan {
        jenis: input.jenis,
        tingkat: input.tingkat,
        username_target: input.username_target,
        pelaku: input.pelaku,
        ip_klien: input.ip_klien,
        perangkat: input.perangkat,
        jalur: input.jalur,
        ringkasan: &ringkasan,
    });

    telegram::antrekan_dan_kirim_instan_keamanan(turso, &id_notifikasi, input.jenis, &isi).await;
}

fn rand_hex_8() -> String {
    let mut bytes = [0u8; 4];
    let _ = rand_core::OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

use rand_core::RngCore;

pub async fn get_panel(turso: &TursoClient) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let canary_rows = turso
        .query_one(SQL_LIST_CANARY, vec![])
        .await?
        .to_objects();
    let log_rows = turso
        .query_one(SQL_LIST_LOG_KEAMANAN, vec![])
        .await?
        .to_objects();
    let canary: Vec<Value> = canary_rows
        .iter()
        .map(|row| {
            json!({
                "usernameNorm": text_field(row, "username_norm"),
                "catatan": text_field(row, "catatan"),
                "aktif": int_field(row, "aktif") == 1,
                "dibuatOleh": text_field(row, "dibuat_oleh"),
                "dibuatWib": text_field(row, "dibuat_wib"),
                "createdAt": text_field(row, "created_at"),
            })
        })
        .collect();
    let logs: Vec<Value> = log_rows
        .iter()
        .map(|row| {
            json!({
                "idKejadian": text_field(row, "id_kejadian"),
                "jenis": text_field(row, "jenis"),
                "tingkat": text_field(row, "tingkat"),
                "usernameTarget": text_field(row, "username_target"),
                "pelaku": text_field(row, "pelaku"),
                "ipKlien": text_field(row, "ip_klien"),
                "perangkat": text_field(row, "perangkat"),
                "jalur": text_field(row, "jalur"),
                "ringkasan": text_field(row, "ringkasan"),
                "waktuWib": text_field(row, "waktu_wib"),
                "createdAt": text_field(row, "created_at"),
            })
        })
        .collect();
    let blokir_root = turso
        .query_one(
            "SELECT value FROM setting_gex_system WHERE key = 'keamanan_blokir_root' LIMIT 1;",
            vec![],
        )
        .await
        .ok()
        .and_then(|r| r.to_objects().into_iter().next())
        .map(|row| text_field(&row, "value"))
        .is_some_and(|v| matches!(v.trim(), "1" | "true" | "TRUE"));
    Ok(json!({ "canary": canary, "logs": logs, "blokirRoot": blokir_root }))
}

pub async fn save_root_block_policy(
    turso: &TursoClient,
    blokir_root: bool,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    turso
        .query_one(
            "INSERT INTO setting_gex_system (key, value) VALUES ('keamanan_blokir_root', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
            vec![json!(if blokir_root { "1" } else { "0" })],
        )
        .await?;
    Ok(json!({ "ok": true, "blokirRoot": blokir_root }))
}

async fn count_active_canary(turso: &TursoClient) -> Result<i64, CommandError> {
    let rows = turso
        .query_one(
            "SELECT COUNT(*) AS total FROM app_security_canary WHERE aktif = 1;",
            vec![],
        )
        .await?
        .to_objects();
    Ok(rows.first().map(|r| int_field(r, "total")).unwrap_or(0))
}

pub async fn add_canary(
    turso: &TursoClient,
    username: &str,
    catatan: &str,
    dibuat_oleh: &str,
) -> Result<Value, CommandError> {
    let username_norm = validasi_username_canary(username)?;
    let catatan = validasi_catatan_canary(catatan)?;
    turso.ensure_schema_current().await?;

    let existing_op = turso
        .query_one(
            "SELECT 1 AS ada FROM master_operator WHERE LOWER(username) = ? LIMIT 1;",
            vec![json!(username_norm)],
        )
        .await?
        .to_objects();
    if !existing_op.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Username tersebut sudah terdaftar sebagai akun operator aktif/lama.",
        ));
    }
    let existing_canary = turso
        .query_one(
            "SELECT 1 AS ada FROM app_security_canary WHERE username_norm = ? LIMIT 1;",
            vec![json!(username_norm)],
        )
        .await?
        .to_objects();
    if !existing_canary.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Username Canary tersebut sudah ada.",
        ));
    }
    if count_active_canary(turso).await? >= MAKS_CANARY_AKTIF {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            format!("Maksimal {MAKS_CANARY_AKTIF} username Canary aktif per sekolah."),
        ));
    }
    turso
        .query_one(
            "INSERT INTO app_security_canary (username_norm, catatan, aktif, dibuat_oleh, created_at) VALUES (?, ?, 1, ?, datetime('now'));",
            vec![json!(username_norm), json!(catatan), json!(dibuat_oleh)],
        )
        .await?;
    get_panel(turso).await
}

pub async fn toggle_canary(
    turso: &TursoClient,
    username_norm: &str,
    aktif: bool,
) -> Result<Value, CommandError> {
    let norm = validasi_username_canary(username_norm)?;
    turso.ensure_schema_current().await?;
    let existing = turso
        .query_one(
            "SELECT aktif FROM app_security_canary WHERE username_norm = ? LIMIT 1;",
            vec![json!(norm)],
        )
        .await?
        .to_objects();
    let Some(row) = existing.first() else {
        return Err(CommandError::new(
            "NOT_FOUND",
            "Username Canary tidak ditemukan.",
        ));
    };
    let sedang_aktif = int_field(row, "aktif") == 1;
    if aktif && !sedang_aktif && count_active_canary(turso).await? >= MAKS_CANARY_AKTIF {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            format!("Maksimal {MAKS_CANARY_AKTIF} username Canary aktif per sekolah."),
        ));
    }
    turso
        .query_one(
            "UPDATE app_security_canary SET aktif = ? WHERE username_norm = ?;",
            vec![json!(if aktif { 1 } else { 0 }), json!(norm)],
        )
        .await?;
    get_panel(turso).await
}

pub async fn delete_canary(turso: &TursoClient, username_norm: &str) -> Result<Value, CommandError> {
    let norm = validasi_username_canary(username_norm)?;
    turso.ensure_schema_current().await?;
    turso
        .query_one(
            "DELETE FROM app_security_canary WHERE username_norm = ?;",
            vec![json!(norm)],
        )
        .await?;
    get_panel(turso).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vektor() -> Value {
        serde_json::from_str(include_str!(
            "../../../src/lib/validations/keamanan-canary.vektor.json"
        ))
        .expect("vektor keamanan-canary")
    }

    #[test]
    fn keamanan_canary_vektor_kembar() {
        let v = vektor();
        assert_eq!(MAKS_CANARY_AKTIF, 5);
        assert_eq!(MAKS_CATATAN_CANARY, 120);
        assert_eq!(COOLDOWN_KEAMANAN_DETIK, 900);
        assert_eq!(KEJADIAN_KEAMANAN.len(), 6);

        for kasus in v["usernameValid"].as_array().unwrap() {
            assert_eq!(
                validasi_username_canary(kasus["input"].as_str().unwrap()).unwrap(),
                kasus["expected"].as_str().unwrap()
            );
        }
        for invalid in v["usernameInvalid"].as_array().unwrap() {
            assert!(validasi_username_canary(invalid.as_str().unwrap()).is_err());
        }
        for kasus in v["catatanValid"].as_array().unwrap() {
            assert_eq!(
                validasi_catatan_canary(kasus["input"].as_str().unwrap()).unwrap(),
                kasus["expected"].as_str().unwrap()
            );
        }
        assert!(validasi_catatan_canary(&"a".repeat(121)).is_err());
        assert_eq!(
            validasi_catatan_canary(&"é".repeat(120)).unwrap(),
            "é".repeat(120)
        );
        for kasus in v["fnv1a"].as_array().unwrap() {
            assert_eq!(
                hash_pendek_8(kasus["input"].as_str().unwrap()),
                kasus["expected"].as_str().unwrap()
            );
        }
        for kasus in v["cooldown"].as_array().unwrap() {
            let epoch = kasus["epoch"].as_i64().unwrap();
            assert_eq!(slot_cooldown_15_menit(epoch), kasus["slot"].as_i64().unwrap());
            assert_eq!(
                id_antrean_keamanan_cooldown(
                    kasus["jenis"].as_str().unwrap(),
                    kasus["kunci"].as_str().unwrap(),
                    epoch
                ),
                kasus["id"].as_str().unwrap()
            );
        }
        for kasus in v["tunggal"].as_array().unwrap() {
            assert_eq!(
                id_antrean_keamanan_tunggal(
                    kasus["jenis"].as_str().unwrap(),
                    kasus["idKejadian"].as_str().unwrap()
                ),
                kasus["expected"].as_str().unwrap()
            );
        }
        let lj = &v["logJson"];
        assert_eq!(
            format_log_keamanan_json(
                lj["event"].as_str().unwrap(),
                lj["ip"].as_str().unwrap(),
                lj["jalur"].as_str().unwrap(),
                lj["username"].as_str().unwrap(),
                lj["ts"].as_str().unwrap(),
            ),
            lj["expected"].as_str().unwrap()
        );
        for kasus in v["pesan"].as_array().unwrap() {
            assert_eq!(
                pesan_keamanan(&IsiPesanKeamanan {
                    jenis: kasus["jenis"].as_str().unwrap(),
                    tingkat: kasus["tingkat"].as_str().unwrap(),
                    username_target: kasus["usernameTarget"].as_str().unwrap(),
                    pelaku: kasus["pelaku"].as_str().unwrap(),
                    ip_klien: kasus["ipKlien"].as_str().unwrap(),
                    perangkat: kasus["perangkat"].as_str().unwrap(),
                    jalur: kasus["jalur"].as_str().unwrap(),
                    ringkasan: kasus["ringkasan"].as_str().unwrap(),
                }),
                kasus["expected"].as_str().unwrap()
            );
        }
    }
}
