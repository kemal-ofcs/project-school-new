// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/pairing.rs`.

//! Paket kode koneksi terenkripsi (`KOSP1`) untuk pairing perangkat baru.
//!
//! Superadmin di perangkat utama mengenkripsi `TursoConfig` (provider, URL,
//! auth token, allow_insecure_transport, dan batas kedaluwarsa epoch) dengan
//! kunci turunan Argon2id dari PIN acak 8 karakter (`XXXX-XXXX`), lalu
//! membungkusnya memakai AES-256-GCM + AAD `KOSP1\x01`. Perangkat baru cukup
//! memindai QR / menempel kode + memasukkan PIN tanpa pernah melihat URL atau
//! Auth Token database.

use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use super::{
    models::CommandError,
    time_policy,
    turso::{normalize_database_url, DatabaseProvider, TursoConfig},
};

pub const PAIRING_PREFIX: &str = "KOSP1.";
pub const PAIRING_VERSION: u8 = 1;
pub const PAIRING_V2_PREFIX: &str = "KOSP2.";
pub const PAIRING_V2_VERSION: u8 = 2;
pub const PAIRING_PIN_ALPHABET: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
pub const PAIRING_PIN_LENGTH: usize = 8;
pub const PAIRING_DURATIONS_MINUTES: [u32; 3] = [15, 60, 1440];
pub const PAIRING_DEFAULT_DURATION_MINUTES: u32 = 15;
pub const PAIRING_MAX_CODE_BYTES: usize = 4096;

const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 16;
const MIN_PACKET_BYTES: usize = 1 + SALT_LEN + NONCE_LEN + TAG_LEN;

#[derive(Debug)]
pub struct PairingCredentials {
    pub provider: DatabaseProvider,
    pub database_url: String,
    pub auth_token: Zeroizing<String>,
    pub allow_insecure_transport: bool,
    pub expires_at_epoch: i64,
}

#[derive(Debug)]
pub struct AppServerPairingCredentials {
    pub server_url: String,
    pub enrollment_token: Zeroizing<String>,
    pub tls_mode: String,
    pub tls_pins: Vec<String>,
    pub expires_at_epoch: i64,
}

#[derive(Debug)]
pub enum DecodedPairing {
    LegacyDirect(PairingCredentials),
    AppServer(AppServerPairingCredentials),
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedPairing {
    pub kode_terenkripsi: String,
    pub pin: String,
    pub berlaku_sampai_epoch: i64,
    pub berlaku_sampai_wib: String,
    pub durasi_menit: u32,
}

#[derive(Serialize, Deserialize)]
struct PairingPayload {
    p: String,
    u: String,
    t: String,
    i: bool,
    e: i64,
}

#[derive(Serialize, Deserialize)]
struct PairingV2Payload {
    v: u8,
    u: String,
    t: String,
    m: String,
    p: Vec<String>,
    e: i64,
}

fn production_argon2_params() -> Result<Params, CommandError> {
    Params::new(65_536, 3, 1, Some(32)).map_err(|_| CommandError::internal())
}

pub fn validasi_durasi_menit(durasi: u32) -> Result<u32, CommandError> {
    if PAIRING_DURATIONS_MINUTES.contains(&durasi) {
        Ok(durasi)
    } else {
        Err(CommandError::new(
            "VALIDATION_ERROR",
            "Durasi berlaku kode koneksi harus 15 menit, 1 jam, atau 24 jam.",
        ))
    }
}

pub fn normalize_pairing_pin(raw: &str) -> Result<Zeroizing<String>, CommandError> {
    let cleaned: String = raw
        .chars()
        .filter(|ch| !ch.is_whitespace() && *ch != '-')
        .map(|ch| ch.to_ascii_uppercase())
        .collect();
    if cleaned.chars().count() != PAIRING_PIN_LENGTH
        || !cleaned.chars().all(|ch| PAIRING_PIN_ALPHABET.contains(ch))
    {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "PIN akses harus 8 karakter kombinasi huruf dan angka yang sah.",
        ));
    }
    Ok(Zeroizing::new(cleaned))
}

pub fn format_pairing_pin(normalized: &str) -> String {
    let mut out = String::with_capacity(PAIRING_PIN_LENGTH + 1);
    for (idx, ch) in normalized.chars().enumerate() {
        if idx == 4 {
            out.push('-');
        }
        out.push(ch);
    }
    out
}

