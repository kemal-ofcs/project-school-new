// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/tls_pinning.rs`.

//! Verifikasi TLS Pinning dinamis (TOFU) dan anti-MITM untuk koneksi 3-tier (`KOSP2`).
//!
//! - Mode `public_ca`: wajib lolos validasi rantai `webpki-roots` (tanpa User CA OS)
//!   dan, bila daftar pin tidak kosong, minimal satu sertifikat pada rantai
//!   harus cocok dengan pin SHA-256 (constant-time).
//! - Mode `internal_ca`: menolak daftar pin kosong (fail-closed), memverifikasi
//!   minimal satu sertifikat pada rantai terhadap pin SHA-256 (SPKI/sertifikat)
//!   secara constant-time, tanpa pernah menyalakan `danger_accept_invalid_certs`.

use std::sync::Arc;
use std::time::Duration;

use base64::{engine::general_purpose::{STANDARD as B64_STD, URL_SAFE_NO_PAD}, Engine as _};
use reqwest::Client;
use ring::signature::{UnparsedPublicKey, ED25519};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::client::WebPkiServerVerifier;
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, Error as TlsError, RootCertStore, SignatureScheme};
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::models::CommandError;

pub const TLS_MODE_PUBLIC_CA: &str = "public_ca";
pub const TLS_MODE_INTERNAL_CA: &str = "internal_ca";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TlsPinMode {
    PublicCa,
    InternalCa,
}

impl TlsPinMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::PublicCa => TLS_MODE_PUBLIC_CA,
            Self::InternalCa => TLS_MODE_INTERNAL_CA,
        }
    }
}

pub fn parse_tls_mode(raw: &str) -> TlsPinMode {
    match raw.trim().to_ascii_lowercase().as_str() {
        "internal_ca" | "internal" => TlsPinMode::InternalCa,
        _ => TlsPinMode::PublicCa,
    }
}

pub fn is_valid_tls_mode(raw: &str) -> bool {
    matches!(
        raw.trim().to_ascii_lowercase().as_str(),
        "public_ca" | "internal_ca"
    )
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PinSpec {
    Spki([u8; 32]),
    Cert([u8; 32]),
    SpkiOrCert([u8; 32]),
}

fn decode_hex_32(hex_str: &str) -> Option<[u8; 32]> {
    let bytes = hex::decode(hex_str.trim()).ok()?;
    if bytes.len() != 32 {
        return None;
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&bytes);
    Some(out)
}

/// Terima format pin:
/// - `sha256/<base64>` (format standar SPKI pin)
/// - `spki:<64-hex>`
/// - `cert:<64-hex>`
/// - `<64-hex>` (mencocokkan SPKI atau sertifikat DER penuh)
pub fn normalize_pin(raw: &str) -> Option<PinSpec> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(b64) = trimmed.strip_prefix("sha256/") {
        let decoded = B64_STD.decode(b64.trim()).ok()?;
        if decoded.len() != 32 {
            return None;
        }
        let mut out = [0u8; 32];
        out.copy_from_slice(&decoded);
        return Some(PinSpec::Spki(out));
    }
    if let Some(hex_part) = trimmed.strip_prefix("spki:") {
        return decode_hex_32(hex_part).map(PinSpec::Spki);
    }
    if let Some(hex_part) = trimmed.strip_prefix("cert:") {
        return decode_hex_32(hex_part).map(PinSpec::Cert);
    }
    if trimmed.len() == 64 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return decode_hex_32(trimmed).map(PinSpec::SpkiOrCert);
    }
    None
}

