// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/wa_sender.rs`.

//! Pengirim antrean notifikasi WhatsApp dari Desktop/Mobile.
//!
//! Dulu pengirimnya hanya ada di TypeScript (`drainWaQueue` di server Next.js),
//! sehingga pada mode server database sendiri dan database lokal tidak satu
//! pesan pun pernah terkirim. Modul ini cerminan `drainWaQueue`
//! (`wa-sender.ts`) dan `sendViaProvider` (`wa-provider.ts`); aturan murninya —
//! keputusan per baris, status setelah gagal, dan bentuk permintaan provider —
//! diuji dengan vektor yang sama di kedua bahasa.
//!
//! Web dan perangkat kini bisa menguras antrean bersamaan, jadi setiap baris
//! DIKLAIM secara atomik sebelum dikirim (`klaim_oleh`/`klaim_sampai`, schema
//! v34). Tanpa klaim, dua pengirim yang membaca baris `Menunggu` yang sama
//! sama-sama mengirim pesan ke nomor wali — dan pesan itu tidak bisa ditarik.

use std::collections::{HashMap, HashSet};
use std::time::Duration;

use base64::Engine as _;
use rand_core::RngCore as _;
use reqwest::header::{HeaderName, HeaderValue, AUTHORIZATION};
use serde_json::{json, Value};

use super::{
    models::CommandError,
    turso::{Statement, TursoClient},
    wa_notification::{
        compute_next_delay_secs, is_interval_active, is_valid_phone, normalize_phone_canonical,
        parse_interval_policy_from_settings, within_active_hours_wib, WA_ACTIVE_END_HOUR_KEY,
        WA_ACTIVE_HOURS_ENABLED_KEY, WA_ACTIVE_START_HOUR_KEY, WA_AUTO_SEND_KEY,
        WA_COOLDOWN_EVERY_KEY, WA_COOLDOWN_MINUTES_KEY, WA_FAIL_STREAK_KEY,
        WA_INTERVAL_ENABLED_KEY, WA_INTERVAL_MAX_SEC_KEY, WA_INTERVAL_MIN_SEC_KEY,
        WA_NEXT_SEND_AT_KEY, WA_QUEUE_RETENTION_DAYS, WA_SENT_STREAK_KEY, WA_STREAK_DATE_KEY,
    },
};

/// Percobaan kirim sebelum baris menjadi `Gagal`. Sama dengan
/// `WA_BATAS_PERCOBAAN` di `wa-sender.ts`.
pub const WA_SEND_ATTEMPTS_MAX: i64 = 3;

/// Baris per siklus kuras. Sama dengan batas route Web.
const WA_DRAIN_BATCH: i64 = 25;

/// Satu permintaan kirim ke gateway boleh menunggu selama ini. Klien HTTP
/// bawaan menunggu hingga 60 detik; satu provider yang lambat tidak boleh
/// membekukan seluruh antrean selama itu.
const WA_SEND_TIMEOUT: Duration = Duration::from_secs(15);

/// Jeda antar-pesan supaya nomor pengirim tidak diblokir provider.
const WA_SEND_THROTTLE: Duration = Duration::from_millis(500);

/// Konfigurasi gateway. API key-nya hanya dipakai di sini dan tidak pernah
/// dikembalikan ke frontend (`get_wa_config` menyamarkannya).
pub struct WaConfig {
    pub provider: String,
    pub api_key: String,
    pub api_url: Option<String>,
    pub sender_number: Option<String>,
    pub is_active: bool,
    pub daily_limit: i64,
    /// Sakelar per jenis notifikasi, berkunci nilai `notifikasi_wa.jenis`.
    pub enabled: HashMap<String, bool>,
}

/// Keputusan untuk satu baris antrean.
#[derive(Debug, PartialEq, Eq)]
pub enum RowAction {
    Send,
    /// Jenisnya sedang dimatikan: DIBATALKAN, bukan dilewati. Baris yang
    /// dilewati tetap `Menunggu` selamanya dan memakan jatah `LIMIT` tiap siklus.
    CancelDisabled,
    /// `dedupe_key` yang sama sudah dikirim di siklus ini.
    CancelDuplicate,
}

/// Cerminan `aksiBarisAntrean` di `wa-sender.ts`.
pub fn row_action(
    jenis: &str,
    enabled: &HashMap<String, bool>,
    seen: &mut HashSet<String>,
    dedupe_key: &str,
) -> RowAction {
    if !enabled.get(jenis).copied().unwrap_or(false) {
        return RowAction::CancelDisabled;
    }
    if !seen.insert(dedupe_key.to_owned()) {
        return RowAction::CancelDuplicate;
    }
    RowAction::Send
}

/// Status dan jumlah percobaan setelah pengiriman gagal. Cerminan
/// `statusSetelahGagal` di `wa-sender.ts`.
pub fn status_after_failure(attempts_before: i64) -> (&'static str, i64) {
    let attempts = attempts_before + 1;
    let status = if attempts >= WA_SEND_ATTEMPTS_MAX {
        "Gagal"
    } else {
        "Menunggu"
    };
    (status, attempts)
}