pub fn generate_pairing_pin() -> Zeroizing<String> {
    let alphabet: Vec<char> = PAIRING_PIN_ALPHABET.chars().collect();
    let mut raw_bytes = [0u8; PAIRING_PIN_LENGTH];
    OsRng.fill_bytes(&mut raw_bytes);
    let mut normalized = Zeroizing::new(String::with_capacity(PAIRING_PIN_LENGTH));
    for b in raw_bytes {
        // 32 = 2^5, masking 0x1f bebas modulo bias.
        normalized.push(alphabet[(b & 0x1f) as usize]);
    }
    Zeroizing::new(format_pairing_pin(&normalized))
}

pub fn format_wib_timestamp(epoch_seconds: i64) -> String {
    let date = time_policy::wib_date_from_epoch(epoch_seconds);
    let sec_of_day = (epoch_seconds + 7 * 3600).rem_euclid(86_400);
    let hour = sec_of_day / 3600;
    let minute = (sec_of_day % 3600) / 60;
    let second = sec_of_day % 60;
    format!("{date} {hour:02}:{minute:02}:{second:02} WIB")
}

fn derive_key(
    pin_normalized: &str,
    salt: &[u8],
    params: Params,
) -> Result<Zeroizing<[u8; 32]>, CommandError> {
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = Zeroizing::new([0u8; 32]);
    argon2
        .hash_password_into(pin_normalized.as_bytes(), salt, key.as_mut())
        .map_err(|_| CommandError::internal())?;
    Ok(key)
}

pub fn encrypt_pairing_package(
    config: &TursoConfig,
    expires_at_epoch: i64,
    pin: &str,
) -> Result<String, CommandError> {
    encrypt_with_params(config, expires_at_epoch, pin, production_argon2_params()?)
}

fn encrypt_with_params(
    config: &TursoConfig,
    expires_at_epoch: i64,
    pin: &str,
    params: Params,
) -> Result<String, CommandError> {
    if config.provider.is_local_file() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Mode Database Lokal tidak dapat dibagikan ke perangkat lain.",
        ));
    }
    let trimmed_url = config.database_url.trim();
    if trimmed_url.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Alamat database belum dikonfigurasi.",
        ));
    }
    normalize_database_url(trimmed_url, config.provider, config.allow_insecure_transport)?;

    let normalized_pin = normalize_pairing_pin(pin)?;
    let payload = PairingPayload {
        p: config.provider.as_str().to_owned(),
        u: trimmed_url.to_owned(),
        t: config.auth_token.trim().to_owned(),
        i: config.allow_insecure_transport,
        e: expires_at_epoch,
    };
    let plaintext = Zeroizing::new(serde_json::to_vec(&payload).map_err(|_| CommandError::internal())?);

    let mut salt = [0u8; SALT_LEN];
    let mut nonce_bytes = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce_bytes);

    let key = derive_key(&normalized_pin, &salt, params)?;
    let cipher = Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| CommandError::internal())?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: plaintext.as_slice(),
                aad: obfstr::obfbytes!(b"KOSP1\x01"),
            },
        )
        .map_err(|_| CommandError::internal())?;

    let mut packet = Vec::with_capacity(1 + SALT_LEN + NONCE_LEN + ciphertext.len());
    packet.push(PAIRING_VERSION);
    packet.extend_from_slice(&salt);
    packet.extend_from_slice(&nonce_bytes);
    packet.extend_from_slice(&ciphertext);

    Ok(format!("{PAIRING_PREFIX}{}", URL_SAFE_NO_PAD.encode(packet)))
}

pub fn decrypt_pairing_package(
    raw_code: &str,
    pin: &str,
) -> Result<PairingCredentials, CommandError> {
    decrypt_with_params(raw_code, pin, production_argon2_params()?)
}

