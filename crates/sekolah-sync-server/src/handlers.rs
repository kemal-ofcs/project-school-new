use std::collections::HashMap;
use std::sync::Arc;

use axum::{
    extract::{Path as AxumPath, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use sekolah_core::{
    keamanan_canary::{self, InputKejadianKeamanan},
    license::{
        self, build_date_str, evaluate_web_with_directive, instance_code_from_id,
        product_public_key_bytes, read_only_allows, Evaluation, LicenseState, ReadOnlyReason,
        LICENSE_DIRECTIVE_SETTING_KEY, LICENSE_SETTING_KEY,
    },
    models::OperatorUser,
    sync,
    telegram,
    turso::TursoClient,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    auth::{
        append_security_log, ct_eq_hash, ct_eq_str, now_epoch_secs, random_token_hex, sha256_hex,
        sign_access_token, sign_tls_pins_bundle, verify_access_token, AccessTokenClaims,
        ACCESS_TOKEN_TTL_SECS, REFRESH_TOKEN_TTL_SECS,
    },
    config::ServerConfig,
    rbac,
};

const WEB_INSTANCE_SETTING_KEY: &str = "web_instance_id";
const SETTING_BLOKIR_ROOT: &str = "keamanan_blokir_root";
const MAX_LOGIN_ATTEMPTS: i64 = 5;
const LOGIN_LOCKOUT_SECONDS: i64 = 15 * 60;
const CANARY_LOCKOUT_SECONDS: i64 = 24 * 60 * 60;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<ServerConfig>,
    pub turso: Arc<TursoClient>,
    pub http: reqwest::Client,
}

fn json_error(status: StatusCode, code: &str, message: impl Into<String>) -> Response {
    (
        status,
        Json(json!({ "ok": false, "code": code, "message": message.into() })),
    )
        .into_response()
}

fn header_str<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|v| !v.is_empty())
}

fn client_ip(headers: &HeaderMap) -> String {
    if let Some(xff) = header_str(headers, "x-forwarded-for") {
        if let Some(first) = xff.split(',').next().map(str::trim) {
            if !first.is_empty() {
                return first.to_owned();
            }
        }
    }
    header_str(headers, "x-real-ip")
        .unwrap_or("")
        .to_owned()
}

fn text_col(row: &HashMap<String, Value>, key: &str) -> String {
    match row.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

fn int_col(row: &HashMap<String, Value>, key: &str) -> i64 {
    match row.get(key) {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse().unwrap_or(0),
        _ => 0,
    }
}

fn opt_text_col(row: &HashMap<String, Value>, key: &str) -> Option<String> {
    match row.get(key) {
        Some(Value::String(s)) if !s.trim().is_empty() => Some(s.clone()),
        _ => None,
    }
}

pub async fn health() -> impl IntoResponse {
    (StatusCode::OK, Json(json!({ "ok": true })))
}

async fn read_device_row(
    turso: &TursoClient,
    kode: &str,
) -> Result<Option<HashMap<String, Value>>, Response> {
    let res = turso
        .query_one(
            "SELECT kode_perangkat, nama, platform, status_persetujuan, dicabut_pada, alasan_cabut, device_secret_hash FROM perangkat_terdaftar WHERE kode_perangkat = ? LIMIT 1;",
            vec![json!(kode)],
        )
        .await
        .map_err(|e| json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message))?;
    Ok(res.to_objects().into_iter().next())
}

fn device_status_str(row: &HashMap<String, Value>) -> &'static str {
    let status = text_col(row, "status_persetujuan");
    let dicabut = row
        .get("dicabut_pada")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty());
    if status == "ditolak" {
        "ditolak"
    } else if dicabut {
        "dicabut"
    } else if status == "menunggu" {
        "menunggu"
    } else {
        "disetujui"
    }
}

async fn verify_device_secret(
    turso: &TursoClient,
    kode: &str,
    secret: &str,
) -> Result<HashMap<String, Value>, Response> {
    if kode.trim().is_empty() || secret.trim().is_empty() {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_AUTH_FAILED",
            "Kredensial perangkat tidak lengkap.",
        ));
    }
    let Some(row) = read_device_row(turso, kode.trim()).await? else {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_AUTH_FAILED",
            "Perangkat tidak terdaftar.",
        ));
    };
    let expected = text_col(&row, "device_secret_hash");
    if !ct_eq_hash(secret.trim(), &expected) {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_AUTH_FAILED",
            "Kredensial perangkat tidak sah.",
        ));
    }
    Ok(row)
}

async fn is_root_block_enabled(turso: &TursoClient) -> bool {
    turso
        .query_one(
            "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
            vec![json!(SETTING_BLOKIR_ROOT)],
        )
        .await
        .ok()
        .and_then(|r| r.to_objects().into_iter().next())
        .and_then(|row| opt_text_col(&row, "value"))
        .is_some_and(|v| matches!(v.trim(), "1" | "true" | "TRUE"))
}

async fn revoke_all_device_sessions(turso: &TursoClient, kode: &str, reason: &str) {
    let _ = turso
        .query_one(
            "UPDATE sync_device_session SET revoked_at = datetime('now'), revoked_reason = ? WHERE kode_perangkat = ? AND revoked_at IS NULL;",
            vec![json!(reason), json!(kode)],
        )
        .await;
}

async fn record_login_rate_limit(
    turso: &TursoClient,
    bucket_key: &str,
    lockout_seconds: i64,
    force_lock: bool,
) -> (bool, i64) {
    let now = now_epoch_secs();
    let existing = turso
        .query_one(
            "SELECT attempt_count, locked_until FROM auth_login_rate_limit WHERE identifier_key = ? LIMIT 1;",
            vec![json!(bucket_key)],
        )
        .await
        .ok()
        .and_then(|r| r.to_objects().into_iter().next());

    let (prev_count, prev_locked) = existing
        .map(|row| (int_col(&row, "attempt_count"), int_col(&row, "locked_until")))
        .unwrap_or((0, 0));

    let next_count = prev_count + 1;
    let locked_until = if force_lock || next_count >= MAX_LOGIN_ATTEMPTS {
        prev_locked.max(now + lockout_seconds)
    } else {
        prev_locked
    };

    let _ = turso
        .query_one(
            "INSERT INTO auth_login_rate_limit (identifier_key, attempt_count, first_attempt_at, last_attempt_at, locked_until)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(identifier_key) DO UPDATE SET
               attempt_count = excluded.attempt_count,
               last_attempt_at = excluded.last_attempt_at,
               locked_until = excluded.locked_until;",
            vec![json!(bucket_key), json!(next_count), json!(now), json!(now), json!(locked_until)],
        )
        .await;

    (locked_until > now, next_count)
}

async fn is_rate_limited(turso: &TursoClient, bucket_key: &str) -> bool {
    let now = now_epoch_secs();
    turso
        .query_one(
            "SELECT locked_until FROM auth_login_rate_limit WHERE identifier_key = ? LIMIT 1;",
            vec![json!(bucket_key)],
        )
        .await
        .ok()
        .and_then(|r| r.to_objects().into_iter().next())
        .map(|row| int_col(&row, "locked_until") > now)
        .unwrap_or(false)
}