/// Satu permintaan HTTP ke gateway, tanpa efek samping.
#[derive(Debug, PartialEq)]
pub struct ProviderRequest {
    pub url: String,
    pub authorization: String,
    pub extra_headers: Vec<(String, String)>,
    pub body: Value,
    pub label: &'static str,
}

/// Cermin `normalisasiUrlGowa` di `wa-provider.ts`.
pub fn normalize_gowa_url(raw_url: &str) -> Result<String, String> {
    let trimmed = raw_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("URL server GOWA belum diisi.".to_owned());
    }
    if trimmed.to_ascii_lowercase().ends_with("/send/message") {
        Ok(trimmed.to_owned())
    } else {
        Ok(format!("{trimmed}/send/message"))
    }
}

/// Cermin `formatNomorGowa` di `wa-provider.ts`.
pub fn format_gowa_phone(target_phone: &str) -> String {
    let trimmed = target_phone.trim();
    if trimmed.contains('@') {
        return trimmed.to_owned();
    }
    let digits: String = trimmed.chars().filter(char::is_ascii_digit).collect();
    let normalized = if let Some(rest) = digits.strip_prefix('0') {
        format!("62{rest}")
    } else {
        digits
    };
    format!("{normalized}@s.whatsapp.net")
}

/// Cermin `buatHeaderBasicAuthGowa` di `wa-provider.ts`.
pub fn gowa_basic_auth(credentials: &str) -> Result<String, String> {
    let trimmed = credentials.trim();
    let Some(idx) = trimmed.find(':') else {
        return Err("Kredensial GOWA harus berformat username:password.".to_owned());
    };
    if idx == 0 || idx + 1 == trimmed.len() {
        return Err("Kredensial GOWA harus berformat username:password.".to_owned());
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(trimmed.as_bytes());
    Ok(format!("Basic {encoded}"))
}

/// Cermin `penolakanGowa` di `wa-provider.ts`.
pub fn gowa_rejection(body: &str) -> Option<String> {
    let data: Value = serde_json::from_str(body).ok()?;
    let obj = data.as_object()?;
    let code = obj.get("code")?.as_str()?;
    if code.trim().eq_ignore_ascii_case("SUCCESS") {
        return None;
    }
    let msg = ["message", "error"]
        .iter()
        .find_map(|key| {
            obj.get(*key)
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
        })
        .unwrap_or_else(|| format!("GOWA menolak permintaan ({code})"));
    Some(msg)
}

/// Bentuk permintaan per provider. Cerminan `buatPermintaanProvider` di
/// `wa-provider.ts`: provider yang tidak dikenal diperlakukan sebagai custom.
pub fn provider_request(
    config: &WaConfig,
    target_phone: &str,
    message: &str,
) -> Result<ProviderRequest, String> {
    let bare: String = target_phone.chars().filter(char::is_ascii_digit).collect();
    let custom_url = config
        .api_url
        .as_deref()
        .map(str::trim)
        .filter(|url| !url.is_empty());
    match config.provider.as_str() {
        "fonnte" => Ok(ProviderRequest {
            url: custom_url
                .unwrap_or("https://api.fonnte.com/send")
                .to_owned(),
            authorization: config.api_key.clone(),
            extra_headers: vec![],
            body: json!({ "target": bare, "message": message, "countryCode": "62" }),
            label: "Fonnte",
        }),
        "wablas" => Ok(ProviderRequest {
            url: custom_url
                .unwrap_or("https://tegal.wablas.com/api/send-message")
                .to_owned(),
            authorization: config.api_key.clone(),
            extra_headers: vec![],
            body: json!({ "phone": bare, "message": message }),
            label: "Wablas",
        }),
        "gowa" => {
            let url = normalize_gowa_url(custom_url.unwrap_or(""))?;
            let authorization = gowa_basic_auth(&config.api_key)?;
            let extra_headers = config
                .sender_number
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|id| vec![("X-Device-Id".to_owned(), id.to_owned())])
                .unwrap_or_default();
            Ok(ProviderRequest {
                url,
                authorization,
                extra_headers,
                body: json!({
                    "phone": format_gowa_phone(target_phone),
                    "message": message,
                }),
                label: "GOWA",
            })
        }
        _ => {
            let url = custom_url.ok_or_else(|| "URL custom endpoint belum diisi.".to_owned())?;
            Ok(ProviderRequest {
                url: url.to_owned(),
                authorization: format!("Bearer {}", config.api_key),
                extra_headers: vec![],
                body: json!({
                    "target": bare,
                    "phone": bare,
                    "message": message,
                    "device": config.sender_number,
                }),
                label: "Custom Gateway",
            })
        }
    }
}

// URL gateway kustom (audit keamanan Fase 7, T-45). Kembar
// `validations/gateway-wa.ts`, vektor sama di kedua tes. Gateway di LAN
// tetap boleh (pemakaian nyata); yang ditolak hanya perangkat ini sendiri dan
// alamat metadata cloud, tempat server Web paling berbahaya bila disuruh POST.
pub const PESAN_URL_GATEWAY_TIDAK_SAH: &str = "URL gateway WhatsApp harus diawali http:// atau https://.";
pub const PESAN_URL_GATEWAY_INTERNAL: &str = "URL gateway WhatsApp tidak boleh menunjuk ke perangkat ini atau alamat metadata cloud.";

