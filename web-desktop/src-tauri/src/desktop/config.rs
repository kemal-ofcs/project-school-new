use std::path::PathBuf;

use reqwest::Client;
#[cfg(feature = "tauri-runtime")]
use tauri::{AppHandle, Manager};

use super::{
    db_key,
    models::{CommandError, DesktopSession},
    secrets, sql_backend, storage, sync,
    turso::{DatabaseProvider, TursoClient, TursoConfig},
};

const BUILD_OFFLINE_MAX_AGE_HOURS: Option<&str> = option_env!("SPPG_OFFLINE_AUTH_MAX_AGE_HOURS");
#[cfg(debug_assertions)]
const BUILD_TURSO_DATABASE_URL: Option<&str> = option_env!("TURSO_DATABASE_URL");
#[cfg(not(debug_assertions))]
const BUILD_TURSO_DATABASE_URL: Option<&str> = None;
#[cfg(debug_assertions)]
const BUILD_TURSO_AUTH_TOKEN: Option<&str> = option_env!("TURSO_AUTH_TOKEN");
#[cfg(not(debug_assertions))]
const BUILD_TURSO_AUTH_TOKEN: Option<&str> = None;
const DESKTOP_HTTP_TIMEOUT_SECONDS: u64 = 60;
/// Origin pengganti selama perangkat belum terhubung ke database. Ia hanya
/// menjadi kunci identitas lokal (`desktop_client_identity`, vault offline) dan
/// tidak pernah dihubungi: TLD `.invalid` dicadangkan RFC 2606 dan tidak bisa
/// di-resolve. Dulu nilainya URL server web Vercel, sisa jalur server aplikasi
/// yang sudah dipensiunkan.
pub(crate) const UNCONFIGURED_ORIGIN: &str = "http://database-belum-diatur.invalid";

/// Galat tunggal untuk perangkat yang belum terhubung ke database mana pun.
/// Kodenya tetap `TURSO_NOT_CONFIGURED` karena frontend dan `bootstrap_status`
/// sudah mengenalinya.
pub fn database_not_configured() -> CommandError {
    CommandError::new(
        "TURSO_NOT_CONFIGURED",
        "Perangkat belum terhubung ke database. Atur koneksi (Turso Cloud, Server Database Sendiri, atau Database Lokal) terlebih dahulu.",
    )
}

pub struct DesktopState {
    pub server_origin: std::sync::RwLock<String>,
    pub offline_max_age_hours: u64,
    pub data_dir: PathBuf,
    pub http: Client,
    pub turso_config: std::sync::RwLock<Option<TursoConfig>>,
    pub session: std::sync::Mutex<Option<DesktopSession>>,
    pub vault_lock: std::sync::Mutex<()>,
}

/// Baca provider database dari tabel setting lokal.
///
/// Nilai yang tidak dikenal (atau belum pernah ditulis, seperti pada instalasi
/// yang dibuat sebelum mode server sendiri ada) selalu jatuh ke Turso terkelola
/// — aturan validasi yang paling ketat, sehingga default-nya aman.
fn parse_provider_setting(raw: Option<&str>) -> DatabaseProvider {
    match raw.map(str::trim) {
        // `"local"` SENGAJA tetap berarti server sendiri. Nilai itu sudah
        // tersimpan di perangkat yang memakai `sqld` sejak sebelum mode lokal
        // ada, dan memakainya ulang akan mengubah arti data mereka diam-diam.
        Some("self_hosted") | Some("self-hosted") | Some("selfHosted") | Some("custom")
        | Some("local") | Some("libsql") => DatabaseProvider::SelfHosted,
        Some("local_file") | Some("local-file") | Some("localFile") | Some("file") => {
            DatabaseProvider::LocalFile
        }
        Some("server_aplikasi") | Some("app_server") | Some("appServer") | Some("app-server") => {
            DatabaseProvider::AppServer
        }
        _ => DatabaseProvider::Turso,
    }
}