async fn clear_rate_limit(turso: &TursoClient, bucket_key: &str) {
    let _ = turso
        .query_one(
            "DELETE FROM auth_login_rate_limit WHERE identifier_key = ?;",
            vec![json!(bucket_key)],
        )
        .await;
}

async fn read_license_context(
    turso: &TursoClient,
    create_instance: bool,
) -> Result<(Option<String>, Option<String>, String, String), Response> {
    let read = || async {
        turso
            .query_one(
                "SELECT
                    (SELECT value FROM setting_gex_system WHERE key = ?) AS license_text,
                    (SELECT value FROM setting_gex_system WHERE key = ?) AS directive_text,
                    (SELECT value FROM setting_gex_system WHERE key = ?) AS instance_id,
                    date('now', '+7 hours') AS today;",
                vec![
                    json!(LICENSE_SETTING_KEY),
                    json!(LICENSE_DIRECTIVE_SETTING_KEY),
                    json!(WEB_INSTANCE_SETTING_KEY),
                ],
            )
            .await
    };
    let mut res = read()
        .await
        .map_err(|e| json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message))?;
    let mut row = res.to_objects().into_iter().next().unwrap_or_default();
    let mut instance_id = opt_text_col(&row, "instance_id");

    if instance_id.is_none() && create_instance {
        let new_id = random_token_hex(16);
        let _ = turso
            .query_one(
                "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING;",
                vec![json!(WEB_INSTANCE_SETTING_KEY), json!(new_id)],
            )
            .await;
        res = read()
            .await
            .map_err(|e| json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message))?;
        row = res.to_objects().into_iter().next().unwrap_or_default();
        instance_id = opt_text_col(&row, "instance_id");
    }

    let text = opt_text_col(&row, "license_text");
    let directive_text = opt_text_col(&row, "directive_text");
    let today = opt_text_col(&row, "today").unwrap_or_else(license::today_wib);
    let instance_code = instance_id
        .as_deref()
        .map(instance_code_from_id)
        .unwrap_or_default();
    Ok((text, directive_text, instance_code, today))
}

fn license_state_str(state: LicenseState) -> &'static str {
    match state {
        LicenseState::Active => "active",
        LicenseState::ReadOnly => "read_only",
        LicenseState::Missing => "missing",
        LicenseState::Invalid => "invalid",
        LicenseState::DeviceNotListed => "device_not_listed",
        LicenseState::Revoked => "revoked",
    }
}

fn read_only_reason_str(reason: Option<ReadOnlyReason>) -> Option<&'static str> {
    reason.map(|r| match r {
        ReadOnlyReason::Expired => "expired",
        ReadOnlyReason::VersionNotCovered => "version_not_covered",
        ReadOnlyReason::Suspended => "suspended",
    })
}

fn directive_action_str(action: Option<license::DirectiveAction>) -> Option<&'static str> {
    action.map(|a| match a {
        license::DirectiveAction::Ok => "ok",
        license::DirectiveAction::Warning => "warning",
        license::DirectiveAction::Suspended => "suspended",
        license::DirectiveAction::Revoked => "revoked",
    })
}

fn evaluation_to_ts_json(eval: &Evaluation) -> Value {
    let license_json = eval.payload.as_ref().map(|p| {
        json!({
            "id": p.id,
            "holder": p.holder,
            "kind": p.kind,
            "issued": p.issued,
            "updatesUntil": p.updates_until,
            "validUntil": p.valid_until,
            "devices": p.devices,
            "lockMobile": p.lock_mobile,
            "webInstance": p.web_instance,
            "websites": p.websites,
        })
    });
    json!({
        "state": license_state_str(eval.state),
        "readOnlyReason": read_only_reason_str(eval.read_only_reason),
        "message": eval.message,
        "license": license_json,
        "directiveAction": directive_action_str(eval.directive_action),
        "directiveMessage": eval.directive_message,
        "directiveDueDate": eval.directive_due_date,
    })
}

async fn check_license_gate(
    state: &AppState,
    kode_perangkat: &str,
    is_mobile: bool,
) -> Result<Option<ReadOnlyReason>, Response> {
    if !state.config.license_enforced {
        return Ok(None);
    }
    let (text, directive_text, _instance_code, today) =
        read_license_context(&state.turso, false).await?;
    let eval = license::evaluate_with_directive(
        text.as_deref(),
        &product_public_key_bytes(),
        kode_perangkat,
        is_mobile,
        build_date_str(),
        &today,
        directive_text.as_deref(),
    );
    match eval.state {
        LicenseState::Active => Ok(None),
        LicenseState::ReadOnly => Ok(eval.read_only_reason),
        _ => Err(json_error(
            StatusCode::FORBIDDEN,
            "LICENSE_BLOCKED",
            eval.message
                .unwrap_or_else(|| "Lisensi tidak aktif.".to_owned()),
        )),
    }
}

struct AuthenticatedContext {
    claims: AccessTokenClaims,
    operator: OperatorUser,
    root_terdeteksi: bool,
    read_only_reason: Option<ReadOnlyReason>,
}

async fn authenticate_request(
    state: &AppState,
    headers: &HeaderMap,
    bearer_override: Option<&str>,
) -> Result<AuthenticatedContext, Response> {
    let raw_token = bearer_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            header_str(headers, "authorization")
                .and_then(|v| v.strip_prefix("Bearer "))
                .map(str::trim)
        })
        .ok_or_else(|| {
            json_error(
                StatusCode::UNAUTHORIZED,
                "SESSION_INVALID",
                "Token sesi tidak tersedia.",
            )
        })?;

    let claims = verify_access_token(&state.config.token_secret, raw_token).ok_or_else(|| {
        json_error(
            StatusCode::UNAUTHORIZED,
            "SESSION_EXPIRED",
            "Token sesi tidak sah atau sudah kedaluwarsa.",
        )
    })?;

    let device_secret = header_str(headers, "x-device-secret").unwrap_or("");
    let device_row = verify_device_secret(&state.turso, &claims.dev, device_secret).await?;
    let dev_status = device_status_str(&device_row);
    if dev_status == "dicabut" {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_REVOKED",
            "Perangkat ini telah dicabut oleh Superadmin.",
        ));
    }
    if dev_status == "ditolak" {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_REJECTED",
            "Pengajuan perangkat ini ditolak oleh Superadmin.",
        ));
    }
    if dev_status == "menunggu" {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_PENDING_APPROVAL",
            "Perangkat ini masih menunggu persetujuan Superadmin.",
        ));
    }

    let session_res = state
        .turso
        .query_one(
            "SELECT revoked_at, root_terdeteksi FROM sync_device_session WHERE session_id = ? AND kode_perangkat = ? LIMIT 1;",
            vec![json!(claims.sid), json!(claims.dev)],
        )
        .await
        .map_err(|e| json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message))?;
    let Some(session_row) = session_res.to_objects().into_iter().next() else {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "SESSION_REVOKED",
            "Sesi perangkat tidak ditemukan.",
        ));
    };
    if session_row
        .get("revoked_at")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty())
    {
        return Err(json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_REVOKED",
            "Sesi perangkat telah dicabut.",
        ));
    }

    let root_terdeteksi = int_col(&session_row, "root_terdeteksi") == 1 || claims.root;
    if root_terdeteksi && is_root_block_enabled(&state.turso).await {
        return Err(json_error(
            StatusCode::FORBIDDEN,
            "DEVICE_ROOT_BLOCKED",
            "Kebijakan sekolah menolak akses dari perangkat ter-root.",
        ));
    }

    let operator = match state
        .turso
        .reload_operator(claims.uid)
        .await
    {
        Ok(Some(op)) => op,
        Ok(None) => {
            return Err(json_error(
                StatusCode::UNAUTHORIZED,
                "OPERATOR_INACTIVE",
                "Akun operator sudah tidak aktif atau tidak ditemukan.",
            ));
        }
        Err(e) => {
            return Err(json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                e.code,
                e.message,
            ));
        }
    };

    let is_mobile = text_col(&device_row, "platform")
        .to_ascii_lowercase()
        .contains("android")
        || text_col(&device_row, "platform")
            .to_ascii_lowercase()
            .contains("ios");
    let read_only_reason = check_license_gate(state, &claims.dev, is_mobile).await?;

    Ok(AuthenticatedContext {
        claims,
        operator,
        root_terdeteksi,
        read_only_reason,
    })
}