pub fn url_gateway_ditolak(url: &str) -> Option<&'static str> {
    let url = url.trim();
    if url.is_empty() {
        return None;
    }
    let Ok(parsed) = url::Url::parse(url) else {
        return Some(PESAN_URL_GATEWAY_TIDAK_SAH);
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return Some(PESAN_URL_GATEWAY_TIDAK_SAH);
    }
    let host = parsed
        .host_str()
        .unwrap_or("")
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    let internal = host.is_empty()
        || host == "localhost"
        || host.ends_with(".localhost")
        || host == "metadata.google.internal"
        || host == "0.0.0.0"
        || host.starts_with("0.")
        || host.starts_with("127.")
        || host.starts_with("169.254.")
        || host == "::"
        || host == "::1"
        || host.starts_with("::ffff:")
        || ["fe8", "fe9", "fea", "feb"].iter().any(|awal| host.starts_with(awal) && host.contains(':'));
    internal.then_some(PESAN_URL_GATEWAY_INTERNAL)
}

/// Klien kirim WA yang TIDAK mengikuti redirect: gateway yang membalas 3xx
/// bisa mengarahkan permintaan ke alamat yang ditolak `url_gateway_ditolak`.
fn klien_tanpa_redirect() -> Result<&'static reqwest::Client, CommandError> {
    static KLIEN: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    if let Some(klien) = KLIEN.get() {
        return Ok(klien);
    }
    let klien = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| CommandError::internal())?;
    Ok(KLIEN.get_or_init(|| klien))
}

/// Fonnte menjawab HTTP 200 dengan `status: false` saat menolak pesan.
fn fonnte_rejection(body: &str) -> Option<String> {
    let data: Value = serde_json::from_str(body).ok()?;
    if data.get("status") != Some(&Value::Bool(false)) {
        return None;
    }
    Some(
        ["reason", "detail"]
            .iter()
            .find_map(|key| {
                data.get(*key)
                    .and_then(Value::as_str)
                    .filter(|reason| !reason.is_empty())
            })
            .unwrap_or("Penolakan dari server Fonnte")
            .to_owned(),
    )
}

async fn send(http: &reqwest::Client, request: &ProviderRequest) -> Result<(), String> {
    if let Some(pesan) = url_gateway_ditolak(&request.url) {
        return Err(pesan.to_owned());
    }
    let mut req_builder = http
        .post(&request.url)
        .header(AUTHORIZATION, &request.authorization);
    for (k, v) in &request.extra_headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            req_builder = req_builder.header(name, val);
        }
    }
    let response = req_builder
        .json(&request.body)
        .timeout(WA_SEND_TIMEOUT)
        .send()
        .await
        .map_err(|error| format!("{} tidak dapat dihubungi: {error}", request.label))?;
    let status = response.status();
    if status.is_redirection() {
        return Err(format!("{} mengalihkan permintaan (HTTP {}); redirect tidak diikuti.", request.label, status.as_u16()));
    }
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!(
            "{} HTTP {}: {}",
            request.label,
            status.as_u16(),
            body.chars().take(200).collect::<String>()
        ));
    }
    if request.label == "Fonnte" {
        if let Some(reason) = fonnte_rejection(&body) {
            return Err(reason);
        }
    } else if request.label == "GOWA" {
        if let Some(reason) = gowa_rejection(&body) {
            return Err(reason);
        }
    }
    Ok(())
}

