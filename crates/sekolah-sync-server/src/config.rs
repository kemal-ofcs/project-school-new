use std::path::PathBuf;
use std::time::Duration;

use rand_core::{OsRng, RngCore};
use reqwest::Client;
use sekolah_core::turso::{DatabaseProvider, TursoClient, TursoConfig};
use url::Url;

#[derive(Clone, Debug)]
pub struct ServerConfig {
    pub bind_addr: String,
    pub database_provider: DatabaseProvider,
    pub database_url: String,
    pub database_auth_token: String,
    pub allow_insecure_database: bool,
    pub internal_secret: String,
    pub token_secret: Vec<u8>,
    pub security_log_file: Option<PathBuf>,
    pub license_enforced: bool,
    pub tls_mode: String,
    pub tls_pins: Vec<String>,
    pub pin_signing_key_hex: Option<String>,
}

fn env_trim(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

fn parse_provider(raw: Option<&str>) -> DatabaseProvider {
    match raw.map(str::trim) {
        Some("turso") => DatabaseProvider::Turso,
        Some("local_file") | Some("local-file") | Some("file") => DatabaseProvider::LocalFile,
        _ => DatabaseProvider::SelfHosted,
    }
}

fn parse_bool(raw: Option<&str>) -> bool {
    matches!(
        raw.map(str::trim),
        Some("1") | Some("true") | Some("TRUE") | Some("yes")
    )
}

fn random_bytes(len: usize) -> Vec<u8> {
    let mut buf = vec![0u8; len];
    OsRng.fill_bytes(&mut buf);
    buf
}

impl ServerConfig {
    pub fn from_env() -> Result<Self, String> {
        let bind_addr = env_trim("KOS_SYNC_BIND_ADDR").unwrap_or_else(|| "0.0.0.0:8090".to_owned());
        let database_provider = parse_provider(env_trim("KOS_DATABASE_PROVIDER").as_deref());
        let database_url = env_trim("KOS_DATABASE_URL")
            .ok_or_else(|| "KOS_DATABASE_URL wajib diisi.".to_owned())?;
        let database_auth_token = env_trim("KOS_DATABASE_AUTH_TOKEN").unwrap_or_default();
        let allow_insecure_database =
            parse_bool(env_trim("KOS_ALLOW_INSECURE_DATABASE").as_deref());
        let internal_secret = env_trim("KOS_SYNC_INTERNAL_SECRET").unwrap_or_default();
        let token_secret = match env_trim("KOS_SYNC_TOKEN_SECRET") {
            Some(s) if s.len() >= 16 => s.into_bytes(),
            Some(_) => {
                return Err("KOS_SYNC_TOKEN_SECRET minimal 16 karakter.".to_owned());
            }
            None => random_bytes(32),
        };
        let security_log_file = env_trim("KOS_SECURITY_LOG_FILE").map(PathBuf::from);
        let license_enforced = env_trim("KOS_LICENSE_ENFORCED")
            .map(|v| parse_bool(Some(&v)))
            .unwrap_or(false);
        let tls_mode = match env_trim("KOS_TLS_MODE")
            .or_else(|| env_trim("KOS_TLS"))
            .as_deref()
            .map(|v| v.to_ascii_lowercase())
            .as_deref()
        {
            Some("internal") | Some("internal_ca") => "internal_ca".to_owned(),
            _ => "public_ca".to_owned(),
        };
        let tls_pins = env_trim("KOS_TLS_PINS")
            .map(|raw| {
                raw.split(',')
                    .map(|p| p.trim().to_owned())
                    .filter(|p| !p.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let pin_signing_key_hex = env_trim("KOS_SYNC_PIN_SIGNING_KEY");

        Ok(Self {
            bind_addr,
            database_provider,
            database_url,
            database_auth_token,
            allow_insecure_database,
            internal_secret,
            token_secret,
            security_log_file,
            license_enforced,
            tls_mode,
            tls_pins,
            pin_signing_key_hex,
        })
    }

    pub fn build_http_client() -> Result<Client, String> {
        let mut root_store = rustls::RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let tls_config = rustls::ClientConfig::builder_with_provider(std::sync::Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("Versi protokol TLS tidak valid: {e}"))?
        .with_root_certificates(root_store)
        .with_no_client_auth();
        Client::builder()
            .use_preconfigured_tls(tls_config)
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(60))
            .user_agent("Sekolah-Sync-Server/1.0")
            .build()
            .map_err(|e| format!("HTTP client gagal dibuat: {e}"))
    }

    pub fn build_turso_client(&self, http: Client) -> Result<TursoClient, String> {
        if self.database_provider.is_local_file() {
            let clean_path = self
                .database_url
                .strip_prefix("file:")
                .unwrap_or(&self.database_url);
            let url = Url::parse("https://local-file.sppg.invalid")
                .map_err(|e| format!("URL lokal tidak sah: {e}"))?;
            return Ok(TursoClient::local_file(url, clean_path, http));
        }
        let cfg = TursoConfig::new(
            self.database_url.clone(),
            self.database_auth_token.clone(),
            self.database_provider,
            self.allow_insecure_database,
        );
        TursoClient::from_config(&cfg, http).map_err(|e| e.message)
    }
}