fn require_superadmin_or_perm(
    ctx: &AuthenticatedContext,
    needed: &[&str],
) -> Result<(), Response> {
    if ctx.root_terdeteksi && needed.iter().any(|p| rbac::is_root_blocked_permission(p)) {
        return Err(json_error(
            StatusCode::FORBIDDEN,
            "ROOT_RESTRICTED",
            "Perangkat terdeteksi root: akses sensitif diblokir.",
        ));
    }
    if ctx.operator.is_superadmin {
        return Ok(());
    }
    if needed
        .iter()
        .any(|p| ctx.operator.permissions.iter().any(|held| held == p))
    {
        Ok(())
    } else {
        Err(json_error(
            StatusCode::FORBIDDEN,
            "FORBIDDEN",
            "Anda tidak memiliki izin untuk aksi ini.",
        ))
    }
}

fn enforce_read_only(ctx: &AuthenticatedContext, needed: &[&str]) -> Result<(), Response> {
    if ctx.read_only_reason.is_none() {
        return Ok(());
    }
    if needed.iter().any(|p| read_only_allows(p)) {
        Ok(())
    } else {
        Err(json_error(
            StatusCode::FORBIDDEN,
            "LICENSE_READ_ONLY",
            "Lisensi berada dalam mode baca-saja.",
        ))
    }
}

// ── 1. Pairing ────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairRedeemRequest {
    pub enrollment_token: String,
    pub kode_perangkat: String,
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub platform: String,
}

pub async fn pair_redeem(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<PairRedeemRequest>,
) -> Response {
    let token = body.enrollment_token.trim();
    let kode = body.kode_perangkat.trim();
    if token.len() < 16 || kode.is_empty() || kode.chars().count() > 128 {
        return json_error(
            StatusCode::BAD_REQUEST,
            "VALIDATION_ERROR",
            "Token pendaftaran atau kode perangkat tidak sah.",
        );
    }
    let token_hash = sha256_hex(token);
    let now = now_epoch_secs();

    let consume_res = match state
        .turso
        .query_one(
            "UPDATE pairing_enrollment_token
             SET used_at = datetime('now'), used_by_device = ?
             WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?;",
            vec![json!(kode), json!(token_hash), json!(now)],
        )
        .await
    {
        Ok(r) => r,
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
    };
    if consume_res.rows_affected == 0 {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "ENROLLMENT_TOKEN_INVALID",
            "Token pendaftaran sudah dipakai, kedaluwarsa, atau tidak sah.",
        );
    }

    let device_secret = random_token_hex(32);
    let device_secret_hash = sha256_hex(&device_secret);
    let nama = body.nama.trim().chars().take(120).collect::<String>();
    let platform = body.platform.trim().chars().take(64).collect::<String>();

    if let Err(e) = state
        .turso
        .query_one(
            "INSERT INTO perangkat_terdaftar (kode_perangkat, nama, platform, operator_terakhir, terakhir_terlihat, status_persetujuan, device_secret_hash, created_at)
             VALUES (?, ?, ?, NULL, datetime('now', '+7 hours'), 'menunggu', ?, datetime('now', '+7 hours'))
             ON CONFLICT(kode_perangkat) DO UPDATE SET
               nama = excluded.nama,
               platform = excluded.platform,
               terakhir_terlihat = excluded.terakhir_terlihat,
               status_persetujuan = 'menunggu',
               dicabut_pada = NULL,
               dicabut_oleh = NULL,
               alasan_cabut = NULL,
               device_secret_hash = excluded.device_secret_hash;",
            vec![json!(kode), json!(nama), json!(platform), json!(device_secret_hash)],
        )
        .await
    {
        return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
    }

    let ip = client_ip(&headers);
    keamanan_canary::catat_kejadian_keamanan(
        &state.turso,
        InputKejadianKeamanan {
            id_kejadian: Some(&format!("pair-menunggu-{kode}-{now}")),
            jenis: "keamanan_perangkat",
            tingkat: "info",
            username_target: "",
            pelaku: "",
            ip_klien: &ip,
            perangkat: &format!("{kode} ({nama})"),
            jalur: "sync_server",
            ringkasan: "Perangkat baru mendaftar lewat KOSP2 dan menunggu persetujuan Superadmin.",
        },
    )
    .await;

    let nama_sekolah: Option<String> = state
        .turso
        .query_one("SELECT nama_perusahaan FROM company_profile LIMIT 1;", vec![])
        .await
        .ok()
        .and_then(|r| r.to_objects().into_iter().next())
        .and_then(|row| opt_text_col(&row, "nama_perusahaan"));

    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "kodePerangkat": kode,
            "deviceSecret": device_secret,
            "status": "menunggu",
            "namaSekolah": nama_sekolah,
        })),
    )
        .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairStatusRequest {
    pub kode_perangkat: String,
    pub device_secret: String,
}

pub async fn pair_status(
    State(state): State<AppState>,
    Json(body): Json<PairStatusRequest>,
) -> Response {
    let row = match verify_device_secret(&state.turso, &body.kode_perangkat, &body.device_secret).await {
        Ok(r) => r,
        Err(resp) => return resp,
    };
    let status = device_status_str(&row);
    let (license_text, directive_text) = if status == "disetujui" {
        match read_license_context(&state.turso, false).await {
            Ok((lic, dir, _, _)) => (lic, dir),
            Err(_) => (None, None),
        }
    } else {
        (None, None)
    };
    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "kodePerangkat": body.kode_perangkat.trim(),
            "status": status,
            "alasanCabut": opt_text_col(&row, "alasan_cabut"),
            "licenseText": license_text,
            "directiveText": directive_text,
        })),
    )
        .into_response()
}

// ── 2. Auth ───────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthLoginRequest {
    pub kode_perangkat: String,
    pub device_secret: String,
    pub username: String,
    pub password: String,
    #[serde(default)]
    pub totp_code: Option<String>,
    #[serde(default)]
    pub root_terdeteksi: bool,
}

