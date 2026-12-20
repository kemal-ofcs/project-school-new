use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use hmac::{Hmac, Mac};
use rand_core::{OsRng, RngCore};
use ring::signature::{Ed25519KeyPair, KeyPair};
use sekolah_core::keamanan_canary::format_log_keamanan_json;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

type HmacSha256 = Hmac<Sha256>;

pub const ACCESS_TOKEN_PREFIX: &str = "KOSS1.";
pub const ACCESS_TOKEN_TTL_SECS: i64 = 15 * 60;
pub const REFRESH_TOKEN_TTL_SECS: i64 = 30 * 24 * 60 * 60;
const SECURITY_LOG_MAX_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessTokenClaims {
    pub sid: String,
    pub dev: String,
    pub uid: i64,
    pub perm_rev: i64,
    pub root: bool,
    pub exp: i64,
}

pub fn now_epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn random_token_hex(bytes_len: usize) -> String {
    let mut buf = vec![0u8; bytes_len];
    OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}

pub fn ct_eq_str(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.as_bytes().ct_eq(b.as_bytes()).into()
}

pub fn ct_eq_hash(raw: &str, expected_hex_hash: &str) -> bool {
    if expected_hex_hash.trim().is_empty() {
        return false;
    }
    let actual = sha256_hex(raw);
    ct_eq_str(&actual, expected_hex_hash.trim())
}

pub fn sign_access_token(secret: &[u8], claims: &AccessTokenClaims) -> Result<String, String> {
    let payload_bytes = serde_json::to_vec(claims).map_err(|e| e.to_string())?;
    let payload_b64 = URL_SAFE_NO_PAD.encode(payload_bytes);
    let signing_input = format!("{ACCESS_TOKEN_PREFIX}{payload_b64}");
    let mut mac = HmacSha256::new_from_slice(secret).map_err(|e| e.to_string())?;
    mac.update(signing_input.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    Ok(format!("{signing_input}.{sig_b64}"))
}

pub fn verify_access_token(secret: &[u8], token: &str) -> Option<AccessTokenClaims> {
    let rest = token.trim().strip_prefix(ACCESS_TOKEN_PREFIX)?;
    let (payload_b64, sig_b64) = rest.split_once('.')?;
    let signing_input = format!("{ACCESS_TOKEN_PREFIX}{payload_b64}");
    let mut mac = HmacSha256::new_from_slice(secret).ok()?;
    mac.update(signing_input.as_bytes());
    let expected_sig = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    if !ct_eq_str(&expected_sig, sig_b64) {
        return None;
    }
    let payload_bytes = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
    let claims: AccessTokenClaims = serde_json::from_slice(&payload_bytes).ok()?;
    if claims.exp < now_epoch_secs() {
        return None;
    }
    Some(claims)
}

/// Tulis 1 baris JSONL ke `KOS_SECURITY_LOG_FILE` (rotasi 10 MB ke `.1`).
pub fn append_security_log(
    log_path: Option<&Path>,
    event: &str,
    ip: &str,
    jalur: &str,
    username: &str,
) {
    let ts = now_epoch_secs().to_string();
    let line = format_log_keamanan_json(event, ip, jalur, username, &ts);
    eprintln!("{line}");

    let Some(path) = log_path else {
        return;
    };
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    if let Ok(meta) = fs::metadata(path) {
        if meta.len() >= SECURITY_LOG_MAX_BYTES {
            let backup = path.with_extension(format!(
                "{}.1",
                path.extension().and_then(|e| e.to_str()).unwrap_or("jsonl")
            ));
            let _ = fs::rename(path, backup);
        }
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{line}");
    }
}

/// Buat paket rotasi pin TLS bertanda tangan Ed25519 untuk respons `/_sync/pull`.
pub fn sign_tls_pins_bundle(
    pins: &[String],
    signing_key_hex: Option<&str>,
) -> Option<serde_json::Value> {
    if pins.is_empty() {
        return None;
    }
    let key_hex = signing_key_hex?.trim();
    let seed = hex::decode(key_hex).ok()?;
    let key_pair = Ed25519KeyPair::from_seed_unchecked(&seed).ok()?;
    let issued_at = now_epoch_secs();
    let payload = serde_json::json!({
        "pins": pins,
        "issuedAt": issued_at,
    });
    let payload_bytes = serde_json::to_vec(&payload).ok()?;
    let payload_b64 = URL_SAFE_NO_PAD.encode(&payload_bytes);
    let sig_b64 = URL_SAFE_NO_PAD.encode(key_pair.sign(&payload_bytes).as_ref());
    let pub_hex = hex::encode(key_pair.public_key().as_ref());
    Some(serde_json::json!({
        "pins": pins,
        "issuedAt": issued_at,
        "payload": payload_b64,
        "signature": sig_b64,
        "publicKey": pub_hex,
    }))
}