/// Baca satu TLV DER: mengembalikan `(tag, full_slice, value_slice, rest)`.
fn read_der_tlv(input: &[u8]) -> Option<(u8, &[u8], &[u8], &[u8])> {
    let &tag = input.first()?;
    let &len_byte = input.get(1)?;
    let (header_len, value_len) = if len_byte & 0x80 == 0 {
        (2usize, usize::from(len_byte))
    } else {
        let num_bytes = usize::from(len_byte & 0x7f);
        if num_bytes == 0 || num_bytes > 4 {
            return None;
        }
        let len_bytes = input.get(2..2 + num_bytes)?;
        let mut val = 0usize;
        for &b in len_bytes {
            val = val.checked_shl(8)?.checked_add(usize::from(b))?;
        }
        (2 + num_bytes, val)
    };
    let end = header_len.checked_add(value_len)?;
    let full = input.get(..end)?;
    let value = input.get(header_len..end)?;
    let rest = input.get(end..)?;
    Some((tag, full, value, rest))
}

/// Ekstrak slice penuh TLV `subjectPublicKeyInfo` (`SEQUENCE`, tag `0x30`)
/// dari sertifikat X.509 DER tanpa dependensi eksternal.
pub fn extract_spki_der(cert_der: &[u8]) -> Option<&[u8]> {
    let (outer_tag, _, outer_val, _) = read_der_tlv(cert_der)?;
    if outer_tag != 0x30 {
        return None;
    }
    let (tbs_tag, _, tbs_val, _) = read_der_tlv(outer_val)?;
    if tbs_tag != 0x30 {
        return None;
    }
    let mut cursor = tbs_val;
    // Field version bersifat opsional dan bertag context-specific [0] (0xA0).
    if cursor.first().copied() == Some(0xA0) {
        let (_, _, _, rest) = read_der_tlv(cursor)?;
        cursor = rest;
    }
    // Lewati: serialNumber, signature, issuer, validity, subject.
    for _ in 0..5 {
        let (_, _, _, rest) = read_der_tlv(cursor)?;
        cursor = rest;
    }
    let (spki_tag, spki_full, _, _) = read_der_tlv(cursor)?;
    if spki_tag != 0x30 {
        return None;
    }
    Some(spki_full)
}