pub async fn auth_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<AuthLoginRequest>,
) -> Response {
    let ip = client_ip(&headers);
    let device_row =
        match verify_device_secret(&state.turso, &body.kode_perangkat, &body.device_secret).await {
            Ok(r) => r,
            Err(resp) => return resp,
        };
    let dev_status = device_status_str(&device_row);
    match dev_status {
        "dicabut" => {
            return json_error(
                StatusCode::UNAUTHORIZED,
                "DEVICE_REVOKED",
                "Perangkat ini telah dicabut oleh Superadmin.",
            )
        }
        "ditolak" => {
            return json_error(
                StatusCode::UNAUTHORIZED,
                "DEVICE_REJECTED",
                "Pengajuan perangkat ini ditolak oleh Superadmin.",
            )
        }
        "menunggu" => {
            return json_error(
                StatusCode::UNAUTHORIZED,
                "DEVICE_PENDING_APPROVAL",
                "Perangkat ini masih menunggu persetujuan Superadmin.",
            )
        }
        _ => {}
    }

    let username_norm = keamanan_canary::normalisasi_username_canary(&body.username);
    let ip_bucket = format!("sync-ip:{}", if ip.is_empty() { "unknown" } else { &ip });
    let user_bucket = format!("sync-user:{username_norm}");

    // Silent Trap Canary
    if keamanan_canary::is_canary_username(&state.turso, &body.username).await {
        record_login_rate_limit(&state.turso, &ip_bucket, CANARY_LOCKOUT_SECONDS, true).await;
        append_security_log(
            state.config.security_log_file.as_deref(),
            "SECURITY_CANARY",
            &ip,
            "sync_login",
            &username_norm,
        );
        keamanan_canary::catat_kejadian_keamanan(
            &state.turso,
            InputKejadianKeamanan {
                id_kejadian: None,
                jenis: "keamanan_canary",
                tingkat: "kritis",
                username_target: &username_norm,
                pelaku: "",
                ip_klien: &ip,
                perangkat: body.kode_perangkat.trim(),
                jalur: "sync_login",
                ringkasan: "Percobaan login ke akun jebakan (Canary) melalui sync server.",
            },
        )
        .await;
        return json_error(
            StatusCode::UNAUTHORIZED,
            "LOGIN_REJECTED",
            "Username atau password tidak sesuai.",
        );
    }

    if is_rate_limited(&state.turso, &ip_bucket).await
        || is_rate_limited(&state.turso, &user_bucket).await
    {
        return json_error(
            StatusCode::TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "Terlalu banyak percobaan login. Silakan coba beberapa saat lagi.",
        );
    }

    if body.root_terdeteksi {
        append_security_log(
            state.config.security_log_file.as_deref(),
            "SECURITY_ROOT",
            &ip,
            "sync_login",
            &username_norm,
        );
        keamanan_canary::catat_kejadian_keamanan(
            &state.turso,
            InputKejadianKeamanan {
                id_kejadian: None,
                jenis: "keamanan_perangkat",
                tingkat: "tinggi",
                username_target: &username_norm,
                pelaku: "",
                ip_klien: &ip,
                perangkat: body.kode_perangkat.trim(),
                jalur: "sync_login",
                ringkasan: "Login terdeteksi dari perangkat yang telah di-root.",
            },
        )
        .await;
        if is_root_block_enabled(&state.turso).await {
            return json_error(
                StatusCode::FORBIDDEN,
                "DEVICE_ROOT_BLOCKED",
                "Kebijakan sekolah menolak login dari perangkat ter-root.",
            );
        }
    }

    let operator = match state
        .turso
        .authenticate_operator(&body.username, &body.password, body.totp_code.as_deref())
        .await
    {
        Ok(op) => op,
        Err(err) => {
            let (locked_ip, _) =
                record_login_rate_limit(&state.turso, &ip_bucket, LOGIN_LOCKOUT_SECONDS, false)
                    .await;
            let (locked_user, _) =
                record_login_rate_limit(&state.turso, &user_bucket, LOGIN_LOCKOUT_SECONDS, false)
                    .await;
            let event_name = if err.code.contains("TOTP") || err.code.contains("2FA") {
                "SECURITY_2FA_FAIL"
            } else {
                "SECURITY_BRUTEFORCE"
            };
            if locked_ip || locked_user || event_name == "SECURITY_2FA_FAIL" {
                append_security_log(
                    state.config.security_log_file.as_deref(),
                    event_name,
                    &ip,
                    "sync_login",
                    &username_norm,
                );
            }
            if locked_ip || locked_user {
                keamanan_canary::catat_kejadian_keamanan(
                    &state.turso,
                    InputKejadianKeamanan {
                        id_kejadian: None,
                        jenis: "keamanan_brute_force",
                        tingkat: "tinggi",
                        username_target: &username_norm,
                        pelaku: "",
                        ip_klien: &ip,
                        perangkat: body.kode_perangkat.trim(),
                        jalur: "sync_login",
                        ringkasan: "Percobaan login gagal berulang memicu lockout pada sync server.",
                    },
                )
                .await;
            }
            return json_error(StatusCode::UNAUTHORIZED, err.code, err.message);
        }
    };

    clear_rate_limit(&state.turso, &ip_bucket).await;
    clear_rate_limit(&state.turso, &user_bucket).await;

    let is_mobile = text_col(&device_row, "platform")
        .to_ascii_lowercase()
        .contains("android")
        || text_col(&device_row, "platform")
            .to_ascii_lowercase()
            .contains("ios");
    let read_only = match check_license_gate(&state, body.kode_perangkat.trim(), is_mobile).await {
        Ok(ro) => ro,
        Err(resp) => return resp,
    };

    if operator.is_superadmin {
        let prev_op = opt_text_col(&device_row, "operator_terakhir");
        if prev_op.as_deref() != Some(operator.username.as_str()) {
            keamanan_canary::catat_kejadian_keamanan(
                &state.turso,
                InputKejadianKeamanan {
                    id_kejadian: None,
                    jenis: "keamanan_login_superadmin",
                    tingkat: "tinggi",
                    username_target: &operator.username,
                    pelaku: &operator.username,
                    ip_klien: &ip,
                    perangkat: body.kode_perangkat.trim(),
                    jalur: "sync_login",
                    ringkasan: "Superadmin login dari perangkat baru melalui sync server.",
                },
            )
            .await;
        }
    }

    let session_id = format!("sds-{}", random_token_hex(16));
    let refresh_token = random_token_hex(32);
    let refresh_hash = sha256_hex(&refresh_token);
    let now = now_epoch_secs();
    let expires_at = (now + REFRESH_TOKEN_TTL_SECS).to_string();

    if let Err(e) = state
        .turso
        .query_one(
            "INSERT INTO sync_device_session (session_id, kode_perangkat, operator_id, refresh_token_hash, permission_revision, root_terdeteksi, created_at, expires_at, last_seen_at)
             VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?, datetime('now'));",
            vec![
                json!(session_id),
                json!(body.kode_perangkat.trim()),
                json!(operator.id),
                json!(refresh_hash),
                json!(operator.permission_revision),
                json!(if body.root_terdeteksi { 1 } else { 0 }),
                json!(expires_at),
            ],
        )
        .await
    {
        return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
    }

    let _ = state
        .turso
        .query_one(
            "UPDATE perangkat_terdaftar SET operator_terakhir = ?, terakhir_terlihat = datetime('now', '+7 hours') WHERE kode_perangkat = ?;",
            vec![json!(operator.username), json!(body.kode_perangkat.trim())],
        )
        .await;

    let claims = AccessTokenClaims {
        sid: session_id,
        dev: body.kode_perangkat.trim().to_owned(),
        uid: operator.id,
        perm_rev: operator.permission_revision,
        root: body.root_terdeteksi,
        exp: now + ACCESS_TOKEN_TTL_SECS,
    };
    let access_token = match sign_access_token(&state.config.token_secret, &claims) {
        Ok(t) => t,
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "TOKEN_ERROR", e),
    };

    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "accessToken": access_token,
            "refreshToken": refresh_token,
            "expiresAt": claims.exp,
            "readOnly": read_only.is_some(),
            "readOnlyReason": read_only_reason_str(read_only),
            "rootTerdeteksi": body.root_terdeteksi,
            "operator": operator,
        })),
    )
        .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthRefreshRequest {
    pub kode_perangkat: String,
    pub device_secret: String,
    pub refresh_token: String,
}