/// Baca flag boolean dari tabel setting lokal (disimpan sebagai "1"/"0").
fn parse_bool_setting(raw: Option<&str>) -> bool {
    matches!(
        raw.map(str::trim),
        Some("1") | Some("true") | Some("TRUE") | Some("yes")
    )
}

fn parse_offline_hours_value(configured: Option<&str>, debug_build: bool) -> Result<u64, String> {
    let raw = configured.unwrap_or(if debug_build { "24" } else { "" });
    let hours = raw
        .parse::<u64>()
        .map_err(|_| "SPPG_OFFLINE_AUTH_MAX_AGE_HOURS harus berupa angka.")?;
    if !(1..=720).contains(&hours) {
        return Err("Masa login offline harus berada pada rentang 1-720 jam.".into());
    }
    Ok(hours)
}

fn parse_offline_hours() -> Result<u64, String> {
    parse_offline_hours_value(BUILD_OFFLINE_MAX_AGE_HOURS, cfg!(debug_assertions))
}

impl DesktopState {
    #[cfg(feature = "tauri-runtime")]
    pub fn initialize(app: &AppHandle) -> Result<Self, String> {
        let offline_max_age_hours = parse_offline_hours()?;
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "Folder data lokal aplikasi tidak tersedia.")?;
        std::fs::create_dir_all(&data_dir)
            .map_err(|_| "Folder data lokal aplikasi tidak dapat dibuat.")?;