fn sha256_bytes(input: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(input);
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

pub fn sha256_cert_hex(cert_der: &[u8]) -> String {
    hex::encode(sha256_bytes(cert_der))
}

pub fn sha256_spki_hex(cert_der: &[u8]) -> Option<String> {
    extract_spki_der(cert_der).map(|spki| hex::encode(sha256_bytes(spki)))
}

fn ct_eq_bytes(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    std::hint::black_box(diff) == 0
}

fn cert_matches_any_pin(cert_der: &[u8], pins: &[PinSpec]) -> bool {
    let cert_hash = sha256_bytes(cert_der);
    let spki_hash = extract_spki_der(cert_der).map(sha256_bytes);
    pins.iter().any(|pin| match pin {
        PinSpec::Cert(expected) => ct_eq_bytes(&cert_hash, expected),
        PinSpec::Spki(expected) => spki_hash
            .as_ref()
            .is_some_and(|actual| ct_eq_bytes(actual, expected)),
        PinSpec::SpkiOrCert(expected) => {
            ct_eq_bytes(&cert_hash, expected)
                || spki_hash
                    .as_ref()
                    .is_some_and(|actual| ct_eq_bytes(actual, expected))
        }
    })
}

fn chain_matches_pins(
    end_entity: &CertificateDer<'_>,
    intermediates: &[CertificateDer<'_>],
    pins: &[PinSpec],
) -> bool {
    if cert_matches_any_pin(end_entity.as_ref(), pins) {
        return true;
    }
    intermediates
        .iter()
        .any(|cert| cert_matches_any_pin(cert.as_ref(), pins))
}

#[derive(Debug)]
struct PinnedCertVerifier {
    mode: TlsPinMode,
    pins: Vec<PinSpec>,
    webpki_verifier: Arc<WebPkiServerVerifier>,
}

impl PinnedCertVerifier {
    fn new(mode: TlsPinMode, raw_pins: &[String]) -> Result<Self, CommandError> {
        let mut pins = Vec::with_capacity(raw_pins.len());
        for raw in raw_pins {
            let parsed = normalize_pin(raw).ok_or_else(|| {
                CommandError::new(
                    "TLS_PIN_INVALID",
                    "Format sidik jari sertifikat TLS (pin SHA-256) tidak valid.",
                )
            })?;
            pins.push(parsed);
        }
        if mode == TlsPinMode::InternalCa && pins.is_empty() {
            return Err(CommandError::new(
                "TLS_PIN_REQUIRED",
                "Mode TLS internal_ca wajib menyertakan minimal satu pin SHA-256 sertifikat server.",
            ));
        }

        let mut root_store = RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let webpki_verifier = WebPkiServerVerifier::builder_with_provider(
            Arc::new(root_store),
            Arc::new(rustls::crypto::ring::default_provider()),
        )
        .build()
        .map_err(|_| CommandError::internal())?;

        Ok(Self {
            mode,
            pins,
            webpki_verifier,
        })
    }
}

impl ServerCertVerifier for PinnedCertVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, TlsError> {
        match self.mode {
            TlsPinMode::PublicCa => {
                let verified = self.webpki_verifier.verify_server_cert(
                    end_entity,
                    intermediates,
                    server_name,
                    ocsp_response,
                    now,
                )?;
                if !self.pins.is_empty() && !chain_matches_pins(end_entity, intermediates, &self.pins)
                {
                    return Err(TlsError::General(
                        "Sidik jari sertifikat TLS server tidak cocok dengan pin yang diikat."
                            .into(),
                    ));
                }
                Ok(verified)
            }
            TlsPinMode::InternalCa => {
                if self.pins.is_empty() {
                    return Err(TlsError::General(
                        "Pin TLS internal_ca kosong.".into(),
                    ));
                }
                if !chain_matches_pins(end_entity, intermediates, &self.pins) {
                    return Err(TlsError::General(
                        "Sidik jari sertifikat CA/server LAN tidak cocok dengan pin pairing KOSP2."
                            .into(),
                    ));
                }
                Ok(ServerCertVerified::assertion())
            }
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        self.webpki_verifier
            .verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        self.webpki_verifier
            .verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.webpki_verifier.supported_verify_schemes()
    }
}

/// Bangun `reqwest::Client` dengan `rustls` + `webpki-roots` + `PinnedCertVerifier`.
pub fn build_pinned_http_client(
    tls_mode: &str,
    pins: &[String],
    timeout_secs: u64,
) -> Result<Client, CommandError> {
    let mode = parse_tls_mode(tls_mode);
    let verifier = Arc::new(PinnedCertVerifier::new(mode, pins)?);
    let tls_config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|_| CommandError::internal())?
    .dangerous()
    .with_custom_certificate_verifier(verifier)
    .with_no_client_auth();

    Client::builder()
        .use_preconfigured_tls(tls_config)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent("Manajemen-Sekolah-Client/1.0")
        .build()
        .map_err(|_| {
            CommandError::new(
                "HTTP_CLIENT_ERROR",
                "Klien HTTPS dengan verifikasi pin TLS gagal dibuat.",
            )
        })
}

/// Verifikasi bundel rotasi pin TLS bertanda tangan Ed25519 dari `POST /_sync/pull`.
/// Format sesuai `crates/sekolah-sync-server/src/auth.rs::sign_tls_pins_bundle`:
/// `{ pins, issuedAt, payload (base64url), signature (base64url), publicKey (hex) }`.
pub fn verify_signed_tls_pins_bundle(
    bundle: &Value,
    expected_pub_key_hex: Option<&str>,
    last_issued_at: i64,
) -> Option<(Vec<String>, String, i64)> {
    let obj = bundle.as_object()?;
    let payload_b64 = obj.get("payload")?.as_str()?.trim();
    let sig_b64 = obj.get("signature")?.as_str()?.trim();
    let pub_hex = obj.get("publicKey")?.as_str()?.trim().to_ascii_lowercase();

    if let Some(expected) = expected_pub_key_hex
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if !pub_hex.eq_ignore_ascii_case(expected) {
            return None;
        }
    }

    let pub_bytes = hex::decode(&pub_hex).ok()?;
    if pub_bytes.len() != 32 {
        return None;
    }
    let payload_bytes = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
    let sig_bytes = URL_SAFE_NO_PAD.decode(sig_b64).ok()?;

    UnparsedPublicKey::new(&ED25519, &pub_bytes)
        .verify(&payload_bytes, &sig_bytes)
        .ok()?;

    let payload_val: Value = serde_json::from_slice(&payload_bytes).ok()?;
    let issued_at = payload_val.get("issuedAt")?.as_i64()?;
    if issued_at <= last_issued_at {
        return None;
    }
    let pins_arr = payload_val.get("pins")?.as_array()?;
    if pins_arr.is_empty() || pins_arr.len() > 4 {
        return None;
    }
    let mut pins = Vec::with_capacity(pins_arr.len());
    for item in pins_arr {
        let s = item.as_str()?.trim();
        normalize_pin(s)?;
        pins.push(s.to_owned());
    }
    Some((pins, pub_hex, issued_at))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use serde_json::json;

    fn der_wrap(tag: u8, body: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(2 + body.len());
        out.push(tag);
        if body.len() < 128 {
            out.push(body.len() as u8);
        } else {
            let len_bytes = (body.len() as u32).to_be_bytes();
            let first = len_bytes.iter().position(|&b| b != 0).unwrap_or(3);
            let slice = &len_bytes[first..];
            out.push(0x80 | slice.len() as u8);
            out.extend_from_slice(slice);
        }
        out.extend_from_slice(body);
        out
    }

    fn synthetic_cert_der(spki_body: &[u8], with_version: bool) -> (Vec<u8>, Vec<u8>) {
        let spki = der_wrap(0x30, spki_body);
        let mut tbs = Vec::new();
        if with_version {
            tbs.extend_from_slice(&der_wrap(0xA0, &der_wrap(0x02, &[0x02])));
        }
        tbs.extend_from_slice(&der_wrap(0x02, &[0x01])); // serial
        tbs.extend_from_slice(&der_wrap(0x30, &[0x05, 0x00])); // signature alg
        tbs.extend_from_slice(&der_wrap(0x30, &[0x05, 0x00])); // issuer
        tbs.extend_from_slice(&der_wrap(0x30, &[0x05, 0x00])); // validity
        tbs.extend_from_slice(&der_wrap(0x30, &[0x05, 0x00])); // subject
        tbs.extend_from_slice(&spki);
        let mut cert_body = der_wrap(0x30, &tbs);
        cert_body.extend_from_slice(&der_wrap(0x30, &[0x05, 0x00]));
        cert_body.extend_from_slice(&der_wrap(0x03, &[0x00, 0xAA]));
        (der_wrap(0x30, &cert_body), spki)
    }

    #[test]
    fn ekstrak_spki_dan_cocok_pin_hex_maupun_base64() {
        let (cert, expected_spki) = synthetic_cert_der(b"\x30\x05\x06\x03\x2b\x65\x70", true);
        assert_eq!(extract_spki_der(&cert), Some(expected_spki.as_slice()));

        let (cert_v1, expected_spki_v1) = synthetic_cert_der(b"\x30\x05\x06\x03\x2b\x65\x70", false);
        assert_eq!(extract_spki_der(&cert_v1), Some(expected_spki_v1.as_slice()));

        let spki_hex = sha256_spki_hex(&cert).expect("spki hex");
        let spki_b64 = format!("sha256/{}", B64_STD.encode(sha256_bytes(&expected_spki)));
        let cert_hex = sha256_cert_hex(&cert);

        let p_spki = normalize_pin(&format!("spki:{spki_hex}")).expect("spki pin");
        let p_b64 = normalize_pin(&spki_b64).expect("b64 pin");
        let p_cert = normalize_pin(&format!("cert:{cert_hex}")).expect("cert pin");
        let p_raw = normalize_pin(&cert_hex).expect("raw hex pin");

        assert!(cert_matches_any_pin(&cert, &[p_spki]));
        assert!(cert_matches_any_pin(&cert, &[p_b64]));
        assert!(cert_matches_any_pin(&cert, &[p_cert]));
        assert!(cert_matches_any_pin(&cert, &[p_raw]));

        let wrong_hex = "0".repeat(64);
        let p_wrong = normalize_pin(&wrong_hex).expect("wrong pin");
        assert!(!cert_matches_any_pin(&cert, &[p_wrong]));
    }

    #[test]
    fn internal_ca_menolak_pin_kosong_dan_pin_salah() {
        assert!(PinnedCertVerifier::new(TlsPinMode::InternalCa, &[]).is_err());

        let (cert, _) = synthetic_cert_der(b"\x01\x02\x03\x04", true);
        let good_pin = format!("spki:{}", sha256_spki_hex(&cert).expect("hex"));
        let bad_pin = format!("spki:{}", "f".repeat(64));
        let server_name = ServerName::try_from("sekolah.lan").expect("server name");
        let now = UnixTime::now();

        let ok_verifier =
            PinnedCertVerifier::new(TlsPinMode::InternalCa, &[good_pin]).expect("ok verifier");
        assert!(ok_verifier
            .verify_server_cert(&CertificateDer::from(cert.clone()), &[], &server_name, &[], now)
            .is_ok());

        let bad_verifier =
            PinnedCertVerifier::new(TlsPinMode::InternalCa, &[bad_pin]).expect("bad verifier");
        assert!(bad_verifier
            .verify_server_cert(&CertificateDer::from(cert), &[], &server_name, &[], now)
            .is_err());
    }

    #[test]
    fn verifikasi_rotasi_pin_ed25519_dan_tolak_rollback() {
        let seed = [7u8; 32];
        let kp = Ed25519KeyPair::from_seed_unchecked(&seed).expect("keypair");
        let pub_hex = hex::encode(kp.public_key().as_ref());
        let pin = format!("spki:{}", "a".repeat(64));
        let payload = json!({ "pins": [pin], "issuedAt": 1_800_000_000i64 });
        let payload_bytes = serde_json::to_vec(&payload).expect("json");
        let bundle = json!({
            "pins": [pin],
            "issuedAt": 1_800_000_000i64,
            "payload": URL_SAFE_NO_PAD.encode(&payload_bytes),
            "signature": URL_SAFE_NO_PAD.encode(kp.sign(&payload_bytes).as_ref()),
            "publicKey": pub_hex,
        });

        let (pins, verified_pub, issued_at) =
            verify_signed_tls_pins_bundle(&bundle, Some(&pub_hex), 1_799_999_999)
                .expect("bundle sah");
        assert_eq!(pins, vec![pin.clone()]);
        assert_eq!(verified_pub, pub_hex);
        assert_eq!(issued_at, 1_800_000_000);

        // Anti-rollback
        assert!(verify_signed_tls_pins_bundle(&bundle, Some(&pub_hex), 1_800_000_000).is_none());
        // Kunci publik berbeda
        assert!(verify_signed_tls_pins_bundle(&bundle, Some(&"b".repeat(64)), 0).is_none());
        // Payload dirusak
        let mut tampered = bundle.clone();
        tampered["payload"] = json!(URL_SAFE_NO_PAD.encode(br#"{"pins":["spki:bbbb"],"issuedAt":1800000001}"#));
        assert!(verify_signed_tls_pins_bundle(&tampered, Some(&pub_hex), 0).is_none());
    }
}