fn decrypt_with_params(
    raw_code: &str,
    pin: &str,
    params: Params,
) -> Result<PairingCredentials, CommandError> {
    let cleaned: String = raw_code.chars().filter(|ch| !ch.is_whitespace()).collect();
    if cleaned.is_empty() || cleaned.len() > PAIRING_MAX_CODE_BYTES {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Format kode koneksi tidak valid.",
        ));
    }
    let encoded = cleaned.strip_prefix(PAIRING_PREFIX).ok_or_else(|| {
        CommandError::new("VALIDATION_ERROR", "Kode koneksi harus berawalan KOSP1.")
    })?;
    let packet = URL_SAFE_NO_PAD.decode(encoded).map_err(|_| {
        CommandError::new("VALIDATION_ERROR", "Kode koneksi rusak atau tidak lengkap.")
    })?;
    if packet.len() < MIN_PACKET_BYTES || packet[0] != PAIRING_VERSION {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Versi atau struktur kode koneksi tidak dikenali.",
        ));
    }

    let normalized_pin = normalize_pairing_pin(pin)?;
    let salt = &packet[1..1 + SALT_LEN];
    let nonce_bytes = &packet[1 + SALT_LEN..1 + SALT_LEN + NONCE_LEN];
    let ciphertext = &packet[1 + SALT_LEN + NONCE_LEN..];

    let key = derive_key(&normalized_pin, salt, params)?;
    let cipher = Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| CommandError::internal())?;
    let plaintext = Zeroizing::new(
        cipher
            .decrypt(
                Nonce::from_slice(nonce_bytes),
                Payload {
                    msg: ciphertext,
                    aad: obfstr::obfbytes!(b"KOSP1\x01"),
                },
            )
            .map_err(|_| {
                CommandError::new(
                    "PAIRING_DECRYPT_FAILED",
                    "Kode koneksi atau PIN akses tidak cocok.",
                )
            })?,
    );

    let payload: PairingPayload = serde_json::from_slice(plaintext.as_slice()).map_err(|_| {
        CommandError::new(
            "PAIRING_DECRYPT_FAILED",
            "Isi kode koneksi tidak dapat dibaca.",
        )
    })?;

    let provider = match payload.p.as_str() {
        "turso" => DatabaseProvider::Turso,
        "self_hosted" => DatabaseProvider::SelfHosted,
        _ => {
            return Err(CommandError::new(
                "VALIDATION_ERROR",
                "Provider database pada kode koneksi tidak didukung.",
            ))
        }
    };

    normalize_database_url(&payload.u, provider, payload.i)?;

    Ok(PairingCredentials {
        provider,
        database_url: payload.u,
        auth_token: Zeroizing::new(payload.t),
        allow_insecure_transport: payload.i,
        expires_at_epoch: payload.e,
    })
}

/// Enkripsi paket pairing 3-tier `KOSP2.` (nol token database, membawa
/// `enrollment_token` sekali pakai, mode TLS, dan pin SPKI/CA SHA-256 TOFU).
pub fn encrypt_kosp2_package(
    server_url: &str,
    enrollment_token: &str,
    tls_mode: &str,
    tls_pins: &[String],
    expires_at_epoch: i64,
    pin: &str,
) -> Result<String, CommandError> {
    encrypt_kosp2_with_params(
        server_url,
        enrollment_token,
        tls_mode,
        tls_pins,
        expires_at_epoch,
        pin,
        production_argon2_params()?,
    )
}

fn encrypt_kosp2_with_params(
    server_url: &str,
    enrollment_token: &str,
    tls_mode: &str,
    tls_pins: &[String],
    expires_at_epoch: i64,
    pin: &str,
    params: Params,
) -> Result<String, CommandError> {
    let trimmed_url = server_url.trim().trim_end_matches('/');
    if trimmed_url.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Alamat server aplikasi belum dikonfigurasi.",
        ));
    }
    normalize_database_url(trimmed_url, DatabaseProvider::AppServer, false)?;

    let token = enrollment_token.trim();
    if token.len() < 16 {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Token pendaftaran (enrollment_token) tidak sah.",
        ));
    }
    let mode_norm = tls_mode.trim().to_ascii_lowercase();
    if !super::tls_pinning::is_valid_tls_mode(&mode_norm) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Mode TLS pairing harus public_ca atau internal_ca.",
        ));
    }
    if tls_pins.len() > 2 {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Daftar pin TLS pairing maksimal 2 entri.",
        ));
    }
    if mode_norm == "internal_ca" && tls_pins.is_empty() {
        return Err(CommandError::new(
            "TLS_PIN_REQUIRED",
            "Mode internal_ca wajib menyertakan 1 sampai 2 pin SHA-256 sertifikat server.",
        ));
    }
    let mut clean_pins = Vec::with_capacity(tls_pins.len());
    for raw_pin in tls_pins {
        let p = raw_pin.trim();
        if super::tls_pinning::normalize_pin(p).is_none() {
            return Err(CommandError::new(
                "TLS_PIN_INVALID",
                "Format pin SHA-256 pada paket pairing KOSP2 tidak valid.",
            ));
        }
        clean_pins.push(p.to_owned());
    }

    let normalized_pin = normalize_pairing_pin(pin)?;
    let payload = PairingV2Payload {
        v: PAIRING_V2_VERSION,
        u: trimmed_url.to_owned(),
        t: token.to_owned(),
        m: mode_norm,
        p: clean_pins,
        e: expires_at_epoch,
    };
    let plaintext =
        Zeroizing::new(serde_json::to_vec(&payload).map_err(|_| CommandError::internal())?);

    let mut salt = [0u8; SALT_LEN];
    let mut nonce_bytes = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce_bytes);

    let key = derive_key(&normalized_pin, &salt, params)?;
    let cipher = Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| CommandError::internal())?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: plaintext.as_slice(),
                aad: obfstr::obfbytes!(b"KOSP2\x02"),
            },
        )
        .map_err(|_| CommandError::internal())?;

    let mut packet = Vec::with_capacity(1 + SALT_LEN + NONCE_LEN + ciphertext.len());
    packet.push(PAIRING_V2_VERSION);
    packet.extend_from_slice(&salt);
    packet.extend_from_slice(&nonce_bytes);
    packet.extend_from_slice(&ciphertext);

    Ok(format!("{PAIRING_V2_PREFIX}{}", URL_SAFE_NO_PAD.encode(packet)))
}