fn text(row: &HashMap<String, Value>, key: &str) -> String {
    match row.get(key) {
        Some(Value::String(value)) => value.trim().to_owned(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

fn int(row: &HashMap<String, Value>, key: &str, fallback: i64) -> i64 {
    match row.get(key) {
        Some(Value::Number(value)) => value.as_i64().unwrap_or(fallback),
        Some(Value::String(value)) => value.trim().parse().unwrap_or(fallback),
        _ => fallback,
    }
}

async fn read_config(turso: &TursoClient) -> Result<Option<WaConfig>, CommandError> {
    let Some(row) = turso
        .query_one(
            "SELECT provider, api_key, api_url, sender_number, is_active, daily_limit, scan_masuk_enabled, scan_pulang_enabled, bolos_enabled, ambang_alfa_enabled, koreksi_admin_enabled, import_manual_enabled, uks_enabled, tagihan_enabled, rapor_enabled FROM app_wa_config WHERE id = 'default' LIMIT 1;",
            vec![],
        )
        .await?
        .to_objects()
        .into_iter()
        .next()
    else {
        return Ok(None);
    };
    let flag = |key: &str, fallback: i64| int(&row, key, fallback) == 1;
    let enabled = [
        ("scan_masuk", flag("scan_masuk_enabled", 0)),
        ("scan_pulang", flag("scan_pulang_enabled", 0)),
        ("bolos", flag("bolos_enabled", 1)),
        ("ambang_alfa", flag("ambang_alfa_enabled", 1)),
        ("koreksi_admin", flag("koreksi_admin_enabled", 0)),
        ("import_manual", flag("import_manual_enabled", 0)),
        ("uks", flag("uks_enabled", 0)),
        ("tagihan", flag("tagihan_enabled", 0)),
        // Pindah ke Telegram: sisa antrean lama dibatalkan, tidak dikirim.
        ("tutup_buku", false),
        ("rapor", flag("rapor_enabled", 0)),
        ("radar_morning_digest", true),
    ]
    .into_iter()
    .map(|(jenis, on)| (jenis.to_owned(), on))
    .collect();
    let provider = text(&row, "provider");
    let optional = |key: &str| Some(text(&row, key)).filter(|value| !value.is_empty());
    Ok(Some(WaConfig {
        provider: if provider.is_empty() {
            "fonnte".to_owned()
        } else {
            provider
        },
        api_key: text(&row, "api_key"),
        api_url: optional("api_url"),
        sender_number: optional("sender_number"),
        is_active: flag("is_active", 0),
        daily_limit: int(&row, "daily_limit", 1000),
        enabled,
    }))
}

fn result(
    sukses: bool,
    counts: [i64; 5],
    purged: u64,
    skipped_quota: bool,
    message: String,
) -> Value {
    let [processed, sent, cancelled_dedupe, cancelled_disabled, failed] = counts;
    json!({
        "sukses": sukses,
        "processed": processed,
        "sent": sent,
        "cancelled_dedupe": cancelled_dedupe,
        "cancelled_disabled": cancelled_disabled,
        "failed": failed,
        "purged": purged,
        "skipped_quota": skipped_quota,
        "message": message,
    })
}

/// Kuras satu batch antrean di database yang dikonfigurasi (Turso, `sqld`,
/// atau hub lokal). `sender_id` menandai klaim pengirim ini — `client_id`
/// perangkat — supaya hanya ia yang boleh menutup baris yang diklaimnya.
///
/// `otomatis` = dipanggil runner, bukan tombol. Runner hanya boleh mengirim
/// bila sakelar "Kirim otomatis" menyala; tombol manual tidak terpengaruh.
pub async fn drain(
    turso: &TursoClient,
    sender_id: &str,
    otomatis: bool,
) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let http = klien_tanpa_redirect()?;

    if otomatis {
        let auto_on = turso
            .query_one(
                "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
                vec![json!(WA_AUTO_SEND_KEY)],
            )
            .await?
            .to_objects()
            .first()
            .is_some_and(|row| text(row, "value").eq_ignore_ascii_case("true"));
        if !auto_on {
            return Ok(result(
                true,
                [0; 5],
                0,
                false,
                "Kirim otomatis dimatikan.".into(),
            ));
        }
    }

    // Pemangkasan retensi LEBIH DULU, sebelum setiap cabang keluar awal:
    // pemasangan yang gateway-nya belum aktif justru yang antreannya menumpuk.
    let purged = turso
        .query_one(
            "DELETE FROM notifikasi_wa WHERE status IN ('Terkirim', 'Dibatalkan') AND created_at < datetime('now', ?);",
            vec![json!(format!("-{WA_QUEUE_RETENTION_DAYS} days"))],
        )
        .await?
        .rows_affected;

    let Some(config) = read_config(turso).await?.filter(|config| config.is_active) else {
        return Ok(result(
            false,
            [0; 5],
            purged,
            false,
            "Gateway WhatsApp belum diaktifkan (isActive = 0).".into(),
        ));
    };
    if config.api_key.is_empty() {
        return Ok(result(
            false,
            [0; 5],
            purged,
            false,
            "API Key WhatsApp Gateway belum dikonfigurasi.".into(),
        ));
    }

    // Kuota dihitung per tanggal WIB, dari jam database — bukan jam perangkat.
    let sent_today = turso
        .query_one(
            "SELECT COUNT(*) AS total FROM notifikasi_wa WHERE status = 'Terkirim' AND sent_at LIKE date('now', '+7 hours') || '%';",
            vec![],
        )
        .await?
        .to_objects()
        .first()
        .map(|row| int(row, "total", 0))
        .unwrap_or(0);
    if sent_today >= config.daily_limit {
        return Ok(result(
            true,
            [0; 5],
            purged,
            true,
            format!(
                "Batas kuota harian tercapai ({sent_today}/{} pesan hari ini).",
                config.daily_limit
            ),
        ));
    }

    let rows = turso
        .query_one(
            "SELECT id_notifikasi, dedupe_key, jenis, tujuan_nomor, isi_pesan, attempt_count FROM notifikasi_wa WHERE status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now')) ORDER BY created_at ASC LIMIT ?;",
            vec![json!(WA_DRAIN_BATCH.min(config.daily_limit - sent_today))],
        )
        .await?
        .to_objects();
    if rows.is_empty() {
        return Ok(result(
            true,
            [0; 5],
            purged,
            false,
            "Tidak ada pesan dalam antrean menunggu.".into(),
        ));
    }

    let settings_rows = turso
        .query_one(
            "SELECT key, value FROM setting_gex_system WHERE key IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
            vec![
                json!(WA_INTERVAL_ENABLED_KEY),
                json!(WA_INTERVAL_MIN_SEC_KEY),
                json!(WA_INTERVAL_MAX_SEC_KEY),
                json!(WA_COOLDOWN_EVERY_KEY),
                json!(WA_COOLDOWN_MINUTES_KEY),
                json!(WA_ACTIVE_HOURS_ENABLED_KEY),
                json!(WA_ACTIVE_START_HOUR_KEY),
                json!(WA_ACTIVE_END_HOUR_KEY),
                json!(WA_SENT_STREAK_KEY),
                json!(WA_FAIL_STREAK_KEY),
                json!(WA_STREAK_DATE_KEY),
            ],
        )
        .await?
        .to_objects();
    let mut settings_map = HashMap::new();
    for r in &settings_rows {
        let k = text(r, "key");
        if !k.is_empty() {
            settings_map.insert(k, text(r, "value"));
        }
    }
    let policy = parse_interval_policy_from_settings(&settings_map);
    let use_interval = is_interval_active(&config.provider, policy.interval_enabled);
    let mut reserved_slot = false;

    if use_interval {
        let jam_wib = turso
            .query_one(
                "SELECT CAST(strftime('%H', 'now', '+7 hours') AS INTEGER) AS jam_wib;",
                vec![],
            )
            .await?
            .to_objects()
            .first()
            .map(|r| int(r, "jam_wib", 0))
            .unwrap_or(0);
        if !within_active_hours_wib(
            jam_wib,
            policy.active_hours_enabled,
            policy.active_start_hour,
            policy.active_end_hour,
        ) {
            let mut out = result(
                true,
                [0; 5],
                purged,
                false,
                format!(
                    "Di luar jam aktif pengiriman ({}:00-{}:00 WIB). Antrean menunggu tetap aman.",
                    policy.active_start_hour, policy.active_end_hour
                ),
            );
            out["skipped_interval"] = json!(true);
            out["wait_reason"] = json!("outside_active_hours");
            return Ok(out);
        }

        let cek_next = turso
            .query_one(
                "SELECT value, CAST(ROUND((julianday(value) - julianday('now')) * 86400) AS INTEGER) AS sisa FROM setting_gex_system WHERE key = ? LIMIT 1;",
                vec![json!(WA_NEXT_SEND_AT_KEY)],
            )
            .await?
            .to_objects();
        if let Some(next_row) = cek_next.first() {
            let next_val = text(next_row, "value");
            let sisa = int(next_row, "sisa", 0);
            if !next_val.is_empty() && sisa > 0 {
                let reason = if sisa > policy.interval_max_sec {
                    "cooldown"
                } else {
                    "interval"
                };
                let mut out = result(
                    true,
                    [0; 5],
                    purged,
                    false,
                    format!("Menunggu jeda anti-ban ({sisa} detik lagi)."),
                );
                out["skipped_interval"] = json!(true);
                out["next_send_after_sec"] = json!(sisa);
                out["wait_reason"] = json!(reason);
                return Ok(out);
            }
        }

        turso
            .query_one(
                "INSERT OR IGNORE INTO setting_gex_system (key, value) VALUES (?, '');",
                vec![json!(WA_NEXT_SEND_AT_KEY)],
            )
            .await?;
        let cas_affected = turso
            .query_one(
                "UPDATE setting_gex_system SET value = datetime('now', '+20 seconds') WHERE key = ? AND (value IS NULL OR TRIM(value) = '' OR datetime(value) <= datetime('now'));",
                vec![json!(WA_NEXT_SEND_AT_KEY)],
            )
            .await?
            .rows_affected;
        if cas_affected == 0 {
            let sisa = turso
                .query_one(
                    "SELECT CAST(ROUND((julianday(value) - julianday('now')) * 86400) AS INTEGER) AS sisa FROM setting_gex_system WHERE key = ? LIMIT 1;",
                    vec![json!(WA_NEXT_SEND_AT_KEY)],
                )
                .await?
                .to_objects()
                .first()
                .map(|r| int(r, "sisa", 1).max(1))
                .unwrap_or(1);
            let reason = if sisa > policy.interval_max_sec {
                "cooldown"
            } else {
                "interval"
            };
            let mut out = result(
                true,
                [0; 5],
                purged,
                false,
                format!("Slot pengiriman sedang dipakai perangkat lain ({sisa} detik lagi)."),
            );
            out["skipped_interval"] = json!(true);
            out["next_send_after_sec"] = json!(sisa);
            out["wait_reason"] = json!(reason);
            return Ok(out);
        }
        reserved_slot = true;
    }

    let (mut sent, mut cancelled_dedupe, mut cancelled_disabled, mut failed) = (0, 0, 0, 0);
    let mut seen = HashSet::new();
    for row in &rows {
        let id = text(row, "id_notifikasi");
        let jenis = text(row, "jenis");
        let action = row_action(&jenis, &config.enabled, &mut seen, &text(row, "dedupe_key"));
        if action != RowAction::Send {
            let disabled = action == RowAction::CancelDisabled;
            let reason = if disabled {
                format!("Jenis notifikasi '{jenis}' sedang dimatikan")
            } else {
                "Deduplikasi di titik kirim".to_owned()
            };
            // Baris yang sedang diklaim pengirim lain tidak disentuh: pengirim
            // itu yang menutupnya.
            let changed = turso
                .query_one(
                    "UPDATE notifikasi_wa SET status = 'Dibatalkan', last_error = ?, updated_at = datetime('now') WHERE id_notifikasi = ? AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'));",
                    vec![json!(reason), json!(id)],
                )
                .await?
                .rows_affected;
            if changed > 0 {
                if disabled {
                    cancelled_disabled += 1;
                } else {
                    cancelled_dedupe += 1;
                }
            }
            continue;
        }

        // Klaim atomik: hanya pengirim yang berhasil mengubah baris ini yang
        // boleh mengirimnya. Klaim kedaluwarsa sendiri setelah 5 menit, jadi
        // pengirim yang mati di tengah jalan tidak menyumbat antrean.
        let claimed = turso
            .query_one(
                "UPDATE notifikasi_wa SET klaim_oleh = ?, klaim_sampai = datetime('now', '+5 minutes') WHERE id_notifikasi = ? AND status = 'Menunggu' AND (klaim_sampai IS NULL OR klaim_sampai < datetime('now'));",
                vec![json!(sender_id), json!(id)],
            )
            .await?
            .rows_affected;
        if claimed == 0 {
            continue;
        }

        let outcome =
            match provider_request(&config, &text(row, "tujuan_nomor"), &text(row, "isi_pesan")) {
                Ok(request) => send(http, &request).await,
                Err(error) => Err(error),
            };
        match outcome {
            Ok(()) => {
                turso
                    .query_one(
                        "UPDATE notifikasi_wa SET status = 'Terkirim', sent_at = datetime('now', '+7 hours'), updated_at = datetime('now'), klaim_oleh = NULL, klaim_sampai = NULL WHERE id_notifikasi = ? AND klaim_oleh = ?;",
                        vec![json!(id), json!(sender_id)],
                    )
                    .await?;
                sent += 1;
            }
            Err(error) => {
                let (status, attempts) = status_after_failure(int(row, "attempt_count", 0));
                turso
                    .query_one(
                        "UPDATE notifikasi_wa SET status = ?, attempt_count = ?, last_error = ?, updated_at = datetime('now'), klaim_oleh = NULL, klaim_sampai = NULL WHERE id_notifikasi = ? AND klaim_oleh = ?;",
                        vec![
                            json!(status),
                            json!(attempts),
                            json!(error.chars().take(500).collect::<String>()),
                            json!(id),
                            json!(sender_id),
                        ],
                    )
                    .await?;
                failed += 1;
            }
        }
        if use_interval {
            break;
        }
        tokio::time::sleep(WA_SEND_THROTTLE).await;
    }

    if use_interval {
        if sent == 0 && failed == 0 {
            if reserved_slot {
                turso
                    .query_one(
                        "UPDATE setting_gex_system SET value = '' WHERE key = ?;",
                        vec![json!(WA_NEXT_SEND_AT_KEY)],
                    )
                    .await?;
            }
            let mut out = result(
                true,
                [
                    cancelled_dedupe + cancelled_disabled,
                    0,
                    cancelled_dedupe,
                    cancelled_disabled,
                    0,
                ],
                purged,
                false,
                format!(
                    "Pengurasan antrean selesai: 0 terkirim, {cancelled_dedupe} dibatalkan (dedupe), {cancelled_disabled} dibatalkan (jenis nonaktif), 0 gagal, {purged} dipangkas."
                ),
            );
            out["skipped_interval"] = json!(false);
            return Ok(out);
        }

        let today = turso
            .query_one("SELECT date('now', '+7 hours') AS today;", vec![])
            .await?
            .to_objects()
            .first()
            .map(|r| text(r, "today"))
            .unwrap_or_default();
        let stored_date = settings_map
            .get(WA_STREAK_DATE_KEY)
            .map(|s| s.trim())
            .unwrap_or("");
        let prev_sent_streak = if stored_date == today {
            settings_map
                .get(WA_SENT_STREAK_KEY)
                .and_then(|s| s.trim().parse::<i64>().ok())
                .unwrap_or(0)
                .max(0)
        } else {
            0
        };
        let prev_fail_streak = if stored_date == today {
            settings_map
                .get(WA_FAIL_STREAK_KEY)
                .and_then(|s| s.trim().parse::<i64>().ok())
                .unwrap_or(0)
                .max(0)
        } else {
            0
        };
        let sent_streak_after = if sent > 0 {
            prev_sent_streak + 1
        } else {
            prev_sent_streak
        };
        let fail_streak_after = if failed > 0 {
            prev_fail_streak + 1
        } else {
            0
        };
        let rand_0_to_1 = (rand_core::OsRng.next_u32() as f64) / ((u32::MAX as f64) + 1.0);
        let (delay_secs, reset_streak, reason) =
            compute_next_delay_secs(&policy, sent_streak_after, fail_streak_after, rand_0_to_1);
        let next_sent_streak = if reset_streak { 0 } else { sent_streak_after };

        turso
            .execute_atomic(vec![
                Statement::new(
                    "INSERT INTO setting_gex_system (key, value) VALUES (?, datetime('now', ?)) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
                    vec![json!(WA_NEXT_SEND_AT_KEY), json!(format!("+{delay_secs} seconds"))],
                ),
                Statement::new(
                    "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
                    vec![json!(WA_SENT_STREAK_KEY), json!(next_sent_streak.to_string())],
                ),
                Statement::new(
                    "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
                    vec![json!(WA_FAIL_STREAK_KEY), json!(fail_streak_after.to_string())],
                ),
                Statement::new(
                    "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
                    vec![json!(WA_STREAK_DATE_KEY), json!(today)],
                ),
            ])
            .await?;

        let msg = if sent > 0 {
            format!("1 pesan terkirim (jeda berikutnya {delay_secs} detik).")
        } else {
            format!("Pengiriman gagal; jeda backoff {delay_secs} detik.")
        };
        let mut out = result(
            true,
            [
                sent + failed + cancelled_dedupe + cancelled_disabled,
                sent,
                cancelled_dedupe,
                cancelled_disabled,
                failed,
            ],
            purged,
            false,
            msg,
        );
        out["skipped_interval"] = json!(false);
        out["next_send_after_sec"] = json!(delay_secs);
        out["wait_reason"] = json!(reason);
        return Ok(out);
    }

    Ok(result(
        true,
        [
            i64::try_from(rows.len()).unwrap_or(i64::MAX),
            sent,
            cancelled_dedupe,
            cancelled_disabled,
            failed,
        ],
        purged,
        false,
        format!(
            "Pengurasan antrean selesai: {sent} terkirim, {cancelled_dedupe} dibatalkan (dedupe), {cancelled_disabled} dibatalkan (jenis nonaktif), {failed} gagal, {purged} dipangkas."
        ),
    ))
}

/// Kirim satu pesan uji WhatsApp tanpa menyentuh tabel antrean `notifikasi_wa`.
pub async fn send_test(turso: &TursoClient, input: &Value) -> Result<Value, CommandError> {
    turso.ensure_schema_current().await?;
    let http = klien_tanpa_redirect()?;

    let raw_phone = input.get("phone").and_then(Value::as_str).unwrap_or("");
    let canon_phone = normalize_phone_canonical(raw_phone);
    if !is_valid_phone(&canon_phone) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Nomor tujuan uji tidak valid. Gunakan format 08... atau +62...",
        ));
    }

    let stored = read_config(turso).await?;
    let provider = input
        .get("provider")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .or_else(|| stored.as_ref().map(|c| c.provider.clone()))
        .unwrap_or_else(|| "fonnte".to_owned());

    if !matches!(provider.as_str(), "fonnte" | "wablas" | "gowa" | "custom") {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Provider WhatsApp tidak valid.",
        ));
    }

    let api_key = input
        .get("apiKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .or_else(|| stored.as_ref().map(|c| c.api_key.clone()))
        .unwrap_or_default();
    if api_key.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "API Key / kredensial gateway belum diisi.",
        ));
    }

    let api_url = if let Some(val) = input.get("apiUrl") {
        val.as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    } else {
        stored.as_ref().and_then(|c| c.api_url.clone())
    };
    if let Some(pesan) = api_url.as_deref().and_then(url_gateway_ditolak) {
        return Err(CommandError::new("VALIDATION_ERROR", pesan));
    }
    if provider == "gowa" {
        if api_url.is_none() {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                "URL server GOWA belum diisi.",
            ));
        }
        if let Err(pesan) = gowa_basic_auth(&api_key) {
            return Err(CommandError::new("VALIDATION_ERROR", pesan));
        }
    }

    let sender_number = if let Some(val) = input.get("senderNumber") {
        val.as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    } else {
        stored.as_ref().and_then(|c| c.sender_number.clone())
    };

    let test_config = WaConfig {
        provider: provider.clone(),
        api_key,
        api_url,
        sender_number,
        is_active: true,
        daily_limit: stored.as_ref().map(|c| c.daily_limit).unwrap_or(1000),
        enabled: HashMap::new(),
    };

    let request = provider_request(
        &test_config,
        &canon_phone,
        "Pesan uji koneksi WhatsApp Gateway dari Manajemen Sekolah. Jika pesan ini masuk, konfigurasi gateway sudah siap digunakan.",
    )
    .map_err(|err| CommandError::new("VALIDATION_ERROR", err))?;

    send(http, &request)
        .await
        .map_err(|err| CommandError::new("WA_SEND_ERROR", err))?;

    Ok(json!({
        "sukses": true,
        "message": format!("Pesan uji berhasil dikirim ke {canon_phone} via {}.", provider.to_uppercase()),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(provider: &str, api_url: Option<&str>) -> WaConfig {
        WaConfig {
            provider: provider.to_owned(),
            api_key: "KUNCI".to_owned(),
            api_url: api_url.map(str::to_owned),
            sender_number: Some("628111".to_owned()),
            is_active: true,
            daily_limit: 1000,
            enabled: [("scan_masuk", true), ("bolos", false)]
                .into_iter()
                .map(|(jenis, on)| (jenis.to_owned(), on))
                .collect(),
        }
    }

    // Vektor yang sama diuji di `wa-sender.test.ts`.
    #[test]
    fn keputusan_baris_antrean() {
        let enabled = config("fonnte", None).enabled;
        let mut seen = HashSet::new();
        assert_eq!(
            row_action("scan_masuk", &enabled, &mut seen, "d1"),
            RowAction::Send
        );
        assert_eq!(
            row_action("scan_masuk", &enabled, &mut seen, "d1"),
            RowAction::CancelDuplicate
        );
        assert_eq!(
            row_action("bolos", &enabled, &mut seen, "d2"),
            RowAction::CancelDisabled
        );
        // Jenis yang tidak dikenal peta sakelar: dibatalkan, tidak pernah dikirim.
        assert_eq!(
            row_action("jenis_baru", &enabled, &mut seen, "d3"),
            RowAction::CancelDisabled
        );
    }

    #[test]
    fn status_setelah_gagal() {
        assert_eq!(status_after_failure(0), ("Menunggu", 1));
        assert_eq!(status_after_failure(1), ("Menunggu", 2));
        assert_eq!(status_after_failure(2), ("Gagal", 3));
    }

    // Vektor yang sama diuji di `wa-provider.test.ts`.
    #[test]
    fn permintaan_per_provider() {
        let fonnte = provider_request(&config("fonnte", None), "+62 812-3456", "Halo").unwrap();
        assert_eq!(fonnte.url, "https://api.fonnte.com/send");
        assert_eq!(fonnte.authorization, "KUNCI");
        assert_eq!(
            fonnte.body,
            json!({ "target": "628123456", "message": "Halo", "countryCode": "62" })
        );

        let wablas = provider_request(
            &config("wablas", Some(" https://x.test/kirim ")),
            "0812",
            "Hai",
        )
        .unwrap();
        assert_eq!(wablas.url, "https://x.test/kirim");
        assert_eq!(wablas.body, json!({ "phone": "0812", "message": "Hai" }));

        let custom =
            provider_request(&config("custom", Some("https://gw.test")), "62812", "Yo").unwrap();
        assert_eq!(custom.authorization, "Bearer KUNCI");
        assert_eq!(
            custom.body,
            json!({ "target": "62812", "phone": "62812", "message": "Yo", "device": "628111" })
        );

        assert_eq!(
            provider_request(&config("custom", Some("  ")), "62812", "Yo").unwrap_err(),
            "URL custom endpoint belum diisi."
        );

        let mut gowa_cfg = config("gowa", Some("http://192.168.1.10:3000/"));
        gowa_cfg.api_key = "admin:rahasia".to_owned();
        gowa_cfg.sender_number = Some("dev-01".to_owned());
        let gowa = provider_request(&gowa_cfg, "0812-3456", "Halo GOWA").unwrap();
        assert_eq!(gowa.url, "http://192.168.1.10:3000/send/message");
        assert_eq!(gowa.authorization, "Basic YWRtaW46cmFoYXNpYQ==");
        assert_eq!(
            gowa.extra_headers,
            vec![("X-Device-Id".to_owned(), "dev-01".to_owned())]
        );
        assert_eq!(
            gowa.body,
            json!({ "phone": "628123456@s.whatsapp.net", "message": "Halo GOWA" })
        );

        assert_eq!(
            normalize_gowa_url("https://wa.sekolah.id/send/message/").unwrap(),
            "https://wa.sekolah.id/send/message"
        );
        assert_eq!(
            format_gowa_phone("120363000000@g.us"),
            "120363000000@g.us"
        );
        assert_eq!(
            format_gowa_phone("+62 812-34"),
            "6281234@s.whatsapp.net"
        );
        assert!(gowa_basic_auth("tanpa_titik_dua").is_err());
        assert!(gowa_basic_auth(":pass").is_err());
        assert!(gowa_basic_auth("user:").is_err());
        assert_eq!(
            gowa_rejection(r#"{"code":"SUCCESS","message":"ok"}"#),
            None
        );
        assert_eq!(
            gowa_rejection(r#"{"code":"ERROR","message":"Device disconnected"}"#),
            Some("Device disconnected".to_owned())
        );
    }

    #[test]
    fn url_gateway_kembar() {
        // Vektor kembar `gateway-wa.test.ts` (T-45).
        let kasus: [(&str, Option<&str>); 16] = [
            ("", None),
            ("https://api.fonnte.com/send", None),
            ("http://192.168.1.20:8000/send", None),
            ("http://wa.lokal:3000/api", None),
            ("ftp://contoh.id/kirim", Some(PESAN_URL_GATEWAY_TIDAK_SAH)),
            ("bukan url", Some(PESAN_URL_GATEWAY_TIDAK_SAH)),
            ("http://localhost:8080/kirim", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://api.localhost/kirim", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://127.0.0.1:8080/v2/pipeline", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://0x7f.1/kirim", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://169.254.169.254/latest/meta-data", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://metadata.google.internal/", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://0.0.0.0:80/", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://[::1]:8080/", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://[::ffff:127.0.0.1]/", Some(PESAN_URL_GATEWAY_INTERNAL)),
            ("http://[fe80::1]/", Some(PESAN_URL_GATEWAY_INTERNAL)),
        ];
        for (url, harapan) in kasus {
            assert_eq!(url_gateway_ditolak(url), harapan, "{url}");
        }
    }

    #[test]
    fn penolakan_fonnte_dibaca_dari_badan_respons() {
        assert_eq!(
            fonnte_rejection(r#"{"status":false,"reason":"nomor tidak valid"}"#),
            Some("nomor tidak valid".to_owned())
        );
        assert_eq!(fonnte_rejection(r#"{"status":true}"#), None);
        assert_eq!(fonnte_rejection("bukan json"), None);
    }
}