pub async fn auth_refresh(
    State(state): State<AppState>,
    Json(body): Json<AuthRefreshRequest>,
) -> Response {
    let device_row =
        match verify_device_secret(&state.turso, &body.kode_perangkat, &body.device_secret).await {
            Ok(r) => r,
            Err(resp) => return resp,
        };
    let dev_status = device_status_str(&device_row);
    if dev_status == "dicabut" {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_REVOKED",
            "Perangkat ini telah dicabut oleh Superadmin.",
        );
    }
    if dev_status != "disetujui" {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_NOT_APPROVED",
            "Perangkat belum disetujui untuk mengakses server.",
        );
    }

    let old_hash = sha256_hex(body.refresh_token.trim());
    let res = match state
        .turso
        .query_one(
            "SELECT session_id, operator_id, root_terdeteksi, expires_at, revoked_at FROM sync_device_session WHERE refresh_token_hash = ? AND kode_perangkat = ? LIMIT 1;",
            vec![json!(old_hash), json!(body.kode_perangkat.trim())],
        )
        .await
    {
        Ok(r) => r,
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
    };
    let Some(row) = res.to_objects().into_iter().next() else {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "REFRESH_INVALID",
            "Refresh token tidak sah atau sudah digunakan.",
        );
    };
    if row
        .get("revoked_at")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty())
    {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "DEVICE_REVOKED",
            "Sesi perangkat telah dicabut.",
        );
    }
    let now = now_epoch_secs();
    let expires_epoch = text_col(&row, "expires_at").parse::<i64>().unwrap_or(0);
    if expires_epoch < now {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "REFRESH_EXPIRED",
            "Sesi perangkat telah berakhir. Silakan login kembali.",
        );
    }
    let root_terdeteksi = int_col(&row, "root_terdeteksi") == 1;
    if root_terdeteksi && is_root_block_enabled(&state.turso).await {
        return json_error(
            StatusCode::FORBIDDEN,
            "DEVICE_ROOT_BLOCKED",
            "Kebijakan sekolah menolak akses dari perangkat ter-root.",
        );
    }

    let operator_id = int_col(&row, "operator_id");
    let operator = match state.turso.reload_operator(operator_id).await {
        Ok(Some(op)) => op,
        Ok(None) => {
            return json_error(
                StatusCode::UNAUTHORIZED,
                "OPERATOR_INACTIVE",
                "Akun operator sudah tidak aktif atau tidak ditemukan.",
            );
        }
        Err(e) => {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
        }
    };

    let session_id = text_col(&row, "session_id");
    let new_refresh = random_token_hex(32);
    let new_refresh_hash = sha256_hex(&new_refresh);
    let new_expires_at = (now + REFRESH_TOKEN_TTL_SECS).to_string();
    if let Err(e) = state
        .turso
        .query_one(
            "UPDATE sync_device_session SET refresh_token_hash = ?, permission_revision = ?, expires_at = ?, last_seen_at = datetime('now') WHERE session_id = ? AND revoked_at IS NULL;",
            vec![json!(new_refresh_hash), json!(operator.permission_revision), json!(new_expires_at), json!(session_id)],
        )
        .await
    {
        return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
    }

    let claims = AccessTokenClaims {
        sid: session_id,
        dev: body.kode_perangkat.trim().to_owned(),
        uid: operator.id,
        perm_rev: operator.permission_revision,
        root: root_terdeteksi,
        exp: now + ACCESS_TOKEN_TTL_SECS,
    };
    let access_token = match sign_access_token(&state.config.token_secret, &claims) {
        Ok(t) => t,
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "TOKEN_ERROR", e),
    };

    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "accessToken": access_token,
            "refreshToken": new_refresh,
            "expiresAt": claims.exp,
            "operator": operator,
        })),
    )
        .into_response()
}

pub async fn auth_logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let raw_token = header_str(&headers, "authorization")
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .unwrap_or("");
    if let Some(claims) = verify_access_token(&state.config.token_secret, raw_token) {
        let _ = state
            .turso
            .query_one(
                "UPDATE sync_device_session SET revoked_at = datetime('now'), revoked_reason = 'logout' WHERE session_id = ?;",
                vec![json!(claims.sid)],
            )
            .await;
    }
    (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
}

// ── 3. Push & Pull ────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPushRequest {
    pub events: Vec<Value>,
}

pub async fn sync_push(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<SyncPushRequest>,
) -> Response {
    let ctx = match authenticate_request(&state, &headers, None).await {
        Ok(c) => c,
        Err(resp) => return resp,
    };
    if ctx.read_only_reason.is_some() {
        return json_error(
            StatusCode::FORBIDDEN,
            "LICENSE_READ_ONLY",
            "Lisensi berada dalam mode baca-saja; pengiriman mutasi ditolak.",
        );
    }
    if body.events.is_empty() || body.events.len() > 50 {
        return json_error(
            StatusCode::BAD_REQUEST,
            "TURSO_SYNC_BATCH_INVALID",
            "Batch sinkronisasi harus berisi 1 sampai 50 event.",
        );
    }

    for event in &body.events {
        let domain = event.get("domain").and_then(Value::as_str).unwrap_or("");
        let operation = event.get("operation").and_then(Value::as_str).unwrap_or("");
        let entity_key = event
            .get("entity_key")
            .or_else(|| event.get("entityKey"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let payload = event
            .get("payload")
            .or_else(|| event.get("payload_json"))
            .or_else(|| event.get("payloadJson"))
            .cloned()
            .unwrap_or(Value::Null);
        let parsed_payload = match payload {
            Value::String(s) => serde_json::from_str::<Value>(&s).unwrap_or(Value::Null),
            other => other,
        };
        if let Err((code, msg)) = rbac::check_sync_event_permission(
            ctx.operator.is_superadmin,
            &ctx.operator.permissions,
            ctx.root_terdeteksi,
            domain,
            operation,
            entity_key,
            &parsed_payload,
        ) {
            return json_error(StatusCode::FORBIDDEN, code, msg);
        }
    }

    match state.turso.push_events(&body.events).await {
        Ok(results) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "results": results,
                "serverTimeEpoch": now_epoch_secs(),
            })),
        )
            .into_response(),
        Err(e) => json_error(StatusCode::BAD_REQUEST, e.code, e.message),
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPullRequest {
    #[serde(default)]
    pub last_revision: i64,
    #[serde(default)]
    pub tombstone_cursor: i64,
    #[serde(default)]
    pub table_revisions: HashMap<String, i64>,
    #[serde(default)]
    pub append_cursors: HashMap<String, i64>,
}