pub fn decrypt_kosp2_package(
    raw_code: &str,
    pin: &str,
) -> Result<AppServerPairingCredentials, CommandError> {
    decrypt_kosp2_with_params(raw_code, pin, production_argon2_params()?)
}

fn decrypt_kosp2_with_params(
    raw_code: &str,
    pin: &str,
    params: Params,
) -> Result<AppServerPairingCredentials, CommandError> {
    let cleaned: String = raw_code.chars().filter(|ch| !ch.is_whitespace()).collect();
    if cleaned.is_empty() || cleaned.len() > PAIRING_MAX_CODE_BYTES {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Format kode koneksi tidak valid.",
        ));
    }
    let encoded = cleaned.strip_prefix(PAIRING_V2_PREFIX).ok_or_else(|| {
        CommandError::new("VALIDATION_ERROR", "Kode koneksi harus berawalan KOSP2.")
    })?;
    let packet = URL_SAFE_NO_PAD.decode(encoded).map_err(|_| {
        CommandError::new("VALIDATION_ERROR", "Kode koneksi rusak atau tidak lengkap.")
    })?;
    if packet.len() < MIN_PACKET_BYTES || packet[0] != PAIRING_V2_VERSION {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Versi atau struktur kode koneksi KOSP2 tidak dikenali.",
        ));
    }

    let normalized_pin = normalize_pairing_pin(pin)?;
    let salt = &packet[1..1 + SALT_LEN];
    let nonce_bytes = &packet[1 + SALT_LEN..1 + SALT_LEN + NONCE_LEN];
    let ciphertext = &packet[1 + SALT_LEN + NONCE_LEN..];

    let key = derive_key(&normalized_pin, salt, params)?;
    let cipher = Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| CommandError::internal())?;
    let plaintext = Zeroizing::new(
        cipher
            .decrypt(
                Nonce::from_slice(nonce_bytes),
                Payload {
                    msg: ciphertext,
                    aad: obfstr::obfbytes!(b"KOSP2\x02"),
                },
            )
            .map_err(|_| {
                CommandError::new(
                    "PAIRING_DECRYPT_FAILED",
                    "Kode koneksi atau PIN akses tidak cocok.",
                )
            })?,
    );

    let payload: PairingV2Payload = serde_json::from_slice(plaintext.as_slice()).map_err(|_| {
        CommandError::new(
            "PAIRING_DECRYPT_FAILED",
            "Isi kode koneksi KOSP2 tidak dapat dibaca.",
        )
    })?;
    if payload.v != PAIRING_V2_VERSION || payload.t.trim().len() < 16 {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Muatan kode koneksi KOSP2 tidak valid.",
        ));
    }
    let mode_norm = payload.m.trim().to_ascii_lowercase();
    if !super::tls_pinning::is_valid_tls_mode(&mode_norm) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Mode TLS pada kode koneksi KOSP2 tidak dikenali.",
        ));
    }
    if mode_norm == "internal_ca" && payload.p.is_empty() {
        return Err(CommandError::new(
            "TLS_PIN_REQUIRED",
            "Kode koneksi LAN wajib menyertakan pin SHA-256 server.",
        ));
    }
    for p in &payload.p {
        if super::tls_pinning::normalize_pin(p).is_none() {
            return Err(CommandError::new(
                "TLS_PIN_INVALID",
                "Pin SHA-256 pada kode koneksi KOSP2 tidak valid.",
            ));
        }
    }
    let clean_url = payload.u.trim().trim_end_matches('/').to_owned();
    normalize_database_url(&clean_url, DatabaseProvider::AppServer, false)?;

    Ok(AppServerPairingCredentials {
        server_url: clean_url,
        enrollment_token: Zeroizing::new(payload.t),
        tls_mode: mode_norm,
        tls_pins: payload.p,
        expires_at_epoch: payload.e,
    })
}