        let mut root_store = rustls::RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let tls_config = rustls::ClientConfig::builder_with_provider(std::sync::Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .map_err(|_| "Versi protokol TLS tidak valid.")?
        .with_root_certificates(root_store)
        .with_no_client_auth();

        let http = Client::builder()
            .use_preconfigured_tls(tls_config)
            .connect_timeout(std::time::Duration::from_secs(15))
            .timeout(std::time::Duration::from_secs(DESKTOP_HTTP_TIMEOUT_SECONDS))
            .user_agent("Manajemen-Sekolah-Desktop/0.1")
            .build()
            .map_err(|_| "HTTP client Desktop tidak dapat dibuat.")?;

        if let Err(err) = storage::initialize_or_detect_key_loss(&data_dir) {
            if err.is_key_recovery_required() {
                let recovery =
                    db_key::build_recovery_state(&data_dir, &err, &[storage::DATABASE_FILE_NAME]);
                db_key::set_recovery_state(&data_dir, Some(recovery));
                return Ok(Self {
                    server_origin: std::sync::RwLock::new(UNCONFIGURED_ORIGIN.into()),
                    offline_max_age_hours,
                    data_dir,
                    http,
                    turso_config: std::sync::RwLock::new(None),
                    session: std::sync::Mutex::new(None),
                    vault_lock: std::sync::Mutex::new(()),
                });
            }
            return Err(err.into_command_error().message);
        }
        db_key::set_recovery_state(&data_dir, None);

        let temp_state = Self {
            server_origin: std::sync::RwLock::new(UNCONFIGURED_ORIGIN.into()),
            offline_max_age_hours,
            data_dir: data_dir.clone(),
            http: http.clone(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };

        // 1. Cek vault terenkripsi (jika database baru dibuat ulang dan vault lama mismatch, reset vault usang secara aman)
        let vault_config = match secrets::load_turso_config(&temp_state) {
            Ok(config) => config,
            Err(err)
                if err.code == "TURSO_VAULT_DEVICE_MISMATCH"
                    || err.code == "TURSO_VAULT_INVALID"
                    // Kunci di Credential Manager hilang (profil Windows
                    // dipulihkan, entri dihapus): vault tidak bisa dibuka lagi,
                    // jadi perlakukan seperti vault rusak, bukan gagal start.
                    || err.code == "TURSO_VAULT_KEY_MISSING" =>
            {
                let credentials_dir = data_dir.join("credentials");
                let _ = std::fs::remove_file(credentials_dir.join("turso_config.vault"));
                let _ = std::fs::remove_file(credentials_dir.join("turso_config.salt"));
                None
            }
            Err(err) => return Err(err.message),
        };

        // 2. Cek database setting lokal
        let db_turso_url = storage::get_system_setting(&data_dir, "turso_database_url")
            .map_err(|error| error.message)?;
        let db_turso_token = storage::get_system_setting(&data_dir, "turso_auth_token")
            .map_err(|error| error.message)?;
        // Provider dan izin transport ikut dicermin ke tabel setting lokal
        // (keduanya bukan rahasia) supaya jalur pemulihan ini tahu bahwa URL LAN
        // ber-HTTP memang disengaja, bukan URL Turso yang salah ketik.
        let db_provider = storage::get_system_setting(&data_dir, "turso_database_provider")
            .map_err(|error| error.message)?;
        let db_allow_insecure =
            storage::get_system_setting(&data_dir, "turso_allow_insecure_transport")
                .map_err(|error| error.message)?;

        let resolved_config = vault_config.clone().or_else(|| {
            // Token boleh kosong. Server libSQL sendiri kerap berjalan tanpa
            // autentikasi, dan token Turso memang dikosongkan dari tabel setting
            // begitu dipindahkan ke vault. Versi lama menuntut `Some(_)` untuk
            // token, sehingga perangkat yang tidak pernah punya baris
            // `turso_auth_token` gagal memulihkan URL-nya sama sekali.
            if let Some(u) = db_turso_url.as_ref() {
                if !u.trim().is_empty() {
                    return Some(TursoConfig::new(
                        u.trim().to_owned(),
                        db_turso_token
                            .as_deref()
                            .unwrap_or_default()
                            .trim()
                            .to_owned(),
                        parse_provider_setting(db_provider.as_deref()),
                        parse_bool_setting(db_allow_insecure.as_deref()),
                    ));
                }
            }
            if let (Some(u), Some(t)) = (BUILD_TURSO_DATABASE_URL, BUILD_TURSO_AUTH_TOKEN) {
                if !u.trim().is_empty() {
                    return Some(TursoConfig::turso(u.trim().to_owned(), t.trim().to_owned()));
                }
            }
            None
        });

        // Migrasi fallback plaintext lama ke vault tanpa memutus konfigurasi instalasi aktif.
        if vault_config.is_none() {
            if let Some(config) = resolved_config.as_ref() {
                secrets::save_turso_config(&temp_state, config).map_err(|error| error.message)?;
            }
        }
        if db_turso_token
            .as_deref()
            .is_some_and(|token| !token.is_empty())
        {
            storage::set_system_setting(&data_dir, "turso_auth_token", "")
                .map_err(|error| error.message)?;
        }

        let server_origin = if let Some(ref cfg) = resolved_config {
            cfg.normalized_url()
                .map(|u| u.origin().ascii_serialization())
                .map_err(|error| error.message)?
        } else {
            UNCONFIGURED_ORIGIN.to_owned()
        };

        if let Some(cfg) = resolved_config.as_ref() {
            let has_hub = data_dir.join("sppg-hub.db").is_file();
            db_key::save_storage_mode_hint(&data_dir, cfg.provider.as_str(), has_hub);
            if cfg.provider.is_local_file() {
                if let Ok(hub_path) = cfg.local_file_path() {
                    if let Err(err) = sql_backend::ensure_local_hub_accessible(&hub_path) {
                        if err.is_key_recovery_required() {
                            let recovery = db_key::build_recovery_state(
                                &data_dir,
                                &err,
                                &["sppg-hub.db"],
                            );
                            db_key::set_recovery_state(&data_dir, Some(recovery));
                        }
                    }
                }
            }
        }

        let state = Self {
            server_origin: std::sync::RwLock::new(server_origin),
            offline_max_age_hours,
            data_dir,
            http,
            turso_config: std::sync::RwLock::new(resolved_config),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };
        state.seed_client_identity();
        Ok(state)
    }

    /// Lahirkan identitas klien SEKARANG, selagi belum ada transaksi terbuka.
    ///
    /// `sync::ensure_client_id` membuka koneksi SQLite KEDUA dan menyisipkan
    /// barisnya bila belum ada. Tiga puluh lima operasi memanggilnya dari DALAM
    /// transaksi tulis mereka sendiri — seluruh simpan/hapus akademik, seluruh
    /// konfigurasi payroll, pembuatan payroll run, simpan/hapus presensi kelas,
    /// dan Generate Alfa. Pada perangkat yang belum punya identitas untuk
    /// `server_origin` saat ini, penyisipan itu berebut kunci tulis dengan
    /// transaksi pemanggilnya: SQLite menunggu selama `busy_timeout` (5 detik)
    /// lalu menyerah, dan pemanggilnya hanya melihat "Data lokal Desktop tidak
    /// dapat diproses". Untuk Generate Alfa kegagalannya bahkan tak terlihat —
    /// `AutoAlfaRunner` menelannya menjadi `console.warn`.
    ///
    /// Setelah barisnya ada, ketiga puluh lima pemanggilan itu hanya MEMBACA,
    /// dan membaca dari koneksi kedua aman di WAL meski ada transaksi tulis
    /// yang sedang terbuka. Karena itu identitas disemai di setiap titik yang
    /// bisa membuatnya hilang: saat aplikasi disiapkan, dan setiap kali
    /// `server_origin` berubah — kuncinya memang origin, sehingga berpindah
    /// server atau database menghasilkan kunci baru yang belum punya baris.
    ///
    /// Kegagalannya sengaja diabaikan: bila database belum siap di titik ini,
    /// perilakunya sekadar kembali seperti sebelum penyemaian ada.
    fn seed_client_identity(&self) {
        let _ = super::sync::ensure_client_id(self);
    }

    pub fn server_origin(&self) -> String {
        self.server_origin
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn get_turso_client(&self) -> Result<TursoClient, CommandError> {
        let config_guard = self
            .turso_config
            .read()
            .map_err(|_| CommandError::internal())?;
        if let Some(config) = config_guard.as_ref() {
            TursoClient::from_config(config, self.http.clone())
        } else {
            Err(database_not_configured())
        }
    }

    pub fn turso_config(&self) -> Option<TursoConfig> {
        self.turso_config
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn is_app_server_mode(&self) -> bool {
        self.turso_config()
            .is_some_and(|cfg| cfg.provider.is_app_server())
    }

    pub fn db_recovery_state(&self) -> Option<db_key::DbRecoveryState> {
        db_key::get_recovery_state(&self.data_dir)
    }

    pub fn is_db_recovery_required(&self) -> bool {
        db_key::get_recovery_state(&self.data_dir).is_some()
    }

    pub fn get_sync_client(&self) -> Result<super::sync_client::SyncServerClient, CommandError> {
        let config = self.turso_config().ok_or_else(database_not_configured)?;
        if !config.provider.is_app_server() {
            return Err(CommandError::new(
                "SYNC_SERVER_NOT_CONFIGURED",
                "Perangkat ini belum terhubung ke Server Aplikasi (3-tier).",
            ));
        }
        let base_url = config.normalized_url()?;
        let kode = super::license::current_device_code(self)?;
        let http = if base_url.scheme() == "https" {
            super::tls_pinning::build_pinned_http_client(
                &config.tls_mode,
                &config.tls_pins,
                DESKTOP_HTTP_TIMEOUT_SECONDS,
            )?
        } else {
            self.http.clone()
        };
        Ok(super::sync_client::SyncServerClient::new(
            base_url,
            kode,
            config.device_secret,
            config.access_token,
            config.refresh_token,
            http,
        ))
    }

    pub fn update_app_server_tokens(
        &self,
        access_token: Option<String>,
        refresh_token: Option<String>,
        rotated_pins: Option<(Vec<String>, String, i64)>,
    ) -> Result<(), CommandError> {
        let updated = {
            let mut guard = self
                .turso_config
                .write()
                .map_err(|_| CommandError::internal())?;
            let Some(cfg) = guard.as_mut() else {
                return Ok(());
            };
            if !cfg.provider.is_app_server() {
                return Ok(());
            }
            if let Some(at) = access_token {
                cfg.access_token = at;
            }
            if let Some(rt) = refresh_token {
                cfg.refresh_token = rt;
            }
            if let Some((pins, pub_key, issued_at)) = rotated_pins {
                cfg.tls_pins = pins;
                cfg.pin_public_key = pub_key;
                cfg.pin_issued_at = issued_at;
            }
            cfg.clone()
        };
        secrets::save_turso_config(self, &updated)
    }

    /// Lokasi bawaan berkas hub untuk mode Database Lokal.
    ///
    /// Berdampingan dengan database perangkat, bukan menggantikannya:
    /// `desktop-security.db` tetap memegang vault, outbox, dan cermin
    /// operasional, sementara berkas ini memegang skema cloud apa adanya.
    /// Menggabungkan keduanya berarti mendamaikan DDL `storage.rs` dengan DDL
    /// `turso.rs` — justru kelas drift yang ingin dihindari mode lokal.
    pub fn local_hub_path(&self) -> PathBuf {
        self.data_dir.join("sppg-hub.db")
    }

    /// Arsipkan berkas `sppg-hub.db` lama menjadi `sppg-hub.reset-<ts>.db` saat
    /// keluar/reset dari Mode Database Lokal agar data tidak hilang permanen,
    /// namun tidak otomatis dimuat ulang ketika membuat database lokal baru.
    pub fn archive_local_hub_if_present(&self) -> Option<String> {
        let hub = self.local_hub_path();
        if !hub.is_file() {
            return None;
        }
        db_key::invalidate_verified_path(&hub);
        for suffix in ["-wal", "-shm", "-journal"] {
            let mut sidecar = hub.as_os_str().to_os_string();
            sidecar.push(suffix);
            let _ = std::fs::remove_file(PathBuf::from(sidecar));
        }
        let stamp = storage::now_epoch_seconds();
        let archived = hub.with_extension(format!("reset-{stamp}.db"));
        match std::fs::rename(&hub, &archived) {
            Ok(()) => Some(archived.to_string_lossy().into_owned()),
            Err(_) => None,
        }
    }

    /// Periksa apakah menyimpan `requested` akan memindahkan perangkat ke
    /// database/provider berbeda (yang mengosongkan cache lokal & sesi).
    pub fn will_change_database_config(&self, requested: &TursoConfig) -> Result<bool, CommandError> {
        let effective =
            if requested.provider.is_local_file() && requested.database_url.trim().is_empty() {
                TursoConfig::new(
                    self.local_hub_path().to_string_lossy().into_owned(),
                    String::new(),
                    requested.provider,
                    false,
                )
            } else {
                requested.clone()
            };
        let normalized = effective.normalized_url()?;
        let previous = self.turso_config();
        let url_changed = if effective.provider.is_local_file() {
            !previous.as_ref().is_some_and(|previous_config| {
                previous_config.provider.is_local_file()
                    && previous_config.database_url.trim() == effective.database_url.trim()
            })
        } else {
            !previous.as_ref().is_some_and(|previous_config| {
                previous_config.provider == effective.provider
                    && previous_config
                        .normalized_url()
                        .ok()
                        .is_some_and(|previous_url| previous_url == normalized)
            })
        };
        Ok(url_changed)
    }

    /// Simpan konfigurasi database aktif — provider, URL, dan token — sekaligus.
    ///
    /// Ini satu-satunya pintu penulisan konfigurasi database. Provider ikut
    /// disimpan karena aturan validasi transport bergantung padanya; menebaknya
    /// ulang dari bentuk URL akan salah untuk server sendiri yang sudah ber-HTTPS.
    pub fn set_database_config(&self, requested: &TursoConfig) -> Result<String, CommandError> {
        // Mode lokal: formulir tidak menampilkan kolom alamat sama sekali, jadi
        // lokasi berkas diisi di sini. Nilai yang dikirim eksplisit tetap
        // dihormati supaya pengguna bisa menaruh hub di drive lain.
        let requested =
            &if requested.provider.is_local_file() && requested.database_url.trim().is_empty() {
                TursoConfig::new(
                    self.local_hub_path().to_string_lossy().into_owned(),
                    String::new(),
                    requested.provider,
                    false,
                )
            } else {
                requested.clone()
            };

        let normalized = requested.normalized_url()?;
        let origin = normalized.origin().ascii_serialization();
        let previous = self.turso_config();

        // Token kosong berarti "pertahankan token yang sudah ada di vault":
        // frontend memang tidak pernah menerima token plaintext untuk dikirim
        // balik. Itu hanya sah bila URL-nya masih menunjuk database yang sama.
        let resolved_token = if requested.auth_token.trim().is_empty() {
            previous
                .as_ref()
                .filter(|config| config.normalized_url().is_ok_and(|url| url == normalized))
                .map(|config| config.auth_token.clone())
                .unwrap_or_default()
        } else {
            requested.auth_token.trim().to_owned()
        };

        let mut config = TursoConfig::new(
            requested.database_url.trim().to_owned(),
            if requested.provider.is_app_server() {
                String::new()
            } else {
                resolved_token
            },
            requested.provider,
            requested.allow_insecure_transport,
        );
        if requested.provider.is_app_server() {
            config.device_secret = requested.device_secret.clone();
            config.access_token = requested.access_token.clone();
            config.refresh_token = requested.refresh_token.clone();
            config.tls_mode = requested.tls_mode.clone();
            config.tls_pins = requested.tls_pins.clone();
            config.pin_public_key = requested.pin_public_key.clone();
            config.pin_issued_at = requested.pin_issued_at;
        }

        // Turso terkelola — dan server sendiri yang terekspos internet — wajib
        // punya token. Server libSQL di LAN boleh tanpa autentikasi sama sekali,
        // jadi token kosong di sana adalah nilai akhir yang sah, bukan error.
        if config.auth_token.trim().is_empty() && config.requires_auth_token() {
            return Err(CommandError::new(
                "TURSO_TOKEN_REQUIRED",
                "Auth Token wajib diisi saat URL database berubah.",
            ));
        }

        // Perbandingan wajib memakai URL ternormalisasi: `libsql://x` dan
        // `https://x` menunjuk database yang sama, dan menyimpan ulang URL yang
        // sama dalam ejaan berbeda tidak boleh dianggap pindah database.
        let url_changed = if config.provider.is_local_file() {
            !previous.as_ref().is_some_and(|previous_config| {
                previous_config.provider.is_local_file()
                    && previous_config.database_url.trim() == config.database_url.trim()
            })
        } else {
            !previous.as_ref().is_some_and(|previous_config| {
                previous_config.provider == config.provider
                    && previous_config
                        .normalized_url()
                        .ok()
                        .is_some_and(|previous_url| previous_url == normalized)
            })
        };

        // Simpan ke vault terenkripsi
        secrets::save_turso_config(self, &config)?;

        // Nilai non-rahasia boleh disimpan lokal; token hanya boleh berada di vault.
        storage::set_system_setting(&self.data_dir, "turso_database_url", &config.database_url)?;
        storage::set_system_setting(&self.data_dir, "turso_auth_token", "")?;
        storage::set_system_setting(
            &self.data_dir,
            "turso_database_provider",
            config.provider.as_str(),
        )?;
        storage::set_system_setting(
            &self.data_dir,
            "turso_allow_insecure_transport",
            if config.allow_insecure_transport {
                "1"
            } else {
                "0"
            },
        )?;

        if url_changed {
            // Pindah database bukan sekadar ganti kredensial. Seluruh SQLite lokal
            // adalah cache milik database lama: karyawan, absensi, log scan, payroll,
            // pengaturan, sampai outbox yang belum terkirim. Kalau tidak dibuang,
            // data database lama tetap tampil di aplikasi dan outbox lamanya justru
            // terdorong masuk ke database baru. Snapshot pull tidak bisa
            // membereskannya karena `delete_missing` memang dimatikan untuk hampir
            // semua tabel demi melindungi data lokal yang belum dilacak server.
            storage::reset_cloud_linked_data(&self.data_dir, sync::DEVICE_LOCAL_SETTING_KEYS)?;
            if let Ok(mut session) = self.session.lock() {
                *session = None;
            }
            super::turso::lupakan_skema_terverifikasi();
            super::perangkat::reset_jeda();
        }

        *self
            .turso_config
            .write()
            .map_err(|_| CommandError::internal())? = Some(config);
        *self
            .server_origin
            .write()
            .map_err(|_| CommandError::internal())? = origin.clone();

        // Origin baru berarti kunci identitas baru. Disemai di sini, selagi
        // belum ada transaksi terbuka (lihat `seed_client_identity`).
        db_key::save_storage_mode_hint(
            &self.data_dir,
            self.turso_config()
                .map(|c| c.provider.as_str())
                .unwrap_or("server_aplikasi"),
            self.local_hub_path().is_file(),
        );
        self.seed_client_identity();

        Ok(origin)
    }

}

#[cfg(test)]
mod tests {
    use super::super::turso::normalize_database_url;
    use super::{
        parse_bool_setting, parse_offline_hours_value, parse_provider_setting,
        DatabaseProvider,
    };

    #[test]
    fn turso_endpoint_normalization() {
        let turso = |raw: &str| normalize_database_url(raw, DatabaseProvider::Turso, false);
        assert!(turso("libsql://customer.turso.io").is_ok());
        assert!(turso("https://customer.turso.io").is_ok());
        assert!(turso("http://localhost:8080").is_ok());
        assert!(turso("").is_err());
    }

    #[test]
    fn provider_setting_defaults_to_turso_for_unknown_values() {
        assert_eq!(
            parse_provider_setting(Some("self_hosted")),
            DatabaseProvider::SelfHosted
        );
        assert_eq!(
            parse_provider_setting(Some("self-hosted")),
            DatabaseProvider::SelfHosted
        );
        // Instalasi lama tidak pernah menulis baris ini; default-nya harus
        // aturan yang paling ketat, bukan yang paling longgar.
        assert_eq!(parse_provider_setting(None), DatabaseProvider::Turso);
        assert_eq!(parse_provider_setting(Some("")), DatabaseProvider::Turso);
        assert_eq!(
            parse_provider_setting(Some("local_file")),
            DatabaseProvider::LocalFile
        );
        assert_eq!(
            parse_provider_setting(Some("local-file")),
            DatabaseProvider::LocalFile
        );
        // Nilai lama `"local"` WAJIB tetap berarti server sendiri: perangkat
        // yang memakai sqld sudah menyimpannya sejak sebelum mode lokal ada.
        assert_eq!(
            parse_provider_setting(Some("local")),
            DatabaseProvider::SelfHosted
        );
        assert_eq!(
            parse_provider_setting(Some("server_aplikasi")),
            DatabaseProvider::AppServer
        );
        assert_eq!(
            parse_provider_setting(Some("postgres")),
            DatabaseProvider::Turso
        );
    }

    #[test]
    fn bool_setting_only_accepts_explicit_truth() {
        assert!(parse_bool_setting(Some("1")));
        assert!(parse_bool_setting(Some("true")));
        assert!(!parse_bool_setting(Some("0")));
        assert!(!parse_bool_setting(None));
        assert!(!parse_bool_setting(Some("")));
    }

    #[test]
    fn offline_window_is_bounded_and_required_in_release() {
        assert_eq!(parse_offline_hours_value(Some("24"), false), Ok(24));
        assert!(parse_offline_hours_value(None, false).is_err());
        assert!(parse_offline_hours_value(Some("0"), false).is_err());
        assert!(parse_offline_hours_value(Some("721"), false).is_err());
    }
}