pub async fn sync_pull(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<SyncPullRequest>>,
) -> Response {
    let ctx = match authenticate_request(&state, &headers, None).await {
        Ok(c) => c,
        Err(resp) => return resp,
    };
    let req = body.map(|Json(v)| v).unwrap_or_default();
    let allowed = sync::allowed_snapshot_tables_for_permissions(
        &ctx.operator.permissions,
        ctx.operator.is_superadmin,
    );

    let pulse = state.turso.fetch_sync_pulse().await.ok().flatten();
    let wanted: std::collections::HashSet<String> = match pulse.as_ref() {
        Some(p) => p
            .iter()
            .filter(|(table, rev)| {
                allowed.contains(table.as_str())
                    && req.table_revisions.get(*table).copied().unwrap_or(0) != **rev
            })
            .map(|(table, _)| table.clone())
            .collect(),
        None => allowed.iter().map(|t| (*t).to_owned()).collect(),
    };

    let filtered_pulse = pulse.as_ref().map(|p| {
        p.iter()
            .filter(|(table, _)| allowed.contains(table.as_str()))
            .map(|(table, rev)| (table.clone(), *rev))
            .collect::<HashMap<String, i64>>()
    });

    if pulse.is_some() && wanted.is_empty() {
        let tls_pins = sign_tls_pins_bundle(
            &state.config.tls_pins,
            state.config.pin_signing_key_hex.as_deref(),
        );
        return (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "snapshot": { "revision": req.last_revision },
                "pulse": filtered_pulse,
                "serverTimeEpoch": now_epoch_secs(),
                "tlsPins": tls_pins,
            })),
        )
            .into_response();
    }

    let mut payload = match state
        .turso
        .pull_snapshot_tables(
            req.last_revision,
            Some(&wanted),
            req.tombstone_cursor,
            &req.append_cursors,
        )
        .await
    {
        Ok(p) => p,
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
    };

    // Saring payload sesuai izin operator (mencegah tabel di luar izin ikut terkirim)
    // sambil mempertahankan metadata sinkronisasi inkremental dan tombstone.
    if let Some(snapshot_obj) = payload.get_mut("snapshot").and_then(Value::as_object_mut) {
        let mut allowed_keys = std::collections::HashSet::new();
        allowed_keys.insert("revision");
        allowed_keys.insert("truncatedTables");
        allowed_keys.insert("appendCursors");
        allowed_keys.insert("appendTruncated");
        allowed_keys.insert("windows");
        allowed_keys.insert("tombstones");
        allowed_keys.insert("tombstoneCursor");
        allowed_keys.insert("partialKeys");
        for table_name in &allowed {
            if let Some(spec) = sync::snapshot_table_by_name(table_name) {
                allowed_keys.insert(spec.payload_key());
            }
        }
        snapshot_obj.retain(|k, _| allowed_keys.contains(k.as_str()));

        if let Some(tombstones) = snapshot_obj
            .get_mut("tombstones")
            .and_then(Value::as_array_mut)
        {
            tombstones.retain(|item| {
                let table = item
                    .get("table_name")
                    .or_else(|| item.get("table"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                allowed.contains(table)
            });
        }

        if let Some(settings) = snapshot_obj
            .get_mut("settings")
            .and_then(Value::as_array_mut)
        {
            settings.retain(|item| {
                let key = item.get("key").and_then(Value::as_str).unwrap_or("");
                !key.is_empty() && !sync::is_excluded_from_pull_setting(key)
            });
        }
    }

    let tls_pins = sign_tls_pins_bundle(
        &state.config.tls_pins,
        state.config.pin_signing_key_hex.as_deref(),
    );
    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "snapshot": payload.get("snapshot").cloned().unwrap_or(json!({})),
            "pulse": filtered_pulse,
            "serverTimeEpoch": now_epoch_secs(),
            "tlsPins": tls_pins,
        })),
    )
        .into_response()
}

// ── 4. Cloud-Only Actions ─────────────────────────────────────────────────────

