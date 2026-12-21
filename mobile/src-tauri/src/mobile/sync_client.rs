// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/sync_client.rs`.

//! Klien HTTP 3-tier untuk berkomunikasi dengan `sekolah-sync-server` (`/_sync/*`).
//!
//! Seluruh permintaan memakai `reqwest::Client` berbasis `rustls` + `webpki-roots`
//! + verifier pin TLS dinamis (`tls_pinning.rs`). Perangkat tidak pernah
//! memegang maupun mengirim token database.

use std::future::Future;
use std::time::{Duration, Instant};

use reqwest::{header::AUTHORIZATION, Client, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;
use zeroize::Zeroizing;

use super::models::{CommandError, OperatorUser};

pub const DEVICE_SECRET_HEADER: &str = "x-device-secret";

#[derive(Clone, Debug)]
pub struct SyncServerClient {
    base_url: Url,
    kode_perangkat: String,
    device_secret: Zeroizing<String>,
    access_token: Zeroizing<String>,
    refresh_token: Zeroizing<String>,
    http: Client,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairRedeemResult {
    pub kode_perangkat: String,
    pub device_secret: String,
    pub status: String,
    #[serde(default)]
    pub nama_sekolah: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairStatusResult {
    pub kode_perangkat: String,
    pub status: String,
    #[serde(default)]
    pub alasan_cabut: Option<String>,
    #[serde(default)]
    pub license_text: Option<String>,
    #[serde(default)]
    pub directive_text: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSessionResult {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
    #[serde(default)]
    pub read_only: bool,
    #[serde(default)]
    pub read_only_reason: Option<String>,
    #[serde(default)]
    pub root_terdeteksi: bool,
    pub operator: OperatorUser,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPushResult {
    pub results: Vec<Value>,
    #[serde(default)]
    pub server_time_epoch: Option<i64>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPullPayload {
    pub last_revision: i64,
    pub tombstone_cursor: i64,
    pub table_revisions: std::collections::HashMap<String, i64>,
    pub append_cursors: std::collections::HashMap<String, i64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPullResult {
    pub snapshot: Value,
    #[serde(default)]
    pub pulse: Option<std::collections::HashMap<String, i64>>,
    #[serde(default)]
    pub server_time_epoch: Option<i64>,
    #[serde(default)]
    pub tls_pins: Option<Value>,
}

fn static_error_code(raw: &str) -> &'static str {
    match raw.trim() {
        "SESSION_EXPIRED" => "SESSION_EXPIRED",
        "SESSION_INVALID" => "SESSION_INVALID",
        "SESSION_REVOKED" => "SESSION_REVOKED",
        "DEVICE_REVOKED" => "DEVICE_REVOKED",
        "DEVICE_REJECTED" => "DEVICE_REJECTED",
        "DEVICE_PENDING_APPROVAL" => "DEVICE_PENDING_APPROVAL",
        "DEVICE_NOT_APPROVED" => "DEVICE_NOT_APPROVED",
        "DEVICE_ROOT_BLOCKED" => "DEVICE_ROOT_BLOCKED",
        "OPERATOR_INACTIVE" => "OPERATOR_INACTIVE",
        "ROOT_RESTRICTED" => "ROOT_RESTRICTED",
        "LICENSE_READ_ONLY" => "LICENSE_READ_ONLY",
        "LICENSE_INVALID" => "LICENSE_INVALID",
        "LICENSE_MISSING" => "LICENSE_MISSING",
        "LICENSE_REVOKED" => "LICENSE_REVOKED",
        "LICENSE_DEVICE_NOT_LISTED" => "LICENSE_DEVICE_NOT_LISTED",
        "LOGIN_REJECTED" => "LOGIN_REJECTED",
        "RATE_LIMITED" => "RATE_LIMITED",
        "TOTP_REQUIRED" => "TOTP_REQUIRED",
        "TOTP_INVALID" => "TOTP_INVALID",
        "TOTP_ENROLLMENT_REQUIRED" => "TOTP_ENROLLMENT_REQUIRED",
        "ENROLLMENT_TOKEN_INVALID" => "ENROLLMENT_TOKEN_INVALID",
        "REFRESH_INVALID" => "REFRESH_INVALID",
        "REFRESH_EXPIRED" => "REFRESH_EXPIRED",
        "FORBIDDEN" => "FORBIDDEN",
        "VALIDATION_ERROR" => "VALIDATION_ERROR",
        "TURSO_SYNC_BATCH_INVALID" => "TURSO_SYNC_BATCH_INVALID",
        "CLOUD_ACTION_NOT_FOUND" => "CLOUD_ACTION_NOT_FOUND",
        _ => "SYNC_SERVER_ERROR",
    }
}

pub fn is_network_error(err: &CommandError) -> bool {
    matches!(err.code, "SYNC_SERVER_UNREACHABLE" | "PAIRING_SERVER_UNREACHABLE")
}

fn parse_error_response(status: StatusCode, body: &str) -> CommandError {
    if let Ok(val) = serde_json::from_str::<Value>(body) {
        let code = val
            .get("code")
            .and_then(Value::as_str)
            .map(static_error_code)
            .unwrap_or("SYNC_SERVER_ERROR");
        let message = val
            .get("message")
            .and_then(Value::as_str)
            .filter(|m| !m.trim().is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| format!("Permintaan ke server sekolah gagal ({status})."));
        return CommandError::new(code, message);
    }
    CommandError::new(
        "SYNC_SERVER_ERROR",
        format!("Respons server sekolah tidak valid ({status})."),
    )
}

fn endpoint_url(base_url: &Url, path: &str) -> Result<Url, CommandError> {
    let mut url = base_url.clone();
    url.set_path(path);
    url.set_query(None);
    url.set_fragment(None);
    Ok(url)
}

impl SyncServerClient {
    pub fn new(
        base_url: Url,
        kode_perangkat: String,
        device_secret: String,
        access_token: String,
        refresh_token: String,
        http: Client,
    ) -> Self {
        Self {
            base_url,
            kode_perangkat,
            device_secret: Zeroizing::new(device_secret),
            access_token: Zeroizing::new(access_token),
            refresh_token: Zeroizing::new(refresh_token),
            http,
        }
    }

    pub fn base_url(&self) -> &Url {
        &self.base_url
    }

    pub fn has_access_token(&self) -> bool {
        !self.access_token.trim().is_empty()
    }

    pub fn has_refresh_token(&self) -> bool {
        !self.refresh_token.trim().is_empty()
    }

    fn apply_auth(&self, builder: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        let builder = builder.header(DEVICE_SECRET_HEADER, self.device_secret.as_str());
        if self.access_token.trim().is_empty() {
            builder
        } else {
            builder.header(AUTHORIZATION, format!("Bearer {}", self.access_token.trim()))
        }
    }

    async fn send_json(&self, path: &str, payload: &Value, auth: bool) -> Result<Value, CommandError> {
        let url = endpoint_url(&self.base_url, path)?;
        let req = self.http.post(url).json(payload);
        let req = if auth { self.apply_auth(req) } else { req };
        let res = req.send().await.map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_UNREACHABLE",
                "Tidak dapat terhubung ke server sekolah. Periksa koneksi jaringan Anda.",
            )
        })?;
        let status = res.status();
        let text = res.text().await.map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_UNREACHABLE",
                "Gagal membaca respons dari server sekolah.",
            )
        })?;
        if !status.is_success() {
            return Err(parse_error_response(status, &text));
        }
        serde_json::from_str::<Value>(&text).map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_ERROR",
                "Format respons server sekolah tidak dapat dibaca.",
            )
        })
    }

    pub async fn health(&self) -> Result<u64, CommandError> {
        let url = endpoint_url(&self.base_url, "/health")?;
        let started = Instant::now();
        let res = self
            .http
            .get(url)
            .timeout(Duration::from_secs(6))
            .send()
            .await
            .map_err(|_| {
                CommandError::new(
                    "SYNC_SERVER_UNREACHABLE",
                    "Server sekolah tidak dapat dihubungi.",
                )
            })?;
        if !res.status().is_success() {
            return Err(CommandError::new(
                "SYNC_SERVER_ERROR",
                format!("Server sekolah menjawab status {}.", res.status()),
            ));
        }
        Ok(u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX))
    }

    pub async fn pair_redeem(
        base_url: &Url,
        http: &Client,
        enrollment_token: &str,
        kode_perangkat: &str,
        nama: &str,
        platform: &str,
    ) -> Result<PairRedeemResult, CommandError> {
        let url = endpoint_url(base_url, "/_sync/pair/redeem")?;
        let res = http
            .post(url)
            .json(&json!({
                "enrollmentToken": enrollment_token,
                "kodePerangkat": kode_perangkat,
                "nama": nama,
                "platform": platform,
            }))
            .send()
            .await
            .map_err(|_| {
                CommandError::new(
                    "PAIRING_SERVER_UNREACHABLE",
                    "Tidak dapat terhubung ke server sekolah. Periksa koneksi jaringan perangkat Anda.",
                )
            })?;
        let status = res.status();
        let text = res.text().await.map_err(|_| {
            CommandError::new(
                "PAIRING_SERVER_UNREACHABLE",
                "Gagal membaca respons pairing dari server sekolah.",
            )
        })?;
        if !status.is_success() {
            return Err(parse_error_response(status, &text));
        }
        serde_json::from_str::<PairRedeemResult>(&text).map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_ERROR",
                "Respons pairing dari server sekolah tidak valid.",
            )
        })
    }

    pub async fn pair_status(&self) -> Result<PairStatusResult, CommandError> {
        let val = self
            .send_json(
                "/_sync/pair/status",
                &json!({
                    "kodePerangkat": self.kode_perangkat,
                    "deviceSecret": self.device_secret.as_str(),
                }),
                false,
            )
            .await?;
        serde_json::from_value(val).map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_ERROR",
                "Respons status perangkat tidak valid.",
            )
        })
    }

    pub async fn auth_login(
        &self,
        username: &str,
        password: &str,
        totp_code: Option<&str>,
        root_terdeteksi: bool,
    ) -> Result<AuthSessionResult, CommandError> {
        let val = self
            .send_json(
                "/_sync/auth/login",
                &json!({
                    "kodePerangkat": self.kode_perangkat,
                    "deviceSecret": self.device_secret.as_str(),
                    "username": username,
                    "password": password,
                    "totpCode": totp_code,
                    "rootTerdeteksi": root_terdeteksi,
                }),
                false,
            )
            .await?;
        serde_json::from_value(val).map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_ERROR",
                "Respons login dari server sekolah tidak valid.",
            )
        })
    }

    pub async fn auth_refresh(&self) -> Result<AuthSessionResult, CommandError> {
        let val = self
            .send_json(
                "/_sync/auth/refresh",
                &json!({
                    "kodePerangkat": self.kode_perangkat,
                    "deviceSecret": self.device_secret.as_str(),
                    "refreshToken": self.refresh_token.as_str(),
                }),
                false,
            )
            .await?;
        serde_json::from_value(val).map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_ERROR",
                "Respons pembaruan sesi tidak valid.",
            )
        })
    }

    pub async fn auth_logout(&self) -> Result<(), CommandError> {
        let url = endpoint_url(&self.base_url, "/_sync/auth/logout")?;
        let _ = self
            .apply_auth(self.http.post(url).timeout(Duration::from_secs(5)))
            .send()
            .await;
        Ok(())
    }

    pub async fn push_events(&self, events: &[Value]) -> Result<SyncPushResult, CommandError> {
        let val = self
            .send_json("/_sync/push", &json!({ "events": events }), true)
            .await?;
        serde_json::from_value(val).map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_ERROR",
                "Respons dorongan sinkronisasi tidak valid.",
            )
        })
    }

    pub async fn pull_snapshot(&self, req: &SyncPullPayload) -> Result<SyncPullResult, CommandError> {
        let payload = serde_json::to_value(req).map_err(|_| CommandError::internal())?;
        let val = self.send_json("/_sync/pull", &payload, true).await?;
        serde_json::from_value(val).map_err(|_| {
            CommandError::new(
                "SYNC_SERVER_ERROR",
                "Respons tarikan snapshot tidak valid.",
            )
        })
    }

    pub async fn cloud_action(&self, action: &str, body: Value) -> Result<Value, CommandError> {
        let clean = action.trim().trim_start_matches('/');
        let path = format!("/_sync/cloud/{clean}");
        self.send_json(&path, &body, true).await
    }
}