/// Dekripsi paket pairing `KOSP2.` (3-tier) atau `KOSP1.` (legacy 2-tier).
pub fn decrypt_any_pairing_package(
    raw_code: &str,
    pin: &str,
) -> Result<DecodedPairing, CommandError> {
    let cleaned: String = raw_code.chars().filter(|ch| !ch.is_whitespace()).collect();
    if cleaned.starts_with(PAIRING_V2_PREFIX) {
        decrypt_kosp2_package(&cleaned, pin).map(DecodedPairing::AppServer)
    } else if cleaned.starts_with(PAIRING_PREFIX) {
        decrypt_pairing_package(&cleaned, pin).map(DecodedPairing::LegacyDirect)
    } else {
        Err(CommandError::new(
            "VALIDATION_ERROR",
            "Kode koneksi harus berawalan KOSP2. atau KOSP1.",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_params() -> Params {
        Params::new(4096, 1, 1, Some(32)).expect("test argon2 params")
    }

    #[test]
    fn roundtrip_produksi_turso_dan_self_hosted() {
        let turso = TursoConfig::turso(
            "libsql://sekolah-uji.turso.io".into(),
            "eyJhbGciOiJFZERTQSJ9.token".into(),
        );
        let pin = generate_pairing_pin();
        let kode = encrypt_pairing_package(&turso, 1_796_793_600, &pin).expect("enkripsi turso");
        assert!(kode.starts_with(PAIRING_PREFIX));

        let dekrip = decrypt_pairing_package(&kode, &pin).expect("dekripsi turso");
        assert_eq!(dekrip.provider, DatabaseProvider::Turso);
        assert_eq!(dekrip.database_url, "libsql://sekolah-uji.turso.io");
        assert_eq!(dekrip.auth_token.as_str(), "eyJhbGciOiJFZERTQSJ9.token");
        assert!(!dekrip.allow_insecure_transport);
        assert_eq!(dekrip.expires_at_epoch, 1_796_793_600);

        let self_hosted = TursoConfig::new(
            "http://192.168.1.50:8080".into(),
            String::new(),
            DatabaseProvider::SelfHosted,
            true,
        );
        let kode_sh = encrypt_with_params(&self_hosted, 1_800_000_000, "ABCD-2345", test_params())
            .expect("enkripsi self_hosted");
        let dekrip_sh = decrypt_with_params(&kode_sh, "abcd 2345", test_params())
            .expect("dekripsi self_hosted");
        assert_eq!(dekrip_sh.provider, DatabaseProvider::SelfHosted);
        assert_eq!(dekrip_sh.database_url, "http://192.168.1.50:8080");
        assert_eq!(dekrip_sh.auth_token.as_str(), "");
        assert!(dekrip_sh.allow_insecure_transport);
    }

    #[test]
    fn tolak_pin_salah_dan_paket_dimodifikasi() {
        let cfg = TursoConfig::turso("libsql://uji.turso.io".into(), "rahasia".into());
        let kode = encrypt_with_params(&cfg, 1_796_793_600, "K7M9-P4X2", test_params())
            .expect("enkripsi");

        // PIN salah
        let err = decrypt_with_params(&kode, "K7M9-P4X3", test_params()).expect_err("pin salah");
        assert_eq!(err.code, "PAIRING_DECRYPT_FAILED");

        // Whitespace di tengah kode tetap sah saat disalin lewat chat
        let berspasi = format!("{}\n{}", &kode[..20], &kode[20..]);
        assert!(decrypt_with_params(&berspasi, "k7m9 p4x2", test_params()).is_ok());

        // Ciphertext dirusak (ubah 1 karakter di akhir payload base64)
        let mut rusak = kode.clone();
        let last = rusak.pop().expect("ada karakter");
        rusak.push(if last == 'A' { 'B' } else { 'A' });
        assert!(decrypt_with_params(&rusak, "K7M9-P4X2", test_params()).is_err());

        // Prefix salah / terlalu panjang
        assert!(decrypt_with_params("SALAH.abc", "K7M9-P4X2", test_params()).is_err());
        let terlalu_panjang = format!("{PAIRING_PREFIX}{}", "A".repeat(PAIRING_MAX_CODE_BYTES));
        assert!(decrypt_with_params(&terlalu_panjang, "K7M9-P4X2", test_params()).is_err());
    }

    #[test]
    fn tolak_local_file_dan_durasi_tidak_sah() {
        let local = TursoConfig::new(
            "/tmp/sppg-hub.db".into(),
            String::new(),
            DatabaseProvider::LocalFile,
            false,
        );
        assert!(encrypt_with_params(&local, 1_796_793_600, "K7M9-P4X2", test_params()).is_err());

        for sah in [15, 60, 1440] {
            assert_eq!(validasi_durasi_menit(sah).expect("durasi sah"), sah);
        }
        for salah in [0, 5, 30, 120, 2880] {
            assert!(validasi_durasi_menit(salah).is_err());
        }
    }

    #[test]
    fn normalisasi_pin_dan_format_wib() {
        assert_eq!(
            normalize_pairing_pin("k7m9 p4x2").expect("pin").as_str(),
            "K7M9P4X2"
        );
        assert_eq!(
            format_pairing_pin(&normalize_pairing_pin("k7m9-p4x2").expect("pin")),
            "K7M9-P4X2"
        );
        // Karakter mirip (0, 1, I, O) ditolak
        assert!(normalize_pairing_pin("K7M0-P4X2").is_err());
        assert!(normalize_pairing_pin("K7M1-P4X2").is_err());
        assert!(normalize_pairing_pin("K7MI-P4X2").is_err());
        assert!(normalize_pairing_pin("K7MO-P4X2").is_err());
        assert!(normalize_pairing_pin("K7M9-P4X").is_err());

        // 2026-12-09T00:00:00Z = 2026-12-09 07:00:00 WIB (epoch 1796774400)
        assert_eq!(format_wib_timestamp(1_796_774_400), "2026-12-09 07:00:00 WIB");
    }

    #[test]
    fn roundtrip_kosp2_dan_isolasi_aad_terhadap_kosp1() {
        let pin_tls = format!("spki:{}", "a".repeat(64));
        let kode = encrypt_kosp2_with_params(
            "https://sekolah.domain-uji.sch.id/",
            "enr_0123456789abcdef0123456789abcdef",
            "internal_ca",
            &[pin_tls.clone()],
            1_800_000_000,
            "K7M9-P4X2",
            test_params(),
        )
        .expect("enkripsi kosp2");
        assert!(kode.starts_with(PAIRING_V2_PREFIX));

        let dec = decrypt_kosp2_with_params(&kode, "k7m9 p4x2", test_params())
            .expect("dekripsi kosp2");
        assert_eq!(dec.server_url, "https://sekolah.domain-uji.sch.id");
        assert_eq!(dec.tls_mode, "internal_ca");
        assert_eq!(dec.tls_pins, vec![pin_tls]);
        assert_eq!(dec.expires_at_epoch, 1_800_000_000);
        assert!(dec.enrollment_token.starts_with("enr_"));

        // Ganti prefix KOSP2. -> KOSP1. harus gagal karena AAD berbeda.
        let spoofed = kode.replacen(PAIRING_V2_PREFIX, PAIRING_PREFIX, 1);
        assert!(decrypt_with_params(&spoofed, "K7M9-P4X2", test_params()).is_err());

        // Mode internal_ca tanpa pin ditolak.
        assert!(encrypt_kosp2_with_params(
            "https://sekolah.lan",
            "enr_0123456789abcdef0123456789abcdef",
            "internal_ca",
            &[],
            1_800_000_000,
            "K7M9-P4X2",
            test_params(),
        )
        .is_err());
    }
}