pub async fn cloud_action(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(action): AxumPath<String>,
    body: Option<Json<Value>>,
) -> Response {
    let ctx = match authenticate_request(&state, &headers, None).await {
        Ok(c) => c,
        Err(resp) => return resp,
    };
    let payload = body.map(|Json(v)| v).unwrap_or_else(|| json!({}));
    let ip = client_ip(&headers);

    match action.as_str() {
        "time/now" => (
            StatusCode::OK,
            Json(json!({ "ok": true, "epoch": now_epoch_secs() })),
        )
            .into_response(),

        "pair/create-enrollment" => {
            if let Err(r) = require_superadmin_or_perm(&ctx, &["settings.manage"]) {
                return r;
            }
            if let Err(r) = enforce_read_only(&ctx, &["settings.manage"]) {
                return r;
            }
            if let Some(pwd) = payload
                .get("password")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            {
                let hash_row = match state
                    .turso
                    .query_one(
                        "SELECT password_hash FROM master_operator WHERE id = ? AND status_aktif = 1 LIMIT 1;",
                        vec![json!(ctx.operator.id)],
                    )
                    .await
                {
                    Ok(r) => r.to_objects().into_iter().next(),
                    Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
                };
                let stored_hash = hash_row
                    .as_ref()
                    .map(|row| text_col(row, "password_hash"))
                    .unwrap_or_default();
                if stored_hash.is_empty()
                    || !sekolah_core::turso::verify_password(pwd, &stored_hash)
                {
                    return json_error(
                        StatusCode::UNAUTHORIZED,
                        "LOGIN_REJECTED",
                        "Password Superadmin tidak sesuai.",
                    );
                }
            }
            let durasi = payload
                .get("durasiMenit")
                .and_then(Value::as_u64)
                .unwrap_or(15) as u32;
            let durasi = if matches!(durasi, 15 | 60 | 1440) {
                durasi
            } else {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "VALIDATION_ERROR",
                    "Durasi token harus 15, 60, atau 1440 menit.",
                );
            };
            let enrollment_token = random_token_hex(32);
            let token_hash = sha256_hex(&enrollment_token);
            let expires_at = now_epoch_secs() + i64::from(durasi) * 60;
            if let Err(e) = state
                .turso
                .query_one(
                    "INSERT INTO pairing_enrollment_token (token_hash, dibuat_oleh, expires_at) VALUES (?, ?, ?);",
                    vec![json!(token_hash), json!(ctx.operator.username), json!(expires_at)],
                )
                .await
            {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
            }
            (
                StatusCode::OK,
                Json(json!({
                    "ok": true,
                    "enrollmentToken": enrollment_token,
                    "expiresAt": expires_at,
                    "durasiMenit": durasi,
                    "tlsMode": state.config.tls_mode,
                    "tlsPins": state.config.tls_pins,
                })),
            )
                .into_response()
        }

        "devices/list" => {
            if !ctx.operator.is_superadmin {
                return json_error(
                    StatusCode::FORBIDDEN,
                    "FORBIDDEN",
                    "Hanya Superadmin yang dapat melihat daftar perangkat.",
                );
            }
            match state
                .turso
                .query_one(sekolah_core::perangkat::SQL_DAFTAR, vec![])
                .await
            {
                Ok(res) => (StatusCode::OK, Json(json!({ "ok": true, "devices": res.to_objects() }))).into_response(),
                Err(e) => json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
            }
        }

        "devices/approve" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let kode = payload.get("kodePerangkat").and_then(Value::as_str).unwrap_or("").trim();
            if kode.is_empty() {
                return json_error(StatusCode::BAD_REQUEST, "VALIDATION_ERROR", "kodePerangkat wajib diisi.");
            }
            if let Err(e) = state
                .turso
                .query_one(
                    sekolah_core::perangkat::SQL_SETUJUI,
                    vec![json!(ctx.operator.username), json!(kode)],
                )
                .await
            {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
            }
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }

        "devices/reject" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let kode = payload.get("kodePerangkat").and_then(Value::as_str).unwrap_or("").trim();
            let alasan = match sekolah_core::perangkat::validasi_alasan_tolak(
                payload.get("alasan").and_then(Value::as_str),
            ) {
                Ok(a) => a,
                Err(e) => return json_error(StatusCode::BAD_REQUEST, e.code, e.message),
            };
            if let Err(e) = state
                .turso
                .query_one(
                    sekolah_core::perangkat::SQL_TOLAK,
                    vec![json!(ctx.operator.username), json!(alasan), json!(kode)],
                )
                .await
            {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
            }
            revoke_all_device_sessions(&state.turso, kode, "device_rejected").await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }

        "devices/revoke" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let kode = payload.get("kodePerangkat").and_then(Value::as_str).unwrap_or("").trim();
            let alasan = match sekolah_core::perangkat::validasi_alasan(
                payload.get("alasan").and_then(Value::as_str).unwrap_or(""),
            ) {
                Ok(a) => a,
                Err(e) => return json_error(StatusCode::BAD_REQUEST, e.code, e.message),
            };
            if kode == ctx.claims.dev {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "VALIDATION_ERROR",
                    "Perangkat yang sedang dipakai tidak bisa dicabut dari sini.",
                );
            }
            if let Err(e) = state
                .turso
                .query_one(
                    sekolah_core::perangkat::SQL_CABUT,
                    vec![json!(ctx.operator.username), json!(alasan), json!(kode)],
                )
                .await
            {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
            }
            revoke_all_device_sessions(&state.turso, kode, "device_revoked").await;
            keamanan_canary::catat_kejadian_keamanan(
                &state.turso,
                InputKejadianKeamanan {
                    id_kejadian: None,
                    jenis: "keamanan_perangkat",
                    tingkat: "tinggi",
                    username_target: "",
                    pelaku: &ctx.operator.username,
                    ip_klien: &ip,
                    perangkat: kode,
                    jalur: "sync_admin",
                    ringkasan: &format!("Perangkat dicabut melalui sync server. {alasan}"),
                },
            )
            .await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }

        "devices/restore" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let kode = payload.get("kodePerangkat").and_then(Value::as_str).unwrap_or("").trim();
            if let Err(e) = state
                .turso
                .query_one(sekolah_core::perangkat::SQL_PULIHKAN, vec![json!(kode)])
                .await
            {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
            }
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }

        "keamanan/panel" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            match keamanan_canary::get_panel(&state.turso).await {
                Ok(mut v) => {
                    let blokir_root = is_root_block_enabled(&state.turso).await;
                    if let Some(obj) = v.as_object_mut() {
                        obj.insert("blokirRoot".to_owned(), json!(blokir_root));
                    }
                    (StatusCode::OK, Json(json!({ "ok": true, "data": v }))).into_response()
                }
                Err(e) => json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
            }
        }

        "keamanan/canary-add" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let u = payload.get("username").and_then(Value::as_str).unwrap_or("");
            let c = payload.get("catatan").and_then(Value::as_str).unwrap_or("");
            match keamanan_canary::add_canary(&state.turso, u, c, &ctx.operator.username).await {
                Ok(v) => (StatusCode::OK, Json(json!({ "ok": true, "data": v }))).into_response(),
                Err(e) => json_error(StatusCode::BAD_REQUEST, e.code, e.message),
            }
        }

        "keamanan/canary-toggle" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let u = payload.get("usernameNorm").and_then(Value::as_str).unwrap_or("");
            let aktif = payload.get("aktif").and_then(Value::as_bool).unwrap_or(false);
            match keamanan_canary::toggle_canary(&state.turso, u, aktif).await {
                Ok(v) => (StatusCode::OK, Json(json!({ "ok": true, "data": v }))).into_response(),
                Err(e) => json_error(StatusCode::BAD_REQUEST, e.code, e.message),
            }
        }

        "keamanan/canary-delete" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let u = payload.get("usernameNorm").and_then(Value::as_str).unwrap_or("");
            match keamanan_canary::delete_canary(&state.turso, u).await {
                Ok(v) => (StatusCode::OK, Json(json!({ "ok": true, "data": v }))).into_response(),
                Err(e) => json_error(StatusCode::BAD_REQUEST, e.code, e.message),
            }
        }

        "keamanan/root-policy-save" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let blokir = payload.get("blokirRoot").and_then(Value::as_bool).unwrap_or(false);
            if let Err(e) = state
                .turso
                .query_one(
                    "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
                    vec![json!(SETTING_BLOKIR_ROOT), json!(if blokir { "1" } else { "0" })],
                )
                .await
            {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
            }
            (StatusCode::OK, Json(json!({ "ok": true, "blokirRoot": blokir }))).into_response()
        }

        "keamanan/tamper-report" => {
            let jenis = payload
                .get("jenis")
                .and_then(Value::as_str)
                .unwrap_or("tamper");
            let ringkasan = payload
                .get("ringkasan")
                .and_then(Value::as_str)
                .unwrap_or("Indikasi modifikasi/instrumentasi terdeteksi pada perangkat.");
            append_security_log(
                state.config.security_log_file.as_deref(),
                "SECURITY_TAMPER",
                &ip,
                jenis,
                &ctx.operator.username,
            );
            keamanan_canary::catat_kejadian_keamanan(
                &state.turso,
                InputKejadianKeamanan {
                    id_kejadian: None,
                    jenis: "keamanan_perangkat",
                    tingkat: "kritis",
                    username_target: &ctx.operator.username,
                    pelaku: "",
                    ip_klien: &ip,
                    perangkat: &ctx.claims.dev,
                    jalur: "anti_tamper",
                    ringkasan,
                },
            )
            .await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }

        "license/status" => {
            let Ok((text, directive_text, _instance_code, today)) =
                read_license_context(&state.turso, false).await
            else {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, "LICENSE_ERROR", "Gagal membaca lisensi.");
            };
            let eval = license::evaluate_with_directive(
                text.as_deref(),
                &product_public_key_bytes(),
                &ctx.claims.dev,
                false,
                build_date_str(),
                &today,
                directive_text.as_deref(),
            );
            (
                StatusCode::OK,
                Json(json!({
                    "ok": true,
                    "evaluation": evaluation_to_ts_json(&eval),
                    "licenseText": text,
                    "directiveText": directive_text,
                })),
            )
                .into_response()
        }

        "license/install" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            let text = payload.get("licenseText").and_then(Value::as_str).unwrap_or("");
            if !license::is_signed_license_text(text) {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "LICENSE_INVALID",
                    "Teks lisensi tidak sah.",
                );
            }
            if let Err(e) = state
                .turso
                .query_one(
                    "INSERT INTO setting_gex_system (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
                    vec![json!(LICENSE_SETTING_KEY), json!(text.trim())],
                )
                .await
            {
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
            }
            keamanan_canary::catat_kejadian_keamanan(
                &state.turso,
                InputKejadianKeamanan {
                    id_kejadian: None,
                    jenis: "keamanan_db_lisensi",
                    tingkat: "info",
                    username_target: "",
                    pelaku: &ctx.operator.username,
                    ip_klien: &ip,
                    perangkat: &ctx.claims.dev,
                    jalur: "sync_admin",
                    ringkasan: "Lisensi aktif diperbarui melalui sync server.",
                },
            )
            .await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }

        "telegram/config-get" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            match telegram::get_config(&state.turso).await {
                Ok(v) => (StatusCode::OK, Json(json!({ "ok": true, "data": v }))).into_response(),
                Err(e) => json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
            }
        }

        "telegram/config-save" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            match telegram::save_config(&state.turso, &payload).await {
                Ok(v) => (StatusCode::OK, Json(json!({ "ok": true, "data": v }))).into_response(),
                Err(e) => json_error(StatusCode::BAD_REQUEST, e.code, e.message),
            }
        }

        "telegram/drain" => {
            if !ctx.operator.is_superadmin {
                return json_error(StatusCode::FORBIDDEN, "FORBIDDEN", "Hanya Superadmin.");
            }
            match telegram::drain(&state.turso, &state.http, "sync-server").await {
                Ok(v) => (StatusCode::OK, Json(json!({ "ok": true, "data": v }))).into_response(),
                Err(e) => json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message),
            }
        }

        _ => json_error(
            StatusCode::NOT_FOUND,
            "CLOUD_ACTION_NOT_FOUND",
            format!("Aksi cloud '{action}' tidak tersedia."),
        ),
    }
}