/// Jalankan permintaan terautentikasi ke server aplikasi dengan auto-refresh
/// token transparan (1x retry) dan pencabutan lokal instan saat server
/// mengembalikan `DEVICE_REVOKED` / `DEVICE_REJECTED` / `OPERATOR_INACTIVE`.
pub async fn call_with_refresh<T, F, Fut>(
    state: &super::config::MobileState,
    mut op: F,
) -> Result<T, CommandError>
where
    F: FnMut(SyncServerClient) -> Fut,
    Fut: Future<Output = Result<T, CommandError>>,
{
    let client = state.get_sync_client()?;
    match op(client.clone()).await {
        Ok(val) => Ok(val),
        Err(err) if matches!(err.code, "DEVICE_REVOKED" | "DEVICE_REJECTED") => {
            super::perangkat::lepaskan(state);
            Err(err)
        }
        Err(err) if err.code == "OPERATOR_INACTIVE" => {
            handle_operator_inactive(state);
            Err(err)
        }
        Err(err)
            if matches!(err.code, "SESSION_EXPIRED" | "SESSION_INVALID")
                && client.has_refresh_token() =>
        {
            match client.auth_refresh().await {
                Ok(refreshed) => {
                    let _ = state.update_app_server_tokens(
                        Some(refreshed.access_token.clone()),
                        Some(refreshed.refresh_token.clone()),
                        None,
                    );
                    if let Ok(mut guard) = state.session.lock() {
                        if let Some(session) = guard.as_mut() {
                            session.operator = refreshed.operator.clone();
                        }
                    }
                    let next_client = state.get_sync_client()?;
                    match op(next_client).await {
                        Ok(val) => Ok(val),
                        Err(retry_err)
                            if matches!(retry_err.code, "DEVICE_REVOKED" | "DEVICE_REJECTED") =>
                        {
                            super::perangkat::lepaskan(state);
                            Err(retry_err)
                        }
                        Err(retry_err) if retry_err.code == "OPERATOR_INACTIVE" => {
                            handle_operator_inactive(state);
                            Err(retry_err)
                        }
                        Err(retry_err) => Err(retry_err),
                    }
                }
                Err(refresh_err)
                    if matches!(refresh_err.code, "DEVICE_REVOKED" | "DEVICE_REJECTED") =>
                {
                    super::perangkat::lepaskan(state);
                    Err(refresh_err)
                }
                Err(refresh_err) if refresh_err.code == "OPERATOR_INACTIVE" => {
                    handle_operator_inactive(state);
                    Err(refresh_err)
                }
                Err(refresh_err) => Err(refresh_err),
            }
        }
        Err(err) => Err(err),
    }
}

fn handle_operator_inactive(state: &super::config::MobileState) {
    let operator_id = state
        .session
        .lock()
        .ok()
        .and_then(|mut guard| guard.take().map(|s| s.operator.id));
    if let Some(id) = operator_id {
        let _ = super::secrets::lupakan_offline_operator(state, id);
    }
    let _ = state.update_app_server_tokens(Some(String::new()), Some(String::new()), None);
}