// ── 5. Internal License Check (K-11) ─────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InternalLicenseCheckRequest {
    #[serde(default)]
    pub host: Option<String>,
    #[serde(default = "default_true")]
    pub create_instance: bool,
}

fn default_true() -> bool {
    true
}

pub async fn internal_license_check(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<InternalLicenseCheckRequest>,
) -> Response {
    let expected = state.config.internal_secret.trim();
    if expected.is_empty() {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "INTERNAL_SECRET_NOT_CONFIGURED",
            "KOS_SYNC_INTERNAL_SECRET belum dikonfigurasi.",
        );
    }
    let provided = header_str(&headers, "x-kos-internal-secret").unwrap_or("");
    if !ct_eq_str(provided, expected) {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "INTERNAL_AUTH_FAILED",
            "Header internal tidak sah.",
        );
    }

    let (text, directive_text, instance_code, today) =
        match read_license_context(&state.turso, body.create_instance).await {
            Ok(v) => v,
            Err(resp) => return resp,
        };
    let host_clean = body
        .host
        .as_deref()
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .map(str::to_ascii_lowercase);
    let eval = evaluate_web_with_directive(
        text.as_deref(),
        &product_public_key_bytes(),
        &instance_code,
        host_clean.as_deref(),
        build_date_str(),
        &today,
        directive_text.as_deref(),
    );

    (
        StatusCode::OK,
        Json(json!({
            "evaluation": evaluation_to_ts_json(&eval),
            "context": {
                "text": text,
                "directiveText": directive_text,
                "instanceCode": instance_code,
                "today": today,
            },
        })),
    )
        .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InternalPairGenerateRequest {
    pub server_url: String,
    #[serde(default)]
    pub dibuat_oleh: String,
    pub durasi_menit: u32,
    #[serde(default)]
    pub tls_mode: Option<String>,
    #[serde(default)]
    pub tls_pins: Option<Vec<String>>,
}

pub async fn internal_pair_generate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<InternalPairGenerateRequest>,
) -> Response {
    let expected = state.config.internal_secret.trim();
    if expected.is_empty() {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "INTERNAL_SECRET_NOT_CONFIGURED",
            "KOS_SYNC_INTERNAL_SECRET belum dikonfigurasi.",
        );
    }
    let provided = header_str(&headers, "x-kos-internal-secret").unwrap_or("");
    if !ct_eq_str(provided, expected) {
        return json_error(
            StatusCode::UNAUTHORIZED,
            "INTERNAL_AUTH_FAILED",
            "Header internal tidak sah.",
        );
    }

    let durasi_menit = match sekolah_core::pairing::validasi_durasi_menit(body.durasi_menit) {
        Ok(d) => d,
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e.code, e.message),
    };
    let tls_mode = body
        .tls_mode
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&state.config.tls_mode);
    let tls_pins = body
        .tls_pins
        .as_deref()
        .unwrap_or(&state.config.tls_pins);

    let enrollment_token = random_token_hex(32);
    let token_hash = sha256_hex(&enrollment_token);
    let now = now_epoch_secs();
    let expires_at = now + i64::from(durasi_menit) * 60;
    let dibuat_oleh = if body.dibuat_oleh.trim().is_empty() {
        "web-admin"
    } else {
        body.dibuat_oleh.trim()
    };

    let pin = sekolah_core::pairing::generate_pairing_pin();
    let kode_terenkripsi = match sekolah_core::pairing::encrypt_kosp2_package(
        &body.server_url,
        &enrollment_token,
        tls_mode,
        tls_pins,
        expires_at,
        &pin,
    ) {
        Ok(k) => k,
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e.code, e.message),
    };

    if let Err(e) = state
        .turso
        .query_one(
            "INSERT INTO pairing_enrollment_token (token_hash, dibuat_oleh, expires_at) VALUES (?, ?, ?);",
            vec![json!(token_hash), json!(dibuat_oleh), json!(expires_at)],
        )
        .await
    {
        return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.code, e.message);
    }

    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "pairing": {
                "kodeTerenkripsi": kode_terenkripsi,
                "pin": pin.as_str(),
                "berlakuSampaiEpoch": expires_at,
                "berlakuSampaiWib": sekolah_core::pairing::format_wib_timestamp(expires_at),
                "durasiMenit": durasi_menit,
            },
        })),
    )
        .into_response()
}
