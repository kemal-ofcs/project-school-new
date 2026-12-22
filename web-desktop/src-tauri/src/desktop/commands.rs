use base64::prelude::*;
use serde_json::{json, Value};
use tauri::State;
use zeroize::Zeroizing;

use super::{
    academic, academic_transition, accounting, administration, agenda_radar, billing, tutup_buku, attendance_dashboard, attendance_ledger, class_attendance,
    config::DesktopState,
    cicilan, face_match, inventory, inventory_pengajuan, license, loan,
    models::{
        CommandError, DesktopLoginResult, DesktopRuntimeStatus, DesktopSession, DesktopSyncStatus,
        OperatorUser, SessionMode,
    },
    hr_beban, hr_keluar, hr_kinerja, hr_pelatihan, hr_pengajuan, hr_pengingat, hr_reimburse, hr_rekrutmen, hris, hris_cloud, lapor_pajak,
    operational, pairing, payroll_slip_email, perangkat, portability, rapel,
    scanner, secrets, siswa_kredensial, storage, sync, teaching_journal, transfer, turso, uks, wa_notification,
};

/// Sesi login yang sah, tanpa menuntut izin tertentu.
///
/// Dipakai tindakan yang hanya menyentuh akun milik pemanggil sendiri —
/// mendaftarkan atau mematikan verifikasi dua langkahnya sendiri. Memaksakan
/// sebuah izin di sini akan salah: setiap operator berhak mengamankan akunnya,
/// termasuk role paling terbatas sekalipun.
pub(crate) fn require_session(state: &DesktopState) -> Result<OperatorUser, CommandError> {
    let mut guard = state.session.lock().map_err(|_| CommandError::internal())?;
    // Pegawai keluar (HRIS Fase 4b, temuan A2-35): sesi pegawai keluar tetap
    // ditolak pada command yang hanya menuntut `require_session`.
    if let Some(aktif) = guard.as_ref() {
        if let Err(galat) = hr_keluar::tolak_sesi_keluar(
            &storage::database(&state.data_dir)?,
            aktif.operator.id_karyawan.as_deref(),
        ) {
            *guard = None;
            return Err(galat);
        }
    }
    let session = guard.as_ref().ok_or_else(|| {
        CommandError::new(
            "DESKTOP_SESSION_MISSING",
            "Session Desktop tidak tersedia. Silakan login kembali.",
        )
    })?;
    Ok(session.operator.clone())
}

/// Superadmin yang tetap diizinkan saat mode baca-saja lisensi (pembacaan role,
/// daftar perangkat, serta pencabutan perangkat hilang — temuan A2-43 keputusan E2).
fn require_superadmin_read_only_allowed(
    state: &DesktopState,
) -> Result<OperatorUser, CommandError> {
    let operator = require_session(state)?;
    wajib_superadmin(&operator)?;
    Ok(operator)
}

/// Tegakkan mode baca-saja lisensi untuk mutasi yang hanya menuntut `require_session`
/// (misalnya retensi otomatis pelamar `desktop_hr_recruit_cleanup`, temuan A2-35).
fn enforce_session_license_write(
    state: &DesktopState,
    permission: &str,
) -> Result<(), CommandError> {
    let mut guard = state.session.lock().map_err(|_| CommandError::internal())?;
    let session = guard.as_mut().ok_or_else(|| {
        CommandError::new(
            "DESKTOP_SESSION_MISSING",
            "Session Desktop tidak tersedia. Silakan login kembali.",
        )
    })?;
    license::enforce_any(state, &mut session.license, &[permission])
}

/// Penanda command yang sengaja bisa dipanggil tanpa sesi (layar login,
/// provisioning, lupa password, aktivasi lisensi).
///
/// Tidak memeriksa apa pun. Gunanya membuat keputusan "tanpa sesi" tertulis
/// di badan command beserta alasannya, sehingga `audit:command-guard` bisa
/// membedakannya dari command yang lupa dijaga, dan reviewer melihatnya.
#[inline(always)]
pub(crate) fn akses_publik(_alasan: &'static str) {}

// `pub(crate)`, bukan privat: build Mobile punya perintah yang tidak ada
// padanannya di Desktop (`share.rs`), dan perintah itu wajib melewati gerbang
// izin yang SAMA. Menyalin logikanya ke sana akan membuat dua gerbang yang
// cepat atau lambat berbeda.
pub(crate) fn require_permission(
    state: &DesktopState,
    permission: &str,
) -> Result<OperatorUser, CommandError> {
    require_any_permission(state, &[permission])
}

// Gerbang izin TUNGGAL untuk seluruh command, termasuk administrasi payroll:
// mode baca-saja lisensi ditegakkan di sini, sehingga command yang memakai
// gerbang lain akan lolos darinya.
pub(crate) fn require_any_permission(
    state: &DesktopState,
    permissions: &[&str],
) -> Result<OperatorUser, CommandError> {
    let mut guard = state.session.lock().map_err(|_| CommandError::internal())?;
    // Pegawai keluar (HRIS Fase 4b, Q-80): akun yang tertaut ke pegawai
    // ber-`id_keluar` di SQLite perangkat tidak bisa dipakai lagi, termasuk
    // Superadmin dan sesi luring. Sesinya dibuang supaya layar kembali login.
    if let Some(aktif) = guard.as_ref() {
        if let Err(galat) = hr_keluar::tolak_sesi_keluar(
            &storage::database(&state.data_dir)?,
            aktif.operator.id_karyawan.as_deref(),
        ) {
            *guard = None;
            return Err(galat);
        }
    }
    let session = guard.as_mut().ok_or_else(|| {
        CommandError::new(
            "DESKTOP_SESSION_MISSING",
            "Session Desktop tidak tersedia. Silakan login kembali.",
        )
    })?;
    if !session.operator.is_superadmin
        && !session.operator.permissions.iter().any(|key| {
            permissions.contains(&key.as_str())
                && !turso::SUPERADMIN_ONLY_PERMISSIONS.contains(&key.as_str())
        })
    {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Akses ditolak untuk tindakan ini.",
        ));
    }
    if session.root_terdeteksi
        && permissions
            .iter()
            .any(|key| super::anti_tamper::is_root_blocked_permission(key))
    {
        return Err(CommandError::new(
            "ROOT_RESTRICTED",
            "Perangkat terdeteksi root: modul sensitif (keuangan, payroll, dan administrasi) diblokir.",
        ));
    }
    license::enforce_any(state, &mut session.license, permissions)?;
    Ok(session.operator.clone())
}

fn ensure_login_not_locked(state: &DesktopState, identifier: &str) -> Result<(), CommandError> {
    if let Some(seconds) = storage::login_lock_remaining(&state.data_dir, identifier)? {
        return Err(CommandError::new(
            "LOGIN_RATE_LIMITED",
            format!(
                "Terlalu banyak percobaan login. Coba kembali dalam {} menit {} detik.",
                seconds / 60,
                seconds % 60
            ),
        ));
    }
    Ok(())
}

fn reject_login(state: &DesktopState, identifier: &str) -> Result<(), CommandError> {
    if let Some(seconds) = storage::record_failed_login(&state.data_dir, identifier)? {
        return Err(CommandError::new(
            "LOGIN_RATE_LIMITED",
            format!(
                "Terlalu banyak percobaan login. Coba kembali dalam {} menit {} detik.",
                seconds / 60,
                seconds % 60
            ),
        ));
    }
    Ok(())
}

fn totp_fail_tracker() -> &'static std::sync::Mutex<std::collections::HashMap<String, (u32, std::time::Instant)>> {
    static TRACKER: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, (u32, std::time::Instant)>>> =
        std::sync::OnceLock::new();
    TRACKER.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}

fn record_totp_failure(identifier: &str) -> u32 {
    let key = identifier.trim().to_ascii_lowercase();
    let Ok(mut map) = totp_fail_tracker().lock() else {
        return 1;
    };
    let now = std::time::Instant::now();
    let entry = map.entry(key).or_insert((0, now));
    if now.duration_since(entry.1).as_secs() > 900 {
        *entry = (1, now);
    } else {
        entry.0 += 1;
    }
    entry.0
}

fn clear_totp_failures(identifier: &str) {
    let key = identifier.trim().to_ascii_lowercase();
    if let Ok(mut map) = totp_fail_tracker().lock() {
        map.remove(&key);
    }
}

fn spawn_security_event(state: &DesktopState, pelaku: &str, ringkasan: String) {
    let Ok(turso) = state.get_turso_client() else {
        return;
    };
    let pelaku = pelaku.to_owned();
    let device = license::current_device_code(state).unwrap_or_default();
    tauri::async_runtime::spawn(async move {
        super::keamanan_canary::catat_kejadian_keamanan(
            &turso,
            super::keamanan_canary::InputKejadianKeamanan {
                id_kejadian: None,
                jenis: "keamanan_db_lisensi",
                tingkat: "tinggi",
                username_target: "",
                pelaku: &pelaku,
                ip_klien: "",
                perangkat: &device,
                jalur: "admin",
                ringkasan: &ringkasan,
            },
        )
        .await;
    });
}

#[tauri::command]
pub fn desktop_get_session(
    state: State<'_, DesktopState>,
) -> Result<Option<OperatorUser>, CommandError> {
    akses_publik("layar login menanyakan apakah sudah ada sesi");
    if state.is_db_recovery_required() {
        return Ok(None);
    }
    let session = state.session.lock().map_err(|_| CommandError::internal())?;
    Ok(session.as_ref().map(|session| session.operator.clone()))
}

#[tauri::command]
pub fn desktop_get_runtime_status(
    state: State<'_, DesktopState>,
) -> Result<DesktopRuntimeStatus, CommandError> {
    akses_publik("status runtime dibaca sebelum login");
    if state.is_db_recovery_required() {
        return Ok(DesktopRuntimeStatus {
            configured: false,
            server_origin: String::new(),
            offline_max_age_hours: state.offline_max_age_hours,
            has_active_session: false,
            mode: None,
        });
    }
    let session = state.session.lock().map_err(|_| CommandError::internal())?;
    Ok(DesktopRuntimeStatus {
        configured: true,
        server_origin: state.server_origin(),
        offline_max_age_hours: state.offline_max_age_hours,
        has_active_session: session.is_some(),
        mode: session.as_ref().map(|session| session.mode),
    })
}

/// Status lisensi perangkat ini. Sengaja tanpa sesi: layar login perlu tahu
/// apakah harus menampilkan layar aktivasi (beserta kode perangkat) sebelum
/// siapa pun bisa masuk.
#[tauri::command]
pub async fn desktop_get_license_status(
    state: State<'_, DesktopState>,
) -> Result<license::LicenseStatus, CommandError> {
    akses_publik("layar aktivasi lisensi tampil sebelum login");
    if state.is_db_recovery_required() {
        return Err(CommandError::new(
            "DB_KEY_RECOVERY_REQUIRED",
            "Kunci keamanan database lokal perlu dipulihkan terlebih dahulu.",
        ));
    }
    license::status(&state).await
}

/// Pasang lisensi. Tanpa sesi hanya bila lisensi saat ini tidak aktif penuh
/// (belum ada, tidak sah, perangkat tidak terdaftar, atau baca-saja);
/// mengganti lisensi yang masih aktif menuntut Superadmin.
#[tauri::command]
pub async fn desktop_install_license(
    state: State<'_, DesktopState>,
    license: String,
) -> Result<license::LicenseStatus, CommandError> {
    akses_publik("aktivasi sebelum ada yang bisa login; mengganti lisensi aktif dicek di license::install");
    let status = license::install(&state, &license).await?;
    if let Ok(turso) = state.get_turso_client() {
        let device = license::current_device_code(&state).unwrap_or_default();
        super::keamanan_canary::catat_kejadian_keamanan(
            &turso,
            super::keamanan_canary::InputKejadianKeamanan {
                id_kejadian: None,
                jenis: "keamanan_db_lisensi",
                tingkat: "tinggi",
                username_target: "",
                pelaku: "",
                ip_klien: "",
                perangkat: &device,
                jalur: "admin",
                ringkasan: "Lisensi aktif dipasang atau diperbarui dari perangkat.",
            },
        )
        .await;
    }
    Ok(status)
}

/// Sinkronkan status lisensi dan tarik pembaruan dari Portal Lisensi secara
/// online (fail-open saat offline).
#[tauri::command]
pub async fn desktop_check_license_online(
    state: State<'_, DesktopState>,
) -> Result<license::LicenseOnlineCheckResult, CommandError> {
    akses_publik("sinkronisasi status atau menarik perpanjangan lisensi baru");
    license::check_online(&state).await
}

#[tauri::command]
pub async fn desktop_get_bootstrap_status(
    state: State<'_, DesktopState>,
) -> Result<turso::BootstrapStatus, CommandError> {
    akses_publik("layar provisioning Superadmin pertama");
    let allow_legacy = turso::legacy_direct_db_allowed();
    let keychain_warning = super::db_key::get_keychain_warning(&state.data_dir);
    if let Some(recovery) = state.db_recovery_state() {
        return Ok(turso::BootstrapStatus {
            configured: false,
            required: true,
            server_origin: String::new(),
            reachable: false,
            message: Some(recovery.message.clone()),
            approval_status: None,
            legacy_direct_db_allowed: allow_legacy,
            db_recovery: Some(recovery),
            keychain_warning,
        });
    }
    if state.is_app_server_mode() {
        let pending_local = perangkat::sedang_menunggu_persetujuan(&state);
        if pending_local {
            return match perangkat::cek_status_persetujuan(&state).await {
                Ok(val) => match val.get("status").and_then(Value::as_str) {
                    Some("disetujui") => Ok(turso::BootstrapStatus {
                        configured: true,
                        required: false,
                        server_origin: String::new(),
                        reachable: true,
                        message: None,
                        approval_status: Some("approved".into()),
                        legacy_direct_db_allowed: allow_legacy,
                        db_recovery: None,
                        keychain_warning: keychain_warning.clone(),
                    }),
                    Some("ditolak") => Ok(turso::BootstrapStatus {
                        configured: false,
                        required: true,
                        server_origin: String::new(),
                        reachable: true,
                        message: val.get("pesan").and_then(Value::as_str).map(str::to_owned),
                        approval_status: Some("rejected".into()),
                        legacy_direct_db_allowed: allow_legacy,
                        db_recovery: None,
                        keychain_warning: keychain_warning.clone(),
                    }),
                    Some("dicabut") => Ok(turso::BootstrapStatus {
                        configured: false,
                        required: true,
                        server_origin: String::new(),
                        reachable: true,
                        message: val.get("pesan").and_then(Value::as_str).map(str::to_owned),
                        approval_status: Some("revoked".into()),
                        legacy_direct_db_allowed: allow_legacy,
                        db_recovery: None,
                        keychain_warning: keychain_warning.clone(),
                    }),
                    _ => Ok(turso::BootstrapStatus {
                        configured: true,
                        required: false,
                        server_origin: String::new(),
                        reachable: true,
                        message: None,
                        approval_status: Some("pending".into()),
                        legacy_direct_db_allowed: allow_legacy,
                        db_recovery: None,
                        keychain_warning: keychain_warning.clone(),
                    }),
                },
                Err(_) => Ok(turso::BootstrapStatus {
                    configured: true,
                    required: false,
                    server_origin: String::new(),
                    reachable: false,
                    message: Some(
                        "Server sekolah tidak dapat dihubungi. Periksa koneksi internet perangkat Anda."
                            .into(),
                    ),
                    approval_status: Some("pending".into()),
                    legacy_direct_db_allowed: allow_legacy,
                    db_recovery: None,
                    keychain_warning: keychain_warning.clone(),
                }),
            };
        }
        let reachable = match state.get_sync_client() {
            Ok(client) => client.health().await.is_ok(),
            Err(_) => false,
        };
        return Ok(turso::BootstrapStatus {
            configured: true,
            required: false,
            server_origin: String::new(),
            reachable,
            message: if reachable {
                None
            } else {
                Some(
                    "Server sekolah tidak dapat dihubungi. Periksa koneksi internet perangkat Anda."
                        .into(),
                )
            },
            approval_status: Some("approved".into()),
            legacy_direct_db_allowed: allow_legacy,
            db_recovery: None,
            keychain_warning,
        });
    }
    match state.get_turso_client() {
        Ok(client) => {
            let pending_local = perangkat::sedang_menunggu_persetujuan(&state);
            match client.bootstrap_status().await {
                Ok(mut status) => {
                    // Jangan pernah bocorkan URL/origin database ke layar pra-login.
                    status.server_origin = String::new();
                    if pending_local && !client.is_local() {
                        match perangkat::cek_status_persetujuan(&state).await {
                            Ok(val) => {
                                match val.get("status").and_then(Value::as_str) {
                                    Some("disetujui") => {
                                        status.approval_status = Some("approved".into());
                                    }
                                    Some("ditolak") => {
                                        return Ok(turso::BootstrapStatus {
                                            configured: false,
                                            required: true,
                                            server_origin: String::new(),
                                            reachable: true,
                                            message: val
                                                .get("pesan")
                                                .and_then(Value::as_str)
                                                .map(str::to_owned),
                                            approval_status: Some("rejected".into()),
                                            legacy_direct_db_allowed: allow_legacy,
                                            db_recovery: None,
                                            keychain_warning: keychain_warning.clone(),
                                        });
                                    }
                                    Some("dicabut") => {
                                        return Ok(turso::BootstrapStatus {
                                            configured: false,
                                            required: true,
                                            server_origin: String::new(),
                                            reachable: true,
                                            message: val
                                                .get("pesan")
                                                .and_then(Value::as_str)
                                                .map(str::to_owned),
                                            approval_status: Some("revoked".into()),
                                            legacy_direct_db_allowed: allow_legacy,
                                            db_recovery: None,
                                            keychain_warning: keychain_warning.clone(),
                                        });
                                    }
                                    _ => {
                                        status.approval_status = Some("pending".into());
                                    }
                                }
                            }
                            Err(_) => {
                                status.approval_status = Some("pending".into());
                            }
                        }
                    } else {
                        status.approval_status = Some("approved".into());
                    }
                    status.keychain_warning = keychain_warning;
                    Ok(status)
                }
                Err(_) => Ok(turso::BootstrapStatus {
                    configured: true,
                    required: false,
                    server_origin: String::new(),
                    reachable: false,
                    message: Some(
                        "Server sekolah tidak dapat dihubungi. Periksa koneksi internet perangkat Anda."
                            .into(),
                    ),
                    approval_status: Some(if pending_local { "pending" } else { "approved" }.into()),
                    legacy_direct_db_allowed: allow_legacy,
                    db_recovery: None,
                    keychain_warning,
                }),
            }
        }
        Err(error) if error.code == "TURSO_NOT_CONFIGURED" => Ok(turso::BootstrapStatus {
            configured: false,
            required: true,
            server_origin: String::new(),
            reachable: false,
            message: None,
            approval_status: None,
            legacy_direct_db_allowed: allow_legacy,
            db_recovery: None,
            keychain_warning,
        }),
        Err(error) => Err(error),
    }
}

#[tauri::command]
pub async fn desktop_bootstrap_superadmin(
    state: State<'_, DesktopState>,
    draft: turso::BootstrapSuperadminDraft,
    database_url: Option<String>,
    auth_token: Option<String>,
    provider: Option<turso::DatabaseProvider>,
    allow_insecure_transport: Option<bool>,
    license: Option<String>,
) -> Result<Value, CommandError> {
    akses_publik("provisioning Superadmin pertama, dijaga jendela bootstrap");
    if state
        .session
        .lock()
        .map_err(|_| CommandError::internal())?
        .is_some()
    {
        return Err(CommandError::new(
            "TURSO_BOOTSTRAP_CLOSED",
            "Bootstrap hanya tersedia sebelum sesi pengguna aktif.",
        ));
    }
    // Lisensi diverifikasi SEBELUM Superadmin dibuat: lisensi yang ditolak
    // setelahnya meninggalkan database yang tidak bisa dipakai login sekaligus
    // tidak bisa diprovisioning ulang.
    let license_text = license::bootstrap_license_text(&state, license)?;
    let device_code = license::current_device_code(&state)?;

    // Kredensial dari form SELALU menang atas kredensial yang sudah tersimpan.
    // Namun jika perangkat SUDAH terkonfigurasi, tolak perubahan target dari
    // layar pra-login agar penyerang fisik tidak dapat menimpa server/outbox
    // tanpa otorisasi Superadmin (tetap izinkan bootstrap pada `local_file`
    // kosong yang memang belum punya Superadmin).
    ensure_prelogin_bootstrap_target_allowed(&state, provider, database_url.as_deref())?;
    let config = resolve_bootstrap_turso_config(
        &state,
        database_url,
        auth_token,
        provider,
        allow_insecure_transport,
    )?;
    let client = turso::TursoClient::from_config(&config, state.http.clone())?;
    let status = client.bootstrap_status().await?;
    if !status.required && state.turso_config().is_some() {
        return Err(CommandError::new(
            "DEVICE_ALREADY_CONFIGURED",
            "Perangkat ini sudah terhubung ke database aktif. Gunakan menu Pengaturan Superadmin atau Reset Koneksi Darurat untuk mengganti database.",
        ));
    }
    // Kode pemulihan hanya bisa dibaca SEKALI — database memegang hash-nya saja.
    // Karena itu ia ikut dalam balasan ini, dan layar bootstrap wajib
    // menampilkannya sampai pengguna menyatakan sudah menyimpannya.
    let recovery_codes = if status.required {
        license::check_installable(&license_text, &device_code)?;
        let codes = client.bootstrap_superadmin(draft).await?;
        license::store_bootstrap_license(&state, &client, &license_text).await?;
        codes
    } else {
        // Database yang sudah berisi: lisensinya (bila ada) sudah di sana, dan
        // yang belum berlisensi ditangani layar lisensi sebelum login.
        Vec::new()
    };
    state.set_database_config(&config)?;
    let _ = perangkat::tandai_menunggu_persetujuan(&state, false);
    let _ = sync::pull_snapshot(&state).await;
    storage::audit(&state.data_dir, None, "bootstrap-superadmin-success", None);
    Ok(json!({ "sukses": true, "recoveryCodes": recovery_codes }))
}

fn ensure_bootstrap_window_open(state: &DesktopState) -> Result<(), CommandError> {
    if state
        .session
        .lock()
        .map_err(|_| CommandError::internal())?
        .is_some()
    {
        return Err(CommandError::new(
            "TURSO_BOOTSTRAP_CLOSED",
            "Pemeriksaan database provisioning hanya tersedia sebelum sesi pengguna aktif.",
        ));
    }
    Ok(())
}

/// Tolak pairing ulang dari layar pra-login bila perangkat sudah terkonfigurasi
/// aktif (bukan status menunggu persetujuan dan bukan recovery kunci).
fn ensure_prelogin_pair_allowed(state: &DesktopState) -> Result<(), CommandError> {
    if state.turso_config().is_some()
        && !perangkat::sedang_menunggu_persetujuan(state)
        && !state.is_db_recovery_required()
    {
        return Err(CommandError::new(
            "DEVICE_ALREADY_CONFIGURED",
            "Perangkat ini sudah terhubung ke server/database sekolah. Gunakan menu Pengaturan Superadmin atau Reset Koneksi Darurat untuk mengganti server.",
        ));
    }
    Ok(())
}

/// Tolak mengganti target provider/URL dari layar bootstrap pra-login bila
/// perangkat sudah terkonfigurasi aktif. Tetap izinkan mengecek/memprovisioning
/// database non-3-tier yang memang sudah tersimpan (mis. `local_file` kosong
/// tepat setelah berpindah ke Mode Lokal).
fn ensure_prelogin_bootstrap_target_allowed(
    state: &DesktopState,
    requested_provider: Option<turso::DatabaseProvider>,
    requested_url: Option<&str>,
) -> Result<(), CommandError> {
    let Some(stored) = state.turso_config() else {
        return Ok(());
    };
    if state.is_db_recovery_required() {
        return Ok(());
    }
    let denied = || {
        CommandError::new(
            "DEVICE_ALREADY_CONFIGURED",
            "Perangkat ini sudah terhubung ke server/database sekolah. Gunakan menu Pengaturan Superadmin atau Reset Koneksi Darurat untuk mengganti database.",
        )
    };
    if stored.provider.is_app_server() {
        return Err(denied());
    }
    if requested_provider.is_some_and(|p| p != stored.provider) {
        return Err(denied());
    }
    if let Some(raw_url) = requested_url.map(str::trim).filter(|u| !u.is_empty()) {
        let same_target = if stored.provider.is_local_file() {
            stored.database_url.trim() == raw_url
        } else {
            stored.matches_url(raw_url)
        };
        if !same_target {
            return Err(denied());
        }
    }
    Ok(())
}

/// Resolusi kredensial untuk pemeriksaan provisioning: pakai input form bila diisi,
/// selain itu jatuh ke konfigurasi vault yang sudah tersimpan. Token yang sudah ada
/// di vault tidak pernah dikirim balik ke frontend, jadi field kosong = pakai token lama.
fn resolve_bootstrap_turso_config(
    state: &DesktopState,
    database_url: Option<String>,
    auth_token: Option<String>,
    provider: Option<turso::DatabaseProvider>,
    allow_insecure_transport: Option<bool>,
) -> Result<turso::TursoConfig, CommandError> {
    let url = database_url.unwrap_or_default().trim().to_owned();
    let token = auth_token.unwrap_or_default().trim().to_owned();
    let stored = state.turso_config();

    // Provider yang tidak dikirim frontend mewarisi pilihan yang sudah tersimpan;
    // instalasi lama yang belum punya konfigurasi apa pun tetap jatuh ke Turso.
    //
    // WAJIB ditentukan SEBELUM alamat kosong ditolak di bawah: Mode Database
    // Lokal memang tidak punya alamat, dan formulirnya sengaja tidak menampilkan
    // kolom itu. Versi sebelumnya memeriksa alamat lebih dulu, sehingga
    // provisioning perangkat baru dalam mode lokal selalu berhenti dengan
    // "Alamat database wajib diisi" — menuntut sesuatu yang tidak pernah bisa
    // diisi pengguna.
    let requested_provider = provider
        .or_else(|| stored.as_ref().map(|config| config.provider))
        .unwrap_or_default();

    if requested_provider.is_local_file() {
        // Lokasi berkas hub ditentukan di sini persis seperti pada
        // `set_database_config`, supaya kedua pintu masuk konfigurasi memakai
        // lokasi bawaan yang sama. Alamat yang dikirim eksplisit tetap
        // dihormati, agar hub bisa ditaruh di drive lain.
        let path = if url.is_empty() {
            state.local_hub_path().to_string_lossy().into_owned()
        } else {
            url
        };
        return Ok(turso::TursoConfig::new(
            path,
            String::new(),
            turso::DatabaseProvider::LocalFile,
            false,
        ));
    }

    turso::ensure_provider_allowed_for_save(requested_provider)?;

    if url.is_empty() {
        return stored.ok_or_else(|| {
            CommandError::new(
                "TURSO_NOT_CONFIGURED",
                "Alamat database wajib diisi untuk memeriksa database.",
            )
        });
    }

    let provider = requested_provider;
    let allow_insecure_transport = allow_insecure_transport
        .or_else(|| {
            stored
                .as_ref()
                .map(|config| config.allow_insecure_transport)
        })
        .unwrap_or(false);

    // Token kosong berarti "pakai token vault", tapi hanya bila URL-nya memang
    // database yang sama. Perbandingan wajib ternormalisasi: versi lama menyamakan
    // string mentah, sehingga mengetik `https://x` untuk vault yang menyimpan
    // `libsql://x` membuang token yang sebenarnya masih berlaku dan memunculkan
    // "Auth Token wajib diisi" pada database yang sudah terhubung.
    let token = if token.is_empty() {
        stored
            .as_ref()
            .filter(|config| config.matches_url(&url))
            .map(|config| config.auth_token.clone())
            .unwrap_or_default()
    } else {
        token
    };

    let config = turso::TursoConfig::new(url, token, provider, allow_insecure_transport);
    // Server libSQL sendiri di LAN boleh tanpa autentikasi; hanya endpoint yang
    // benar-benar terekspos internet yang wajib bertoken.
    if config.auth_token.trim().is_empty() && config.requires_auth_token() {
        return Err(CommandError::new(
            "TURSO_TOKEN_REQUIRED",
            "Auth Token wajib diisi untuk memeriksa database ini.",
        ));
    }
    Ok(config)
}

#[tauri::command]
pub async fn desktop_check_bootstrap_database(
    state: State<'_, DesktopState>,
    database_url: Option<String>,
    auth_token: Option<String>,
    provider: Option<turso::DatabaseProvider>,
    allow_insecure_transport: Option<bool>,
) -> Result<turso::DatabaseCheckResult, CommandError> {
    akses_publik("provisioning, dijaga ensure_bootstrap_window_open");
    ensure_bootstrap_window_open(&state)?;
    ensure_prelogin_bootstrap_target_allowed(&state, provider, database_url.as_deref())?;
    let config = resolve_bootstrap_turso_config(
        &state,
        database_url,
        auth_token,
        provider,
        allow_insecure_transport,
    )?;
    let origin = config
        .normalized_url()
        .map(|url| url.origin().ascii_serialization())
        .unwrap_or_default();
    let client = match turso::TursoClient::from_config(&config, state.http.clone()) {
        Ok(client) => client,
        Err(error) => return Ok(turso::DatabaseCheckResult::unreachable(origin, &error)),
    };
    match client.inspect_database().await {
        Ok(check) => Ok(check),
        Err(error) => Ok(turso::DatabaseCheckResult::unreachable(origin, &error)),
    }
}

/// Menyimpan kredensial database yang sudah punya Superadmin aktif tanpa membuat akun baru.
#[tauri::command]
pub async fn desktop_link_bootstrap_database(
    state: State<'_, DesktopState>,
    database_url: Option<String>,
    auth_token: Option<String>,
    provider: Option<turso::DatabaseProvider>,
    allow_insecure_transport: Option<bool>,
) -> Result<turso::DatabaseCheckResult, CommandError> {
    akses_publik("provisioning, dijaga ensure_bootstrap_window_open");
    ensure_bootstrap_window_open(&state)?;
    if state.turso_config().is_some() && !state.is_db_recovery_required() {
        return Err(CommandError::new(
            "DEVICE_ALREADY_CONFIGURED",
            "Perangkat ini sudah terhubung ke server/database sekolah. Gunakan menu Pengaturan Superadmin atau Reset Koneksi Darurat untuk mengganti database.",
        ));
    }
    let config = resolve_bootstrap_turso_config(
        &state,
        database_url,
        auth_token,
        provider,
        allow_insecure_transport,
    )?;
    let client = turso::TursoClient::from_config(&config, state.http.clone())?;
    let check = client.inspect_database().await?;
    if !check.superadmin_exists {
        return Err(CommandError::new(
            "TURSO_SUPERADMIN_MISSING",
            "Database ini belum memiliki Superadmin aktif. Lanjutkan provisioning untuk membuat akun pertama.",
        ));
    }
    // SEBELUM pull: pull menimpa setting lokal dengan isi database, termasuk
    // lisensi yang dipasang di layar aktivasi sebelum provisioning.
    if let Err(error) = license::publish_local_if_cloud_missing(&state, &client).await {
        eprintln!("[link-database] Lisensi lokal gagal dibawa ke database: {}", error.code);
    }
    state.set_database_config(&config)?;
    let _ = perangkat::tandai_menunggu_persetujuan(&state, false);
    let _ = sync::pull_snapshot(&state).await;
    storage::audit(&state.data_dir, None, "bootstrap-database-linked", None);
    Ok(check)
}

/// Bolehkah akun ini masuk lewat jalur offline?
///
/// Jalur offline hanya memeriksa username + password terhadap snapshot vault.
/// Untuk akun ber-2FA itu berarti faktor kedua hilang seluruhnya, sehingga
/// perangkat yang punya cache offline justru menjadi cara termudah melewatinya.
///
/// Rahasia TOTP SENGAJA tidak ikut disimpan di vault supaya bisa diverifikasi
/// offline: vault dibuka dengan password akun itu sendiri, jadi penyerang yang
/// berhasil membukanya sudah melewati faktor pertama — menyimpan rahasianya di
/// sana membuat faktor kedua tidak menambah perlindungan apa pun. Yang benar
/// adalah menolak, lalu meminta satu kali koneksi.
///
/// Catatan: pada Mode Database Lokal batasan ini tidak pernah terasa, karena
/// `authenticate_operator` berjalan penuh terhadap berkas lokal — termasuk
/// verifikasi TOTP-nya.
fn assert_offline_login_allowed(operator: &OperatorUser) -> Result<(), CommandError> {
    if operator.totp_enabled || operator.require_totp {
        return Err(CommandError::new(
            "TOTP_REQUIRED_ONLINE",
            "Akun ini memakai atau diwajibkan verifikasi dua langkah, sehingga kodenya tidak dapat diperiksa saat perangkat sedang offline. Sambungkan perangkat ke database sekali untuk masuk.",
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn desktop_login(
    state: State<'_, DesktopState>,
    identifier: String,
    password: String,
    totp_code: Option<String>,
) -> Result<DesktopLoginResult, CommandError> {
    akses_publik("login");
    let identifier = identifier.trim().to_owned();
    if identifier.len() < 3 || identifier.len() > 64 || password.len() > 256 {
        return Err(CommandError::new(
            "LOGIN_REJECTED",
            "Username atau password tidak sesuai.",
        ));
    }
    ensure_login_not_locked(&state, &identifier)?;
    perangkat::tolak_jika_menunggu_persetujuan(&state)?;
    super::anti_tamper::assert_runtime_integrity(&state).await?;
    let root_terdeteksi = super::anti_tamper::is_device_rooted();
    // Lisensi diperiksa SEBELUM kredensial, satu kali untuk jalur online dan
    // offline sekaligus. Statusnya sudah terbuka lewat
    // `desktop_get_license_status`, jadi urutan ini tidak membocorkan apa pun.
    let license_grant = license::gate_login(&state).await?;
    let password = Zeroizing::new(password);

    let mut cloud_failure: Option<String> = None;

    // 0. Mode 3-tier (`DatabaseProvider::AppServer`): login melalui `/_sync/auth/login`.
    if state.is_app_server_mode() {
        let sync_client = state.get_sync_client()?;
        match sync_client
            .auth_login(&identifier, &password, totp_code.as_deref(), root_terdeteksi)
            .await
        {
            Ok(auth_res) => {
                let operator = auth_res.operator;
                let _ = state.update_app_server_tokens(
                    Some(auth_res.access_token),
                    Some(auth_res.refresh_token),
                    None,
                );
                storage::clear_login_failures(&state.data_dir, &identifier)?;
                let provisioned = secrets::provision(&state, operator.clone(), &password);
                let (offline_ready, offline_valid_until, mut message): (
                    bool,
                    Option<i64>,
                    String,
                ) = match provisioned {
                    Ok(credential) => (
                        true,
                        Some(credential.offline_valid_until),
                        "Login online ke server sekolah berhasil. Akses offline perangkat diperbarui."
                            .into(),
                    ),
                    Err(_) => (
                        false,
                        None,
                        "Login online berhasil, tetapi penyimpanan offline belum dapat diperbarui."
                            .into(),
                    ),
                };
                *state.session.lock().map_err(|_| CommandError::internal())? =
                    Some(DesktopSession {
                        operator: operator.clone(),
                        mode: SessionMode::Online,
                        license: license_grant,
                        root_terdeteksi: root_terdeteksi || auth_res.root_terdeteksi,
                    });
                if operator
                    .permissions
                    .iter()
                    .any(|permission| permission == "sync.view")
                {
                    match sync::synchronize(&state).await {
                        Ok(_) => {
                            message.push_str(" Data operasional lokal berhasil disinkronkan.");
                        }
                        Err(err)
                            if matches!(
                                err.code,
                                "DEVICE_REVOKED" | "DEVICE_REJECTED" | "DEVICE_PENDING_APPROVAL"
                            ) =>
                        {
                            return Err(err);
                        }
                        Err(err) => {
                            eprintln!("[desktop_login] Sinkronisasi 3-tier gagal: {:?}", err);
                        }
                    }
                }
                if state.turso_config().is_none() {
                    return Err(CommandError::new(
                        "DEVICE_REVOKED",
                        "Perangkat ini telah dicabut oleh Superadmin. Hubungi Superadmin untuk memulihkan akses.",
                    ));
                }
                if let Ok(conn) = storage::database(&state.data_dir) {
                    let allowed = super::sync::allowed_snapshot_tables_for_permissions(
                        &operator.permissions,
                        operator.is_superadmin,
                    );
                    let _ = super::sync::purge_disallowed_local_tables(&conn, &allowed);
                }
                clear_totp_failures(&identifier);
                storage::audit(
                    &state.data_dir,
                    Some(operator.id),
                    "login-online-app-server-success",
                    None,
                );
                return Ok(DesktopLoginResult {
                    sukses: true,
                    pesan: message,
                    operator,
                    mode: SessionMode::Online,
                    offline_ready,
                    offline_valid_until,
                });
            }
            Err(err) if super::sync_client::is_network_error(&err) => {
                storage::audit(
                    &state.data_dir,
                    None,
                    "login-online-app-server-unavailable",
                    Some(&err.code),
                );
                cloud_failure = Some(err.message);
            }
            Err(err) => {
                if matches!(err.code, "DEVICE_REVOKED" | "DEVICE_REJECTED") {
                    perangkat::lepaskan(&state);
                } else if err.code == "LOGIN_REJECTED" {
                    reject_login(&state, &identifier)?;
                } else if err.code == "TOTP_INVALID" {
                    record_totp_failure(&identifier);
                    reject_login(&state, &identifier)?;
                }
                storage::audit(
                    &state.data_dir,
                    None,
                    "login-online-app-server-rejected",
                    Some(&err.code),
                );
                return Err(err);
            }
        }
    }

    // 1. Coba login online via Turso jika Turso Client tersedia
    if !state.is_app_server_mode() {
    if let Ok(turso) = state.get_turso_client() {
        // Mode Database Lokal tidak punya jaringan yang bisa gagal. Kegagalan di
        // sana berarti berkasnya bermasalah, dan menyamarkannya sebagai "cloud
        // tidak terjangkau" akan meneruskan login ke fallback offline — jalur
        // yang hanya memeriksa username + password.
        let backend_is_local = turso.is_local();
        match turso
            .authenticate_operator(&identifier, &password, totp_code.as_deref())
            .await
        {
            Ok(operator) => {
                // Pastikan perangkat disetujui & belum dicabut SEBELUM menyimpan vault luring
                // atau membuka sesi baru (temuan A2-14).
                perangkat::periksa_diizinkan(&state, &turso, Some(&operator.username)).await?;
                storage::clear_login_failures(&state.data_dir, &identifier)?;
                let provisioned = secrets::provision(&state, operator.clone(), &password);
                let (offline_ready, offline_valid_until, mut message): (
                    bool,
                    Option<i64>,
                    String,
                ) = match provisioned {
                    Ok(credential) => (
                        true,
                        Some(credential.offline_valid_until),
                        "Login online database cloud berhasil. Akses offline perangkat berhasil diperbarui.".into(),
                    ),
                    Err(_) => (
                        false,
                        None,
                        "Login online berhasil, tetapi penyimpanan offline belum dapat diperbarui.".into(),
                    ),
                };

                if operator
                    .permissions
                    .iter()
                    .any(|permission| permission == "sync.view")
                {
                    match sync::synchronize(&state).await {
                        Ok(_) => {
                            message.push_str(" Data operasional lokal berhasil disinkronkan.");
                        }
                        Err(err)
                            if matches!(
                                err.code,
                                "DEVICE_REVOKED" | "DEVICE_REJECTED" | "DEVICE_PENDING_APPROVAL"
                            ) =>
                        {
                            return Err(err);
                        }
                        Err(err) => {
                            eprintln!("[desktop_login] Sinkronisasi data cloud gagal: {:?}", err);
                        }
                    }
                }
                if state.turso_config().is_none() {
                    return Err(CommandError::new(
                        "DEVICE_REVOKED",
                        "Perangkat ini telah dicabut oleh Superadmin. Hubungi Superadmin untuk memulihkan akses.",
                    ));
                }

                storage::audit(
                    &state.data_dir,
                    Some(operator.id),
                    "login-online-turso-success",
                    None,
                );
                clear_totp_failures(&identifier);
                if operator.is_superadmin {
                    let device = license::current_device_code(&state).unwrap_or_default();
                    let jalur = if cfg!(target_os = "android") {
                        "mobile_login"
                    } else {
                        "desktop_login"
                    };
                    if !device.is_empty() {
                        let known = turso
                            .query_one(
                                "SELECT 1 AS ada FROM keamanan_log_kejadian WHERE jenis = 'keamanan_login_superadmin' AND username_target = ? AND perangkat = ? LIMIT 1;",
                                vec![json!(operator.username.to_ascii_lowercase()), json!(device)],
                            )
                            .await
                            .map(|r| !r.to_objects().is_empty())
                            .unwrap_or(true);
                        if !known {
                            super::keamanan_canary::catat_kejadian_keamanan(
                                &turso,
                                super::keamanan_canary::InputKejadianKeamanan {
                                    id_kejadian: None,
                                    jenis: "keamanan_login_superadmin",
                                    tingkat: "info",
                                    username_target: &operator.username.to_ascii_lowercase(),
                                    pelaku: "",
                                    ip_klien: "",
                                    perangkat: &device,
                                    jalur,
                                    ringkasan: "Login sukses akun Superadmin dari perangkat baru.",
                                },
                            )
                            .await;
                        }
                    }
                }

                *state.session.lock().map_err(|_| CommandError::internal())? =
                    Some(DesktopSession {
                        operator: operator.clone(),
                        mode: SessionMode::Online,
                        license: license_grant,
                        root_terdeteksi,
                    });
                if let Ok(conn) = storage::database(&state.data_dir) {
                    let allowed = super::sync::allowed_snapshot_tables_for_permissions(
                        &operator.permissions,
                        operator.is_superadmin,
                    );
                    let _ = super::sync::purge_disallowed_local_tables(&conn, &allowed);
                }

                return Ok(DesktopLoginResult {
                    sukses: true,
                    pesan: message,
                    operator,
                    mode: SessionMode::Online,
                    offline_ready,
                    offline_valid_until,
                });
            }
            Err(err) if err.code == "LOGIN_REJECTED" => {
                storage::audit(
                    &state.data_dir,
                    None,
                    "login-online-rejected",
                    Some(&err.code),
                );
                if let Err(lock_err) = reject_login(&state, &identifier) {
                    if lock_err.code == "LOGIN_RATE_LIMITED" {
                        let device = license::current_device_code(&state).unwrap_or_default();
                        let jalur = if cfg!(target_os = "android") {
                            "mobile_login"
                        } else {
                            "desktop_login"
                        };
                        super::keamanan_canary::catat_kejadian_keamanan(
                            &turso,
                            super::keamanan_canary::InputKejadianKeamanan {
                                id_kejadian: None,
                                jenis: "keamanan_brute_force",
                                tingkat: "tinggi",
                                username_target: &identifier.to_ascii_lowercase(),
                                pelaku: "",
                                ip_klien: "",
                                perangkat: &device,
                                jalur,
                                ringkasan: "Lockout percobaan login terpicu di perangkat.",
                            },
                        )
                        .await;
                    }
                    return Err(lock_err);
                }
                // T-27: bila cloud memastikan akunnya nonaktif atau sudah
                // tidak ada, login offline-nya di perangkat ini ikut dihapus.
                // Password salah saja tidak menghapusnya.
                if let Some(operator_id) = secrets::offline_operator_id(&state, &identifier) {
                    if let Ok(None) = turso.reload_operator(operator_id).await {
                        let _ = secrets::lupakan_offline_operator(&state, operator_id);
                    }
                }
                return Err(err);
            }
            // Kegagalan 2FA BUKAN "cloud tidak terjangkau". Tanpa lengan ini
            // ketiga kode di bawah jatuh ke lengan Err umum, yang meneruskan
            // login ke fallback offline — dan fallback itu hanya memeriksa
            // username + password, sehingga verifikasi dua langkah terlewati
            // seluruhnya pada perangkat yang punya cache offline.
            Err(err)
                if matches!(
                    err.code,
                    "TOTP_REQUIRED" | "TOTP_INVALID" | "TOTP_ENROLLMENT_REQUIRED"
                ) =>
            {
                storage::audit(&state.data_dir, None, "login-online-totp", Some(&err.code));
                // Hanya kode yang SALAH yang dihitung sebagai percobaan gagal.
                // "Belum mengirim kode" adalah langkah normal alur login, dan
                // menghitungnya akan mengunci akun yang justru patuh memakai 2FA.
                if err.code == "TOTP_INVALID" {
                    let fails = record_totp_failure(&identifier);
                    if fails >= 3 {
                        let device = license::current_device_code(&state).unwrap_or_default();
                        let jalur = if cfg!(target_os = "android") {
                            "mobile_login"
                        } else {
                            "desktop_login"
                        };
                        super::keamanan_canary::catat_kejadian_keamanan(
                            &turso,
                            super::keamanan_canary::InputKejadianKeamanan {
                                id_kejadian: None,
                                jenis: "keamanan_brute_force",
                                tingkat: "tinggi",
                                username_target: &identifier.to_ascii_lowercase(),
                                pelaku: "",
                                ip_klien: "",
                                perangkat: &device,
                                jalur,
                                ringkasan: &format!("Kode 2FA (TOTP) gagal {fails}x beruntun."),
                            },
                        )
                        .await;
                    }
                    reject_login(&state, &identifier)?;
                }
                return Err(err);
            }
            Err(err) => {
                storage::audit(
                    &state.data_dir,
                    None,
                    "login-online-turso-unavailable",
                    Some(&err.code),
                );
                // Tidak ada "offline" yang masuk akal pada berkas lokal:
                // laporkan kerusakannya apa adanya, jangan diam-diam turun ke
                // jalur yang lebih lemah.
                if backend_is_local {
                    return Err(err);
                }
                // Koneksi network Turso gagal, lanjut ke fallback di bawah
                cloud_failure = Some(err.message);
            }
        }
    }
    }

    // 2. Perangkat tanpa konfigurasi database tidak punya tempat untuk login.
    //    Jalur HTTP ke server aplikasi (`/api/auth/login`) sudah dipensiunkan:
    //    ketiga mode yang didukung — Turso, server database sendiri, dan
    //    database lokal — semuanya login langsung ke database di langkah 1.
    //    Vault offline (langkah 3) juga berkunci origin database, jadi tanpa
    //    konfigurasi memang tidak ada vault yang bisa dicocokkan.
    if state.turso_config().is_none() {
        return Err(super::config::database_not_configured());
    }
    perangkat::tolak_jika_menunggu_persetujuan(&state)?;

    // 3. Fallback offline credential snapshot
    let credential = match secrets::load_offline(&state, &identifier, &password) {
        Ok(credential) => credential,
        Err(error) => {
            if matches!(
                error.code,
                "OFFLINE_CREDENTIAL_INVALID" | "OFFLINE_SNAPSHOT_INVALID"
            ) {
                reject_login(&state, &identifier)?;
            }
            // Perangkat belum punya snapshot offline DAN database cloud memang
            // tidak menjawab: yang salah adalah konfigurasi database, bukan
            // koneksi internet pengguna. Sebutkan penyebab aslinya.
            if error.code == "OFFLINE_NOT_PROVISIONED" {
                if cloud_failure.is_some() {
                    return Err(CommandError::new(
                        "TURSO_UNREACHABLE",
                        "Server sekolah tidak dapat dihubungi, sehingga login pertama pada perangkat ini belum bisa dilakukan. Periksa koneksi internet perangkat atau hubungkan ulang perangkat.",
                    ));
                }
            }
            return Err(error);
        }
    };
    // Gerbang 2FA untuk jalur offline. Sampai di sini password sudah terbukti
    // benar terhadap vault — sama seperti pada jalur online, gerbang 2FA berdiri
    // SETELAH password, supaya layar login tidak bisa dipakai memetakan akun
    // mana yang memakai verifikasi dua langkah.
    if let Err(error) = assert_offline_login_allowed(&credential.operator) {
        storage::audit(
            &state.data_dir,
            Some(credential.operator.id),
            "login-offline-blocked-totp",
            Some(&error.code),
        );
        return Err(error);
    }
    // Vault luring akun yang tertaut ke pegawai keluar tidak dipakai lagi
    // (HRIS Fase 4b, temuan 3). Jalur daring sudah ditolak cloud karena
    // akunnya dinonaktifkan saat Berlakukan.
    if let Err(error) = hr_keluar::tolak_sesi_keluar(
        &storage::database(&state.data_dir)?,
        credential.operator.id_karyawan.as_deref(),
    ) {
        storage::audit(
            &state.data_dir,
            Some(credential.operator.id),
            "login-offline-blocked-pegawai-keluar",
            None,
        );
        return Err(CommandError::new("LOGIN_REJECTED", error.message));
    }

    storage::clear_login_failures(&state.data_dir, &identifier)?;
    storage::audit(
        &state.data_dir,
        Some(credential.operator.id),
        "login-offline-success",
        None,
    );
    *state.session.lock().map_err(|_| CommandError::internal())? = Some(DesktopSession {
        operator: credential.operator.clone(),
        mode: SessionMode::Offline,
        license: license_grant,
        root_terdeteksi,
    });
    if let Ok(conn) = storage::database(&state.data_dir) {
        let allowed = super::sync::allowed_snapshot_tables_for_permissions(
            &credential.operator.permissions,
            credential.operator.is_superadmin,
        );
        let _ = super::sync::purge_disallowed_local_tables(&conn, &allowed);
    }
    Ok(DesktopLoginResult {
        sukses: true,
        pesan: "Database cloud tidak terjangkau. Login memakai snapshot offline tervalidasi."
            .into(),
        operator: credential.operator,
        mode: SessionMode::Offline,
        offline_ready: true,
        offline_valid_until: Some(credential.offline_valid_until),
    })
}

#[tauri::command]
pub async fn desktop_logout(state: State<'_, DesktopState>) -> Result<(), CommandError> {
    akses_publik("logout tanpa sesi tetap sah dan tidak berbuat apa pun");
    if state.is_app_server_mode() {
        if let Ok(client) = state.get_sync_client() {
            if client.has_access_token() {
                let _ = client.auth_logout().await;
            }
        }
        let _ = state.update_app_server_tokens(Some(String::new()), Some(String::new()), None);
    }
    let previous = state
        .session
        .lock()
        .map_err(|_| CommandError::internal())?
        .take();
    if let Some(session) = previous {
        storage::audit(&state.data_dir, Some(session.operator.id), "logout", None);
    }
    Ok(())
}

/// Riwayat "Lupa Password".
///
/// Berbeda dengan command `desktop_password_reset_*` yang sengaja terbuka tanpa
/// sesi, membaca dan menghapus riwayat butuh izin: setiap baris menyimpan foto
/// wajah pemohon.
/// Setujui permintaan pemulihan password, lalu serahkan kodenya sekali.
///
/// Berbeda dari lima langkah `desktop_password_reset_*` lain yang sengaja
/// terbuka tanpa sesi, langkah ini menuntut izin: yang terjadi di sini adalah
/// menyerahkan kendali sebuah akun kepada orang yang berdiri di depan layar,
/// setelah peninjau melihat foto wajahnya.
#[tauri::command]
pub async fn desktop_password_reset_approve(
    state: State<'_, DesktopState>,
    request_id: String,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "password_reset.approve")?;
    let hasil = state
        .get_turso_client()?
        .password_reset_approve(actor.id, actor.is_superadmin, request_id.trim())
        .await?;
    storage::audit(
        &state.data_dir,
        Some(actor.id),
        "password-reset-approved",
        Some(request_id.trim()),
    );
    Ok(hasil)
}

/// Jalur penyerahan token pemulihan yang berlaku pada instalasi ini.
///
/// Dibaca layar "Lupa Password" supaya pesannya benar sejak awal: menjanjikan
/// email pada pemasangan yang tidak punya jaringan hanya membuat pengguna
/// menunggu sesuatu yang tidak akan pernah datang.
/// Masuk kembali memakai kode pemulihan, lalu setel password baru.
///
/// Sengaja TANPA sesi, sama seperti lima langkah `desktop_password_reset_*`
/// lainnya: yang memakainya justru orang yang sedang terkunci di luar. Yang
/// menjaganya adalah kode sekali pakai itu sendiri — disimpan sebagai hash,
/// dihapus begitu dipakai.
#[tauri::command]
pub async fn desktop_password_recovery_with_code(
    state: State<'_, DesktopState>,
    identifier: String,
    code: String,
    new_password: String,
) -> Result<Value, CommandError> {
    akses_publik("lupa password dengan kode pemulihan, dijaga rate limit login");
    ensure_login_not_locked(&state, identifier.trim())?;
    let hasil = state
        .get_turso_client()?
        .password_recovery_with_code(&identifier, &code, &new_password)
        .await;
    match hasil {
        Ok(value) => {
            storage::clear_login_failures(&state.data_dir, identifier.trim())?;
            if let Some(operator_id) = secrets::offline_operator_id(&state, identifier.trim()) {
                let _ = secrets::lupakan_offline_operator(&state, operator_id);
            }
            storage::audit(&state.data_dir, None, "password-recovery-code-used", None);
            Ok(value)
        }
        Err(error) => {
            // Kode yang salah dihitung sebagai percobaan gagal: tanpa itu,
            // daftar kode 8 karakter bisa ditebak dengan mencoba terus-menerus.
            if error.code == "RECOVERY_REJECTED" {
                reject_login(&state, identifier.trim())?;
            }
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn desktop_password_reset_route(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    akses_publik("lupa password: jalur penyerahan token");
    let route = state.get_turso_client()?.password_reset_route().await?;
    Ok(json!({ "route": route }))
}

#[tauri::command]
pub async fn desktop_list_password_reset_history(
    state: State<'_, DesktopState>,
    status: Option<String>,
    search: Option<String>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "password_reset.view")?;
    state
        .get_turso_client()?
        .list_password_reset_history(
            status.as_deref().unwrap_or("SEMUA"),
            search.as_deref().unwrap_or(""),
            limit.unwrap_or(100),
        )
        .await
}

/// Riwayat penggantian ID Unik karyawan lewat "Gunakan Versi Lokal". Dibaca
/// langsung dari cloud: tabelnya tidak pernah ada di SQLite perangkat.
#[tauri::command]
pub async fn desktop_list_employee_identity_history(
    state: State<'_, DesktopState>,
    search: Option<String>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.view")?;
    state
        .get_turso_client()?
        .list_employee_identity_history(search.as_deref().unwrap_or(""), limit.unwrap_or(200))
        .await
}

#[tauri::command]
pub async fn desktop_get_password_reset_photo(
    state: State<'_, DesktopState>,
    request_id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "password_reset.view")?;
    state
        .get_turso_client()?
        .get_password_reset_photo(&request_id)
        .await
}

#[tauri::command]
pub async fn desktop_delete_password_reset_history(
    state: State<'_, DesktopState>,
    request_id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "password_reset.delete")?;
    state
        .get_turso_client()?
        .delete_password_reset_history(&request_id)
        .await
}

#[tauri::command]
pub async fn desktop_purge_password_reset_history(
    state: State<'_, DesktopState>,
    older_than_days: i64,
) -> Result<Value, CommandError> {
    require_permission(&state, "password_reset.delete")?;
    state
        .get_turso_client()?
        .purge_password_reset_history(older_than_days)
        .await
}

/// Perintah alur "Lupa Password".

///
/// Sengaja TIDAK memakai `require_permission`: pemohon justru sedang terkunci
/// di luar akunnya sendiri, jadi tidak ada sesi yang bisa diperiksa. Penjaganya
/// adalah verifikasi wajah, urutan tantangan acak yang hanya diketahui
/// database, umur token yang pendek, dan penyerahan link lewat email pemilik
/// akun — bukan sesi.
#[tauri::command]
pub async fn desktop_password_reset_lookup(
    state: State<'_, DesktopState>,
    identifier: String,
) -> Result<Value, CommandError> {
    akses_publik("lupa password: cari akun, dijaga rate limit");
    ensure_login_not_locked(&state, "reset:lookup")?;
    let hasil = state
        .get_turso_client()?
        .password_reset_lookup(&identifier)
        .await;
    // Baik sukses maupun gagal dicatat pada bucket lokal 5 menit (temuan A2-28)
    // supaya layar lupa password tidak dapat dipakai enumerasi akun tanpa batas.
    let _ = storage::record_failed_login(&state.data_dir, "reset:lookup");
    hasil
}

#[tauri::command]
pub async fn desktop_password_reset_confirm(
    state: State<'_, DesktopState>,
    identifier: String,
    confirmation: String,
) -> Result<Value, CommandError> {
    akses_publik("lupa password: konfirmasi identitas");
    ensure_login_not_locked(&state, "reset:confirm")?;
    let hasil = state
        .get_turso_client()?
        .password_reset_confirm(&identifier, &confirmation)
        .await;
    let _ = storage::record_failed_login(&state.data_dir, "reset:confirm");
    hasil
}

#[tauri::command]
pub async fn desktop_password_reset_swap_challenge(
    state: State<'_, DesktopState>,
    request_id: String,
    challenge_token: String,
    step_index: i64,
) -> Result<Value, CommandError> {
    akses_publik("lupa password: tantangan acak");
    ensure_login_not_locked(&state, "reset:swap-challenge")?;
    match state
        .get_turso_client()?
        .password_reset_swap_challenge(&request_id, &challenge_token, step_index)
        .await
    {
        Ok(value) => {
            storage::clear_login_failures(&state.data_dir, "reset:swap-challenge")?;
            Ok(value)
        }
        Err(error) => {
            reject_login(&state, "reset:swap-challenge")?;
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn desktop_password_reset_verify(
    state: State<'_, DesktopState>,
    request_id: String,
    challenge_token: String,
    verdict: Value,
    photo_base64: String,
    photo_mime: String,
) -> Result<Value, CommandError> {
    akses_publik("lupa password: verifikasi foto");
    ensure_login_not_locked(&state, "reset:verify")?;
    match state
        .get_turso_client()?
        .password_reset_verify(
            &request_id,
            &challenge_token,
            &verdict,
            &photo_base64,
            &photo_mime,
        )
        .await
    {
        Ok(value) => {
            let _ = storage::clear_login_failures(&state.data_dir, "reset:verify");
            let _ = storage::clear_login_failures(&state.data_dir, "reset:lookup");
            let _ = storage::clear_login_failures(&state.data_dir, "reset:confirm");
            Ok(value)
        }
        Err(error) => {
            reject_login(&state, "reset:verify")?;
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn desktop_password_reset_inspect(
    state: State<'_, DesktopState>,
    token: String,
) -> Result<Value, CommandError> {
    akses_publik("lupa password: periksa token sekali pakai");
    ensure_login_not_locked(&state, "reset:inspect")?;
    match state
        .get_turso_client()?
        .password_reset_inspect(&token)
        .await
    {
        Ok(value) => {
            storage::clear_login_failures(&state.data_dir, "reset:inspect")?;
            Ok(value)
        }
        Err(error) => {
            reject_login(&state, "reset:inspect")?;
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn desktop_password_reset_complete(
    state: State<'_, DesktopState>,
    token: String,
    password: String,
) -> Result<Value, CommandError> {
    akses_publik("lupa password: token sekali pakai 30 menit");
    ensure_login_not_locked(&state, "reset:complete")?;
    let password = Zeroizing::new(password);
    match state
        .get_turso_client()?
        .password_reset_complete(&token, &password)
        .await
    {
        Ok(value) => {
            let _ = storage::clear_login_failures(&state.data_dir, "reset:complete");
            if let Some(username) = value.get("username").and_then(Value::as_str) {
                if let Some(operator_id) = secrets::offline_operator_id(&state, username) {
                    let _ = secrets::lupakan_offline_operator(&state, operator_id);
                }
            }
            Ok(value)
        }
        Err(error) => {
            reject_login(&state, "reset:complete")?;
            Err(error)
        }
    }
}

/// Konfigurasi email sistem memegang API key penyedia email dan URL tautan
/// pemulihan password: hanya Superadmin, selaras route Web `/api/settings/mail`.
fn require_mail_admin(state: &DesktopState) -> Result<OperatorUser, CommandError> {
    let operator = require_permission(state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Pengaturan email sistem hanya dapat diakses Superadmin.",
        ));
    }
    Ok(operator)
}

#[tauri::command]
pub async fn desktop_send_test_mail(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    let actor = require_mail_admin(&state)?;
    state.get_turso_client()?.send_test_mail(actor.id).await
}

#[tauri::command]
pub async fn desktop_get_mail_config(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_mail_admin(&state)?;
    state.get_turso_client()?.get_mail_config().await
}

#[tauri::command]
pub async fn desktop_save_mail_config(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let actor = require_mail_admin(&state)?;
    state
        .get_turso_client()?
        .save_mail_config(&draft, &actor.kode_operator)
        .await
}

/// Pengelolaan verifikasi dua langkah.
///
/// `status`, `begin`, `confirm`, dan `disable` selalu bekerja pada akun
/// PEMANGGIL — id operatornya diambil dari sesi, tidak pernah dari argumen.
/// Tanpa aturan itu, siapa pun yang punya sesi bisa mematikan 2FA milik orang
/// lain hanya dengan menebak id.
#[tauri::command]
pub async fn desktop_get_two_factor_status(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    let actor = require_session(&state)?;
    state
        .get_turso_client()?
        .get_two_factor_status(actor.id)
        .await
}

/// Terbitkan ulang kode pemulihan password untuk akun yang sedang login.
///
/// SENGAJA hanya untuk akun sendiri, diambil dari sesi — bukan dari id yang
/// dikirim pemanggil. Mencetak kode bagi akun orang lain berarti membuat kunci
/// cadangan ke akun itu, dan itu jalur pengambilalihan yang senyap: pemiliknya
/// tidak akan pernah tahu kuncinya pernah dibuat.
///
/// Akun Superadmin baru yang dibuat lewat Master Operator belum punya kode apa
/// pun sampai pemiliknya menerbitkannya sendiri dari sini.
#[tauri::command]
pub async fn desktop_issue_recovery_codes(
    state: State<'_, DesktopState>,
    current_password: String,
) -> Result<Value, CommandError> {
    let actor = require_session(&state)?;
    let rate_key = format!("self-auth:{}", actor.id);
    ensure_login_not_locked(&state, &rate_key)?;
    let turso = state.get_turso_client()?;
    if let Err(error) = assert_password_saat_ini(&turso, actor.id, &current_password).await {
        reject_login(&state, &rate_key)?;
        return Err(error);
    }
    let codes = turso.issue_password_recovery_codes(actor.id).await?;
    storage::clear_login_failures(&state.data_dir, &rate_key)?;
    storage::audit(
        &state.data_dir,
        Some(actor.id),
        "password-recovery-codes-reissued",
        None,
    );
    Ok(json!({ "codes": codes }))
}

/// Ganti password akun yang sedang login. Password lama wajib cocok; aturan
/// kekuatan sama dengan pembuatan akun. Semua sesi Web akun itu dicabut, dan
/// cache login luring perangkat ini diperbarui supaya password lama tidak lagi
/// membuka aplikasi saat offline. Cerminan `/api/auth/change-password`.
#[tauri::command]
pub async fn desktop_change_own_password(
    state: State<'_, DesktopState>,
    current_password: String,
    new_password: String,
) -> Result<Value, CommandError> {
    let actor = require_session(&state)?;
    let current_password = Zeroizing::new(current_password);
    let new_password = Zeroizing::new(new_password);
    if let Some(pesan) = periksa_password_baru(&current_password, &new_password) {
        return Err(CommandError::new("VALIDATION_ERROR", pesan));
    }
    let rate_key = format!("self-auth:{}", actor.id);
    ensure_login_not_locked(&state, &rate_key)?;
    let turso = state.get_turso_client()?;
    if let Err(error) = assert_password_saat_ini(&turso, actor.id, &current_password).await {
        reject_login(&state, &rate_key)?;
        return Err(error);
    }
    let new_hash = super::turso::hash_password_pbkdf2(&new_password);
    let new_fingerprint = super::turso::password_fingerprint(&new_hash);
    turso.ensure_schema_current().await?;
    turso
        .execute_atomic(vec![
            super::turso::Statement::new(
                "UPDATE master_operator SET password_hash = ?, updated_at = datetime('now') WHERE id = ?;",
                vec![json!(new_hash), json!(actor.id)],
            ),
            super::turso::Statement::new(super::turso::NAIKKAN_RBAC_REVISION_SQL, vec![]),
            super::turso::Statement::new(
                "UPDATE app_session SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), revoked_reason = 'password-diganti' WHERE operator_id = ? AND revoked_at IS NULL;",
                vec![json!(actor.id)],
            ),
            super::turso::Statement::new(
                "UPDATE guru_portal_session SET revoked_at = datetime('now'), revoked_reason = 'password-diganti' WHERE operator_id = ? AND revoked_at IS NULL;",
                vec![json!(actor.id)],
            ),
        ])
        .await?;
    storage::clear_login_failures(&state.data_dir, &rate_key)?;
    let mut updated_actor = actor.clone();
    updated_actor.password_fingerprint = new_fingerprint;
    if let Ok(mut session) = state.session.lock() {
        if let Some(active) = session.as_mut() {
            active.operator.password_fingerprint = updated_actor.password_fingerprint.clone();
        }
    }
    // Bila pembaruan cache luring gagal, hapus snapshot lama agar password
    // lama tidak bisa dipakai membuka aplikasi saat offline (temuan A2-33).
    if secrets::provision(&state, updated_actor, &new_password).is_err() {
        let _ = secrets::lupakan_offline_operator(&state, actor.id);
    }
    storage::audit(&state.data_dir, Some(actor.id), "password-changed-self", None);
    Ok(json!({ "sukses": true }))
}

/// Muat profil akun yang sedang login beserta data staff/guru yang terkunci
/// ke sesi ini. Cerminan `POST /api/auth/profile`.
#[tauri::command]
pub async fn desktop_get_own_profile(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    let actor = require_session(&state)?;
    let mut profil = super::profil_saya::muat_profil_lokal(&state, &actor)?;
    if profil.get("statusTautan").and_then(Value::as_str) == Some("tertaut") {
        if let Some(id_karyawan) = actor
            .id_karyawan
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Ok(foto) = load_personnel_photo(&state, id_karyawan).await {
                if let Some(obj) = foto.as_object() {
                    let foto_base64 = obj
                        .get("foto_base64")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim();
                    if !foto_base64.is_empty() {
                        profil["foto"] = json!({
                            "fotoMime": obj
                                .get("foto_mime")
                                .and_then(Value::as_str)
                                .unwrap_or("image/jpeg"),
                            "fotoBase64": foto_base64,
                            "updatedAt": obj
                                .get("updated_at")
                                .and_then(Value::as_str)
                                .unwrap_or(""),
                        });
                    }
                }
            }
        }
    }
    Ok(profil)
}

/// Cerminan `periksaPasswordBaru` (dan `validatePasswordStrength`) di
/// `auth/password.ts`; vektor `validations/password-baru.vektor.json`.
pub fn periksa_password_baru(lama: &str, baru: &str) -> Option<&'static str> {
    if let Some(pesan) = super::turso::validate_password_strength(baru) {
        return Some(pesan);
    }
    if baru == lama {
        return Some("Password baru tidak boleh sama dengan password lama.");
    }
    None
}

/// Bukti bahwa pemegang sesi memang pemilik akunnya, sebelum mendaftarkan
/// autentikator atau mencetak kode pemulihan. Sesi saja tidak cukup: siapa pun
/// di depan komputer yang ditinggal dalam keadaan login akan mendapat kunci
/// cadangan permanen ke akun itu. Cerminan `assertPasswordSaatIni` di
/// `/api/auth/two-factor`.
async fn assert_password_saat_ini(
    turso: &super::turso::TursoClient,
    operator_id: i64,
    password: &str,
) -> Result<(), CommandError> {
    let hash = turso
        .query_one(
            "SELECT password_hash FROM master_operator WHERE id = ? LIMIT 1;",
            vec![json!(operator_id)],
        )
        .await?
        .to_objects()
        .first()
        .and_then(|row| row.get("password_hash").and_then(Value::as_str).map(str::to_owned))
        .unwrap_or_default();
    if password.is_empty() || !super::turso::verify_password(password, &hash) {
        return Err(CommandError::new(
            "PASSWORD_MISMATCH",
            "Password akun Anda tidak cocok.",
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn desktop_begin_two_factor_setup(
    state: State<'_, DesktopState>,
    current_password: String,
) -> Result<Value, CommandError> {
    let actor = require_session(&state)?;
    let rate_key = format!("self-auth:{}", actor.id);
    ensure_login_not_locked(&state, &rate_key)?;
    let turso = state.get_turso_client()?;
    if let Err(error) = assert_password_saat_ini(&turso, actor.id, &current_password).await {
        reject_login(&state, &rate_key)?;
        return Err(error);
    }
    let setup = turso.begin_two_factor_setup(actor.id).await?;
    storage::clear_login_failures(&state.data_dir, &rate_key)?;
    Ok(setup)
}

#[tauri::command]
pub async fn desktop_confirm_two_factor_setup(
    state: State<'_, DesktopState>,
    code: String,
) -> Result<Value, CommandError> {
    let actor = require_session(&state)?;
    let rate_key = format!("self-auth:{}", actor.id);
    ensure_login_not_locked(&state, &rate_key)?;
    match state
        .get_turso_client()?
        .confirm_two_factor_setup(actor.id, &code)
        .await
    {
        Ok(value) => {
            storage::clear_login_failures(&state.data_dir, &rate_key)?;
            // Akun kini ber-2FA: buang snapshot login luring di perangkat ini
            // supaya faktor kedua tidak bisa dilewati saat offline (temuan A2-16).
            let _ = secrets::lupakan_offline_operator(&state, actor.id);
            if let Ok(mut session) = state.session.lock() {
                if let Some(active) = session.as_mut() {
                    active.operator.totp_enabled = true;
                }
            }
            Ok(value)
        }
        Err(error) => {
            reject_login(&state, &rate_key)?;
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn desktop_disable_two_factor(
    state: State<'_, DesktopState>,
    code: String,
) -> Result<Value, CommandError> {
    let actor = require_session(&state)?;
    let rate_key = format!("self-auth:{}", actor.id);
    ensure_login_not_locked(&state, &rate_key)?;
    match state
        .get_turso_client()?
        .disable_two_factor(actor.id, true, &code)
        .await
    {
        Ok(value) => {
            storage::clear_login_failures(&state.data_dir, &rate_key)?;
            if let Ok(mut session) = state.session.lock() {
                if let Some(active) = session.as_mut() {
                    active.operator.totp_enabled = false;
                }
            }
            Ok(value)
        }
        Err(error) => {
            reject_login(&state, &rate_key)?;
            Err(error)
        }
    }
}

/// Mematikan 2FA operator lain — untuk operator yang kehilangan ponselnya.
/// Dijaga izin `two_factor.reset` yang masuk daftar mutasi sensitif.
#[tauri::command]
pub async fn desktop_admin_disable_two_factor(
    state: State<'_, DesktopState>,
    operator_id: i64,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "two_factor.reset")?;
    if operator_id == actor.id {
        return Err(CommandError::new(
            "FORBIDDEN",
            "Gunakan menu keamanan akun Anda sendiri untuk mematikan verifikasi dua langkah.",
        ));
    }
    let turso = state.get_turso_client()?;
    // Izin ini bisa diberikan ke role selain Superadmin; tanpa penjaga ini
    // pemegangnya bisa melepas lapisan terakhir akun tertinggi maupun akun
    // berizin lebih luas (temuan A2-18). Cerminan langkah `admin-disable` di
    // `/api/auth/two-factor`.
    if !actor.is_superadmin {
        let target_superadmin = turso
            .query_one(
                "SELECT COALESCE(r.is_superadmin, 0) AS superadmin FROM master_operator m JOIN app_role r ON r.id = m.role_id WHERE m.id = ? LIMIT 1;",
                vec![json!(operator_id)],
            )
            .await?
            .to_objects()
            .first()
            .and_then(|row| row.get("superadmin").and_then(Value::as_i64))
            == Some(1);
        if target_superadmin {
            return Err(CommandError::new(
                "FORBIDDEN",
                "Hanya Superadmin yang boleh mematikan verifikasi dua langkah akun Superadmin.",
            ));
        }
        let izin_lebih = turso
            .query_one(
                super::turso::RESET_TARGET_IZIN_LEBIH_SQL,
                vec![json!(operator_id), json!(actor.id)],
            )
            .await?
            .to_objects()
            .first()
            .and_then(|row| row.get("lebih").and_then(Value::as_i64))
            == Some(1);
        if izin_lebih {
            return Err(CommandError::new(
                "FORBIDDEN",
                "Akun ini memegang izin yang tidak Anda miliki. Penonaktifan 2FA harus dilakukan oleh peninjau berizin setara atau Superadmin.",
            ));
        }
    }
    turso.disable_two_factor(operator_id, false, "").await
}

#[tauri::command]
pub async fn desktop_get_master_operators(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    wajib_superadmin(&require_permission(&state, "operators.view")?)?;
    state.get_turso_client()?.get_master_operators().await
}

#[tauri::command]
pub async fn desktop_create_operator(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "operators.manage")?;
    wajib_superadmin(&actor)?;
    let turso = state.get_turso_client()?;
    let res = turso.create_operator(&draft).await?;
    let target = draft.get("username").and_then(Value::as_str).unwrap_or("");
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_ubah_akses",
            tingkat: "tinggi",
            username_target: target,
            pelaku: &actor.username,
            ip_klien: "",
            perangkat: "",
            jalur: "admin",
            ringkasan: "Operator baru ditambahkan.",
        },
    )
    .await;
    Ok(res)
}

#[tauri::command]
pub async fn desktop_update_operator(
    state: State<'_, DesktopState>,
    operator_id: i64,
    draft: Value,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "operators.manage")?;
    wajib_superadmin(&actor)?;
    let turso = state.get_turso_client()?;
    let res = turso.update_operator(operator_id, &draft).await?;
    let target = draft.get("username").and_then(Value::as_str).unwrap_or("");
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_ubah_akses",
            tingkat: "tinggi",
            username_target: target,
            pelaku: &actor.username,
            ip_klien: "",
            perangkat: "",
            jalur: "admin",
            ringkasan: &format!("Data/status operator #{operator_id} diperbarui."),
        },
    )
    .await;
    Ok(res)
}

#[tauri::command]
pub async fn desktop_delete_operator(
    state: State<'_, DesktopState>,
    operator_id: i64,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "operators.manage")?;
    wajib_superadmin(&actor)?;
    let turso = state.get_turso_client()?;
    let res = turso.delete_operator(actor.id, operator_id).await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_ubah_akses",
            tingkat: "tinggi",
            username_target: "",
            pelaku: &actor.username,
            ip_klien: "",
            perangkat: "",
            jalur: "admin",
            ringkasan: &format!("Operator #{operator_id} dihapus."),
        },
    )
    .await;
    Ok(res)
}

#[tauri::command]
pub async fn desktop_get_roles(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_superadmin_read_only_allowed(&state)?;
    state.get_turso_client()?.get_roles().await
}

#[tauri::command]
pub async fn desktop_create_role(
    state: State<'_, DesktopState>,
    draft: Value,
    permission_keys: Vec<String>,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "roles.manage")?;
    wajib_superadmin(&actor)?;
    let mut full_draft = draft;
    full_draft["permissions"] = json!(permission_keys);
    let turso = state.get_turso_client()?;
    let res = turso.create_role(&full_draft, &actor.kode_operator).await?;
    let target = full_draft
        .get("role_key")
        .and_then(Value::as_str)
        .unwrap_or("");
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_ubah_akses",
            tingkat: "tinggi",
            username_target: target,
            pelaku: &actor.username,
            ip_klien: "",
            perangkat: "",
            jalur: "admin",
            ringkasan: "Role baru dibuat.",
        },
    )
    .await;
    Ok(res)
}

#[tauri::command]
pub async fn desktop_update_role(
    state: State<'_, DesktopState>,
    role_id: i64,
    draft: Value,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "roles.manage")?;
    wajib_superadmin(&actor)?;
    let turso = state.get_turso_client()?;
    let res = turso.update_role(role_id, &draft).await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_ubah_akses",
            tingkat: "tinggi",
            username_target: "",
            pelaku: &actor.username,
            ip_klien: "",
            perangkat: "",
            jalur: "admin",
            ringkasan: &format!("Role #{role_id} diperbarui."),
        },
    )
    .await;
    Ok(res)
}

#[tauri::command]
pub async fn desktop_set_role_permissions(
    state: State<'_, DesktopState>,
    role_id: i64,
    permission_keys: Vec<String>,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "roles.manage")?;
    wajib_superadmin(&actor)?;
    let turso = state.get_turso_client()?;
    let res = turso
        .set_role_permissions(role_id, &permission_keys, &actor.kode_operator)
        .await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_ubah_akses",
            tingkat: "tinggi",
            username_target: "",
            pelaku: &actor.username,
            ip_klien: "",
            perangkat: "",
            jalur: "admin",
            ringkasan: &format!(
                "Izin role #{role_id} diperbarui ({} izin aktif).",
                permission_keys.len()
            ),
        },
    )
    .await;
    Ok(res)
}

#[tauri::command]
pub async fn desktop_delete_role(
    state: State<'_, DesktopState>,
    role_id: i64,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "roles.manage")?;
    wajib_superadmin(&actor)?;
    let turso = state.get_turso_client()?;
    let res = turso.delete_role(role_id).await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_ubah_akses",
            tingkat: "tinggi",
            username_target: "",
            pelaku: &actor.username,
            ip_klien: "",
            perangkat: "",
            jalur: "admin",
            ringkasan: &format!("Role #{role_id} dihapus."),
        },
    )
    .await;
    Ok(res)
}

#[tauri::command]
pub fn desktop_get_employees(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.view")?;
    operational::list_employees(&state, &filter)
}

#[tauri::command]
pub fn desktop_create_employee(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::create_employee(&state, &draft)
}

#[tauri::command]
pub fn desktop_import_employees(
    state: State<'_, DesktopState>,
    drafts: Vec<Value>,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::import_employees(&state, &drafts)
}

#[tauri::command]
pub fn desktop_update_employee(
    state: State<'_, DesktopState>,
    id_unik: String,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::update_employee(&state, &id_unik, &draft)
}

#[tauri::command]
pub fn desktop_set_employee_status(
    state: State<'_, DesktopState>,
    id_unik: String,
    status: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::set_employee_status(&state, &id_unik, &status)
}

#[tauri::command]
pub fn desktop_generate_employee_tokens(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::generate_employee_tokens(&state)
}

/// Ganti token kartu satu personil (kartu hilang atau terfoto).
#[tauri::command]
pub fn desktop_rotate_employee_token(
    state: State<'_, DesktopState>,
    id_unik: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::rotate_employee_token(&state, &id_unik)
}

#[tauri::command]
pub fn desktop_get_shifts(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "shifts.view")?;
    operational::list_shifts(&state)
}

#[tauri::command]
pub fn desktop_create_shift(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "shifts.manage")?;
    operational::create_shift(&state, &draft)
}

#[tauri::command]
pub fn desktop_update_shift(
    state: State<'_, DesktopState>,
    shift_id: i64,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "shifts.manage")?;
    operational::update_shift(&state, shift_id, &draft)
}

#[tauri::command]
pub fn desktop_delete_shift(
    state: State<'_, DesktopState>,
    shift_id: i64,
) -> Result<Value, CommandError> {
    require_permission(&state, "shifts.manage")?;
    operational::delete_shift(&state, shift_id)
}

#[tauri::command]
pub async fn desktop_submit_qr_scan(
    state: State<'_, DesktopState>,
    input: Value,
) -> Result<Value, CommandError> {
    let result = {
        let operator = require_permission(&state, "scanner.use")?;
        // Kebijakan diambil dari sesi, bukan dari payload: terminal yang dikuasai
        // penyerang tidak boleh bisa mematikan kewajiban fotonya sendiri hanya
        // dengan tidak mengirimkan sakelarnya.
        let policy = scanner::ScanSecurityPolicy {
            require_photo: operator.require_scan_photo,
            require_ip_allowlist: operator.require_scan_ip_allowlist,
        };
        scanner::submit(&state, &input, &operator.kode_operator, policy)?
    };
    Ok(attach_personnel_photo(&state, &input, result).await)
}

/// Foto profil di kartu hasil scan, hanya bila token QR cocok dengan pemiliknya:
/// operator tidak bisa mengetik `id|asal` untuk melihat foto orang lain.
/// Pasangan `withPersonnelPhoto` di `attendance-processor.ts`. Scan sudah
/// tersimpan, jadi foto yang gagal dibaca tidak pernah membatalkannya.
async fn attach_personnel_photo(state: &DesktopState, input: &Value, mut result: Value) -> Value {
    let id_unik = result
        .get("idKaryawan")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    if !matches!(scanner::qr_token_matches(state, input, &id_unik), Ok(true)) {
        return result;
    }
    let Ok(photo) = load_personnel_photo(state, &id_unik).await else {
        return result;
    };
    let mime = photo.get("foto_mime").and_then(Value::as_str).unwrap_or("");
    let base64 = photo.get("foto_base64").and_then(Value::as_str).unwrap_or("");
    if matches!(mime, "image/jpeg" | "image/png" | "image/webp") && !base64.trim().is_empty() {
        result["fotoPersonil"] = json!(format!("data:{mime};base64,{base64}"));
    }
    result
}

/// Foto bukti absensi.
///
/// Dibaca langsung dari cloud, bukan dari SQLite lokal: foto sengaja TIDAK ikut
/// snapshot sync, jadi perangkat ini hanya menyimpan foto hasil scannya sendiri.
/// Meninjau bukti hanya berguna kalau yang terlihat adalah foto dari SEMUA
/// terminal.
#[tauri::command]
pub async fn desktop_list_attendance_photos(
    state: State<'_, DesktopState>,
    tanggal_mulai: Option<String>,
    tanggal_selesai: Option<String>,
    search: Option<String>,
    wajah_vonis: Option<String>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_photo.view")?;
    state
        .get_turso_client()?
        .list_attendance_photos(
            tanggal_mulai.as_deref().unwrap_or(""),
            tanggal_selesai.as_deref().unwrap_or(""),
            search.as_deref().unwrap_or(""),
            wajah_vonis.as_deref().unwrap_or(""),
            limit.unwrap_or(100),
        )
        .await
}

#[tauri::command]
pub async fn desktop_get_attendance_photo(
    state: State<'_, DesktopState>,
    photo_id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_photo.view")?;
    state
        .get_turso_client()?
        .get_attendance_photo(&photo_id)
        .await
}

#[tauri::command]
pub async fn desktop_delete_attendance_photo(
    state: State<'_, DesktopState>,
    photo_id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_photo.delete")?;
    let result = state
        .get_turso_client()?
        .delete_attendance_photo(&photo_id)
        .await?;
    // Salinan lokal ikut dihapus supaya perangkat yang mengambil fotonya tidak
    // tetap menyimpan bukti yang sudah dinyatakan dihapus.
    let connection = storage::database(&state.data_dir)?;
    let _ = connection.execute(
        "DELETE FROM absensi_foto WHERE id_foto = ?;",
        rusqlite::params![photo_id],
    );
    Ok(result)
}

#[tauri::command]
pub async fn desktop_purge_attendance_photos(
    state: State<'_, DesktopState>,
    older_than_days: i64,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_photo.delete")?;

    // Penghapusan LOKAL dijalankan lebih dulu, dan kegagalan cloud tidak
    // membatalkannya. Bentuk sebelumnya menaruh `get_turso_client()?` dan
    // `.await?` di depan, sehingga tanpa jaringan command berhenti sebelum
    // menyentuh SQLite — ruang lokal tidak pernah bisa direbut kembali, justru
    // di terminal pemindai yang paling mungkin kehabisan ruang DAN paling
    // mungkin sedang offline.
    //
    // `date('now','+7 hours')`: `tanggal_kerja` adalah tanggal operasional WIB.
    // Batas UTC menunjuk sehari lebih awal antara pukul 00:00-07:00 WIB.
    if !(1..=3650).contains(&older_than_days) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Rentang hari pembersihan harus antara 1 sampai 3650 hari.",
        ));
    }
    let connection = storage::database(&state.data_dir)?;
    let dihapus_lokal = connection
        .execute(
            "DELETE FROM absensi_foto WHERE tanggal_kerja <= date('now','+7 hours', ?);",
            rusqlite::params![format!("-{older_than_days} days")],
        )
        .unwrap_or(0);

    match state.get_turso_client() {
        Ok(turso) => {
            let result = turso.purge_attendance_photos(older_than_days).await?;
            Ok(result)
        }
        // Belum ada database cloud yang terkonfigurasi. Yang lokal sudah
        // terpangkas, dan itu yang dilaporkan — bukan kegagalan.
        Err(_) => Ok(json!({
            "sukses": true,
            "deleted": dihapus_lokal,
            "hanyaLokal": true,
        })),
    }
}

/// Status pendaftaran wajah seluruh personil, tanpa vektornya. Dibaca dari
/// SQLite lokal: `personil_wajah` ikut snapshot, jadi daftarnya ada offline.
#[tauri::command]
pub fn desktop_list_face_templates(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "face_template.view")?;
    face_match::list_templates(&state)
}

/// Daftarkan atau ganti wajah satu personil. Izin sensitif: wajah yang salah
/// di nama orang lain membuka jalan bagi kartu yang dipinjamkan.
#[tauri::command]
pub async fn desktop_save_face_template(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "face_template.manage")?;
    let result = face_match::save_template(&state, &operator.username, draft)?;
    let _ = sync::push_outbox(&state).await;
    Ok(result)
}

#[tauri::command]
pub async fn desktop_delete_face_template(
    state: State<'_, DesktopState>,
    id_unik: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "face_template.manage")?;
    let result = face_match::delete_template(&state, &id_unik)?;
    let _ = sync::push_outbox(&state).await;
    Ok(result)
}

/// Pengaturan keamanan absensi: sakelar induk fitur + daftar IP.
///
/// Membacanya hanya butuh sesi yang sah, bukan Superadmin: halaman scanner
/// perlu tahu apakah fitur fotonya hidup supaya bisa menahan scan pada saat
/// yang tepat. Daftar alamat IP-nya sendiri hanya dikembalikan untuk
/// Superadmin — itu bagian yang layak dirahasiakan dari operator biasa.
#[tauri::command]
pub fn desktop_get_scan_security(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    let operator = require_session(&state)?;
    operational::get_scan_security(
        &state,
        operator.is_superadmin,
        operator.require_scan_photo,
        operator.require_scan_ip_allowlist,
    )
}

/// Mengubahnya sama ketatnya dengan pengaturan geofencing di sebelahnya: salah
/// satu dari keduanya bisa mengunci seluruh terminal di luar, jadi Superadmin.
#[tauri::command]
pub async fn desktop_update_scan_security(
    state: State<'_, DesktopState>,
    payload: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Pengaturan keamanan absensi hanya dapat diubah Superadmin.",
        ));
    }
    let data = payload.get("data").cloned().unwrap_or(payload);
    let result = operational::save_scan_security(&state, &data)?;
    let _ = sync::push_outbox(&state).await;
    Ok(result)
}

#[tauri::command]
pub fn desktop_get_corrections(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "corrections.view")?;
    administration::list_corrections(&state, &filter)
}

#[tauri::command]
pub fn desktop_create_correction(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "corrections.manage")?;
    administration::create_correction_as(
        &state,
        &draft,
        administration::ActorContext::from_operator(&operator),
    )
}

#[tauri::command]
pub fn desktop_get_backups(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "backups.view")?;
    administration::list_backups(&state, &filter)
}

#[tauri::command]
pub fn desktop_create_backup(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "backups.manage")?;
    administration::create_backup(&state, &draft, &operator.kode_operator)
}

#[tauri::command]
pub fn desktop_cancel_backup(
    state: State<'_, DesktopState>,
    id_backup: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "backups.manage")?;
    administration::cancel_backup(&state, &id_backup, &operator.kode_operator)
}

#[tauri::command]
pub fn desktop_delete_backup(
    state: State<'_, DesktopState>,
    id_backup: String,
) -> Result<Value, CommandError> {
    // Hapus permanen menghilangkan jejak pembatalan, jadi setara hapus data
    // operasional lain dan tidak ikut paket bawaan Admin.
    let operator = require_permission(&state, "operational.delete")?;
    administration::delete_backup(&state, &id_backup, &operator.kode_operator)
}

#[tauri::command]
pub fn desktop_delete_correction(
    state: State<'_, DesktopState>,
    id_referensi: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "operational.delete")?;
    administration::delete_correction_as(
        &state,
        &id_referensi,
        administration::ActorContext::from_operator(&operator),
    )
}

#[tauri::command]
pub fn desktop_update_attendance(
    state: State<'_, DesktopState>,
    id_sesi: String,
    patch: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "history.edit")?;
    administration::update_attendance_as(
        &state,
        &id_sesi,
        &patch,
        administration::ActorContext::from_operator(&operator),
    )
}

#[tauri::command]
pub fn desktop_delete_attendance(
    state: State<'_, DesktopState>,
    id_sesi: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "history.delete")?;
    administration::delete_attendance_as(
        &state,
        &id_sesi,
        administration::ActorContext::from_operator(&operator),
    )
}

#[tauri::command]
pub fn desktop_delete_log_scan(
    state: State<'_, DesktopState>,
    id_log: i64,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "history.delete")?;
    administration::delete_log_scan_as(
        &state,
        id_log,
        administration::ActorContext::from_operator(&operator),
    )
}

#[tauri::command]
pub fn desktop_delete_import_offline(
    state: State<'_, DesktopState>,
    event_key: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "operational.delete")?;
    administration::delete_import_offline_as(
        &state,
        &event_key,
        administration::ActorContext::from_operator(&operator),
    )
}

#[tauri::command]
pub fn desktop_get_imports(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "corrections.view")?;
    administration::list_imports(&state, &filter)
}

#[tauri::command]
pub fn desktop_import_offline(
    state: State<'_, DesktopState>,
    rows: Vec<Value>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "corrections.manage")?;
    administration::import_offline_as(
        &state,
        &rows,
        administration::ActorContext::from_operator(&operator),
    )
}

#[tauri::command]
pub fn desktop_get_dashboard_data(
    state: State<'_, DesktopState>,
    kind: String,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "dashboard.view")?;
    if kind == "attendance-report" {
        require_permission(&state, "dashboard.export")?;
    }
    administration::dashboard_data(&state, &kind, &filter)
}

#[tauri::command]
pub fn desktop_get_id_cards(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::list_id_cards(&state, &filter)
}

#[tauri::command]
pub fn desktop_update_id_card(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::update_id_card(&state, &draft)
}

#[tauri::command]
pub fn desktop_get_geofence_settings(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "branding.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Pengaturan geofencing hanya dapat diakses Superadmin.",
        ));
    }
    operational::get_geofence_settings(&state)
}

#[tauri::command]
pub async fn desktop_update_geofence_settings(
    state: State<'_, DesktopState>,
    settings: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "branding.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Pengaturan geofencing hanya dapat diakses Superadmin.",
        ));
    }
    let data = settings.get("data").cloned().unwrap_or(settings);
    operational::save_geofence_settings(&state, &data)?;
    let _ = sync::push_outbox(&state).await;
    Ok(data)
}

#[tauri::command]
pub fn desktop_get_scanner_settings(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "branding.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Pengaturan keamanan scanner hanya dapat diakses Superadmin.",
        ));
    }
    operational::get_scanner_settings(&state)
}

#[tauri::command]
pub async fn desktop_update_scanner_settings(
    state: State<'_, DesktopState>,
    settings: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "branding.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Pengaturan keamanan scanner hanya dapat diakses Superadmin.",
        ));
    }
    let data = settings.get("data").cloned().unwrap_or(settings);
    operational::save_scanner_settings(&state, &data)?;
    let _ = sync::push_outbox(&state).await;
    Ok(data)
}

#[tauri::command]
pub fn desktop_get_app_display_name(
    state: State<'_, DesktopState>,
) -> Result<String, CommandError> {
    akses_publik("nama aplikasi tampil di layar login");
    operational::get_app_display_name(&state)
}

#[tauri::command]
pub async fn desktop_update_app_display_name(
    state: State<'_, DesktopState>,
    name: String,
) -> Result<String, CommandError> {
    require_permission(&state, "settings.manage")?;
    let saved = operational::save_app_display_name(&state, &name)?;
    let _ = sync::push_outbox(&state).await;
    Ok(saved)
}

#[tauri::command]
pub fn desktop_get_sync_status(
    state: State<'_, DesktopState>,
) -> Result<DesktopSyncStatus, CommandError> {
    require_permission(&state, "sync.view")?;
    sync::status(&state)
}

/// Ringkasan jumlah antrean outbox yang belum terkirim untuk peringatan logout PC bersama.
#[tauri::command]
pub fn desktop_get_pending_outbox_count(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_session(&state)?;
    let (pending, failed, conflict) = sync::count_unsynced_outbox(&state)?;
    let total_unsynced = pending + failed + conflict;
    let local_mode = state
        .turso_config()
        .is_some_and(|c| c.provider.is_local_file());
    Ok(json!({
        "pending": pending,
        "failed": failed,
        "conflict": conflict,
        "totalUnsynced": total_unsynced,
        "localMode": local_mode,
    }))
}

const CONNECTIVITY_FALLBACK_PROBES: [&str; 2] = [
    "https://connectivitycheck.gstatic.com/generate_204",
    "https://cp.cloudflare.com/generate_204",
];

fn connectivity_probe_targets(config: Option<&turso::TursoConfig>) -> Vec<String> {
    match config {
        Some(cfg) if cfg.provider.is_local_file() => Vec::new(),
        Some(cfg) if cfg.provider.is_app_server() => cfg
            .normalized_url()
            .ok()
            .map(|mut url| {
                url.set_path("/health");
                vec![url.to_string()]
            })
            .unwrap_or_default(),
        Some(cfg) => cfg
            .normalized_url()
            .ok()
            .map(|url| vec![url.to_string()])
            .unwrap_or_default(),
        None => CONNECTIVITY_FALLBACK_PROBES
            .iter()
            .map(|url| (*url).to_string())
            .collect(),
    }
}

async fn probe_connectivity(state: &DesktopState) -> bool {
    if state.is_app_server_mode() {
        return match state.get_sync_client() {
            Ok(client) => client.health().await.is_ok(),
            Err(_) => false,
        };
    }
    let config = state.turso_config();
    let targets = connectivity_probe_targets(config.as_ref());
    if targets.is_empty() {
        return false;
    }
    let timeout_secs = if config.is_some() { 4 } else { 3 };
    let timeout = std::time::Duration::from_secs(timeout_secs);
    for url in targets {
        if state.http.head(&url).timeout(timeout).send().await.is_ok() {
            return true;
        }
    }
    false
}

/// Memeriksa keterjangkauan server database (atau internet bila belum dikonfigurasi)
/// untuk indikator status Online/Offline di Desktop dan Mobile.
#[tauri::command]
pub async fn desktop_check_connectivity(
    state: State<'_, DesktopState>,
) -> Result<bool, CommandError> {
    akses_publik("pemeriksaan keterjangkauan jaringan untuk indikator status online/offline");
    Ok(probe_connectivity(&state).await)
}

#[tauri::command]
pub async fn desktop_sync_now(
    state: State<'_, DesktopState>,
) -> Result<DesktopSyncStatus, CommandError> {
    // Pesan dibuat spesifik: role tanpa `sync.view` membuat auto-sync berhenti
    // total, dan gejalanya di lapangan hanya "data tidak masuk" tanpa petunjuk.
    // Walau role tidak memegang `sync.view`, tetap tegakkan pencabutan perangkat
    // (terbatas jeda 5 menit, temuan A2-14) supaya perangkat hilang tetap dicabut.
    if let Err(error) = require_permission(&state, "sync.view") {
        if error.code == "DESKTOP_ACCESS_DENIED" {
            perangkat::tegakkan_sebelum_sync(&state, false).await?;
            return Err(CommandError::new(
                "DESKTOP_ACCESS_DENIED",
                "Role akun ini tidak memiliki permission 'sync.view', sehingga sinkronisasi otomatis tidak dapat berjalan. Tambahkan permission tersebut pada role di menu Master Operator.",
            ));
        }
        return Err(error);
    }
    sync::synchronize(&state).await
}

#[tauri::command]
pub fn desktop_get_sync_conflicts(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "sync.view")?;
    sync::conflicts(&state)
}

#[tauri::command]
pub async fn desktop_retry_failed_sync(
    state: State<'_, DesktopState>,
    event_id: Option<String>,
) -> Result<DesktopSyncStatus, CommandError> {
    require_permission(&state, "sync.retry")?;
    sync::retry_failed(&state, event_id.as_deref())?;
    desktop_sync_now(state).await
}

#[tauri::command]
pub async fn desktop_resolve_sync_conflicts(
    state: State<'_, DesktopState>,
    event_id: Option<String>,
) -> Result<DesktopSyncStatus, CommandError> {
    require_permission(&state, "sync.retry")?;
    sync::resolve_conflicts(&state, event_id.as_deref())?;
    desktop_sync_now(state).await
}

#[tauri::command]
pub async fn desktop_resolve_sync_conflicts_local(
    state: State<'_, DesktopState>,
    event_id: Option<String>,
) -> Result<DesktopSyncStatus, CommandError> {
    let operator = require_permission(&state, "sync.retry")?;
    sync::resolve_conflicts_local(&state, event_id.as_deref(), &operator.kode_operator)?;
    desktop_sync_now(state).await
}

#[tauri::command]
pub fn desktop_clear_failed_sync(
    state: State<'_, DesktopState>,
    event_id: Option<String>,
) -> Result<DesktopSyncStatus, CommandError> {
    require_permission(&state, "sync.retry")?;
    sync::clear_failed(&state, event_id.as_deref())?;
    desktop_get_sync_status(state)
}

/// Keluarkan seluruh isi database lokal ke satu berkas cadangan.
///
/// Frasa sandi kosong menghasilkan berkas SQLite polos. Itu sah — berguna untuk
/// diagnosa karena bisa dibuka di DB Browser — tetapi berkasnya memuat hash
/// password, rahasia TOTP, dan foto absensi, sehingga UI WAJIB memperingatkan
/// pengguna sebelum memilihnya.
#[tauri::command]
pub fn desktop_export_database(
    state: State<'_, DesktopState>,
    passphrase: Option<String>,
) -> Result<portability::ExportReport, CommandError> {
    let operator = require_permission(&state, "database_backup.export")?;
    // T-50: isi ekspor = seluruh hub (hash password dan TOTP Superadmin, data
    // HRIS rahasia). Diperiksa di sini juga karena role lama bisa masih
    // memegang izinnya dari seed sebelum izin ini khusus Superadmin.
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Ekspor cadangan database hanya dapat dilakukan Superadmin.",
        ));
    }
    let report = portability::export_database(&state, passphrase.as_deref())?;
    storage::audit(
        &state.data_dir,
        Some(operator.id),
        if report.encrypted {
            "database-export-encrypted"
        } else {
            "database-export-plaintext"
        },
        Some(&report.file_name),
    );
    spawn_security_event(
        &state,
        &operator.username,
        format!(
            "Ekspor cadangan database ({}).",
            if report.encrypted { "terenkripsi" } else { "polos" }
        ),
    );
    Ok(report)
}

/// Ganti isi database lokal dengan isi berkas cadangan.
///
/// Ini MENIMPA seluruh data perangkat, bukan menggabungkannya — karena itu
/// izinnya masuk `SENSITIVE_MUTATION_PERMISSIONS`. Berkas lama tetap disimpan
/// berdampingan oleh `portability::import_database`, sehingga salah pilih
/// berkas masih bisa dibatalkan secara manual.
#[tauri::command]
pub fn desktop_import_database(
    state: State<'_, DesktopState>,
    source_path: String,
    passphrase: Option<String>,
) -> Result<portability::ImportReport, CommandError> {
    let operator = require_permission(&state, "database_backup.restore")?;
    tolak_pemulihan_bukan_superadmin(&operator)?;
    let report = portability::import_database(
        &state,
        std::path::Path::new(source_path.trim()),
        passphrase.as_deref(),
    )?;
    storage::audit(
        &state.data_dir,
        Some(operator.id),
        "database-restore",
        Some(&format!("schema v{}", report.schema_version)),
    );
    spawn_security_event(
        &state,
        &operator.username,
        format!("Restore database lokal dari berkas (schema v{}).", report.schema_version),
    );
    Ok(report)
}

/// Pulihkan dari berkas yang dipilih lewat `<input type="file">`.
///
/// Android tidak pernah menyerahkan path sebenarnya kepada halaman web, jadi
/// tanpa jalur ini pemulihan mustahil dilakukan di Mobile. Validasinya sama
/// persis dengan jalur berbasis path — datangnya berkas dari pemilih berkas
/// bukan alasan untuk melonggarkan pemeriksaan apa pun.
#[tauri::command]
pub fn desktop_import_database_bytes(
    state: State<'_, DesktopState>,
    file_name: String,
    base64_data: String,
    passphrase: Option<String>,
) -> Result<portability::ImportReport, CommandError> {
    let operator = require_permission(&state, "database_backup.restore")?;
    tolak_pemulihan_bukan_superadmin(&operator)?;
    let payload = BASE64_STANDARD.decode(base64_data.trim()).map_err(|_| {
        CommandError::new("BACKUP_CORRUPT", "Isi berkas cadangan tidak dapat dibaca.")
    })?;
    let report = portability::import_database_bytes(
        &state,
        &payload,
        file_name.trim(),
        passphrase.as_deref(),
    )?;
    storage::audit(
        &state.data_dir,
        Some(operator.id),
        "database-restore-upload",
        Some(&format!("schema v{}", report.schema_version)),
    );
    spawn_security_event(
        &state,
        &operator.username,
        format!("Restore database lokal dari unggahan (schema v{}).", report.schema_version),
    );
    Ok(report)
}

/// Lokasi folder data aplikasi, untuk ditampilkan di layar Cadangan.
///
/// Pada Desktop pengguna bisa membukanya sendiri di file explorer dan menyalin
/// berkasnya secara manual — asalkan aplikasi ditutup lebih dulu. Pada Android
/// folder ini privat dan tidak terjangkau, sehingga UI mengarahkan penggunanya
/// ke tombol Bagikan.
#[tauri::command]
pub fn desktop_get_data_folder(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    wajib_superadmin(&require_permission(&state, "database_backup.export")?)?;
    Ok(json!({
        "dataDir": state.data_dir.to_string_lossy(),
        "hubPath": state.local_hub_path().to_string_lossy(),
    }))
}

#[tauri::command]
pub fn desktop_save_file(
    state: State<'_, DesktopState>,
    filename: String,
    base64_data: String,
) -> Result<Value, CommandError> {
    require_session(&state)?;
    operational::save_desktop_file(&filename, &base64_data)
}

#[tauri::command]
pub fn desktop_get_holidays(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.view")?;
    operational::list_holidays(&state)
}

#[tauri::command]
pub fn desktop_create_holiday(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    operational::create_holiday(&state, &draft)
}

/// Simpan banyak hari libur sekaligus (rentang tanggal, impor libur nasional).
#[tauri::command]
pub fn desktop_create_holidays_bulk(
    state: State<'_, DesktopState>,
    entries: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    operational::create_holidays_bulk(&state, &entries)
}

#[tauri::command]
pub fn desktop_update_holiday(
    state: State<'_, DesktopState>,
    holiday_id: i64,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    operational::update_holiday(&state, holiday_id, &draft)
}

#[tauri::command]
pub fn desktop_delete_holiday(
    state: State<'_, DesktopState>,
    holiday_id: i64,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    operational::delete_holiday(&state, holiday_id)
}

/// Whitelist Shift/Divisi hari libur.
///
/// Membacanya memakai izin `holidays.view` dan mengubahnya `holidays.manage`,
/// sama persis dengan hari liburnya sendiri: daftar ini adalah bagian dari
/// kebijakan hari libur, bukan kewenangan terpisah.
#[tauri::command]
pub fn desktop_get_holiday_whitelist(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.view")?;
    operational::list_holiday_whitelist(&state)
}

#[tauri::command]
pub fn desktop_create_holiday_whitelist(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    operational::create_holiday_whitelist(&state, &draft)
}

#[tauri::command]
pub fn desktop_update_holiday_whitelist(
    state: State<'_, DesktopState>,
    whitelist_id: String,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    operational::update_holiday_whitelist(&state, &whitelist_id, &draft)
}

#[tauri::command]
pub fn desktop_delete_holiday_whitelist(
    state: State<'_, DesktopState>,
    whitelist_id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    operational::delete_holiday_whitelist(&state, &whitelist_id)
}

#[tauri::command]
pub fn desktop_get_alfa_settings(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &["home.view", "settings.manage", "alfa.trigger"])?;
    operational::get_alfa_settings(&state)
}

#[tauri::command]
pub async fn desktop_save_alfa_settings(
    state: State<'_, DesktopState>,
    enabled: bool,
) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    let res = operational::save_alfa_settings(&state, enabled)?;
    let _ = sync::push_outbox(&state).await;
    Ok(res)
}


/// Bolehkah waktu simulasi ini dipakai?
///
/// Dipisahkan menjadi fungsi murni supaya cabang RILIS-nya benar-benar bisa
/// diuji: tes berjalan pada build debug, sehingga `cfg!(debug_assertions)` di
/// tempat pemakaian tidak akan pernah menunjukkan perilaku rilis kepada satu
/// tes pun. Pola yang sama dipakai `parse_offline_hours_value` di `config.rs`.
fn resolve_simulated_time(
    simulated_time: Option<String>,
    debug_build: bool,
) -> Result<Option<String>, CommandError> {
    let diminta = simulated_time.filter(|t| !t.trim().is_empty());
    match (diminta, debug_build) {
        (Some(_), false) => Err(CommandError::new(
            "ALFA_SIMULATED_TIME_FORBIDDEN",
            "Waktu simulasi hanya tersedia pada build pengembangan.",
        )),
        (nilai, _) => Ok(nilai),
    }
}

#[tauri::command]
pub fn desktop_trigger_generate_alfa(
    state: State<'_, DesktopState>,
    simulated_time: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "alfa.trigger")?;

    // Waktu simulasi hanya untuk pengujian, dan pada build rilis ia DITOLAK.
    //
    // `generate_alfa_harian` memakai nilai ini menggantikan jam database
    // sepenuhnya, sehingga seluruh gerbang di dalamnya ikut bergeser: hari
    // kerja yang dinilai, pemeriksaan hari libur, dan cutoff `alfa_generation_minute`.
    // Dengan waktu pilihan sendiri, pemanggil bisa membuat baris `absensi_harian`
    // untuk tanggal lampau MAUPUN tanggal yang belum terjadi — bertanda
    // `sumber = 'Generate Sistem'` sehingga tidak bisa dibedakan dari hasil
    // otomatis yang sah, lalu ikut terdorong ke cloud lewat outbox. Alfa berarti
    // nol jam kerja, dan nol jam kerja mengalir ke payroll.
    //
    // Kedua pemanggil nyata — halaman Pengaturan dan `AutoAlfaRunner` —
    // memanggilnya TANPA argumen. Ini bukan fitur yang dipakai, melainkan
    // permukaan yang kebetulan terbuka.
    //
    // Izinnya sendiri sengaja TIDAK dipindahkan ke `SENSITIVE_MUTATION_PERMISSIONS`:
    // itu akan mencabut `alfa.trigger` dari paket bawaan Admin, sehingga
    // `AutoAlfaRunner` berhenti bekerja bagi mereka — dan kegagalannya hanya
    // muncul sebagai `console.warn`, bukan di layar. Yang berbahaya bukan
    // aksinya, melainkan waktunya yang bisa dipilih.
    let simulated_time = resolve_simulated_time(simulated_time, cfg!(debug_assertions))?;
    operational::generate_alfa_harian(&state, simulated_time)
}

#[tauri::command]
pub fn desktop_get_attendance_audit(
    state: State<'_, DesktopState>,
    tanggal: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_audit.view")?;
    operational::get_attendance_audit(&state, tanggal)
}

/// Tanpa `require_permission`: layar login belum punya sesi.
#[tauri::command]
pub fn desktop_get_public_branding(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    akses_publik("branding tampil di layar login");
    operational::get_public_branding(&state)
}

#[tauri::command]
pub fn desktop_get_company_profile(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    operational::get_company_profile(&state)
}

#[tauri::command]
pub fn desktop_update_company_profile(
    state: State<'_, DesktopState>,
    profile: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    operational::update_company_profile(&state, &profile)
}

#[tauri::command]
pub fn desktop_get_id_card_template(
    state: State<'_, DesktopState>,
    id: Option<String>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["employees.view", "employees.manage"])?;
    operational::get_id_card_template(&state, id.as_deref().unwrap_or("default_template"))
}

#[tauri::command]
pub fn desktop_save_id_card_template(
    state: State<'_, DesktopState>,
    template: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    operational::save_id_card_template(&state, &template)
}

#[tauri::command]
pub async fn desktop_force_resync_settings(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    wajib_superadmin(&require_permission(&state, "settings.manage")?)?;
    // Enqueue ulang pengaturan dari data lokal
    let enqueue_result = operational::force_enqueue_settings(&state)?;

    // Langsung sinkronisasi ke server
    let status = sync::synchronize(&state).await?;

    Ok(json!({
        "enqueue": enqueue_result,
        "status": status,
    }))
}

#[tauri::command]
pub fn desktop_get_turso_url(
    state: State<'_, DesktopState>,
) -> Result<Option<String>, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Informasi konfigurasi database cloud hanya dapat diakses Superadmin.",
        ));
    }
    Ok(state.turso_config().map(|c| c.database_url))
}

/// Ringkasan konfigurasi database aktif untuk halaman Pengaturan.
///
/// `desktop_get_turso_url` hanya mengembalikan URL, sehingga UI tidak punya cara
/// mengetahui provider mana yang aktif dan selalu menampilkan ulang formulir
/// dalam mode Turso — termasuk pada perangkat yang justru terhubung ke server
/// LAN. Auth Token tetap tidak pernah ikut keluar dari vault.
#[tauri::command]
pub fn desktop_get_database_config(
    state: State<'_, DesktopState>,
) -> Result<turso::DatabaseConfigView, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Informasi konfigurasi database hanya dapat diakses Superadmin.",
        ));
    }
    Ok(state
        .turso_config()
        .as_ref()
        .map(turso::DatabaseConfigView::from_config)
        .unwrap_or_else(turso::DatabaseConfigView::empty))
}

async fn best_effort_logout_app_server(state: &DesktopState) {
    if state.is_app_server_mode() {
        if let Ok(client) = state.get_sync_client() {
            if client.has_access_token() {
                let _ = client.auth_logout().await;
            }
        }
        let _ = state.update_app_server_tokens(Some(String::new()), Some(String::new()), None);
    }
}

async fn enforce_outbox_before_switch(
    state: &DesktopState,
    flush_outbox_dulu: bool,
    abaikan_outbox: bool,
) -> Result<(), CommandError> {
    if flush_outbox_dulu && state.turso_config().is_some() {
        let _ = sync::push_outbox(state).await;
    }
    let (pending, failed, conflict) = sync::count_unsynced_outbox(state)?;
    let total_unsynced = pending + failed + conflict;
    if total_unsynced > 0 && !abaikan_outbox {
        return Err(CommandError::new(
            "MIGRATION_OUTBOX_PENDING",
            format!(
                "Masih ada {total_unsynced} antrean sinkronisasi offline yang belum terkirim. Sinkronkan lebih dulu, atau ketik HAPUS ANTREAN untuk memaksa lanjut (antrean tersebut akan dibuang)."
            ),
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn desktop_save_turso_config(
    state: State<'_, DesktopState>,
    database_url: String,
    auth_token: String,
    provider: Option<turso::DatabaseProvider>,
    allow_insecure_transport: Option<bool>,
    flush_outbox_dulu: Option<bool>,
    abaikan_outbox: Option<bool>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Hanya Superadmin yang berhak mengubah konfigurasi database cloud.",
        ));
    }
    // Provider yang tidak dikirim mewarisi pilihan tersimpan supaya klien lama
    // yang hanya mengirim url+token tidak diam-diam menurunkan konfigurasi
    // server sendiri menjadi Turso — yang akan langsung menolak alamat LAN-nya.
    let stored = state.turso_config();
    let provider = provider
        .or_else(|| stored.as_ref().map(|config| config.provider))
        .unwrap_or_default();
    if provider.is_app_server() {
        return Err(CommandError::new(
            "APP_SERVER_USE_PAIRING",
            "Koneksi Server Aplikasi (3-Tier) dikonfigurasi melalui kode koneksi KOSP2 dari Superadmin.",
        ));
    }
    turso::ensure_provider_allowed_for_save(provider)?;
    let allow_insecure_transport = allow_insecure_transport
        .or_else(|| {
            stored
                .as_ref()
                .map(|config| config.allow_insecure_transport)
        })
        .unwrap_or(false);
    let next_config = turso::TursoConfig::new(
        database_url,
        auth_token,
        provider,
        allow_insecure_transport,
    );
    let will_change = state.will_change_database_config(&next_config)?;
    let mut archived_hub: Option<String> = None;
    if will_change {
        enforce_outbox_before_switch(
            &state,
            flush_outbox_dulu.unwrap_or(true),
            abaikan_outbox.unwrap_or(false),
        )
        .await?;
        best_effort_logout_app_server(&state).await;
        if stored.as_ref().is_some_and(|cfg| cfg.provider.is_local_file()) {
            archived_hub = state.archive_local_hub_if_present();
        }
    }
    let origin = state.set_database_config(&next_config)?;
    scanner::reset_jam_acuan();
    if !will_change {
        let _ = sync::pull_snapshot(&state).await;
    }
    storage::audit(
        &state.data_dir,
        Some(operator.id),
        "database-config-saved",
        Some(provider.as_str()),
    );
    Ok(json!({
        "origin": origin,
        "sessionCleared": will_change,
        "archivedHub": archived_hub,
    }))
}

#[tauri::command]
pub async fn desktop_test_turso_connection(
    state: State<'_, DesktopState>,
    database_url: Option<String>,
    auth_token: Option<String>,
    provider: Option<turso::DatabaseProvider>,
    allow_insecure_transport: Option<bool>,
) -> Result<turso::TursoConnectionStatus, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Tes koneksi database cloud hanya dapat dilakukan oleh Superadmin.",
        ));
    }

    let stored = state.turso_config();
    let requested_app_server = provider == Some(turso::DatabaseProvider::AppServer)
        || (provider.is_none()
            && stored
                .as_ref()
                .is_some_and(|cfg| cfg.provider.is_app_server()));
    let config = if requested_app_server {
        // Selalu pakai konfigurasi vault tersimpan untuk Server Aplikasi agar
        // `tls_mode` (`internal_ca`/`public_ca`) dan `tls_pins` tidak pernah hilang.
        match stored.filter(|cfg| cfg.provider.is_app_server()) {
            Some(cfg) => cfg,
            None => {
                return Ok(turso::TursoConnectionStatus {
                    connected: false,
                    url: String::new(),
                    latency_ms: None,
                    error_message: Some(
                        "Perangkat belum dipasangkan ke Server Aplikasi (3-Tier) melalui kode koneksi KOSP2."
                            .into(),
                    ),
                });
            }
        }
    } else if provider == Some(turso::DatabaseProvider::LocalFile) {
        // Mode Database Lokal tidak memakai URL jaringan (temuan A2-38):
        // abaikan URL lama yang mungkin masih tertinggal di input formulir.
        turso::TursoConfig::new(
            state.local_hub_path().to_string_lossy().into_owned(),
            String::new(),
            turso::DatabaseProvider::LocalFile,
            false,
        )
    } else if let Some(u) = database_url.as_ref().filter(|u| !u.trim().is_empty()) {
        let provider = provider
            .or_else(|| stored.as_ref().map(|config| config.provider))
            .unwrap_or_default();
        let allow_insecure_transport = allow_insecure_transport
            .or_else(|| {
                stored
                    .as_ref()
                    .map(|config| config.allow_insecure_transport)
            })
            .unwrap_or(false);
        // Perbandingan URL wajib ternormalisasi. Versi lama menyamakan string
        // mentah, jadi menekan "Tes Koneksi" setelah mengetik ulang URL yang sama
        // dengan ejaan berbeda mengirim token kosong dan selalu gagal.
        let auth_token = if let Some(t) = auth_token.as_ref().filter(|t| !t.trim().is_empty()) {
            t.trim().to_owned()
        } else {
            stored
                .as_ref()
                .filter(|config| config.matches_url(u))
                .map(|config| config.auth_token.clone())
                .unwrap_or_default()
        };

        turso::TursoConfig::new(
            u.trim().to_owned(),
            auth_token,
            provider,
            allow_insecure_transport,
        )
    } else if let Some(cfg) = stored {
        cfg
    } else {
        return Err(CommandError::new(
            "TURSO_NOT_CONFIGURED",
            "Database belum dikonfigurasi.",
        ));
    };

    if !config.provider.is_app_server() {
        turso::ensure_provider_allowed_for_save(config.provider)?;
    }

    let client = if config.provider.is_app_server() {
        let base_url = match config.normalized_url() {
            Ok(u) => u,
            Err(e) => {
                return Ok(turso::TursoConnectionStatus {
                    connected: false,
                    url: config.database_url,
                    latency_ms: None,
                    error_message: Some(e.message),
                });
            }
        };
        let http = if base_url.scheme() == "https" {
            match super::tls_pinning::build_pinned_http_client(&config.tls_mode, &config.tls_pins, 15)
            {
                Ok(c) => c,
                Err(e) => {
                    return Ok(turso::TursoConnectionStatus {
                        connected: false,
                        url: config.database_url,
                        latency_ms: None,
                        error_message: Some(e.message),
                    });
                }
            }
        } else {
            state.http.clone()
        };
        let sync_client = super::sync_client::SyncServerClient::new(
            base_url.clone(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            http,
        );
        return match sync_client.health().await {
            Ok(latency_ms) => Ok(turso::TursoConnectionStatus {
                connected: true,
                url: base_url.to_string(),
                latency_ms: Some(latency_ms),
                error_message: None,
            }),
            Err(e) => Ok(turso::TursoConnectionStatus {
                connected: false,
                url: base_url.to_string(),
                latency_ms: None,
                error_message: Some(e.message),
            }),
        };
    } else {
        match turso::TursoClient::from_config(&config, state.http.clone()) {
            Ok(c) => c,
            Err(e) => {
                return Ok(turso::TursoConnectionStatus {
                    connected: false,
                    url: config.database_url,
                    latency_ms: None,
                    error_message: Some(e.message),
                });
            }
        }
    };

    match client.ping().await {
        Ok(latency_ms) => Ok(turso::TursoConnectionStatus {
            connected: true,
            url: client.base_url().to_string(),
            latency_ms: Some(latency_ms),
            error_message: None,
        }),
        Err(e) => Ok(turso::TursoConnectionStatus {
            connected: false,
            url: client.base_url().to_string(),
            latency_ms: None,
            error_message: Some(e.message),
        }),
    }
}

/// Reset konfigurasi database secara penuh (cabut sesi server, arsipkan hub lokal,
/// bersihkan cache SQLite & snapshot login offline, lalu kosongkan sesi aktif).
#[tauri::command]
pub async fn desktop_clear_turso_config(
    state: State<'_, DesktopState>,
    flush_outbox_dulu: Option<bool>,
    abaikan_outbox: Option<bool>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Hanya Superadmin yang berhak mereset konfigurasi database.",
        ));
    }
    enforce_outbox_before_switch(
        &state,
        flush_outbox_dulu.unwrap_or(true),
        abaikan_outbox.unwrap_or(false),
    )
    .await?;
    best_effort_logout_app_server(&state).await;
    let archived_hub = if state
        .turso_config()
        .is_some_and(|cfg| cfg.provider.is_local_file())
    {
        state.archive_local_hub_if_present()
    } else {
        None
    };
    perangkat::lupakan_database(&state)?;
    storage::reset_cloud_linked_data(&state.data_dir, sync::DEVICE_LOCAL_SETTING_KEYS)?;
    if let Ok(mut guard) = state.session.lock() {
        *guard = None;
    }
    turso::lupakan_skema_terverifikasi();
    perangkat::reset_jeda();
    scanner::reset_jam_acuan();
    storage::audit(&state.data_dir, Some(operator.id), "database-config-reset", None);
    Ok(json!({
        "sukses": true,
        "archivedHub": archived_hub,
    }))
}

/// Daftar perangkat yang pernah memakai database ini (temuan T-18). Superadmin,
/// tetap terbuka pada mode baca-saja lisensi (temuan A2-43 keputusan E2).
#[tauri::command]
pub async fn desktop_list_devices(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_superadmin_read_only_allowed(&state)?;
    perangkat::daftar(&state).await
}

/// Cabut perangkat: pada siklus sync berikutnya perangkat itu membuang sesi
/// dan token databasenya sendiri. Tetap diizinkan pada mode baca-saja lisensi
/// agar perangkat hilang tetap bisa dicabut (temuan A2-43 keputusan E2).
#[tauri::command]
pub async fn desktop_revoke_device(
    state: State<'_, DesktopState>,
    kode_perangkat: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_superadmin_read_only_allowed(&state)?;
    perangkat::cabut(&state, &operator.username, &kode_perangkat, &alasan).await
}

/// Batalkan pencabutan. Perangkatnya tetap harus diisi ulang token database.
#[tauri::command]
pub async fn desktop_restore_device(
    state: State<'_, DesktopState>,
    kode_perangkat: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    tolak_bukan_superadmin(&operator)?;
    perangkat::pulihkan(&state, &kode_perangkat).await
}

/// Setujui perangkat baru yang mengajukan pairing terenkripsi. Superadmin.
#[tauri::command]
pub async fn desktop_approve_device(
    state: State<'_, DesktopState>,
    kode_perangkat: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    wajib_superadmin(&operator)?;
    perangkat::setujui(&state, &operator.username, &kode_perangkat).await
}

/// Tolak pengajuan perangkat baru. Superadmin, tetap terbuka saat mode baca-saja lisensi.
#[tauri::command]
pub async fn desktop_reject_device(
    state: State<'_, DesktopState>,
    kode_perangkat: String,
    alasan: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_superadmin_read_only_allowed(&state)?;
    perangkat::tolak(&state, &operator.username, &kode_perangkat, alasan.as_deref()).await
}

/// Buat paket kode koneksi terenkripsi (`KOSP1`) + PIN acak untuk perangkat baru.
/// Wajib Superadmin dengan konfirmasi ulang password akun.
#[tauri::command]
pub async fn desktop_generate_device_pairing(
    state: State<'_, DesktopState>,
    password: String,
    durasi_menit: u32,
) -> Result<pairing::GeneratedPairing, CommandError> {
    let actor = require_permission(&state, "settings.manage")?;
    wajib_superadmin(&actor)?;
    let durasi_menit = pairing::validasi_durasi_menit(durasi_menit)?;
    let config = state
        .turso_config()
        .ok_or_else(super::config::database_not_configured)?;
    if config.provider.is_local_file() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Mode Database Lokal tidak dapat dibagikan ke perangkat lain.",
        ));
    }
    if config.provider.is_app_server() {
        let password = Zeroizing::new(password);
        let pwd_owned = password.to_string();
        let val = super::sync_client::call_with_refresh(&state, |c| {
            let pwd = pwd_owned.clone();
            async move {
                c.cloud_action(
                    "pair/create-enrollment",
                    json!({ "durasiMenit": durasi_menit, "password": pwd }),
                )
                .await
            }
        })
        .await?;
        let enrollment_token = val
            .get("enrollmentToken")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                CommandError::new("SYNC_SERVER_ERROR", "Server tidak mengembalikan token pendaftaran.")
            })?;
        let exp = val
            .get("expiresAt")
            .and_then(Value::as_i64)
            .unwrap_or_else(|| storage::now_epoch_seconds() + i64::from(durasi_menit) * 60);
        let tls_mode = val
            .get("tlsMode")
            .and_then(Value::as_str)
            .unwrap_or(if config.tls_mode.trim().is_empty() {
                "public_ca"
            } else {
                &config.tls_mode
            });
        let tls_pins: Vec<String> = val
            .get("tlsPins")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect()
            })
            .filter(|v: &Vec<String>| !v.is_empty())
            .unwrap_or_else(|| config.tls_pins.clone());
        let pin = pairing::generate_pairing_pin();
        let kode_terenkripsi = pairing::encrypt_kosp2_package(
            &config.database_url,
            enrollment_token,
            tls_mode,
            &tls_pins,
            exp,
            &pin,
        )?;
        storage::audit(&state.data_dir, Some(actor.id), "device-pairing-generated", None);
        return Ok(pairing::GeneratedPairing {
            kode_terenkripsi,
            pin: pin.to_string(),
            berlaku_sampai_epoch: exp,
            berlaku_sampai_wib: pairing::format_wib_timestamp(exp),
            durasi_menit,
        });
    }
    let password = Zeroizing::new(password);
    let rate_key = format!("self-auth:{}", actor.id);
    ensure_login_not_locked(&state, &rate_key)?;
    let turso = state.get_turso_client()?;
    if let Err(error) = assert_password_saat_ini(&turso, actor.id, &password).await {
        reject_login(&state, &rate_key)?;
        return Err(error);
    }
    storage::clear_login_failures(&state.data_dir, &rate_key)?;

    let cloud_now = turso.database_unix_seconds().await?;
    let exp = cloud_now + i64::from(durasi_menit) * 60;
    let pin = pairing::generate_pairing_pin();
    let kode_terenkripsi = pairing::encrypt_pairing_package(&config, exp, &pin)?;
    storage::audit(&state.data_dir, Some(actor.id), "device-pairing-generated", None);
    Ok(pairing::GeneratedPairing {
        kode_terenkripsi,
        pin: pin.to_string(),
        berlaku_sampai_epoch: exp,
        berlaku_sampai_wib: pairing::format_wib_timestamp(exp),
        durasi_menit,
    })
}

async fn redeem_kosp2_credentials(
    state: &DesktopState,
    creds: pairing::AppServerPairingCredentials,
) -> Result<(turso::TursoConfig, String, String, String, Option<String>), CommandError> {
    let base_url =
        turso::normalize_database_url(&creds.server_url, turso::DatabaseProvider::AppServer, false)?;
    let http = if base_url.scheme() == "https" {
        super::tls_pinning::build_pinned_http_client(&creds.tls_mode, &creds.tls_pins, 30)?
    } else {
        state.http.clone()
    };
    let kode_perangkat = license::current_device_code(state)?;
    let nama_perangkat = license::device_name().unwrap_or_default();
    let redeemed = super::sync_client::SyncServerClient::pair_redeem(
        &base_url,
        &http,
        &creds.enrollment_token,
        &kode_perangkat,
        &nama_perangkat,
        std::env::consts::OS,
    )
    .await?;
    let app_cfg = turso::TursoConfig::app_server(
        base_url.to_string().trim_end_matches('/').to_owned(),
        redeemed.device_secret,
        creds.tls_mode,
        creds.tls_pins,
        base_url.scheme() == "http",
    );
    Ok((
        app_cfg,
        redeemed.status,
        kode_perangkat,
        nama_perangkat,
        redeemed.nama_sekolah,
    ))
}

/// Hubungkan perangkat baru menggunakan paket kode koneksi terenkripsi (`KOSP2` atau `KOSP1` dev).
#[tauri::command]
pub async fn desktop_pair_device(
    state: State<'_, DesktopState>,
    kode_terenkripsi: String,
    pin: String,
) -> Result<Value, CommandError> {
    akses_publik("pairing perangkat baru memakai kode koneksi terenkripsi");
    ensure_bootstrap_window_open(&state)?;
    ensure_prelogin_pair_allowed(&state)?;
    let decoded = pairing::decrypt_any_pairing_package(&kode_terenkripsi, &pin)?;
    if let pairing::DecodedPairing::AppServer(creds) = decoded {
        let (app_cfg, status, kode_perangkat, nama_perangkat, nama_sekolah) =
            redeem_kosp2_credentials(&state, creds).await?;
        state.set_database_config(&app_cfg)?;
        if status == "disetujui" {
            perangkat::tandai_menunggu_persetujuan(&state, false)?;
            let _ = license::resolve(&state).await;
        } else {
            perangkat::tandai_menunggu_persetujuan(&state, true)?;
        }
        storage::audit(&state.data_dir, None, "device-paired-kosp2", Some(&status));
        return Ok(json!({
            "status": status,
            "kodePerangkat": kode_perangkat,
            "namaPerangkat": nama_perangkat,
            "namaSekolah": nama_sekolah,
        }));
    }
    if !turso::legacy_direct_db_allowed() {
        return Err(CommandError::new(
            "LEGACY_PAIRING_DISABLED",
            "Kode koneksi lama (KOSP1) sudah dipensiunkan pada rilis produksi. Minta kode KOSP2 baru kepada Superadmin.",
        ));
    }
    let pairing::DecodedPairing::LegacyDirect(payload) = decoded else {
        unreachable!();
    };
    let config = turso::TursoConfig::new(
        payload.database_url,
        payload.auth_token.to_string(),
        payload.provider,
        payload.allow_insecure_transport,
    );
    let client = turso::TursoClient::from_config(&config, state.http.clone())?;
    let check = client.inspect_database().await.map_err(|_| {
        CommandError::new(
            "PAIRING_SERVER_UNREACHABLE",
            "Tidak dapat terhubung ke server sekolah. Periksa koneksi internet perangkat Anda.",
        )
    })?;
    if !check.superadmin_exists {
        return Err(CommandError::new(
            "TURSO_SUPERADMIN_MISSING",
            "Database sekolah belum memiliki Superadmin aktif.",
        ));
    }
    let cloud_now = client.database_unix_seconds().await.map_err(|_| {
        CommandError::new(
            "PAIRING_SERVER_UNREACHABLE",
            "Tidak dapat memeriksa masa berlaku kode ke server sekolah.",
        )
    })?;
    if cloud_now > payload.expires_at_epoch {
        return Err(CommandError::new(
            "PAIRING_EXPIRED",
            "Kode koneksi sudah kedaluwarsa. Minta kode baru kepada Superadmin.",
        ));
    }
    client.ensure_schema_current().await?;

    let (status, kode_perangkat, nama_perangkat) =
        perangkat::ajukan_perangkat(&state, &client).await?;
    state.set_database_config(&config)?;
    if status == "menunggu" {
        perangkat::tandai_menunggu_persetujuan(&state, true)?;
    } else {
        perangkat::tandai_menunggu_persetujuan(&state, false)?;
        let _ = sync::pull_snapshot(&state).await;
        let _ = license::resolve(&state).await;
    }
    storage::audit(&state.data_dir, None, "device-paired", Some(&status));
    Ok(json!({
        "status": status,
        "kodePerangkat": kode_perangkat,
        "namaPerangkat": nama_perangkat,
        "namaSekolah": check.company_name,
    }))
}

/// Pasangkan atau pindahkan perangkat ke Server Aplikasi 3-Tier (`KOSP2`)
/// langsung dari Pengaturan Superadmin (mendukung migrasi dari 2-tier lama,
/// pindah dari Mode Lokal, maupun pindah dari Server 3-Tier lama ke server baru).
#[tauri::command]
pub async fn desktop_migrate_to_app_server(
    state: State<'_, DesktopState>,
    kode_terenkripsi: String,
    pin: String,
    flush_outbox_dulu: Option<bool>,
    abaikan_outbox: Option<bool>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "settings.manage")?;
    tolak_bukan_superadmin(&operator)?;
    enforce_outbox_before_switch(
        &state,
        flush_outbox_dulu.unwrap_or(true),
        abaikan_outbox.unwrap_or(false),
    )
    .await?;
    // Verifikasi dan tukar kode `KOSP2` baru SEBELUM melepas server/hub lama,
    // sehingga PIN salah atau server tujuan belum siap tidak merusak koneksi aktif.
    let creds = pairing::decrypt_kosp2_package(&kode_terenkripsi, &pin)?;
    let (app_cfg, status, kode_perangkat, nama_perangkat, nama_sekolah) =
        redeem_kosp2_credentials(&state, creds).await?;
    let was_local = state
        .turso_config()
        .is_some_and(|cfg| cfg.provider.is_local_file());
    best_effort_logout_app_server(&state).await;
    let archived_hub = if was_local {
        state.archive_local_hub_if_present()
    } else {
        None
    };
    state.set_database_config(&app_cfg)?;
    perangkat::tandai_menunggu_persetujuan(&state, status != "disetujui")?;
    scanner::reset_jam_acuan();
    if let Ok(mut guard) = state.session.lock() {
        *guard = None;
    }
    storage::audit(
        &state.data_dir,
        Some(operator.id),
        "migrate-legacy-to-app-server",
        Some(&status),
    );
    Ok(json!({
        "status": status,
        "kodePerangkat": kode_perangkat,
        "namaPerangkat": nama_perangkat,
        "namaSekolah": nama_sekolah,
        "tokenLamaDihapus": true,
        "archivedHub": archived_hub,
    }))
}

async fn verify_superadmin_for_emergency_reset(
    state: &DesktopState,
    identifier: &str,
    password: &str,
) -> Result<i64, CommandError> {
    match secrets::verify_superadmin_offline_emergency(state, identifier, password) {
        Ok(op) => Ok(op.id),
        Err(err)
            if err.code == "OFFLINE_NOT_PROVISIONED"
                && state
                    .turso_config()
                    .is_some_and(|cfg| cfg.provider.is_local_file()) =>
        {
            let client = state.get_turso_client()?;
            let id_norm = storage::normalize_identifier(identifier);
            let row = client
                .query_one(
                    r#"SELECT m.id, m.password_hash, r.is_superadmin
                       FROM master_operator m
                       JOIN app_role r ON r.id = m.role_id
                       WHERE m.status = 'Aktif'
                         AND (LOWER(TRIM(m.username)) = ? OR LOWER(TRIM(m.kode_operator)) = ?)
                       LIMIT 1;"#,
                    vec![json!(id_norm), json!(id_norm)],
                )
                .await?
                .to_objects()
                .into_iter()
                .next();
            let Some(row) = row else {
                return Err(CommandError::new(
                    "OFFLINE_CREDENTIAL_INVALID",
                    "Username/kode operator atau password Superadmin tidak sesuai.",
                ));
            };
            let hash = row
                .get("password_hash")
                .and_then(Value::as_str)
                .unwrap_or_default();
            if hash.is_empty() || !turso::verify_password(password, hash) {
                return Err(CommandError::new(
                    "OFFLINE_CREDENTIAL_INVALID",
                    "Username/kode operator atau password Superadmin tidak sesuai.",
                ));
            }
            let is_super = row
                .get("is_superadmin")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
                })
                .unwrap_or(0)
                == 1;
            if !is_super {
                return Err(CommandError::new(
                    "DESKTOP_ACCESS_DENIED",
                    "Reset koneksi darurat hanya dapat dilakukan dengan akun Superadmin.",
                ));
            }
            Ok(row.get("id").and_then(Value::as_i64).unwrap_or(0))
        }
        Err(err) => Err(err),
    }
}

/// Reset koneksi darurat dari layar pra-login ketika server lama tidak dapat
/// dihubungi secara permanen. Memverifikasi password Superadmin lokal (termasuk
/// jika masa login offline sudah kedaluwarsa), menjaga rate limit, memeriksa
/// antrean outbox, lalu membersihkan seluruh vault & cache agar bisa pairing ulang.
#[tauri::command]
pub async fn desktop_emergency_reset_database(
    state: State<'_, DesktopState>,
    identifier: String,
    password: String,
    abaikan_outbox: Option<bool>,
) -> Result<Value, CommandError> {
    akses_publik("reset koneksi darurat pra-login dengan verifikasi password Superadmin lokal");
    ensure_bootstrap_window_open(&state)?;
    if state.turso_config().is_none() {
        return Err(CommandError::new(
            "TURSO_NOT_CONFIGURED",
            "Perangkat belum terhubung ke database mana pun.",
        ));
    }
    let id_clean = identifier.trim().to_owned();
    let password = Zeroizing::new(password);
    if id_clean.is_empty() || password.is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Username/kode operator dan password Superadmin wajib diisi.",
        ));
    }
    let rate_key = format!("emergency-reset:{}", storage::normalize_identifier(&id_clean));
    ensure_login_not_locked(&state, &rate_key)?;
    let superadmin_id = match verify_superadmin_for_emergency_reset(&state, &id_clean, &password).await
    {
        Ok(id) => {
            storage::clear_login_failures(&state.data_dir, &rate_key)?;
            id
        }
        Err(err) => {
            if matches!(
                err.code,
                "OFFLINE_CREDENTIAL_INVALID" | "DESKTOP_ACCESS_DENIED"
            ) {
                let _ = reject_login(&state, &rate_key);
            }
            return Err(err);
        }
    };
    enforce_outbox_before_switch(&state, false, abaikan_outbox.unwrap_or(false)).await?;
    let archived_hub = if state
        .turso_config()
        .is_some_and(|cfg| cfg.provider.is_local_file())
    {
        state.archive_local_hub_if_present()
    } else {
        None
    };
    perangkat::lupakan_database(&state)?;
    storage::reset_cloud_linked_data(&state.data_dir, sync::DEVICE_LOCAL_SETTING_KEYS)?;
    if let Ok(mut guard) = state.session.lock() {
        *guard = None;
    }
    turso::lupakan_skema_terverifikasi();
    perangkat::reset_jeda();
    scanner::reset_jam_acuan();
    storage::audit(
        &state.data_dir,
        Some(superadmin_id),
        "emergency-database-reset",
        None,
    );
    Ok(json!({
        "sukses": true,
        "archivedHub": archived_hub,
    }))
}

/// Periksa status persetujuan perangkat saat layar pra-login menunggu Superadmin.
#[tauri::command]
pub async fn desktop_get_device_approval_status(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    akses_publik("memeriksa status persetujuan perangkat sebelum login");
    perangkat::cek_status_persetujuan(&state).await
}

/// Batalkan pengajuan pairing yang masih menunggu persetujuan dan hapus vault lokal.
#[tauri::command]
pub async fn desktop_cancel_device_pairing(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    akses_publik("membatalkan pengajuan perangkat yang menunggu persetujuan");
    ensure_bootstrap_window_open(&state)?;
    if !perangkat::sedang_menunggu_persetujuan(&state) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Tidak ada pengajuan perangkat yang sedang menunggu persetujuan.",
        ));
    }
    perangkat::lupakan_database(&state)?;
    let _ = storage::reset_cloud_linked_data(&state.data_dir, sync::DEVICE_LOCAL_SETTING_KEYS);
    turso::lupakan_skema_terverifikasi();
    perangkat::reset_jeda();
    Ok(json!({ "sukses": true }))
}

fn clear_stale_credentials_dir(data_dir: &std::path::Path) {
    let creds = data_dir.join("credentials");
    if let Ok(entries) = std::fs::read_dir(&creds) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with("turso_config.")
                || name.ends_with(".stronghold")
                || name.ends_with(".vault")
                || name.ends_with(".salt")
            {
                super::db_key::zero_and_remove_file(&path);
            }
        }
    }
}

fn remove_locked_device_db(data_dir: &std::path::Path) {
    let db_path = data_dir.join(storage::DATABASE_FILE_NAME);
    let _ = std::fs::remove_file(&db_path);
    for suffix in ["-wal", "-shm", "-journal"] {
        let mut os = db_path.as_os_str().to_os_string();
        os.push(suffix);
        let _ = std::fs::remove_file(std::path::PathBuf::from(os));
    }
    super::db_key::invalidate_verified_path(&db_path);
}

/// Reset database lokal yang terkunci akibat kunci OS Keychain/Keystore hilang,
/// lalu buat kunci baru agar perangkat dapat melakukan pairing ulang (`KOSP2`).
#[tauri::command]
pub fn desktop_recover_reset_for_repairing(
    state: State<'_, DesktopState>,
    konfirmasi: bool,
) -> Result<Value, CommandError> {
    akses_publik("pemulihan kunci database lokal hilang untuk pairing ulang KOSP2");
    if !state.is_db_recovery_required() {
        return Err(CommandError::new(
            "RECOVERY_NOT_REQUIRED",
            "Database lokal tidak sedang dalam status terkunci.",
        ));
    }
    if !konfirmasi {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Konfirmasi penghapusan database lokal terkunci wajib dicentang.",
        ));
    }
    remove_locked_device_db(&state.data_dir);
    clear_stale_credentials_dir(&state.data_dir);
    super::db_key::reset_key(&state.data_dir).map_err(super::db_key::DbOpenError::into_command_error)?;
    storage::initialize(&state.data_dir).map_err(|msg| CommandError::new("LOCAL_DB_UNAVAILABLE", msg))?;
    if let Ok(mut cfg) = state.turso_config.write() {
        *cfg = None;
    }
    if let Ok(mut session) = state.session.lock() {
        *session = None;
    }
    super::db_key::set_recovery_state(&state.data_dir, None);
    turso::lupakan_skema_terverifikasi();
    perangkat::reset_jeda();
    Ok(json!({ "ok": true }))
}

/// Pulihkan perangkat mode `local_file` dari cadangan `.sppgbak` terenkripsi
/// ketika kunci OS Keychain/Keystore hilang atau berubah.
#[tauri::command]
pub fn desktop_recover_restore_local_backup(
    state: State<'_, DesktopState>,
    file_name: String,
    base64_data: String,
    passphrase: String,
) -> Result<portability::ImportReport, CommandError> {
    akses_publik("pemulihan mode local_file dari cadangan .sppgbak saat kunci OS hilang");
    if !state.is_db_recovery_required() {
        return Err(CommandError::new(
            "RECOVERY_NOT_REQUIRED",
            "Database lokal tidak sedang dalam status terkunci.",
        ));
    }
    let payload = BASE64_STANDARD.decode(base64_data.trim()).map_err(|_| {
        CommandError::new("BACKUP_CORRUPT", "Isi berkas cadangan tidak dapat dibaca.")
    })?;
    // Validasi cadangan `.sppgbak` SEBELUM menyentuh berkas terkunci maupun kunci OS.
    let (candidate, schema_version, table_count) =
        portability::validate_encrypted_backup_for_recovery(&state.data_dir, &payload, &passphrase)?;

    let hub_dest = state.local_hub_path();
    let previous_backup = if hub_dest.is_file() {
        let stamp = storage::now_epoch_seconds();
        let kept = hub_dest.with_extension(format!("locked-{stamp}.db"));
        std::fs::rename(&hub_dest, &kept)
            .ok()
            .map(|_| kept.to_string_lossy().into_owned())
    } else {
        None
    };
    for suffix in ["-wal", "-shm", "-journal"] {
        let mut os = hub_dest.as_os_str().to_os_string();
        os.push(suffix);
        let _ = std::fs::remove_file(std::path::PathBuf::from(os));
    }
    super::db_key::invalidate_verified_path(&hub_dest);

    remove_locked_device_db(&state.data_dir);
    clear_stale_credentials_dir(&state.data_dir);
    if let Err(err) = super::db_key::reset_key(&state.data_dir) {
        super::db_key::zero_and_remove_file(&candidate);
        return Err(err.into_command_error());
    }
    let enc_res = super::db_key::encrypt_plain_file_into(&candidate, &hub_dest, &state.data_dir);
    super::db_key::zero_and_remove_file(&candidate);
    enc_res?;

    storage::initialize(&state.data_dir).map_err(|msg| CommandError::new("LOCAL_DB_UNAVAILABLE", msg))?;
    let local_cfg = turso::TursoConfig::new(
        hub_dest.to_string_lossy().into_owned(),
        String::new(),
        turso::DatabaseProvider::LocalFile,
        false,
    );
    state.set_database_config(&local_cfg)?;
    super::db_key::set_recovery_state(&state.data_dir, None);
    turso::lupakan_skema_terverifikasi();

    Ok(portability::ImportReport {
        schema_version,
        table_count,
        restored_from: file_name.trim().to_owned(),
        previous_backup,
    })
}

/// T-55: pemulihan menimpa seluruh hub, termasuk operator dan role-nya.
/// Diperiksa di command juga karena role lama bisa masih memegang
/// `database_backup.restore` dari sebelum izin itu khusus Superadmin.
fn tolak_pemulihan_bukan_superadmin(operator: &OperatorUser) -> Result<(), CommandError> {
    if operator.is_superadmin {
        return Ok(());
    }
    Err(CommandError::new(
        "DESKTOP_ACCESS_DENIED",
        "Pemulihan database dari cadangan hanya dapat dilakukan Superadmin.",
    ))
}

#[cfg(test)]
mod pemulihan_superadmin_tests {
    #[test]
    fn kedua_command_pemulihan_menolak_bukan_superadmin() {
        let sumber = include_str!("commands.rs");
        for nama in ["desktop_import_database(", "desktop_import_database_bytes("] {
            let mulai = sumber.find(&format!("pub fn {nama}")).expect("command ada");
            let badan = sumber[mulai..].split("\n}\n").next().expect("badan");
            assert!(
                badan.contains("tolak_pemulihan_bukan_superadmin(&operator)?;"),
                "{nama} wajib menolak non-Superadmin"
            );
        }
        assert!(super::super::turso::SUPERADMIN_ONLY_PERMISSIONS.contains(&"database_backup.restore"));
    }

    #[test]
    fn guard_klaster_0_mail_roles_turso_dan_pra_sesi() {
        let sumber = include_str!("commands.rs");
        let badan_fn = |awal: &str| -> &str {
            let mulai = sumber.find(awal).unwrap_or_else(|| panic!("{awal} ada"));
            sumber[mulai..].split("\n}\n").next().expect("badan fungsi")
        };

        // A2-01: konfigurasi email sistem wajib lewat `require_mail_admin` (Superadmin).
        for nama in [
            "pub async fn desktop_send_test_mail(",
            "pub async fn desktop_get_mail_config(",
            "pub async fn desktop_save_mail_config(",
        ] {
            assert!(
                badan_fn(nama).contains("require_mail_admin(&state)?;"),
                "{nama} wajib menuntut Superadmin via require_mail_admin"
            );
        }

        // A2-03 & A2-43 (keputusan E2): `desktop_get_roles` memakai
        // `require_superadmin_read_only_allowed` (memanggil `wajib_superadmin`),
        // dan tidak ada izin hantu `roles.view` / `settings.view`.
        let badan_roles = badan_fn("pub async fn desktop_get_roles(");
        assert!(badan_roles.contains("require_superadmin_read_only_allowed(&state)?;"));
        assert!(badan_fn("fn require_superadmin_read_only_allowed(").contains("wajib_superadmin("));
        assert!(!sumber.contains("\"roles.view\""));
        assert!(!sumber.contains("\"settings.view\""));

        // A2-06 / T-10: alfa settings dan template ID card memakai izin eksplisit, bukan `require_session`.
        let badan_alfa = badan_fn("pub fn desktop_get_alfa_settings(");
        assert!(badan_alfa.contains("require_any_permission"));
        assert!(badan_alfa.contains("\"home.view\""));
        assert!(badan_alfa.contains("\"settings.manage\""));
        assert!(badan_alfa.contains("\"alfa.trigger\""));

        let badan_tpl = badan_fn("pub fn desktop_get_id_card_template(");
        assert!(badan_tpl.contains("require_any_permission"));
        assert!(badan_tpl.contains("\"employees.view\""));
        assert!(badan_tpl.contains("\"employees.manage\""));
    }

    #[test]
    fn guard_ganti_database_dan_reset_darurat() {
        use std::sync::{Mutex, RwLock};
        use tempfile::TempDir;

        let dir = TempDir::new().expect("temp dir");
        super::storage::initialize(dir.path()).expect("init storage");
        let state = super::DesktopState {
            server_origin: RwLock::new("https://sekolah.example".into()),
            offline_max_age_hours: 24,
            data_dir: dir.path().to_owned(),
            http: reqwest::Client::new(),
            turso_config: RwLock::new(Some(super::turso::TursoConfig::app_server(
                "https://sekolah.example".into(),
                "dev-secret".into(),
                "internal_ca".into(),
                vec![format!("spki:{}", "a".repeat(64))],
                false,
            ))),
            session: Mutex::new(None),
            vault_lock: Mutex::new(()),
        };

        // Perangkat 3-tier aktif menolak pairing ulang dan ganti target bootstrap pra-login
        assert_eq!(
            super::ensure_prelogin_pair_allowed(&state)
                .expect_err("reject configured pair")
                .code,
            "DEVICE_ALREADY_CONFIGURED"
        );
        assert_eq!(
            super::ensure_prelogin_bootstrap_target_allowed(
                &state,
                Some(super::turso::DatabaseProvider::LocalFile),
                None,
            )
            .expect_err("reject app_server bootstrap")
            .code,
            "DEVICE_ALREADY_CONFIGURED"
        );

        // Perangkat local_file kosong masih boleh cek/bootstrap dirinya sendiri,
        // tetapi menolak diganti ke provider/URL lain dari pra-login
        let hub_path = state.local_hub_path();
        std::fs::write(&hub_path, b"dummy").expect("write dummy hub");
        *state.turso_config.write().expect("lock") = Some(super::turso::TursoConfig::new(
            hub_path.to_string_lossy().into_owned(),
            String::new(),
            super::turso::DatabaseProvider::LocalFile,
            false,
        ));
        assert!(super::ensure_prelogin_bootstrap_target_allowed(
            &state,
            Some(super::turso::DatabaseProvider::LocalFile),
            None,
        )
        .is_ok());
        assert_eq!(
            super::ensure_prelogin_bootstrap_target_allowed(
                &state,
                Some(super::turso::DatabaseProvider::Turso),
                Some("libsql://evil.turso.io"),
            )
            .expect_err("reject cross-provider")
            .code,
            "DEVICE_ALREADY_CONFIGURED"
        );

        // Arsipkan sppg-hub.db memindahkan berkas ke sppg-hub.reset-*.db
        let archived = state
            .archive_local_hub_if_present()
            .expect("archived path");
        assert!(!hub_path.exists());
        assert!(std::path::Path::new(&archived).is_file());
        assert!(archived.contains("reset-"));

        // lupakan_database mengosongkan config & mereset server_origin ke UNCONFIGURED_ORIGIN
        super::perangkat::lupakan_database(&state).expect("lupakan");
        assert!(state.turso_config().is_none());
        assert_eq!(state.server_origin(), super::super::config::UNCONFIGURED_ORIGIN);
    }
}

/// Kelola operator dan role hanya untuk Superadmin, sama dengan route Web
/// (`requireWebPermission(…, true)`). Izinnya sendiri juga khusus Superadmin
/// (`SUPERADMIN_ONLY_PERMISSIONS`), tetapi role lama bisa saja sudah memegangnya
/// lewat Desktop sebelum aturan itu dieja di Rust (temuan T-31).
pub(crate) fn wajib_superadmin(operator: &OperatorUser) -> Result<(), CommandError> {
    if operator.is_superadmin {
        return Ok(());
    }
    Err(CommandError::new(
        "DESKTOP_ACCESS_DENIED",
        "Hanya Superadmin yang dapat melakukan tindakan ini.",
    ))
}

fn tolak_bukan_superadmin(operator: &OperatorUser) -> Result<(), CommandError> {
    if operator.is_superadmin {
        return Ok(());
    }
    Err(CommandError::new(
        "DESKTOP_ACCESS_DENIED",
        "Daftar perangkat hanya dapat dikelola Superadmin.",
    ))
}

// ── Perintah Struktur Akademik & Master Data Sekolah (Fase 1) ──────────────

#[tauri::command]
pub fn desktop_get_academic_years(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "academic.view",
            "class_attendance.view",
            "teaching_journal.view",
            "grades.view",
        ],
    )?;
    academic::list_academic_years(&state)
}

#[tauri::command]
pub fn desktop_save_academic_year(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::save_academic_year(&state, &draft)
}

#[tauri::command]
pub fn desktop_delete_academic_year(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::delete_academic_year(&state, &id)
}

#[tauri::command]
pub fn desktop_set_active_academic_year(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::set_active_academic_year(&state, &id)
}

/// Daftar unit satuan pendidikan. Dibaca juga oleh formulir peserta didik,
/// guru/PTK, dan karyawan — bukan hanya halaman Akademik — sehingga izinnya
/// `academic.view`, yang sudah ikut paket bawaan Admin dan Operator.
#[tauri::command]
pub fn desktop_get_academic_units(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.view")?;
    academic::list_academic_units(&state)
}

#[tauri::command]
pub fn desktop_save_academic_unit(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::save_academic_unit(&state, &draft)
}

#[tauri::command]
pub fn desktop_delete_academic_unit(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::delete_academic_unit(&state, &id)
}

#[tauri::command]
pub fn desktop_get_academic_departments(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.view")?;
    academic::list_academic_departments(&state)
}

#[tauri::command]
pub fn desktop_save_academic_department(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::save_academic_department(&state, &draft)
}

#[tauri::command]
pub fn desktop_delete_academic_department(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::delete_academic_department(&state, &id)
}

#[tauri::command]
pub fn desktop_get_academic_classes(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: Option<String>,
) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "academic.view",
            "class_attendance.view",
            "teaching_journal.view",
            "grades.view",
        ],
    )?;
    academic::list_academic_classes(&state, id_tahun_ajaran.as_deref())
}

#[tauri::command]
pub fn desktop_save_academic_class(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::save_academic_class(&state, &draft)
}

/// Simpan banyak rombel sekaligus dalam satu transaksi lokal + outbox;
/// duplikat nama pada tahun ajaran yang sama dilewati otomatis.
#[tauri::command]
pub fn desktop_save_academic_classes_batch(
    state: State<'_, DesktopState>,
    drafts: Vec<Value>,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::save_academic_classes_batch(&state, &drafts)
}

#[tauri::command]
pub fn desktop_delete_academic_class(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::delete_academic_class(&state, &id)
}

#[tauri::command]
pub fn desktop_get_academic_subjects(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "academic.view",
            "class_attendance.view",
            "teaching_journal.view",
            "grades.view",
        ],
    )?;
    academic::list_academic_subjects(&state)
}

#[tauri::command]
pub fn desktop_save_academic_subject(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::save_academic_subject(&state, &draft)
}

#[tauri::command]
pub fn desktop_delete_academic_subject(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::delete_academic_subject(&state, &id)
}

/// Jadwal mengajar mingguan. Dibaca layar presensi untuk tombol isi-cepat,
/// jadi cukup `academic.view` — menyusunnya menuntut `academic.manage`.
#[tauri::command]
pub fn desktop_get_teaching_schedules(
    state: State<'_, DesktopState>,
    filter: Option<Value>,
) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "academic.view",
            "class_attendance.view",
            "teaching_journal.view",
        ],
    )?;
    academic::list_teaching_schedules(&state, &filter.unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn desktop_save_teaching_schedule(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    let hasil = academic::save_teaching_schedule(&state, &draft)?;
    let _ = sync::push_outbox(&state).await;
    Ok(hasil)
}

#[tauri::command]
pub async fn desktop_delete_teaching_schedule(
    state: State<'_, DesktopState>,
    id_jadwal: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    let hasil = academic::delete_teaching_schedule(&state, &id_jadwal)?;
    let _ = sync::push_outbox(&state).await;
    Ok(hasil)
}

#[tauri::command]
pub fn desktop_get_academic_assignments(
    state: State<'_, DesktopState>,
    id_rombel: Option<String>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["academic.view", "grades.view"])?;
    academic::list_academic_assignments(&state, id_rombel.as_deref())
}

#[tauri::command]
pub fn desktop_save_academic_assignment(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::save_academic_assignment(&state, &draft)
}

#[tauri::command]
pub fn desktop_delete_academic_assignment(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.manage")?;
    academic::delete_academic_assignment(&state, &id)
}

#[tauri::command]
pub fn desktop_get_teachers(
    state: State<'_, DesktopState>,
    ringkas: Option<bool>,
) -> Result<Value, CommandError> {
    if ringkas == Some(true) {
        require_any_permission(
            &state,
            &[
                "teachers.view",
                "class_attendance.view",
                "teaching_journal.view",
            ],
        )?;
        return academic::list_teacher_options(&state);
    }
    require_permission(&state, "teachers.view")?;
    academic::list_teachers(&state)
}

#[tauri::command]
pub fn desktop_save_teacher(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "teachers.manage")?;
    academic::save_teacher(&state, &draft)
}

#[tauri::command]
pub fn desktop_delete_teacher(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "teachers.manage")?;
    academic::delete_teacher(&state, &id)
}

#[tauri::command]
pub fn desktop_get_students(
    state: State<'_, DesktopState>,
    id_rombel: Option<String>,
    id_tahun_ajaran: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.view")?;
    academic::list_students(&state, id_rombel.as_deref(), id_tahun_ajaran.as_deref())
}

/// Pratinjau transisi tahun ajaran / kenaikan kelas (cloud-only).
#[tauri::command]
pub async fn desktop_preview_academic_transition(
    state: State<'_, DesktopState>,
    id_tahun_asal: String,
    id_tahun_tujuan: String,
    mode: Option<academic_transition::TransitionMode>,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.transition")?;
    academic_transition::preview_transition(
        &klien_cloud(&state)?,
        &id_tahun_asal,
        &id_tahun_tujuan,
        mode,
    )
    .await
}

/// Salin struktur rombel (dan opsional penugasan guru / jadwal) ke periode tujuan (cloud-only).
#[tauri::command]
pub async fn desktop_clone_academic_structure(
    state: State<'_, DesktopState>,
    input: academic_transition::CloneStructureInput,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.transition")?;
    let res = academic_transition::clone_structure(&klien_cloud(&state)?, &input).await?;
    let _ = desktop_sync_now(state).await;
    Ok(res)
}

/// Eksekusi transisi tahun ajaran / kenaikan kelas secara atomik (cloud-only + re-auth).
#[tauri::command]
pub async fn desktop_execute_academic_transition(
    state: State<'_, DesktopState>,
    input: academic_transition::ExecuteTransitionInput,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "academic.transition")?;
    let res =
        academic_transition::execute_transition(&klien_cloud(&state)?, &operator, &input).await?;
    let _ = desktop_sync_now(state).await;
    Ok(res)
}

/// Batalkan batch transisi tahun ajaran selama belum ada data baru di periode tujuan (cloud-only + re-auth).
#[tauri::command]
pub async fn desktop_rollback_academic_transition(
    state: State<'_, DesktopState>,
    input: academic_transition::RollbackTransitionInput,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "academic.transition")?;
    let res =
        academic_transition::rollback_transition(&klien_cloud(&state)?, &operator, &input).await?;
    let _ = desktop_sync_now(state).await;
    Ok(res)
}

/// Daftar riwayat batch transisi tahun ajaran dari SQLite lokal.
#[tauri::command]
pub fn desktop_get_academic_transition_batches(
    state: State<'_, DesktopState>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "academic.view")?;
    let conn = storage::database(&state.data_dir)?;
    academic_transition::get_transition_batches_local(&conn, limit.unwrap_or(50))
}

/// Riwayat penempatan rombel peserta didik lintas tahun ajaran dari SQLite lokal.
#[tauri::command]
pub fn desktop_get_student_class_history(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.view")?;
    let conn = storage::database(&state.data_dir)?;
    academic_transition::get_student_class_history_local(&conn, &id_siswa)
}

/// Ringkasan lonceng radar pengingat mendesak sesuai izin sesi aktif.
#[tauri::command]
pub async fn desktop_get_agenda_radar_summary(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "calendar.view")?;
    agenda_radar::query_kalender_lengkap(
        &state,
        "ringkas",
        None,
        None,
        None,
        &operator.permissions,
        operator.is_superadmin,
        operator.id_karyawan.as_deref(),
    )
    .await
}

/// Query kalender terpadu lintas modul dengan rentang maksimal 90 hari.
#[tauri::command]
pub async fn desktop_query_kalender_terpadu(
    state: State<'_, DesktopState>,
    tanggal_mulai: String,
    tanggal_selesai: String,
    kategori: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "calendar.view")?;
    agenda_radar::query_kalender_lengkap(
        &state,
        "kalender",
        Some(&tanggal_mulai),
        Some(&tanggal_selesai),
        kategori.as_deref(),
        &operator.permissions,
        operator.is_superadmin,
        operator.id_karyawan.as_deref(),
    )
    .await
}

/// Buat atau ubah agenda kegiatan sekolah (mendukung generator seri berulang).
#[tauri::command]
pub fn desktop_upsert_agenda_kegiatan(
    state: State<'_, DesktopState>,
    payload: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "calendar.manage")?;
    agenda_radar::upsert_agenda_kegiatan_lokal(&state, &payload, &operator.username)
}

/// Batalkan agenda kegiatan sekolah secara non-destruktif.
#[tauri::command]
pub fn desktop_cancel_agenda_kegiatan(
    state: State<'_, DesktopState>,
    id_agenda: String,
    alasan: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "calendar.manage")?;
    agenda_radar::cancel_agenda_kegiatan_lokal(&state, &id_agenda, alasan.as_deref(), &operator.username)
}

/// Buat atau ubah item checklist persiapan agenda.
#[tauri::command]
pub fn desktop_upsert_agenda_persiapan(
    state: State<'_, DesktopState>,
    payload: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "calendar.manage")?;
    agenda_radar::upsert_agenda_persiapan_lokal(&state, &payload, &operator.username)
}

/// Centang atau batalkan centang checklist persiapan (pengelola kalender atau PIC).
#[tauri::command]
pub fn desktop_toggle_agenda_persiapan(
    state: State<'_, DesktopState>,
    id_persiapan: String,
    selesai: bool,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "calendar.view")?;
    let can_manage = operator.is_superadmin
        || operator.permissions.iter().any(|p| p == "calendar.manage");
    agenda_radar::toggle_agenda_persiapan_lokal(
        &state,
        &id_persiapan,
        selesai,
        &operator.username,
        operator.id_karyawan.as_deref(),
        can_manage,
    )
}

/// Hapus item checklist persiapan agenda.
#[tauri::command]
pub fn desktop_delete_agenda_persiapan(
    state: State<'_, DesktopState>,
    id_persiapan: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "calendar.manage")?;
    agenda_radar::delete_agenda_persiapan_lokal(&state, &id_persiapan)
}

/// Buat atau ubah rencana belanja inventaris beserta baris barangnya.
#[tauri::command]
pub fn desktop_upsert_inventory_rencana_belanja(
    state: State<'_, DesktopState>,
    payload: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["inventory.manage", "inventory.record"])?;
    agenda_radar::upsert_inventory_rencana_lokal(&state, &payload, &operator.username)
}

/// Batalkan rencana belanja inventaris secara non-destruktif.
#[tauri::command]
pub fn desktop_cancel_inventory_rencana_belanja(
    state: State<'_, DesktopState>,
    id_rencana: String,
    alasan: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["inventory.manage", "inventory.record"])?;
    agenda_radar::cancel_inventory_rencana_lokal(&state, &id_rencana, alasan.as_deref(), &operator.username)
}

/// Ambil detail rencana belanja inventaris untuk pre-fill formulir pengajuan.
#[tauri::command]
pub fn desktop_get_inventory_rencana_detail(
    state: State<'_, DesktopState>,
    id_rencana: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    agenda_radar::get_inventory_rencana_detail_lokal(&state, &id_rencana)
}

/// Tautkan rencana belanja inventaris ke dokumen pengajuan pengadaan.
#[tauri::command]
pub fn desktop_link_inventory_rencana_pengajuan(
    state: State<'_, DesktopState>,
    id_rencana: String,
    id_pengajuan: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["inventory.manage", "inventory.record"])?;
    agenda_radar::link_inventory_rencana_lokal(&state, &id_rencana, &id_pengajuan, &operator.username)
}

/// Baca pengaturan SLA dan Morning Digest radar dari SQLite lokal.
#[tauri::command]
pub fn desktop_get_radar_settings(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "calendar.view")?;
    agenda_radar::get_radar_settings_lokal(&state)
}

/// Simpan pengaturan SLA dan Morning Digest radar secara lokal dan antrekan ke outbox.
#[tauri::command]
pub fn desktop_save_radar_settings(
    state: State<'_, DesktopState>,
    payload: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    agenda_radar::save_radar_settings_lokal(&state, &payload)
}

/// Jalankan pengiriman Morning Digest bebas PII ke kanal Telegram/WA (otomatis atau manual).
#[tauri::command]
pub async fn desktop_run_radar_morning_digest(
    state: State<'_, DesktopState>,
    paksa: Option<bool>,
) -> Result<Value, CommandError> {
    let paksa_flag = paksa.unwrap_or(false);
    if paksa_flag {
        require_permission(&state, "settings.manage")?;
    } else {
        require_permission(&state, "calendar.view")?;
    }
    agenda_radar::run_morning_digest_async(&state, paksa_flag).await
}

#[tauri::command]
pub fn desktop_save_student(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.manage")?;
    academic::save_student(&state, &draft)
}

#[tauri::command]
pub fn desktop_delete_student(
    state: State<'_, DesktopState>,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.manage")?;
    academic::delete_student(&state, &id)
}

/// Membaca status kredensial login wali murid.
///
/// Keempat perintah kredensial wali membaca dan menulis SQLite LOKAL, bukan
/// cloud. Versi pertamanya memanggil `get_turso_client()` langsung, sehingga
/// menerbitkan atau me-reset password wali mustahil dilakukan saat jaringan
/// mati pada pemasangan Turso maupun server sendiri — padahal justru itu
/// keadaan yang paling sering dialami operator sekolah. Perubahannya menyusul
/// lewat outbox seperti mutasi lain.
#[tauri::command]
pub fn desktop_get_wali_credential_status(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.view")?;
    academic::get_wali_credential_status(&state, &id_siswa)
}

/// Reset kata sandi wali murid ke bawaan. Sesi aktifnya dicabut oleh handler
/// `wali-credential/save` di sisi cloud begitu perubahannya sampai — sengaja,
/// karena `wali_session` cloud-only dan tidak ada di terminal yang offline.
#[tauri::command]
pub fn desktop_reset_wali_password(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.reset_wali_password")?;
    academic::reset_wali_password(&state, &id_siswa)
}

/// Penerbitan massal kredensial awal wali murid.
#[tauri::command]
pub fn desktop_bulk_issue_wali_passwords(
    state: State<'_, DesktopState>,
    id_siswa_list: Option<Vec<String>>,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.reset_wali_password")?;
    academic::bulk_issue_wali_passwords(&state, id_siswa_list)
}

/// Membaca daftar kredensial wali murid untuk cetak slip akun.
#[tauri::command]
pub fn desktop_get_wali_credentials_for_printing(
    state: State<'_, DesktopState>,
    id_siswa_list: Option<Vec<String>>,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.view")?;
    academic::get_wali_credentials_for_printing(&state, id_siswa_list)
}

/// Membaca status kredensial ujian siswa (cloud-only).
#[tauri::command]
pub async fn desktop_get_siswa_credential_status(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.view")?;
    siswa_kredensial::get_status(&klien_cloud(&state)?, &id_siswa)
        .await
        .map_err(hris_cloud::luring)
}

/// Reset kata sandi ujian satu siswa dan cabut sesi ujian aktifnya (cloud-only).
#[tauri::command]
pub async fn desktop_reset_siswa_password(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.reset_wali_password")?;
    siswa_kredensial::reset_password(&klien_cloud(&state)?, &id_siswa)
        .await
        .map_err(hris_cloud::luring)
}

/// Penerbitan massal kata sandi ujian siswa (cloud-only).
#[tauri::command]
pub async fn desktop_bulk_issue_siswa_passwords(
    state: State<'_, DesktopState>,
    id_siswa_list: Option<Vec<String>>,
    terbitkan_ulang: Option<bool>,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.reset_wali_password")?;
    siswa_kredensial::bulk_issue(
        &klien_cloud(&state)?,
        id_siswa_list,
        terbitkan_ulang.unwrap_or(false),
    )
    .await
    .map_err(hris_cloud::luring)
}

/// Membaca daftar kredensial ujian siswa untuk cetak kartu peserta ujian (cloud-only).
#[tauri::command]
pub async fn desktop_get_siswa_credentials_for_printing(
    state: State<'_, DesktopState>,
    id_siswa_list: Option<Vec<String>>,
) -> Result<Value, CommandError> {
    require_permission(&state, "students.view")?;
    siswa_kredensial::get_for_printing(&klien_cloud(&state)?, id_siswa_list)
        .await
        .map_err(hris_cloud::luring)
}

// ── Perintah Presensi Mapel Kelas & Rekonsiliasi Deteksi Bolos (Fase 2) ─────

#[tauri::command]
pub fn desktop_get_class_attendance_sessions(
    state: State<'_, DesktopState>,
    params: Option<Value>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["class_attendance.view", "teaching_journal.view"])?;
    class_attendance::list_class_attendance_sessions(&state, &params.unwrap_or(Value::Null))
}

#[tauri::command]
pub fn desktop_get_class_attendance_detail(
    state: State<'_, DesktopState>,
    id_presensi_mapel: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "class_attendance.view")?;
    class_attendance::get_class_attendance_detail(&state, &id_presensi_mapel)
}

#[tauri::command]
pub fn desktop_get_roster_for_attendance(
    state: State<'_, DesktopState>,
    id_rombel: String,
    tanggal: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "class_attendance.view")?;
    class_attendance::get_roster_for_attendance(&state, &id_rombel, &tanggal)
}

#[tauri::command]
pub fn desktop_save_class_attendance(
    state: State<'_, DesktopState>,
    mut draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "class_attendance.manage")?;
    class_attendance::cakupkan_draft(
        &mut draft,
        &operator,
        class_attendance::IZIN_PRESENSI_SEMUA_GURU,
    )?;
    class_attendance::periksa_sunting_presensi(&state, &draft, &operator)?;
    class_attendance::periksa_tanggal_presensi(&state, &draft, &operator)?;
    let semua_guru = operator.is_superadmin
        || operator
            .permissions
            .iter()
            .any(|p| p == class_attendance::IZIN_PRESENSI_SEMUA_GURU);
    class_attendance::save_class_attendance(&state, &draft, semua_guru)
}

/// Presensi kelas gabungan: satu sesi per rombel dalam satu transaksi.
#[tauri::command]
pub fn desktop_save_class_attendance_gabungan(
    state: State<'_, DesktopState>,
    mut drafts: Vec<Value>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "class_attendance.manage")?;
    for draft in &mut drafts {
        class_attendance::cakupkan_draft(
            draft,
            &operator,
            class_attendance::IZIN_PRESENSI_SEMUA_GURU,
        )?;
        class_attendance::periksa_tanggal_presensi(&state, draft, &operator)?;
    }
    let semua_guru = operator.is_superadmin
        || operator
            .permissions
            .iter()
            .any(|p| p == class_attendance::IZIN_PRESENSI_SEMUA_GURU);
    class_attendance::save_class_attendance_gabungan(&state, &drafts, semua_guru)
}

/// Daftar hari khusus (mode ujian & jam pulang cepat).
#[tauri::command]
pub fn desktop_get_special_days(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_session(&state)?;
    super::hari_khusus::get_special_days(&state)
}

/// Simpan daftar hari khusus (mode ujian & jam pulang cepat).
#[tauri::command]
pub fn desktop_save_special_days(
    state: State<'_, DesktopState>,
    items: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "holidays.manage")?;
    super::hari_khusus::save_special_days(&state, items)
}

/// Simpan sakelar kunci presensi KBM ke jadwal mengajar.
#[tauri::command]
pub fn desktop_save_kbm_schedule_lock(
    state: State<'_, DesktopState>,
    aktif: bool,
) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    super::hari_khusus::save_kbm_schedule_lock(&state, aktif)
}

/// Jadwal bel sekolah. Dibaca layar presensi dan jurnal, termasuk role kustom.
#[tauri::command]
pub fn desktop_get_lesson_periods(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "home.view",
            "class_attendance.view",
            "teaching_journal.view",
        ],
    )?;
    class_attendance::list_lesson_periods(&state)
}

#[tauri::command]
pub async fn desktop_save_lesson_period(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    let hasil = class_attendance::save_lesson_period(&state, &draft)?;
    let _ = sync::push_outbox(&state).await;
    Ok(hasil)
}

#[tauri::command]
pub async fn desktop_delete_lesson_period(
    state: State<'_, DesktopState>,
    id_jam_pelajaran: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    let hasil = class_attendance::delete_lesson_period(&state, &id_jam_pelajaran)?;
    let _ = sync::push_outbox(&state).await;
    Ok(hasil)
}

/// Pengaturan jam pelajaran. Dibaca layar presensi dan jurnal, termasuk role kustom.
#[tauri::command]
pub fn desktop_get_jp_settings(
    state: State<'_, DesktopState>,
    id_unit: Option<String>,
) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "home.view",
            "class_attendance.view",
            "teaching_journal.view",
        ],
    )?;
    class_attendance::get_jp_settings(&state, id_unit.as_deref())
}

#[tauri::command]
pub async fn desktop_save_jp_settings(
    state: State<'_, DesktopState>,
    max_per_hari: i64,
    durasi_menit: i64,
    id_unit: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "settings.manage")?;
    let hasil =
        class_attendance::save_jp_settings(&state, max_per_hari, durasi_menit, id_unit.as_deref())?;
    let _ = sync::push_outbox(&state).await;
    Ok(hasil)
}

#[tauri::command]
pub fn desktop_delete_class_attendance(
    state: State<'_, DesktopState>,
    id_presensi_mapel: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "class_attendance.delete")?;
    class_attendance::periksa_hapus_presensi(&state, &id_presensi_mapel, &operator)?;
    class_attendance::delete_class_attendance(&state, &id_presensi_mapel)
}

#[tauri::command]
pub fn desktop_get_attendance_reconciliation(
    state: State<'_, DesktopState>,
    params: Option<Value>,
) -> Result<Value, CommandError> {
    require_permission(&state, "class_attendance.view")?;
    class_attendance::get_attendance_reconciliation(&state, &params.unwrap_or(Value::Null))
}

// ── Perintah Jurnal Mengajar, Kartu Pelajar & Leger Kehadiran (Fase 3) ──────

#[tauri::command]
pub fn desktop_get_teaching_journal(
    state: State<'_, DesktopState>,
    id_presensi_mapel: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "teaching_journal.view")?;
    teaching_journal::get_teaching_journal(&state, &id_presensi_mapel)
}

#[tauri::command]
pub fn desktop_list_teaching_journals(
    state: State<'_, DesktopState>,
    id_rombel: Option<String>,
    id_mapel: Option<String>,
    id_guru: Option<String>,
    tanggal_mulai: Option<String>,
    tanggal_selesai: Option<String>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "teaching_journal.view")?;
    teaching_journal::list_teaching_journals(
        &state,
        id_rombel.as_deref(),
        id_mapel.as_deref(),
        id_guru.as_deref(),
        tanggal_mulai.as_deref(),
        tanggal_selesai.as_deref(),
        limit,
    )
}

#[tauri::command]
pub fn desktop_save_teaching_journal(
    state: State<'_, DesktopState>,
    mut draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "teaching_journal.manage")?;
    teaching_journal::periksa_simpan_jurnal(&state, &mut draft, &operator)?;
    teaching_journal::save_teaching_journal(&state, &operator.username, &draft)
}

#[tauri::command]
pub fn desktop_delete_teaching_journal(
    state: State<'_, DesktopState>,
    id_jurnal: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "teaching_journal.delete")?;
    teaching_journal::periksa_hapus_jurnal(&state, &id_jurnal, &operator)?;
    teaching_journal::delete_teaching_journal(&state, &id_jurnal)
}

/// Bagan akun beserta penanda akun sistem dan akun yang sudah dipakai jurnal.
#[tauri::command]
pub fn desktop_accounting_accounts(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::list_accounts(&state)
}

#[tauri::command]
pub fn desktop_accounting_save_account(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.manage")?;
    accounting::save_account(&state, draft)
}

/// Hapus permanen akun yang belum pernah dipakai jurnal atau transaksi.
#[tauri::command]
pub fn desktop_accounting_delete_account(
    state: State<'_, DesktopState>,
    id_akun: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.account.delete")?;
    accounting::delete_account(&state, &id_akun)
}

#[tauri::command]
pub fn desktop_accounting_journals(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
    sumber: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::list_journals(&state, &dari, &sampai, sumber.as_deref())
}

#[tauri::command]
pub fn desktop_accounting_journal(
    state: State<'_, DesktopState>,
    id_jurnal: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::get_journal(&state, &id_jurnal)
}

/// Jurnal umum manual. Header dan seluruh barisnya ditulis dalam satu
/// transaksi lokal dan satu event outbox.
#[tauri::command]
pub fn desktop_accounting_post_journal(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.manage")?;
    accounting::post_journal(&state, &operator.username, draft)
}

/// Batas tutup buku yang berlaku dan riwayatnya.
#[tauri::command]
pub fn desktop_accounting_close_status(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    tutup_buku::status(&state)
}

/// Tutup buku sampai satu tanggal: izin sensitif, karena setelahnya perangkat
/// ini menolak setiap pencatatan bertanggal di periode itu.
#[tauri::command]
pub fn desktop_accounting_close(
    state: State<'_, DesktopState>,
    sampai: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.close")?;
    tutup_buku::close(&state, &operator.username, &sampai)
}

/// Bahan tinjauan satu tutup buku (bentrokan atau saldo yang berubah).
#[tauri::command]
pub fn desktop_accounting_close_review(
    state: State<'_, DesktopState>,
    id_tutup: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    tutup_buku::review(&state, &id_tutup)
}

/// Putuskan tutup buku yang menunggu keputusan: dipakai atau ditolak.
#[tauri::command]
pub fn desktop_accounting_close_decide(
    state: State<'_, DesktopState>,
    id_tutup: String,
    keputusan: String,
    catatan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.close")?;
    tutup_buku::decide(
        &state,
        &operator.username,
        &id_tutup,
        &keputusan,
        &catatan,
        operator.is_superadmin,
    )
}

/// Pemberitahuan Telegram tutup buku ke pemegang izin Tutup Buku, dipanggil
/// komponen latar. Penerimanya dibaca dari cloud.
#[tauri::command]
pub async fn desktop_accounting_close_notify(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    enforce_session_license_write(&state, "accounting.close")?;
    tutup_buku::notify(&state).await
}

/// Tutup ulang tutup buku yang saldonya berubah sejak ditutup.
#[tauri::command]
pub fn desktop_accounting_close_revise(
    state: State<'_, DesktopState>,
    id_tutup: String,
    catatan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.close")?;
    tutup_buku::revise(&state, &operator.username, &id_tutup, &catatan)
}

/// Buka kembali periode yang terakhir ditutup, dengan alasan.
#[tauri::command]
pub fn desktop_accounting_reopen(
    state: State<'_, DesktopState>,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.close")?;
    tutup_buku::reopen(&state, &operator.username, &alasan)
}

/// Pembatalan menuntut izin sensitif tersendiri: jurnal pembalik mengubah
/// saldo setiap akun yang disentuh jurnal asalnya.
#[tauri::command]
pub fn desktop_accounting_reverse_journal(
    state: State<'_, DesktopState>,
    id_jurnal: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.reverse")?;
    billing::tolak_batal_sendiri(&state, &operator, billing::PENCATAT_JURNAL_SQL, &id_jurnal)?;
    accounting::reverse_journal(&state, &operator.username, &id_jurnal, &alasan)
}

#[tauri::command]
pub fn desktop_accounting_ledger(
    state: State<'_, DesktopState>,
    id_akun: String,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::ledger(&state, &id_akun, &dari, &sampai)
}

#[tauri::command]
pub fn desktop_accounting_trial_balance(
    state: State<'_, DesktopState>,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::trial_balance(&state, &sampai)
}

/// Laporan Posisi Keuangan per tanggal (ISAK 35).
#[tauri::command]
pub fn desktop_accounting_report_position(
    state: State<'_, DesktopState>,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::report_position(&state, &sampai)
}

/// Laporan Penghasilan Komprehensif untuk satu rentang (ISAK 35).
#[tauri::command]
pub fn desktop_accounting_report_activity(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::report_activity(&state, &dari, &sampai)
}

/// Laporan Arus Kas metode langsung untuk akun kas yang dipilih.
#[tauri::command]
pub fn desktop_accounting_report_cashflow(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
    akun_kas: Vec<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    accounting::report_cashflow(&state, &dari, &sampai, &akun_kas)
}

/// Daftar kasbon beserta sisa yang dihitung dari mutasinya.
#[tauri::command]
pub fn desktop_loan_list(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "loan.view")?;
    loan::list_loans(&state)
}

#[tauri::command]
pub fn desktop_loan_detail(
    state: State<'_, DesktopState>,
    id_pinjaman: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "loan.view")?;
    loan::loan_detail(&state, &id_pinjaman)
}

/// Personil aktif untuk dipilih sebagai peminjam, dengan izin kasbon (bukan
/// `employees.view`): bendahara tidak perlu melihat seluruh data kepegawaian.
#[tauri::command]
pub fn desktop_loan_people(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "loan.manage")?;
    loan::loan_people(&state)
}

#[tauri::command]
pub fn desktop_loan_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "loan.manage")?;
    loan::save_loan(&state, &operator.username, draft)
}

/// Menyetujui (sekaligus mencairkan), menolak, atau membatalkan kasbon. Izin
/// sensitif: uang sekolah berpindah atau piutangnya dihapus dari pembukuan.
#[tauri::command]
pub fn desktop_loan_decide(
    state: State<'_, DesktopState>,
    id_pinjaman: String,
    aksi: String,
    id_akun_kas: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "loan.approve")?;
    loan::decide_loan(
        &state,
        &operator.username,
        operator.id_karyawan.as_deref(),
        operator.is_superadmin,
        &id_pinjaman,
        &aksi,
        id_akun_kas.as_deref(),
    )
}

#[tauri::command]
pub fn desktop_loan_pay_off(
    state: State<'_, DesktopState>,
    id_pinjaman: String,
    jumlah: i64,
    id_akun_kas: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "loan.manage")?;
    loan::pay_off_loan(
        &state,
        &operator.username,
        operator.id_karyawan.as_deref(),
        operator.is_superadmin,
        &id_pinjaman,
        jumlah,
        id_akun_kas.as_deref(),
    )
}

#[tauri::command]
pub fn desktop_loan_defer(
    state: State<'_, DesktopState>,
    id_pinjaman: String,
    periode: String,
    alasan: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "loan.manage")?;
    loan::defer_loan(
        &state,
        &operator.username,
        operator.id_karyawan.as_deref(),
        operator.is_superadmin,
        &id_pinjaman,
        &periode,
        alasan.as_deref(),
    )
}

#[tauri::command]
pub fn desktop_loan_undefer(
    state: State<'_, DesktopState>,
    id_tunda: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "loan.manage")?;
    loan::undefer_loan(
        &state,
        operator.id_karyawan.as_deref(),
        operator.is_superadmin,
        &id_tunda,
    )
}

/// Rapel gaji yang sudah disetujui beserta statusnya (menunggu, diproses,
/// dibayar, dibatalkan).
#[tauri::command]
pub fn desktop_payroll_rapel_list(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "payroll.view")?;
    rapel::list(&state)
}

/// Slip PAID dalam rentang bulan yang tarifnya berbeda dengan tarif yang
/// sekarang berlaku untuk periodenya, beserta selisihnya.
#[tauri::command]
pub fn desktop_payroll_rapel_detect(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "payroll.rapel.manage")?;
    rapel::detect(&state, &dari, &sampai)
}

/// Menyetujui rapel yang dicentang. Izin sensitif: menyetujui rapel berarti
/// mengeluarkan uang sekolah di proses gaji berikutnya.
#[tauri::command]
pub fn desktop_payroll_rapel_save(
    state: State<'_, DesktopState>,
    items: Vec<rapel::PilihanRapel>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "payroll.rapel.manage")?;
    rapel::save(&state, &operator.username, items)
}

#[tauri::command]
pub fn desktop_payroll_rapel_cancel(
    state: State<'_, DesktopState>,
    id_rapel: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "payroll.rapel.manage")?;
    rapel::cancel(&state, &operator.username, &id_rapel, &alasan)
}

/// Pegawai, bagian, jabatan, dan turunannya untuk halaman Kepegawaian dan
/// pemilih organisasi di form Karyawan/Guru.
#[tauri::command]
pub fn desktop_hr_org(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &["employees.view", "teachers.view"])?;
    hris::org(&state)
}

/// Bagian baru atau ganti nama/aktif; ganti nama menulis ulang riwayat anggota.
#[tauri::command]
pub fn desktop_hr_section_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hris::simpan_bagian(&state, draft)
}

/// Gabungkan dua bagian (Q-38): anggota dan nama lama pindah ke tujuan.
#[tauri::command]
pub fn desktop_hr_section_merge(
    state: State<'_, DesktopState>,
    id_asal: String,
    id_tujuan: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hris::gabung_bagian(&state, &id_asal, &id_tujuan)
}

/// Jabatan baru atau ganti nama/aktif.
#[tauri::command]
pub fn desktop_hr_position_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hris::simpan_jabatan(&state, draft)
}

/// Hapus bagian, jabatan, jenis tugas, atau jenis pengajuan yang bukan bawaan
/// dan tidak pernah dipakai; selain itu ditolak dengan saran menonaktifkan.
#[tauri::command]
pub fn desktop_hr_master_delete(
    state: State<'_, DesktopState>,
    jenis: String,
    id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hris::hapus_master(&state, &jenis, &id)
}

/// Angka kontrak (masa percobaan, batas GTT/PTT berturut-turut); kosong = bawaan.
#[tauri::command]
pub fn desktop_hr_settings_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hris::simpan_pengaturan(&state, draft)
}

/// Jenis tugas tambahan baru atau ubah nama/ekuivalen JP/aktif.
#[tauri::command]
pub fn desktop_hr_duty_types_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hris::simpan_jenis_tugas(&state, draft)
}

/// Tugas tambahan, wali kelas dari rombel, dan rentang tahun ajaran.
#[tauri::command]
pub fn desktop_hr_duties(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &["employees.view", "teachers.view"])?;
    hris::duties(&state)
}

/// Tugas tambahan baru atau ubah; wali kelas wajib rombel yang walinya orang itu.
#[tauri::command]
pub fn desktop_hr_duty_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.duty.manage")?;
    hris::simpan_tugas(&state, &operator.username, draft)
}

/// Batalkan tugas tambahan yang salah input (wajib alasan).
#[tauri::command]
pub fn desktop_hr_duty_cancel(
    state: State<'_, DesktopState>,
    id_tugas: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.duty.manage")?;
    hris::batal_tugas(&state, &operator.username, &id_tugas, &alasan)
}

/// Semua kontrak, status kini, dan tanda per pegawai.
#[tauri::command]
pub fn desktop_hr_contracts(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &["employees.view", "teachers.view"])?;
    hris::contracts(&state)
}

/// Kontrak baru (append-only); status guru dicerminkan dari kontrak.
#[tauri::command]
pub fn desktop_hr_contract_create(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.contract.manage")?;
    hris::simpan_kontrak(&state, &operator.username, draft)
}

/// Batalkan kontrak dengan baris `Pembatalan` (wajib alasan).
#[tauri::command]
pub fn desktop_hr_contract_cancel(
    state: State<'_, DesktopState>,
    id_kontrak: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.contract.manage")?;
    hris::batal_kontrak(&state, &operator.username, &id_kontrak, &alasan)
}

fn klien_cloud(state: &DesktopState) -> Result<super::turso::TursoClient, CommandError> {
    state.get_turso_client().map_err(hris_cloud::luring)
}

/// Profil cloud-only seorang pegawai (HRIS 1c): hanya kelompok yang izinnya
/// dipegang sesi (pribadi, keuangan, pendidik).
#[tauri::command]
pub async fn desktop_hr_profile(
    state: State<'_, DesktopState>,
    id_karyawan: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["hr.personal.view", "hr.finance.view", "teachers.view"])?;
    let kelompok = hris_cloud::kelompok_profil(&operator);
    hris_cloud::profil(&klien_cloud(&state)?, &id_karyawan, kelompok).await.map_err(hris_cloud::luring)
}

/// Simpan data pribadi (NIK, KK, alamat, kontak darurat), cloud-only.
#[tauri::command]
pub async fn desktop_hr_profile_save_personal(
    state: State<'_, DesktopState>,
    id_karyawan: String,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.personal.manage")?;
    hris_cloud::simpan_pribadi(&klien_cloud(&state)?, &id_karyawan, draft, &operator.username)
        .await
        .map_err(hris_cloud::luring)
}

/// Simpan data keuangan (rekening, NPWP, BPJS), cloud-only, izin sensitif.
#[tauri::command]
pub async fn desktop_hr_profile_save_finance(
    state: State<'_, DesktopState>,
    id_karyawan: String,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.finance.manage")?;
    hris_cloud::simpan_keuangan(&klien_cloud(&state)?, &id_karyawan, draft, &operator.username)
        .await
        .map_err(hris_cloud::luring)
}

/// Riwayat pendidikan baru atau ubah, cloud-only.
#[tauri::command]
pub async fn desktop_hr_education_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "teachers.manage")?;
    hris_cloud::simpan_pendidikan(&klien_cloud(&state)?, draft, &operator.username)
        .await
        .map_err(hris_cloud::luring)
}

/// Hapus satu riwayat pendidikan, cloud-only.
#[tauri::command]
pub async fn desktop_hr_education_delete(
    state: State<'_, DesktopState>,
    id_pendidikan: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "teachers.manage")?;
    hris_cloud::hapus(&klien_cloud(&state)?, hris_cloud::HAPUS_PENDIDIKAN_SQL, &id_pendidikan)
        .await
        .map_err(hris_cloud::luring)
}

/// Sertifikat pendidik baru atau ubah, cloud-only.
#[tauri::command]
pub async fn desktop_hr_certification_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "teachers.manage")?;
    hris_cloud::simpan_sertifikasi(&klien_cloud(&state)?, draft, &operator.username)
        .await
        .map_err(hris_cloud::luring)
}

/// Hapus satu sertifikat pendidik, cloud-only.
#[tauri::command]
pub async fn desktop_hr_certification_delete(
    state: State<'_, DesktopState>,
    id_sertifikasi: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "teachers.manage")?;
    hris_cloud::hapus(&klien_cloud(&state)?, hris_cloud::HAPUS_SERTIFIKASI_SQL, &id_sertifikasi)
        .await
        .map_err(hris_cloud::luring)
}

/// Jenis dokumen; dengan `id_karyawan`, juga dokumen dan daftar berkasnya
/// tanpa isi. Jenis saja boleh dibaca pemegang `hr.org.manage`.
#[tauri::command]
pub async fn desktop_hr_documents(
    state: State<'_, DesktopState>,
    id_karyawan: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["hr.document.view", "hr.org.manage"])?;
    let id = id_karyawan.unwrap_or_default();
    if !hris_cloud::boleh_baca_dokumen(&operator, &id) {
        return Err(CommandError::new("DESKTOP_ACCESS_DENIED", "Akses ditolak untuk tindakan ini."));
    }
    hris_cloud::dokumen(&klien_cloud(&state)?, &id).await.map_err(hris_cloud::luring)
}

/// Satu berkas dokumen beserta isinya, diambil saat dibuka.
#[tauri::command]
pub async fn desktop_hr_document_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.document.view")?;
    hris_cloud::ambil_berkas(&klien_cloud(&state)?, &id_berkas).await.map_err(hris_cloud::luring)
}

/// Dokumen pegawai baru atau ubah (data tanpa berkas), cloud-only.
#[tauri::command]
pub async fn desktop_hr_document_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.document.manage")?;
    hris_cloud::simpan_dokumen(&klien_cloud(&state)?, draft, &operator.username)
        .await
        .map_err(hris_cloud::luring)
}

/// Hapus dokumen bersama semua berkasnya dalam satu transaksi.
#[tauri::command]
pub async fn desktop_hr_document_delete(
    state: State<'_, DesktopState>,
    id_dokumen: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.document.manage")?;
    hris_cloud::hapus_dokumen(&klien_cloud(&state)?, &id_dokumen).await.map_err(hris_cloud::luring)
}

/// Tambah satu berkas (maks 1 MB, 5 per dokumen) ke dokumen yang ada.
#[tauri::command]
pub async fn desktop_hr_document_file_add(
    state: State<'_, DesktopState>,
    id_dokumen: String,
    nama_berkas: String,
    mime_type: String,
    data_base64: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.document.manage")?;
    hris_cloud::tambah_berkas(&klien_cloud(&state)?, &id_dokumen, &nama_berkas, &mime_type, &data_base64)
        .await
        .map_err(hris_cloud::luring)
}

/// Hapus satu berkas dokumen.
#[tauri::command]
pub async fn desktop_hr_document_file_delete(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.document.manage")?;
    hris_cloud::hapus(&klien_cloud(&state)?, hris_cloud::HAPUS_BERKAS_SQL, &id_berkas)
        .await
        .map_err(hris_cloud::luring)
}

/// Jenis dokumen baru atau ubah nama/aktif (cloud-only, tab Organisasi).
#[tauri::command]
pub async fn desktop_hr_document_types_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hris_cloud::simpan_jenis_dokumen(&klien_cloud(&state)?, draft).await.map_err(hris_cloud::luring)
}

/// Baris Laporan PTK (pegawai aktif, pendidikan, sertifikat, mapel), cloud-only.
#[tauri::command]
pub async fn desktop_hr_ptk_report(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "teachers.view")?;
    hris_cloud::laporan_ptk(&klien_cloud(&state)?).await.map_err(hris_cloud::luring)
}

/// Data mentah rekap beban mengajar satu semester (kosong = semester aktif),
/// dari SQLite lokal; disusun di layar (`susunBebanMengajar`).
#[tauri::command]
pub fn desktop_hr_teaching_load(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "teachers.view")?;
    hr_beban::teaching_load(&state, id_tahun_ajaran.as_deref().unwrap_or(""))
}

/// Bahan cetak SK dan surat pada `tanggal` (kosong = hari ini WIB): kop,
/// pengaturan surat, kepala per unit, identitas guru; dari SQLite lokal.
/// Juga untuk pembaca SP (`hr.warning.view`), surat keluar (`hr.offboard.view`),
/// dan Lembar Hasil Penilaian Kinerja (`hr.performance.view`/`.finalize`).
#[tauri::command]
pub fn desktop_hr_letter_setup(
    state: State<'_, DesktopState>,
    tanggal: Option<String>,
) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &["hr.duty.manage", "hr.warning.view", "hr.offboard.view", "hr.performance.view", "hr.performance.finalize"],
    )?;
    hr_beban::letter_setup(&state, tanggal.as_deref().unwrap_or(""))
}

/// Pengaturan surat (pola nomor, Menimbang/Mengingat, kota, yayasan); semua
/// kunci dalam satu transaksi.
#[tauri::command]
pub fn desktop_hr_letter_settings_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hr_beban::letter_settings_save(&state, draft)
}

/// Kartu "Perlu perhatian" HRIS (Fase 6a): pengingat dari cloud yang boleh
/// dilihat sesi. Sesi tanpa satu pun izin kartu mendapat daftar kosong, bukan
/// galat, supaya dashboard tidak menampilkan pesan galat.
#[tauri::command]
pub async fn desktop_hr_attention(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    let operator = match require_any_permission(&state, &hr_pengingat::IZIN_PENGINGAT) {
        Err(galat) if galat.code == "DESKTOP_ACCESS_DENIED" => {
            return Ok(serde_json::json!({ "hari_ini": "", "items": [] }));
        }
        hasil => hasil?,
    };
    hr_pengingat::perlu_perhatian(&klien_cloud(&state)?, &operator)
        .await
        .map_err(hris_cloud::luring)
}

/// Riwayat SP seorang pegawai (cloud-only, HRIS Fase 4a): status turunan,
/// usulan tingkat hari ini, dan masa SP yang berlaku.
#[tauri::command]
pub async fn desktop_hr_warnings(
    state: State<'_, DesktopState>,
    id_karyawan: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.warning.view")?;
    hr_keluar::daftar_sp(&klien_cloud(&state)?, &id_karyawan)
        .await
        .map_err(hris_cloud::luring)
}

/// Buat SP atau ubah teksnya. SP3 juga butuh `hr.warning.sp3`; cakupan unit
/// dan "bukan diri sendiri" dinilai dari sesi.
#[tauri::command]
pub async fn desktop_hr_warning_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.warning.manage")?;
    hr_keluar::simpan_sp(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Cabut SP dengan alasan, sekali.
#[tauri::command]
pub async fn desktop_hr_warning_revoke(
    state: State<'_, DesktopState>,
    id_sp: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.warning.cancel")?;
    hr_keluar::cabut_sp(&klien_cloud(&state)?, &operator, &id_sp, &alasan)
        .await
        .map_err(hris_cloud::luring)
}

/// Sisa cuti pada hari terakhir dari SQLite perangkat (tabel pengajuan
/// tersinkron); koneksi dibuka dan ditutup di dalam, tidak melewati `await`.
fn sisa_cuti_lokal(
    state: &DesktopState,
) -> impl FnOnce(&str, &str) -> Result<Value, CommandError> + '_ {
    move |id, tanggal| {
        let connection = storage::database(&state.data_dir)?;
        Ok(json!(super::hr_pengajuan::sisa_cuti_pada(&connection, id, tanggal)?))
    }
}

/// Daftar proses pegawai keluar (cloud-only, HRIS Fase 4b) dengan status
/// turunan, beserta alasan keluar.
#[tauri::command]
pub async fn desktop_hr_offboardings(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["hr.offboard.view", "hr.offboard.manage"])?;
    hr_keluar::daftar_keluar(&klien_cloud(&state)?)
        .await
        .map_err(hris_cloud::luring)
}

/// Rincian satu proses keluar, atau pratinjau untuk pegawai dan hari terakhir
/// tertentu, beserta checklist.
#[tauri::command]
pub async fn desktop_hr_offboarding(
    state: State<'_, DesktopState>,
    id_keluar: Option<String>,
    id_karyawan: Option<String>,
    tanggal_terakhir: Option<String>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["hr.offboard.view", "hr.offboard.manage"])?;
    hr_keluar::rincian_keluar(
        &klien_cloud(&state)?,
        id_keluar.as_deref(),
        id_karyawan.as_deref(),
        tanggal_terakhir.as_deref(),
        sisa_cuti_lokal(&state),
    )
    .await
    .map_err(hris_cloud::luring)
}

/// Catat atau ubah proses keluar yang belum berlaku; cakupan unit dan "bukan
/// diri sendiri" dari sesi.
#[tauri::command]
pub async fn desktop_hr_offboarding_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.offboard.manage")?;
    hr_keluar::simpan_keluar(&klien_cloud(&state)?, &operator, &draft, sisa_cuti_lokal(&state))
        .await
        .map_err(hris_cloud::luring)
}

/// Ubah atau tambah alasan keluar beserta pengalinya (HRIS Fase 4c); proses
/// yang sudah berlaku tidak tersentuh.
#[tauri::command]
pub async fn desktop_hr_exit_reasons_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.offboard.decide")?;
    hr_keluar::simpan_alasan(&klien_cloud(&state)?, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Template kinerja beserta aspeknya (cloud-only) dan pengaturan kinerja dari
/// perangkat (HRIS Fase 5a).
#[tauri::command]
pub async fn desktop_hr_performance_templates(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "hr.performance.view",
            "hr.performance.assess",
            "hr.performance.finalize",
            "hr.performance.config",
        ],
    )?;
    let pengaturan = hr_kinerja::pengaturan_lokal(&state)?;
    hr_kinerja::daftar_template(&klien_cloud(&state)?, pengaturan)
        .await
        .map_err(hris_cloud::luring)
}

/// Buat atau ubah template kinerja dan semua aspeknya dalam satu batch cloud.
#[tauri::command]
pub async fn desktop_hr_performance_template_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.performance.config")?;
    hr_kinerja::simpan_template(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Ambang, predikat, dan rentang tanpa KBM sekaligus (lokal + outbox).
#[tauri::command]
pub fn desktop_hr_performance_settings_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.performance.config")?;
    hr_kinerja::simpan_pengaturan(&state, &draft)
}

/// Penilaian kinerja satu periode atau riwayat satu pegawai (HRIS Fase 5b).
#[tauri::command]
pub async fn desktop_hr_performance_list(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["hr.performance.view", "hr.performance.assess", "hr.performance.finalize"],
    )?;
    hr_kinerja::daftar_kinerja(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Rincian satu penilaian dengan hitungan otomatis hidup.
#[tauri::command]
pub async fn desktop_hr_performance_detail(
    state: State<'_, DesktopState>,
    id_penilaian: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["hr.performance.view", "hr.performance.assess", "hr.performance.finalize"],
    )?;
    hr_kinerja::rincian_kinerja(&klien_cloud(&state)?, &operator, &id_penilaian)
        .await
        .map_err(hris_cloud::luring)
}

/// Buat, simpan draf, muat ulang template, atau buat koreksi; izin per aksi
/// dinilai `periksa_aksi_kinerja`.
#[tauri::command]
pub async fn desktop_hr_performance_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["hr.performance.assess", "hr.performance.finalize"])?;
    hr_kinerja::simpan_kinerja(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Ajukan, Kembalikan, Final, atau Batal dalam satu batch cloud berpenjaga.
#[tauri::command]
pub async fn desktop_hr_performance_decide(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["hr.performance.assess", "hr.performance.finalize"])?;
    hr_kinerja::putuskan_kinerja(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Berlakukan proses keluar: satu batch cloud menonaktifkan pegawai dan akun
/// tertautnya serta mencabut sesi Web-nya.
#[tauri::command]
pub async fn desktop_hr_offboarding_apply(
    state: State<'_, DesktopState>,
    id_keluar: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.offboard.decide")?;
    hr_keluar::berlakukan_keluar(
        &klien_cloud(&state)?,
        &operator,
        &id_keluar,
        sisa_cuti_lokal(&state),
    )
    .await
    .map_err(hris_cloud::luring)
}

/// Batalkan proses keluar dengan alasan; pegawai aktif kembali, akunnya tidak.
#[tauri::command]
pub async fn desktop_hr_offboarding_cancel(
    state: State<'_, DesktopState>,
    id_keluar: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.offboard.decide")?;
    hr_keluar::batalkan_keluar(&klien_cloud(&state)?, &operator, &id_keluar, &alasan)
        .await
        .map_err(hris_cloud::luring)
}

/// Daftar lowongan (cloud-only, HRIS Fase 7a) dengan status turunan, hitungan
/// pelamar per status, dan tanggal hapus data pelamar.
#[tauri::command]
pub async fn desktop_hr_vacancies(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &["hr.recruit.view", "hr.recruit.manage"])?;
    hr_rekrutmen::daftar_lowongan(&klien_cloud(&state)?)
        .await
        .map_err(hris_cloud::luring)
}

/// Buat, ubah, tutup, atau buka lagi lowongan.
#[tauri::command]
pub async fn desktop_hr_vacancy_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.recruit.manage")?;
    hr_rekrutmen::simpan_lowongan(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Pelamar satu lowongan, atau rincian satu pelamar + tahap + daftar berkas.
#[tauri::command]
pub async fn desktop_hr_applicants(
    state: State<'_, DesktopState>,
    id_lowongan: Option<String>,
    id_pelamar: Option<String>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["hr.recruit.view", "hr.recruit.manage"])?;
    hr_rekrutmen::daftar_pelamar(
        &klien_cloud(&state)?,
        id_lowongan.as_deref().unwrap_or(""),
        id_pelamar.as_deref().unwrap_or(""),
    )
    .await
    .map_err(hris_cloud::luring)
}

/// Pelamar baru (+ tahap Lamaran) atau ubah data pelamar.
#[tauri::command]
pub async fn desktop_hr_applicant_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.recruit.manage")?;
    hr_rekrutmen::simpan_pelamar(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Catat tahap seleksi, atau batalkan tahap terakhir.
#[tauri::command]
pub async fn desktop_hr_applicant_stage(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.recruit.manage")?;
    hr_rekrutmen::tahap_pelamar(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Isi satu berkas pelamar.
#[tauri::command]
pub async fn desktop_hr_applicant_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["hr.recruit.view", "hr.recruit.manage"])?;
    hr_rekrutmen::berkas_pelamar(&klien_cloud(&state)?, &id_berkas)
        .await
        .map_err(hris_cloud::luring)
}

/// Tambah (maks 3) atau hapus berkas pelamar.
#[tauri::command]
pub async fn desktop_hr_applicant_file_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.recruit.manage")?;
    hr_rekrutmen::simpan_berkas_pelamar(&klien_cloud(&state)?, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Hapus permanen satu pelamar beserta tahap dan berkasnya.
#[tauri::command]
pub async fn desktop_hr_applicant_delete(
    state: State<'_, DesktopState>,
    id_pelamar: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.recruit.delete")?;
    hr_rekrutmen::hapus_pelamar(&klien_cloud(&state)?, &id_pelamar)
        .await
        .map_err(hris_cloud::luring)
}

/// Bank aktif untuk isian profil keuangan (HRIS Fase 8a, cloud-only). Cukup
/// sesi: hanya nama, kode BI, dan alias bank.
#[tauri::command]
pub async fn desktop_transfer_banks(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_session(&state)?;
    transfer::bank_aktif(&klien_cloud(&state)?)
        .await
        .map_err(hris_cloud::luring)
}

/// Bank, rekening debet, dan format berkas. Pemegang `payroll.config.manage`
/// melihat semuanya (Pengaturan); pemegang izin unduh hanya yang aktif.
#[tauri::command]
pub async fn desktop_transfer_settings(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &[transfer::IZIN_PENGATURAN, transfer::IZIN_UNDUH[0]])?;
    let atur = require_permission(&state, transfer::IZIN_PENGATURAN).is_ok();
    if !atur {
        require_permission(&state, transfer::IZIN_UNDUH[1])?;
    }
    transfer::pengaturan(&klien_cloud(&state)?, atur)
        .await
        .map_err(hris_cloud::luring)
}

/// Simpan atau nonaktifkan satu bank, rekening debet, atau format berkas.
#[tauri::command]
pub async fn desktop_transfer_settings_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, transfer::IZIN_PENGATURAN)?;
    wajib_superadmin(&operator)?;
    transfer::simpan_pengaturan(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Pratinjau berkas transfer satu run APPROVED/PAID, tanpa jejak unduhan.
/// Membuka nomor rekening semua pegawai, jadi wajib kedua izin unduh.
#[tauri::command]
pub async fn desktop_transfer_preview(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, transfer::IZIN_UNDUH[0])?;
    require_permission(&state, transfer::IZIN_UNDUH[1])?;
    transfer::berkas_transfer(&klien_cloud(&state)?, &operator.username, &draft, false)
        .await
        .map_err(hris_cloud::luring)
}

/// Data berkas transfer untuk diunduh; mencatat `TRANSFER_EXPORT` di cloud.
#[tauri::command]
pub async fn desktop_transfer_export(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, transfer::IZIN_UNDUH[0])?;
    require_permission(&state, transfer::IZIN_UNDUH[1])?;
    transfer::berkas_transfer(&klien_cloud(&state)?, &operator.username, &draft, true)
        .await
        .map_err(hris_cloud::luring)
}

/// Laporan membuka NIK, NPWP, dan gaji semua pegawai: wajib kedua izin.
fn izin_lapor(state: &State<'_, DesktopState>) -> Result<(), CommandError> {
    require_permission(state, lapor_pajak::IZIN_LAPOR[0])?;
    require_permission(state, lapor_pajak::IZIN_LAPOR[1])?;
    Ok(())
}

/// Rekap PPh 21 satu masa dari slip run PAID (HRIS Fase 8b, cloud-only).
#[tauri::command]
pub async fn desktop_report_pph_monthly(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    izin_lapor(&state)?;
    lapor_pajak::laporan_pph(&klien_cloud(&state)?, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Rekap iuran BPJS satu masa dari slip run PAID.
#[tauri::command]
pub async fn desktop_report_bpjs_monthly(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    izin_lapor(&state)?;
    lapor_pajak::laporan_bpjs(&klien_cloud(&state)?, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Rekap A1 satu tahun dari slip run PAID (bahan, bukan formulir resmi).
#[tauri::command]
pub async fn desktop_report_a1_yearly(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    izin_lapor(&state)?;
    lapor_pajak::laporan_a1(&klien_cloud(&state)?, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Data pemotong (NPWP, NITKU, penandatangan, nomor BPJS sekolah).
#[tauri::command]
pub async fn desktop_report_setting(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    let operator = require_permission(&state, lapor_pajak::IZIN_PEMOTONG)?;
    wajib_superadmin(&operator)?;
    let data = lapor_pajak::data_pemotong(&klien_cloud(&state)?)
        .await
        .map_err(hris_cloud::luring)?;
    Ok(serde_json::json!(data))
}

/// Simpan data pemotong; semua kunci ditulis sekaligus.
#[tauri::command]
pub async fn desktop_report_setting_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, lapor_pajak::IZIN_PEMOTONG)?;
    wajib_superadmin(&operator)?;
    lapor_pajak::simpan_pemotong(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Pengaturan kirim slip gaji ke email karyawan (khusus cloud).
#[tauri::command]
pub async fn desktop_payroll_slip_email_settings(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, payroll_slip_email::IZIN_SLIP_EMAIL_PENGATURAN)?;
    wajib_superadmin(&operator)?;
    payroll_slip_email::get_settings(&klien_cloud(&state)?)
        .await
        .map_err(hris_cloud::luring)
}

/// Simpan pengaturan & template teks email slip gaji (khusus cloud).
#[tauri::command]
pub async fn desktop_payroll_slip_email_settings_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, payroll_slip_email::IZIN_SLIP_EMAIL_PENGATURAN)?;
    wajib_superadmin(&operator)?;
    payroll_slip_email::save_settings(&klien_cloud(&state)?, &draft, &operator.username)
        .await
        .map_err(hris_cloud::luring)
}

/// Ringkasan dan riwayat pengiriman email slip gaji untuk satu batch payroll.
#[tauri::command]
pub async fn desktop_payroll_slip_email_status(
    state: State<'_, DesktopState>,
    run_id: String,
) -> Result<Value, CommandError> {
    require_permission(&state, payroll_slip_email::IZIN_SLIP_EMAIL_LIHAT)?;
    payroll_slip_email::get_run_status(&klien_cloud(&state)?, &run_id)
        .await
        .map_err(hris_cloud::luring)
}

/// Antrekan pengiriman manual email slip gaji (satu batch atau satu pegawai).
#[tauri::command]
pub async fn desktop_payroll_slip_email_enqueue(
    state: State<'_, DesktopState>,
    run_id: String,
    payroll_item_id: Option<String>,
    hanya_belum_terkirim: Option<bool>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM)?;
    payroll_slip_email::enqueue_manual(
        &klien_cloud(&state)?,
        &run_id,
        payroll_item_id.as_deref(),
        hanya_belum_terkirim.unwrap_or(true),
        &operator.username,
    )
    .await
    .map_err(hris_cloud::luring)
}

/// Batalkan satu baris antrean email slip gaji yang masih Menunggu.
#[tauri::command]
pub async fn desktop_payroll_slip_email_cancel(
    state: State<'_, DesktopState>,
    id_kirim: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM)?;
    payroll_slip_email::cancel_queued(&klien_cloud(&state)?, &id_kirim, &operator.username)
        .await
        .map_err(hris_cloud::luring)
}

/// Deteksi batch PAID baru (bila otomatis aktif) dan kuras maks 20 antrean email slip.
#[tauri::command]
pub async fn desktop_payroll_slip_email_drain(
    state: State<'_, DesktopState>,
    manual_trigger: Option<bool>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, payroll_slip_email::IZIN_SLIP_EMAIL_KIRIM)?;
    payroll_slip_email::drain_queue(
        &klien_cloud(&state)?,
        manual_trigger.unwrap_or(false),
        &operator.username,
    )
    .await
    .map_err(hris_cloud::luring)
}

/// Jenis reimbursement (HRIS Fase 8c, cloud-only). Cukup sesi: dipakai isian
/// klaim dan tidak memuat data pegawai.
#[tauri::command]
pub async fn desktop_hr_reimburse_types(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_session(&state)?;
    hr_reimburse::jenis_reimburse(&klien_cloud(&state)?)
        .await
        .map_err(hris_cloud::luring)
}

/// Buat atau ubah satu jenis reimbursement.
#[tauri::command]
pub async fn desktop_hr_reimburse_types_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.reimburse.config")?;
    hr_reimburse::simpan_jenis(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Klaim per bulan, per pegawai, atau rincian satu klaim. Pemegang
/// `hr.reimburse.submit` saja hanya melihat klaim yang ia ajukan.
#[tauri::command]
pub async fn desktop_hr_reimburse_list(
    state: State<'_, DesktopState>,
    query: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["hr.reimburse.view", "hr.reimburse.submit", "hr.reimburse.decide", "hr.reimburse.pay"],
    )?;
    hr_reimburse::daftar_klaim(&klien_cloud(&state)?, &operator, &query)
        .await
        .map_err(hris_cloud::luring)
}

/// Catat klaim atas nama personil; klaim tidak pernah diubah sesudahnya.
#[tauri::command]
pub async fn desktop_hr_reimburse_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.reimburse.submit")?;
    hr_reimburse::simpan_klaim(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Setujui, Tolak, atau Batal. Pengaju boleh membatalkan klaim yang belum
/// diputus; selebihnya wewenang, cakupan unit, dan "bukan diri sendiri"
/// diperiksa `putus_klaim` dari sesi.
#[tauri::command]
pub async fn desktop_hr_reimburse_decide(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["hr.reimburse.decide", "hr.reimburse.submit"])?;
    hr_reimburse::putus_klaim(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Isi satu nota klaim.
#[tauri::command]
pub async fn desktop_hr_reimburse_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["hr.reimburse.view", "hr.reimburse.submit", "hr.reimburse.decide", "hr.reimburse.pay"],
    )?;
    hr_reimburse::ambil_nota(&klien_cloud(&state)?, &operator, &id_berkas)
        .await
        .map_err(hris_cloud::luring)
}

/// Tambah atau hapus nota selama klaim belum diputus, hanya oleh pengajunya.
#[tauri::command]
pub async fn desktop_hr_reimburse_file_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.reimburse.submit")?;
    hr_reimburse::simpan_nota(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Catat pembayaran klaim Disetujui satu pegawai (dibayar terpisah dari gaji).
#[tauri::command]
pub async fn desktop_hr_reimburse_pay(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.reimburse.pay")?;
    hr_reimburse::bayar_klaim(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Batalkan satu pembayaran lewat baris `batal-<id>` beralasan.
#[tauri::command]
pub async fn desktop_hr_reimburse_pay_cancel(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.reimburse.pay")?;
    hr_reimburse::batal_bayar(&klien_cloud(&state)?, &operator, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Retensi pelamar 12 bulan sesudah lowongan ditutup. Aturan tetap tanpa
/// pilihan dan hasilnya hanya hitungan, jadi cukup sesi, namun tunduk mode
/// baca-saja lisensi (temuan A2-35).
#[tauri::command]
pub async fn desktop_hr_recruit_cleanup(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_session(&state)?;
    enforce_session_license_write(&state, "hr.recruit.delete")?;
    hr_rekrutmen::bersihkan_pelamar(&klien_cloud(&state)?)
        .await
        .map_err(hris_cloud::luring)
}

/// Jadikan pelamar Diterima personil + kontrak pertama, atau Lanjutkan
/// (HRIS Fase 7b). Izin jalur personil (`teachers.manage`/`employees.manage`)
/// dari kelompok lowongan di cloud, diperiksa `jadikan_personil`.
#[tauri::command]
pub async fn desktop_hr_applicant_hire(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.recruit.manage")?;
    require_permission(&state, "hr.contract.manage")?;
    hr_rekrutmen::jadikan_personil(&state, &klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Pelatihan (cloud-only): daftar per tahun, rincian + peserta, riwayat satu
/// pegawai, atau rekap jam per pegawai per tahun.
#[tauri::command]
pub async fn desktop_hr_trainings(
    state: State<'_, DesktopState>,
    query: Value,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["hr.training.view", "hr.training.manage"])?;
    hr_pelatihan::daftar_pelatihan(&klien_cloud(&state)?, &query)
        .await
        .map_err(hris_cloud::luring)
}

/// Buat, ubah, atau batalkan pelatihan.
#[tauri::command]
pub async fn desktop_hr_training_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.training.manage")?;
    hr_pelatihan::simpan_pelatihan(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Tambah, lepas, atau catat hasil peserta pelatihan.
#[tauri::command]
pub async fn desktop_hr_training_participants_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.training.manage")?;
    hr_pelatihan::simpan_peserta(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Sertifikat peserta (dokumen + tautan, hapus, tambah/hapus berkas); hanya
/// dokumen yang tertaut ke peserta (Q-148).
#[tauri::command]
pub async fn desktop_hr_training_certificate_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.training.manage")?;
    hr_pelatihan::simpan_sertifikat(&klien_cloud(&state)?, &operator.username, &draft)
        .await
        .map_err(hris_cloud::luring)
}

/// Isi satu berkas sertifikat yang tertaut ke peserta.
#[tauri::command]
pub async fn desktop_hr_training_certificate_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["hr.training.view", "hr.training.manage"])?;
    hr_pelatihan::berkas_sertifikat(&klien_cloud(&state)?, &id_berkas)
        .await
        .map_err(hris_cloud::luring)
}

/// Pengajuan cuti/izin dalam rentang (+ yang belum diputus siapa pun),
/// beserta status, tanda, jenis, pegawai, dan unit sesi.
#[tauri::command]
pub fn desktop_hr_requests(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.request.view")?;
    hr_pengajuan::requests(&state, &operator, &dari, &sampai)
}

/// Ajukan atau sunting pengajuan; urgent butuh `hr.request.urgent` dan
/// cakupan unit, keduanya dibaca dari sesi.
#[tauri::command]
pub fn desktop_hr_request_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.request.submit")?;
    hr_pengajuan::simpan(&state, &operator, draft)
}

/// Setujui, Tolak, Diketahui, atau Batal. Izin pemutus jenis, cakupan unit,
/// dan "bukan untuk diri sendiri" dinilai dari sesi.
#[tauri::command]
pub fn desktop_hr_request_decide(
    state: State<'_, DesktopState>,
    id_pengajuan: String,
    aksi: String,
    alasan: String,
    sidik: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["hr.request.submit", "hr.request.decide", "hr.request.decide_major"],
    )?;
    hr_pengajuan::putuskan(
        &state,
        &operator,
        &id_pengajuan,
        &aksi,
        &alasan,
        sidik.as_deref(),
    )
}

/// Jenis pengajuan baru atau sunting (tab Organisasi).
#[tauri::command]
pub fn desktop_hr_request_types_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hr_pengajuan::simpan_jenis(&state, draft)
}

/// Aturan cuti guru dan tendik (tab Organisasi), lewat outbox `setting`.
#[tauri::command]
pub fn desktop_hr_leave_settings_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.org.manage")?;
    hr_pengajuan::simpan_aturan_cuti(&state, draft)
}

/// Aturan cuti (juga untuk `hr.org.manage` di tab Organisasi); dengan
/// `id_karyawan` juga jatah per periode, penyesuaian, riwayat, dan jumlah
/// tanggal wajib rentang `mulai`..`selesai`, khusus `hr.request.view`.
#[tauri::command]
pub fn desktop_hr_leave_balance(
    state: State<'_, DesktopState>,
    id_karyawan: Option<String>,
    mulai: Option<String>,
    selesai: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["hr.request.view", "hr.org.manage"])?;
    let lihat_pegawai =
        operator.is_superadmin || operator.permissions.iter().any(|p| p == "hr.request.view");
    if !lihat_pegawai && id_karyawan.as_deref().is_some_and(|id| !id.trim().is_empty()) {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Kamu tidak punya izin melihat jatah cuti pegawai.",
        ));
    }
    hr_pengajuan::saldo_cuti(
        &state,
        id_karyawan.as_deref(),
        mulai.as_deref(),
        selesai.as_deref(),
    )
}

/// Penyesuaian jatah cuti append-only, atau pembatalannya (`batal-<id>`).
#[tauri::command]
pub fn desktop_hr_leave_adjust(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.leave.adjust")?;
    hr_pengajuan::sesuaikan_cuti(&state, &operator, draft)
}

/// JP terdampak satu pengajuan, satu tanggal (Jam Kosong), atau isian form
/// Ajukan yang belum disimpan, beserta penanganan dan tandanya.
#[tauri::command]
pub fn desktop_hr_affected_jp(
    state: State<'_, DesktopState>,
    id_pengajuan: Option<String>,
    tanggal: Option<String>,
    draft: Option<Value>,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["hr.request.view", "hr.substitute.manage"])?;
    hr_pengajuan::jp_terdampak_baca(
        &state,
        &operator,
        id_pengajuan.as_deref(),
        tanggal.as_deref(),
        draft.as_ref(),
    )
}

/// Tunjuk pengganti, Tugas Mandiri, atau Digabung; cakupan unit rombel dan
/// "bukan JP sendiri" dinilai dari sesi.
#[tauri::command]
pub fn desktop_hr_substitute_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.substitute.manage")?;
    hr_pengajuan::simpan_penanganan(&state, &operator, draft)
}

/// JP hari ini yang digantikan personil sesi (isi otomatis presensi kelas).
#[tauri::command]
pub fn desktop_hr_my_substitutions(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "class_attendance.view")?;
    hr_pengajuan::ganti_saya(&state, &operator)
}

/// Lampiran pengajuan (tanpa isi berkas), tanda `tanpa_dokumen`, dan apakah
/// sesi boleh mengubahnya; cloud-only.
#[tauri::command]
pub async fn desktop_hr_request_files(
    state: State<'_, DesktopState>,
    id_pengajuan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "hr.request.view")?;
    hris_cloud::lampiran_pengajuan(&klien_cloud(&state)?, &operator, &id_pengajuan)
        .await
        .map_err(hris_cloud::luring)
}

/// Satu lampiran pengajuan beserta isinya.
#[tauri::command]
pub async fn desktop_hr_request_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "hr.request.view")?;
    hris_cloud::ambil_lampiran(&klien_cloud(&state)?, &id_berkas)
        .await
        .map_err(hris_cloud::luring)
}

/// Tambah lampiran (maks 1 MB, 5 per pengajuan); hanya pengaju atau pemegang
/// izin pemutus jenisnya.
#[tauri::command]
pub async fn desktop_hr_request_file_add(
    state: State<'_, DesktopState>,
    id_pengajuan: String,
    nama_berkas: String,
    mime_type: String,
    data_base64: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["hr.request.submit", "hr.request.decide", "hr.request.decide_major"],
    )?;
    hris_cloud::tambah_lampiran(
        &klien_cloud(&state)?,
        &operator,
        &id_pengajuan,
        &nama_berkas,
        &mime_type,
        &data_base64,
    )
    .await
    .map_err(hris_cloud::luring)
}

/// Hapus satu lampiran; hanya pengaju atau pemegang izin pemutus jenisnya.
#[tauri::command]
pub async fn desktop_hr_request_file_delete(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["hr.request.submit", "hr.request.decide", "hr.request.decide_major"],
    )?;
    hris_cloud::hapus_lampiran(&klien_cloud(&state)?, &operator, &id_berkas)
        .await
        .map_err(hris_cloud::luring)
}

/// Jenis tagihan, tarif, serta pilihan unit/rombel/tahun ajaran untuk
/// menerbitkan, dengan izin tagihan (bukan `academic.view`).
#[tauri::command]
pub fn desktop_billing_master(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "billing.view")?;
    billing::master(&state)
}

#[tauri::command]
pub fn desktop_billing_save_type(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::save_jenis(&state, draft)
}

#[tauri::command]
pub fn desktop_billing_save_rate(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::save_tarif(&state, draft)
}

#[tauri::command]
pub fn desktop_billing_delete_rate(
    state: State<'_, DesktopState>,
    id_tarif: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::delete_tarif(&state, &id_tarif)
}

#[tauri::command]
pub fn desktop_billing_discounts(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "billing.view")?;
    billing::discounts(&state)
}

#[tauri::command]
pub fn desktop_billing_save_discount(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "billing.manage")?;
    billing::save_keringanan(&state, &operator.username, draft)
}

/// Siswa aktif untuk dipilih pada keringanan dan pembayaran, dengan izin
/// tagihan.
#[tauri::command]
pub fn desktop_billing_students(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &["billing.manage", "billing.collect"])?;
    billing::students(&state)
}

#[tauri::command]
pub fn desktop_billing_preview(
    state: State<'_, DesktopState>,
    id_jenis_tagihan: String,
    periode: String,
    unit: Option<String>,
    id_rombel: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::preview(
        &state,
        &id_jenis_tagihan,
        &periode,
        unit.as_deref(),
        id_rombel.as_deref(),
    )
}

/// Menerbitkan tagihan massal. Siswa yang sudah punya tagihan periode itu
/// dilewati; setiap tagihan bernilai bersih punya jurnalnya sendiri.
#[tauri::command]
pub fn desktop_billing_issue(
    state: State<'_, DesktopState>,
    id_jenis_tagihan: String,
    periode: String,
    jatuh_tempo: String,
    unit: Option<String>,
    id_rombel: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "billing.manage")?;
    billing::issue(
        &state,
        &operator.username,
        &id_jenis_tagihan,
        &periode,
        &jatuh_tempo,
        unit.as_deref(),
        id_rombel.as_deref(),
    )
}

#[tauri::command]
pub fn desktop_billing_list(
    state: State<'_, DesktopState>,
    periode: Option<String>,
    id_jenis_tagihan: Option<String>,
    id_rombel: Option<String>,
    status: Option<String>,
    jatuh_tempo: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.view")?;
    billing::list(
        &state,
        periode.as_deref(),
        id_jenis_tagihan.as_deref(),
        id_rombel.as_deref(),
        status.as_deref(),
        jatuh_tempo.as_deref(),
    )
}

/// Rekap tagihan satu periode per rombel.
#[tauri::command]
pub fn desktop_billing_recap_rombel(
    state: State<'_, DesktopState>,
    periode: String,
    id_jenis_tagihan: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.view")?;
    billing::recap_rombel(&state, &periode, id_jenis_tagihan.as_deref())
}

/// Penerimaan pembayaran siswa per jenis per bulan, 12 bulan.
#[tauri::command]
pub fn desktop_billing_recap_receipts(
    state: State<'_, DesktopState>,
    mulai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.view")?;
    billing::recap_receipts(&state, &mulai)
}

/// Buka atau tutup halaman Tagihan di portal wali (K4c).
#[tauri::command]
pub fn desktop_billing_save_portal(
    state: State<'_, DesktopState>,
    aktif: bool,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::save_portal(&state, aktif)
}

/// Pengingat tagihan otomatis, dipanggil komponen latar; sekali sehari.
#[tauri::command]
pub fn desktop_billing_remind_auto(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::remind_auto(&state)
}

/// Pengingat tunggakan WhatsApp ke wali, satu pesan per siswa per hari (K4b).
#[tauri::command]
pub fn desktop_billing_remind(
    state: State<'_, DesktopState>,
    periode: Option<String>,
    id_jenis_tagihan: Option<String>,
    id_rombel: Option<String>,
    jatuh_tempo: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::remind(
        &state,
        periode.as_deref(),
        id_jenis_tagihan.as_deref(),
        id_rombel.as_deref(),
        jatuh_tempo.as_deref(),
    )
}

/// Pembatalan tagihan: izin sensitif, karena menghapus piutang siswa dari
/// pembukuan (lewat jurnal pembalik).
#[tauri::command]
pub fn desktop_billing_cancel(
    state: State<'_, DesktopState>,
    id_tagihan: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "billing.cancel")?;
    billing::tolak_batal_sendiri(&state, &operator, billing::PENCATAT_TAGIHAN_SQL, &id_tagihan)?;
    billing::cancel(&state, &operator.username, &id_tagihan, &alasan)
}

/// Tunggakan, saldo titipan, dan kuitansi terakhir satu siswa untuk layar Bayar.
#[tauri::command]
pub fn desktop_billing_account(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["billing.collect", "billing.view"])?;
    billing::account(&state, &id_siswa)
}

/// Mencatat pembayaran: satu kuitansi bernomor seri perangkat, alokasi ke
/// tagihan terlama, kelebihan ke Titipan Wali, dan jurnalnya.
#[tauri::command]
pub fn desktop_billing_pay(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "billing.collect")?;
    billing::pay(&state, &operator.username, draft)
}

#[tauri::command]
pub fn desktop_billing_payments(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
    seri: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.view")?;
    billing::payments(&state, &dari, &sampai, seri.as_deref())
}

#[tauri::command]
pub fn desktop_billing_payment_detail(
    state: State<'_, DesktopState>,
    id_pembayaran: String,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["billing.view", "billing.collect"])?;
    billing::payment_detail(&state, &id_pembayaran)
}

/// Pembatalan kuitansi: izin sensitif yang sama dengan membatalkan tagihan.
#[tauri::command]
pub fn desktop_billing_cancel_payment(
    state: State<'_, DesktopState>,
    id_pembayaran: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "billing.cancel")?;
    billing::tolak_batal_sendiri(&state, &operator, billing::PENCATAT_PEMBAYARAN_SQL, &id_pembayaran)?;
    billing::cancel_payment(&state, &operator.username, &id_pembayaran, &alasan)
}

/// Membatalkan kuitansi dan menggantinya dengan kuitansi titipan bernilai sama.
#[tauri::command]
pub fn desktop_billing_move_to_deposit(
    state: State<'_, DesktopState>,
    id_pembayaran: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "billing.cancel")?;
    billing::tolak_batal_sendiri(&state, &operator, billing::PENCATAT_PEMBAYARAN_SQL, &id_pembayaran)?;
    billing::move_to_deposit(&state, &operator.username, &id_pembayaran, &alasan)
}

#[tauri::command]
pub fn desktop_billing_review(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "billing.view")?;
    billing::review(&state)
}

#[tauri::command]
pub fn desktop_billing_series(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_any_permission(&state, &["billing.view", "billing.collect"])?;
    billing::series(&state)
}

#[tauri::command]
pub fn desktop_billing_save_series(
    state: State<'_, DesktopState>,
    device_code: String,
    seri: String,
    nama_perangkat: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "billing.manage")?;
    billing::save_series(&state, &device_code, &seri, &nama_perangkat)
}

#[tauri::command]
pub fn desktop_inventory_list(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    inventory::list_inventory(&state)
}

/// Penerima dibaca dengan izin mencatat, bukan `students.view`: petugas UKS
/// perlu memilih siswa yang diberi obat tanpa melihat seluruh data siswa.
#[tauri::command]
pub fn desktop_inventory_recipients(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.record")?;
    inventory::list_recipients(&state)
}

#[tauri::command]
pub fn desktop_inventory_save_item(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.manage")?;
    inventory::save_item(&state, draft)
}

/// Daftar awalan kode barang. Diatur oleh pemegang `inventory.manage`, bukan
/// `branding.manage`, supaya petugas Sarpras bisa mengelolanya sendiri.
#[tauri::command]
pub fn desktop_inventory_save_code_prefixes(
    state: State<'_, DesktopState>,
    prefixes: Vec<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.manage")?;
    inventory::save_code_prefixes(&state, prefixes)
}

/// Kolom tambahan barang: tambah, ganti nama, atau nonaktifkan.
#[tauri::command]
pub fn desktop_inventory_save_column(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.manage")?;
    inventory::save_column(&state, draft)
}

/// Hapus permanen kolom tambahan beserta isinya di semua barang.
#[tauri::command]
pub fn desktop_inventory_delete_column(
    state: State<'_, DesktopState>,
    id_kolom: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.column.delete")?;
    inventory::delete_column(&state, &id_kolom)
}

/// Hapus barang salah input: hanya bila tanpa unit dan setiap mutasinya dibatalkan.
#[tauri::command]
pub fn desktop_inventory_delete_item(
    state: State<'_, DesktopState>,
    id_barang: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.item.delete")?;
    inventory::delete_item(&state, &id_barang)
}

#[tauri::command]
pub fn desktop_inventory_record_mutation(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    // Izinnya ditentukan alasan: penghapusan stok (Rusak/Afkir, Hilang,
    // Kedaluwarsa) menuntut `inventory.adjust`, dan diperiksa sebelum apa pun
    // ditulis.
    let alasan = draft.get("alasan").and_then(Value::as_str).unwrap_or("");
    let operator = require_permission(&state, inventory::izin_untuk_alasan(alasan))?;
    inventory::record_mutation(&state, &operator.username, draft)
}

/// Isi berita acara, termasuk kop sekolah. Izinnya `inventory.view` karena
/// isinya sama dengan yang sudah terlihat di kartu stok.
#[tauri::command]
pub fn desktop_inventory_document(
    state: State<'_, DesktopState>,
    id_mutasi: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    inventory::document(&state, &id_mutasi)
}

#[tauri::command]
pub fn desktop_inventory_opname_history(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    inventory::opname_history(&state)
}

#[tauri::command]
pub fn desktop_inventory_procurement(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    inventory::procurement(&state, &dari, &sampai)
}

/// Membuka servis aset, atau mengubah isian servis yang masih terbuka.
#[tauri::command]
pub fn desktop_inventory_service_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.record")?;
    inventory::save_service(&state, &operator.username, draft)
}

/// Menutup servis; kondisi barang yang berubah dicatat sebagai mutasi.
#[tauri::command]
pub fn desktop_inventory_service_close(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.record")?;
    inventory::close_service(&state, &operator.username, draft)
}

/// Membatalkan servis yang belum ditutup. Stok tidak berubah.
#[tauri::command]
pub fn desktop_inventory_service_cancel(
    state: State<'_, DesktopState>,
    id_servis: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.record")?;
    inventory::cancel_service(&state, &operator.username, &id_servis, &alasan)
}

/// Pengajuan pembelian untuk tab Pengajuan dan Keuangan: yang masih terbuka,
/// plus yang sudah selesai dalam rentang tanggal.
#[tauri::command]
pub fn desktop_inventory_request_list(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["inventory.view", "accounting.view"])?;
    inventory_pengajuan::list_requests(&state, &dari, &sampai)
}

/// Mengajukan pembelian, atau mengubah pengajuan yang masih Menunggu.
#[tauri::command]
pub fn desktop_inventory_request_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.record")?;
    inventory_pengajuan::save_request(&state, &operator.username, draft)
}

/// Membatalkan pengajuan yang masih Menunggu.
#[tauri::command]
pub fn desktop_inventory_request_cancel(
    state: State<'_, DesktopState>,
    id_pengajuan: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.record")?;
    inventory_pengajuan::cancel_request(&state, &operator.username, &id_pengajuan, &alasan)
}

/// Menutup pengajuan yang sisanya tidak akan datang.
#[tauri::command]
pub fn desktop_inventory_request_close(
    state: State<'_, DesktopState>,
    id_pengajuan: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.record")?;
    inventory_pengajuan::close_request(&state, &operator.username, &id_pengajuan, &alasan)
}

/// Mencatat penerimaan barang berfoto untuk pengajuan yang sudah di-ACC.
#[tauri::command]
pub fn desktop_inventory_receipt_create(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.record")?;
    inventory_pengajuan::receive_request(&state, &operator.username, draft)
}

/// Satu foto penerimaan: salinan lokal, atau dari cloud bila perangkat ini
/// tidak mencatatnya. `null` = belum terkirim atau sedang offline.
#[tauri::command]
pub async fn desktop_inventory_receipt_photo(
    state: State<'_, DesktopState>,
    id_foto: String,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["inventory.view", "accounting.view"])?;
    if let Some(foto) = inventory_pengajuan::receipt_photo_local(&state, &id_foto)? {
        return Ok(foto);
    }
    let Ok(client) = state.get_turso_client() else {
        return Ok(Value::Null);
    };
    match tokio::time::timeout(PHOTO_CLOUD_TIMEOUT, client.get_receipt_photo(&id_foto)).await {
        Ok(Ok(foto)) => Ok(foto),
        _ => Ok(Value::Null),
    }
}

/// ACC atau Tolak pengajuan pembelian (akuntansi).
#[tauri::command]
pub fn desktop_inventory_request_decide(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.manage")?;
    inventory_pengajuan::decide_request(&state, &operator.username, operator.is_superadmin, draft)
}

/// Kontrak cicilan pembelian beserta jadwal dan pembayarannya (tab Cicilan).
#[tauri::command]
pub fn desktop_installment_list(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    cicilan::list_installments(&state)
}

/// ACC ulang syarat final cicilan yang lebih mahal dari yang di-ACC.
#[tauri::command]
pub fn desktop_installment_reapprove(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.manage")?;
    cicilan::reapprove(&state, &operator.username, operator.is_superadmin, draft)
}

/// Menutup kontrak cicilan (barang ditarik, retur, putus kontrak).
#[tauri::command]
pub fn desktop_installment_close(
    state: State<'_, DesktopState>,
    id_cicilan: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "installment.cancel")?;
    cicilan::close(&state, &operator.username, &id_cicilan, &alasan)
}

/// Mencatat pembayaran atau denda cicilan beserta jurnalnya.
#[tauri::command]
pub fn desktop_installment_payment(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.manage")?;
    cicilan::record_payment(&state, &operator.username, draft)
}

/// Membatalkan pembayaran cicilan dengan jurnal pembalik.
#[tauri::command]
pub fn desktop_installment_payment_cancel(
    state: State<'_, DesktopState>,
    id_bayar: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "installment.cancel")?;
    billing::tolak_batal_sendiri(&state, &operator, billing::PENCATAT_BAYAR_CICILAN_SQL, &id_bayar)?;
    cicilan::cancel_payment(&state, &operator.username, &id_bayar, &alasan)
}

/// Riwayat servis per rentang tanggal dibawa, opsional untuk satu barang.
#[tauri::command]
pub fn desktop_inventory_service_history(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
    id_barang: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    inventory::service_history(&state, &dari, &sampai, id_barang)
}

/// Pengadaan dan hibah yang belum dijurnal, plus jurnal yang mutasinya sudah dibatalkan.
#[tauri::command]
pub fn desktop_inventory_journal_pending(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "accounting.view")?;
    inventory::journal_pending(&state, &dari, &sampai)
}

/// Menjurnal baris inventaris yang dicentang dan membalik jurnal yatimnya.
#[tauri::command]
pub fn desktop_inventory_journal_post(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "accounting.manage")?;
    inventory::journal_post(&state, &operator.username, draft)
}

/// Riwayat kunjungan UKS dan daftar "Sedang di UKS". Membaca cloud bila
/// terhubung, lalu menggabungkan salinan lokal yang belum terkirim.
#[tauri::command]
pub async fn desktop_uks_list(
    state: State<'_, DesktopState>,
    dari: String,
    sampai: String,
    cari: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "uks.view")?;
    uks::list_visits(&state, &dari, &sampai, cari).await
}

#[tauri::command]
pub fn desktop_uks_form_data(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "uks.record")?;
    uks::form_data(&state)
}

#[tauri::command]
pub fn desktop_uks_open(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "uks.record")?;
    uks::open_visit(&state, &operator.username, draft)
}

#[tauri::command]
pub fn desktop_uks_save(
    state: State<'_, DesktopState>,
    id_kunjungan: String,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "uks.record")?;
    uks::save_visit(&state, &operator.username, &id_kunjungan, draft)
}

#[tauri::command]
pub fn desktop_uks_delete(
    state: State<'_, DesktopState>,
    id_kunjungan: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "uks.delete")?;
    uks::delete_visit(&state, &id_kunjungan)
}

/// Mengambil salinan kunjungan perangkat lain dari cloud sebelum diubah atau
/// dihapus. Boleh untuk pemegang izin mencatat maupun menghapus.
#[tauri::command]
pub async fn desktop_uks_adopt(
    state: State<'_, DesktopState>,
    id_kunjungan: String,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["uks.record", "uks.delete"])?;
    uks::adopt_visit(&state, &id_kunjungan).await
}

#[tauri::command]
pub fn desktop_uks_medicines(
    state: State<'_, DesktopState>,
    id_kunjungan: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "uks.view")?;
    uks::visit_medicines(&state, &id_kunjungan)
}

#[tauri::command]
pub fn desktop_inventory_loans(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    inventory::list_loans(&state)
}

#[tauri::command]
pub fn desktop_inventory_record_opname(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.adjust")?;
    inventory::record_opname(&state, &operator.username, draft)
}

#[tauri::command]
pub fn desktop_inventory_cancel_mutation(
    state: State<'_, DesktopState>,
    id_mutasi: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.adjust")?;
    billing::tolak_batal_sendiri(&state, &operator, billing::PENCATAT_MUTASI_INVENTARIS_SQL, &id_mutasi)?;
    inventory::cancel_mutation(&state, &operator.username, &id_mutasi, &alasan)
}

/// Mendaftarkan stok aset yang belum bernomor menjadi unit. Jumlah stok tidak
/// berubah, jadi cukup `inventory.manage` seperti pengaturan barang lain.
#[tauri::command]
pub fn desktop_inventory_register_units(
    state: State<'_, DesktopState>,
    id_barang: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "inventory.manage")?;
    inventory::register_units(&state, &operator.username, &id_barang)
}

/// Nomor seri dan catatan satu unit.
#[tauri::command]
pub fn desktop_inventory_save_unit(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.manage")?;
    inventory::save_unit(&state, draft)
}

#[tauri::command]
pub fn desktop_inventory_stock_card(
    state: State<'_, DesktopState>,
    id_barang: String,
    tempat: Option<String>,
    dari: String,
    sampai: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "inventory.view")?;
    inventory::stock_card(&state, &id_barang, tempat, &dari, &sampai)
}

#[tauri::command]
pub fn desktop_get_ledger_preview(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_ledger.view")?;
    attendance_ledger::get_ledger_preview(&state, &id_tahun_ajaran, &semester, id_rombel.as_deref())
}

#[tauri::command]
pub fn desktop_freeze_attendance_ledger(
    state: State<'_, DesktopState>,
    payload: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "attendance_ledger.manage")?;
    let boleh_buka_kunci = super::grades::semua_guru(&operator);
    attendance_ledger::freeze_attendance_ledger(
        &state,
        &operator.username,
        &payload,
        boleh_buka_kunci,
    )
}

#[tauri::command]
pub fn desktop_get_frozen_ledger(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_ledger.view")?;
    attendance_ledger::get_frozen_ledger(&state, &id_tahun_ajaran, &semester, id_rombel.as_deref())
}

#[tauri::command]
pub fn desktop_delete_frozen_ledger(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "attendance_ledger.delete")?;
    let boleh_buka_kunci = super::grades::semua_guru(&operator);
    attendance_ledger::delete_frozen_ledger(
        &state,
        &id_tahun_ajaran,
        &semester,
        &id_rombel,
        boleh_buka_kunci,
    )
}

/// Menerbitkan baris `id_card` untuk SETIAP personil aktif yang belum punya —
/// siswa, guru, dan karyawan sekaligus.
///
/// Karena itu gerbangnya `employees.manage`, bukan `students.manage`: cakupannya
/// seluruh `master_data`, dan izin itu pula yang menjaga area `/id-cards` tempat
/// tombolnya berada (`AREA_PERMISSION.idcards`). Memakai `students.manage`
/// membuat pemegang izin siswa saja bisa menerbitkan kartu guru dan karyawan.
#[tauri::command]
pub fn desktop_backfill_id_cards(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "employees.manage")?;
    academic::backfill_missing_id_cards(&state)
}

/// Simpan foto profil satu personil (guru, siswa, atau karyawan).
///
/// Izinnya mengikuti jenis personil pemilik foto (`teachers.manage`,
/// `students.manage`, atau `employees.manage`). Dulu salah satu dari ketiganya
/// cukup untuk personil mana pun, sehingga admin siswa bisa mengganti foto
/// karyawan. Cerminan route `api/personnel/photo/*` di Web.
#[tauri::command]
pub fn desktop_save_personnel_photo(
    state: State<'_, DesktopState>,
    id_unik: String,
    foto_base64: String,
    foto_mime: Option<String>,
) -> Result<Value, CommandError> {
    let kind = academic::personnel_kind(&state, &id_unik)?;
    require_permission(&state, kind.manage_permission())?;
    academic::save_personnel_photo(&state, &id_unik, &foto_base64, foto_mime.as_deref())
}

/// Batas tunggu pemeriksaan foto ke cloud. Klien HTTP bawaan menunggu hingga
/// 60 detik; selama itu layar foto akan membeku saat jaringan buruk, padahal
/// salinan lokal sudah tersedia.
const PHOTO_CLOUD_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(4);

/// Foto profil personil: salinan lokal hanya dipakai selama masih sama
/// dengan cloud.
///
/// `personil_foto` tidak ikut snapshot, jadi salinan lokal hasil cache dulu
/// tidak pernah diperiksa ulang: foto yang dihapus atau diganti dari Mobile
/// atau Web tetap tampil di Desktop selamanya. Kini `updated_at` cloud dicek
/// lebih dulu (satu query kecil tanpa isi foto); keputusannya ada di
/// `academic::decide_photo_source`. Cloud tak terjangkau berarti salinan lokal
/// tetap dipakai, sesuai janji offline-first.
#[tauri::command]
pub async fn desktop_get_personnel_photo(
    state: State<'_, DesktopState>,
    id_unik: String,
) -> Result<Value, CommandError> {
    let kind = academic::personnel_kind(&state, &id_unik)?;
    require_any_permission(&state, &kind.view_permissions())?;
    load_personnel_photo(&state, &id_unik).await
}

/// Isi `desktop_get_personnel_photo` tanpa cek izin; pemanggil wajib sudah
/// memastikan haknya.
async fn load_personnel_photo(
    state: &DesktopState,
    id_unik: &str,
) -> Result<Value, CommandError> {
    let local = academic::get_personnel_photo(state, id_unik)?;
    let local_updated_at = local
        .get("updated_at")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let pending = academic::has_pending_photo_change(state, id_unik)?;
    let client = state.get_turso_client().ok();

    let cloud_stamp = match (&client, pending) {
        (Some(client), false) => {
            match tokio::time::timeout(
                PHOTO_CLOUD_TIMEOUT,
                client.get_personnel_photo_stamp(id_unik),
            )
            .await
            {
                Ok(Ok(stamp)) => Some(stamp),
                _ => None,
            }
        }
        _ => None,
    };

    match academic::decide_photo_source(
        local_updated_at.as_deref(),
        pending,
        cloud_stamp.as_ref().map(Option::as_deref),
    ) {
        academic::PhotoSource::Local => Ok(local),
        academic::PhotoSource::Missing => Ok(Value::Null),
        academic::PhotoSource::DropLocal => {
            academic::drop_personnel_photo_cache(state, id_unik)?;
            Ok(Value::Null)
        }
        academic::PhotoSource::Cloud => {
            let Some(client) = client else {
                return Ok(local);
            };
            match tokio::time::timeout(PHOTO_CLOUD_TIMEOUT, client.get_personnel_photo(id_unik))
                .await
            {
                Ok(Ok(photo)) if photo.is_null() => {
                    academic::drop_personnel_photo_cache(state, id_unik)?;
                    Ok(Value::Null)
                }
                Ok(Ok(photo)) => {
                    academic::cache_personnel_photo_local(state, &photo)?;
                    Ok(photo)
                }
                // Gagal mengambil versi baru: salinan lokal (bila ada) lebih
                // baik daripada kartu tanpa foto.
                _ => Ok(local),
            }
        }
    }
}

/// Dari `ids`, mana yang punya foto — untuk tombol "Lihat Foto" di daftar
/// personil. Hanya ID, tidak pernah isi foto. Online: cloud, ditambah
/// perubahan lokal yang belum terkirim. Offline: salinan lokal.
#[tauri::command]
pub async fn desktop_list_personnel_photo_status(
    state: State<'_, DesktopState>,
    ids: Vec<String>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &academic::PHOTO_STATUS_PERMISSIONS)?;
    let ids: Vec<String> = ids
        .into_iter()
        .map(|id| id.trim().to_owned())
        .filter(|id| !id.is_empty())
        .take(500)
        .collect();
    if ids.is_empty() {
        return Ok(json!({ "ids": [] }));
    }
    let (local, pending) = academic::local_photo_status(&state, &ids)?;
    let cloud = match state.get_turso_client() {
        Ok(client) => {
            match tokio::time::timeout(PHOTO_CLOUD_TIMEOUT, client.list_personnel_photo_ids(&ids))
                .await
            {
                Ok(Ok(found)) => Some(found),
                _ => None,
            }
        }
        Err(_) => None,
    };
    Ok(json!({
        "ids": academic::merge_photo_status(&local, &pending, cloud.as_deref()),
    }))
}

/// Hapus foto profil satu personil. Izinnya mengikuti jenis personil, sama
/// seperti `desktop_save_personnel_photo`.
#[tauri::command]
pub fn desktop_delete_personnel_photo(
    state: State<'_, DesktopState>,
    id_unik: String,
) -> Result<Value, CommandError> {
    let kind = academic::personnel_kind(&state, &id_unik)?;
    require_permission(&state, kind.manage_permission())?;
    academic::delete_personnel_photo(&state, &id_unik)
}

/// Mengambil metrik analitik kehadiran komprehensif untuk Dasbor Audit Kehadiran.
#[tauri::command]
pub fn desktop_get_attendance_dashboard_metrics(
    state: State<'_, DesktopState>,
    tanggal: Option<String>,
    tanggal_mulai: Option<String>,
    tanggal_selesai: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "attendance_dashboard.view")?;
    attendance_dashboard::get_attendance_dashboard_metrics_range(
        &state,
        tanggal.as_deref(),
        tanggal_mulai.as_deref(),
        tanggal_selesai.as_deref(),
    )
}

/// Mengantrekan notifikasi WhatsApp ke antrean lokal dan outbox.
#[tauri::command]
pub fn desktop_queue_wa_notification(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "notification.manage")?;
    wa_notification::queue_wa_notification(&state, &draft)
}

/// Membatalkan antrean pesan WhatsApp yang masih berstatus Menunggu.
#[tauri::command]
pub fn desktop_cancel_wa_notification(
    state: State<'_, DesktopState>,
    id_notifikasi: String,
    alasan: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "notification.delete")?;
    wa_notification::cancel_wa_notification(&state, &id_notifikasi, alasan.as_deref())
}

/// Satukan antrean lokal yang belum terkirim dengan antrean cloud.
///
/// Baris lokal ditaruh lebih dulu — ia yang paling baru menurut konstruksinya,
/// karena satu-satunya alasan ia belum ada di cloud adalah belum sempat
/// terkirim. Duplikat dibuang berdasarkan `id_notifikasi`: sebuah baris bisa
/// muncul di keduanya bila push-nya berhasil tepat di antara dua bacaan, dan
/// menampilkannya dua kali akan terbaca sebagai dua pesan ke nomor wali yang
/// sama.
fn gabung_antrean_wa(lokal: &Value, cloud: &Value) -> Value {
    let ambil = |sumber: &Value| -> Vec<Value> {
        sumber
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    let mut terlihat = std::collections::HashSet::new();
    let mut gabungan = Vec::new();
    for baris in ambil(lokal).into_iter().chain(ambil(cloud)) {
        let kunci = baris
            .get("id_notifikasi")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        // Baris tanpa id tidak bisa dibedakan dari baris lain, jadi ia selalu
        // ikut apa adanya alih-alih saling menelan lewat kunci kosong.
        if !kunci.is_empty() && !terlihat.insert(kunci) {
            continue;
        }
        gabungan.push(baris);
    }
    json!({ "items": gabungan })
}

/// Antrean notifikasi WhatsApp: cloud sebagai sumber utama, ditambah baris
/// lokal yang belum sempat terkirim.
#[tauri::command]
pub async fn desktop_list_wa_notifications(
    state: State<'_, DesktopState>,
    status: Option<String>,
    jenis: Option<String>,
    id_siswa: Option<String>,
    tanggal: Option<String>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "notification.view")?;

    // Cloud adalah sumber utama, lalu baris lokal yang BELUM terkirim
    // ditambahkan di atasnya.
    //
    // Bentuk sebelumnya membaca SQLite lokal saja. Itu benar untuk terminal
    // pemindai yang ingin melihat antrean buatannya sendiri, tetapi
    // `notifikasi_wa` berada di luar `SNAPSHOT_TABLES`: barisnya didorong ke
    // cloud dan TIDAK pernah ditarik kembali. Desktop yang bukan terminal —
    // yaitu mesin admin, tempat halaman ini sebenarnya dibuka — karena itu
    // selalu melihat tabel kosong, sementara Web menampilkan antrean penuh
    // untuk organisasi yang sama. Halaman yang tampak sehat sambil berbohong
    // lebih buruk daripada halaman yang berkata tidak tersedia.
    //
    // Membaca cloud SAJA — seperti `mobile_list_wa_notifications` — tidak cukup
    // di sini, karena Desktop juga MENGANTRE. Baris yang baru dibuat terminal
    // offline akan lenyap dari layar mesin yang membuatnya, justru pada saat
    // outbox-nya macet dan orang paling perlu melihatnya. Karena itu keduanya
    // digabung, dan penggabungannya dibatasi pada baris yang event outbox-nya
    // masih menggantung supaya tidak ada baris cloud yang terhidup kembali.
    let lokal_belum_terkirim = wa_notification::list_wa_notifications(
        &state,
        status.as_deref(),
        jenis.as_deref(),
        id_siswa.as_deref(),
        tanggal.as_deref(),
        limit,
        true,
    )?;

    let turso = match state.get_turso_client() {
        Ok(turso) => turso,
        // Belum ada database cloud yang terkonfigurasi: yang lokal adalah
        // satu-satunya yang ada, dan dikembalikan utuh (bukan hanya yang
        // belum terkirim).
        Err(_) => {
            return wa_notification::list_wa_notifications(
                &state,
                status.as_deref(),
                jenis.as_deref(),
                id_siswa.as_deref(),
                tanggal.as_deref(),
                limit,
                false,
            );
        }
    };

    let cloud = turso
        .list_wa_notifications_cloud(
            status.as_deref(),
            jenis.as_deref(),
            id_siswa.as_deref(),
            tanggal.as_deref(),
            limit,
        )
        .await?;

    Ok(gabung_antrean_wa(&lokal_belum_terkirim, &cloud))
}

/// Menguras antrean notifikasi WhatsApp langsung dari perangkat, di database
/// yang dikonfigurasi (Turso, `sqld`, atau hub lokal) — lihat `wa_sender.rs`.
/// Klaim pengirimnya memakai `client_id` perangkat. `otomatis` diisi
/// `AutoWaSenderRunner`; tombol manual mengosongkannya.
#[tauri::command]
pub async fn desktop_drain_wa_queue(
    state: State<'_, DesktopState>,
    otomatis: Option<bool>,
) -> Result<Value, CommandError> {
    require_permission(&state, "notification.send")?;
    let client_id = super::sync::ensure_client_id(&state)?;
    let turso = state.get_turso_client()?;
    super::wa_sender::drain(&turso, &client_id, otomatis.unwrap_or(false)).await
}

/// Kirim satu pesan uji WhatsApp memakai konfigurasi tersimpan atau draf formulir.
#[tauri::command]
pub async fn desktop_send_wa_test(
    state: State<'_, DesktopState>,
    input: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "notification.manage")?;
    let turso = state.get_turso_client()?;
    super::wa_sender::send_test(&turso, &input).await
}

/// Konfigurasi notifikasi Telegram memegang token bot: hanya Superadmin.
fn require_telegram_admin(state: &DesktopState) -> Result<(), CommandError> {
    let operator = require_permission(state, "settings.manage")?;
    if !operator.is_superadmin {
        return Err(CommandError::new(
            "DESKTOP_ACCESS_DENIED",
            "Pengaturan notifikasi Telegram hanya dapat diakses Superadmin.",
        ));
    }
    Ok(())
}

/// Konfigurasi notifikasi Telegram (cloud-only); token tidak pernah dikembalikan.
#[tauri::command]
pub async fn desktop_get_telegram_config(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_telegram_admin(&state)?;
    if state.is_app_server_mode() {
        let val = super::sync_client::call_with_refresh(&state, |c| async move {
            c.cloud_action("telegram/config-get", json!({})).await
        })
        .await?;
        return Ok(val.get("data").cloned().unwrap_or(Value::Null));
    }
    let turso = state.get_turso_client()?;
    super::telegram::get_config(&turso).await
}

/// Simpan konfigurasi Telegram. Draft berbentuk `TelegramConfigDraft`.
#[tauri::command]
pub async fn desktop_save_telegram_config(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_telegram_admin(&state)?;
    if state.is_app_server_mode() {
        let draft_c = draft.clone();
        let val = super::sync_client::call_with_refresh(&state, |c| {
            let d = draft_c.clone();
            async move { c.cloud_action("telegram/config-save", d).await }
        })
        .await?;
        return Ok(val.get("data").cloned().unwrap_or(Value::Null));
    }
    let turso = state.get_turso_client()?;
    super::telegram::save_config(&turso, &draft).await
}

/// Grup yang terlihat bot dalam 24 jam terakhir. `botToken` kosong = token tersimpan.
#[tauri::command]
pub async fn desktop_find_telegram_groups(
    state: State<'_, DesktopState>,
    bot_token: String,
) -> Result<Value, CommandError> {
    require_telegram_admin(&state)?;
    let turso = state.get_turso_client()?;
    super::telegram::find_groups(&turso, &state.http, &bot_token).await
}

/// Kirim pesan uji ke satu grup. `input` = `{ bidang, chatId, botToken }`.
#[tauri::command]
pub async fn desktop_send_telegram_test(
    state: State<'_, DesktopState>,
    input: Value,
) -> Result<Value, CommandError> {
    require_telegram_admin(&state)?;
    let turso = state.get_turso_client()?;
    super::telegram::send_test(&turso, &state.http, &input).await
}

/// Satu siklus pengirim Telegram, dipanggil `AutoTelegramRunner` dari setiap
/// sesi yang login: isi dan tujuan pesan sepenuhnya diatur Superadmin.
#[tauri::command]
pub async fn desktop_drain_telegram(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_session(&state)?;
    if state.is_app_server_mode() {
        let val = super::sync_client::call_with_refresh(&state, |c| async move {
            c.cloud_action("telegram/drain", json!({})).await
        })
        .await?;
        return Ok(val.get("data").cloned().unwrap_or(Value::Null));
    }
    let client_id = super::sync::ensure_client_id(&state)?;
    let turso = state.get_turso_client()?;
    super::telegram::drain(&turso, &state.http, &client_id).await
}

/// Baca daftar akun jebakan (Canary) dan 20 kejadian keamanan terbaru. Superadmin.
#[tauri::command]
pub async fn desktop_get_keamanan_panel(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_superadmin_read_only_allowed(&state)?;
    if state.is_app_server_mode() {
        let val = super::sync_client::call_with_refresh(&state, |c| async move {
            c.cloud_action("keamanan/panel", json!({})).await
        })
        .await?;
        return Ok(val.get("data").cloned().unwrap_or(Value::Null));
    }
    let turso = state.get_turso_client()?;
    super::keamanan_canary::get_panel(&turso).await
}

/// Tambah akun jebakan (Canary). Superadmin.
#[tauri::command]
pub async fn desktop_add_canary_account(
    state: State<'_, DesktopState>,
    username: String,
    catatan: String,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "settings.manage")?;
    wajib_superadmin(&actor)?;
    if state.is_app_server_mode() {
        let u = username.clone();
        let cat = catatan.clone();
        let val = super::sync_client::call_with_refresh(&state, |c| {
            let u2 = u.clone();
            let c2 = cat.clone();
            async move {
                c.cloud_action("keamanan/canary-add", json!({ "username": u2, "catatan": c2 }))
                    .await
            }
        })
        .await?;
        return Ok(val.get("data").cloned().unwrap_or(Value::Null));
    }
    let turso = state.get_turso_client()?;
    super::keamanan_canary::add_canary(&turso, &username, &catatan, &actor.username).await
}

/// Aktifkan atau nonaktifkan akun jebakan (Canary). Superadmin.
#[tauri::command]
pub async fn desktop_toggle_canary_account(
    state: State<'_, DesktopState>,
    username_norm: String,
    aktif: bool,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "settings.manage")?;
    wajib_superadmin(&actor)?;
    if state.is_app_server_mode() {
        let u = username_norm.clone();
        let val = super::sync_client::call_with_refresh(&state, |c| {
            let u2 = u.clone();
            async move {
                c.cloud_action(
                    "keamanan/canary-toggle",
                    json!({ "usernameNorm": u2, "aktif": aktif }),
                )
                .await
            }
        })
        .await?;
        return Ok(val.get("data").cloned().unwrap_or(Value::Null));
    }
    let turso = state.get_turso_client()?;
    super::keamanan_canary::toggle_canary(&turso, &username_norm, aktif).await
}

/// Hapus akun jebakan (Canary). Superadmin.
#[tauri::command]
pub async fn desktop_delete_canary_account(
    state: State<'_, DesktopState>,
    username_norm: String,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "settings.manage")?;
    wajib_superadmin(&actor)?;
    if state.is_app_server_mode() {
        let u = username_norm.clone();
        let val = super::sync_client::call_with_refresh(&state, |c| {
            let u2 = u.clone();
            async move {
                c.cloud_action("keamanan/canary-delete", json!({ "usernameNorm": u2 }))
                    .await
            }
        })
        .await?;
        return Ok(val.get("data").cloned().unwrap_or(Value::Null));
    }
    let turso = state.get_turso_client()?;
    super::keamanan_canary::delete_canary(&turso, &username_norm).await
}

/// Simpan kebijakan blokir total perangkat Android ter-root (`keamanan_blokir_root`). Superadmin.
#[tauri::command]
pub async fn desktop_save_root_block_policy(
    state: State<'_, DesktopState>,
    blokir_root: bool,
) -> Result<Value, CommandError> {
    let actor = require_permission(&state, "settings.manage")?;
    wajib_superadmin(&actor)?;
    if state.is_app_server_mode() {
        return super::sync_client::call_with_refresh(&state, |c| async move {
            c.cloud_action("keamanan/root-policy-save", json!({ "blokirRoot": blokir_root }))
                .await
        })
        .await;
    }
    let turso = state.get_turso_client()?;
    super::keamanan_canary::save_root_block_policy(&turso, blokir_root).await
}

/// Periksa integritas aplikasi (anti-repackaging/Frida) dan indikator root perangkat.
#[tauri::command]
pub fn desktop_get_device_security_status() -> super::anti_tamper::DeviceSecurityStatus {
    akses_publik("status integritas perangkat dibaca sebelum dan sesudah login untuk blokir tamper dan banner root");
    super::anti_tamper::current_security_status()
}

/// Template teks pesan WhatsApp per jenis; string kosong berarti teks bawaan.
#[tauri::command]
pub fn desktop_get_wa_templates(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "notification.view")?;
    super::wa_notification::get_wa_templates(&state)
}

/// Simpan template teks pesan WhatsApp. Ditulis lokal lalu didorong lewat
/// `setting/update`, sehingga terminal offline memakainya saat mengantre.
#[tauri::command]
pub fn desktop_save_wa_templates(
    state: State<'_, DesktopState>,
    templates: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "notification.template")?;
    super::wa_notification::save_wa_templates(&state, &templates)
}

/// Membaca konfigurasi gateway WhatsApp (Cloud-Only via Turso).
#[tauri::command]
pub async fn desktop_get_wa_config(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "notification.view")?;
    state.get_turso_client()?.get_wa_config().await
}

/// Menyimpan konfigurasi gateway WhatsApp (Cloud-Only via Turso).
#[tauri::command]
pub async fn desktop_save_wa_config(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "notification.manage")?;
    let hasil = state.get_turso_client()?.save_wa_config(&draft).await?;

    // Cerminkan sakelarnya ke `setting_gex_system` LOKAL setelah cloud berhasil.
    //
    // Scanner membaca sakelar ini dari SQLite lokal, di dalam transaksinya
    // sendiri. Tanpa langkah ini, menyalakan sakelar lalu langsung memindai
    // tidak menghasilkan apa-apa: nilai barunya masih menunggu pull berikutnya,
    // dan tidak ada apa pun di layar yang mengatakan begitu.
    //
    // Urutannya menentukan. Cloud ditulis LEBIH DULU dan tulisan lokal hanya
    // menyusul kalau cloud berhasil — perangkat tidak boleh mulai mengantre
    // pesan ke nomor wali atas dasar sakelar yang gagal tersimpan bagi orang
    // lain.
    super::wa_notification::mirror_wa_switches_local(
        &state,
        &super::wa_notification::parse_wa_switches(&draft),
    )?;

    Ok(hasil)
}

/// Menampilkan daftar kasus Bimbingan Konseling (BK, Cloud-Only).
#[tauri::command]
pub async fn desktop_list_counseling_cases(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: Option<String>,
    status: Option<String>,
    kategori: Option<String>,
    id_siswa: Option<String>,
    search: Option<String>,
    limit: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.view")?;
    state
        .get_turso_client()?
        .list_counseling_cases(
            id_tahun_ajaran.as_deref(),
            status.as_deref(),
            kategori.as_deref(),
            id_siswa.as_deref(),
            search.as_deref(),
            limit,
        )
        .await
}

/// Mengambil detail kasus BK beserta seluruh riwayat sesi konseling (Cloud-Only).
#[tauri::command]
pub async fn desktop_get_counseling_case(
    state: State<'_, DesktopState>,
    id_kasus: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.view")?;
    state
        .get_turso_client()?
        .get_counseling_case(&id_kasus)
        .await
}

/// Membuat kasus BK baru untuk siswa (Cloud-Only).
#[tauri::command]
pub async fn desktop_create_counseling_case(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "counseling.manage")?;
    state
        .get_turso_client()?
        .create_counseling_case(&draft, &operator.username)
        .await
}

/// Memperbarui informasi kasus BK (Cloud-Only).
#[tauri::command]
pub async fn desktop_update_counseling_case(
    state: State<'_, DesktopState>,
    id_kasus: String,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.manage")?;
    state
        .get_turso_client()?
        .update_counseling_case(&id_kasus, &draft)
        .await
}

/// Menghapus kasus BK beserta seluruh sesi terkait (Cloud-Only, Izin Sensitif).
#[tauri::command]
pub async fn desktop_delete_counseling_case(
    state: State<'_, DesktopState>,
    id_kasus: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.delete")?;
    state
        .get_turso_client()?
        .delete_counseling_case(&id_kasus)
        .await
}

/// Menambahkan catatan sesi konseling baru pada kasus BK (Cloud-Only).
#[tauri::command]
pub async fn desktop_add_counseling_session(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "counseling.manage")?;
    state
        .get_turso_client()?
        .add_counseling_session(&draft, &operator.username)
        .await
}

/// Menghapus satu sesi konseling pada kasus BK (Cloud-Only, Izin Sensitif).
#[tauri::command]
pub async fn desktop_delete_counseling_session(
    state: State<'_, DesktopState>,
    id_sesi: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.delete")?;
    state
        .get_turso_client()?
        .delete_counseling_session(&id_sesi)
        .await
}

pub const PORTAL_WALI_BK_KEY: &str = "portal_wali_bk";

fn counseling_portal_get_inner(state: &DesktopState) -> Result<Value, CommandError> {
    use rusqlite::OptionalExtension as _;
    let connection = storage::database(&state.data_dir)?;
    let val: Option<String> = connection
        .query_row(
            "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
            rusqlite::params![PORTAL_WALI_BK_KEY],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
    Ok(json!({
        "portal_wali_bk": val.is_some_and(|v| v.trim().eq_ignore_ascii_case("true")),
    }))
}

fn counseling_portal_save_inner(
    state: &DesktopState,
    aktif: bool,
) -> Result<Value, CommandError> {
    let client_id = sync::ensure_client_id(state)?;
    let mut connection = storage::database(&state.data_dir)?;
    let transaction = connection
        .transaction()
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
    super::nilai_akhir::tulis_setting(
        &transaction,
        &client_id,
        PORTAL_WALI_BK_KEY,
        if aktif { "true" } else { "false" },
    )?;
    transaction
        .commit()
        .map_err(|e| CommandError::new("DB_ERROR", e.to_string()))?;
    Ok(json!({ "sukses": true, "portal_wali_bk": aktif }))
}

/// Membaca status sakelar halaman Bimbingan Konseling di Portal Wali.
#[tauri::command]
pub fn desktop_counseling_get_portal(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.view")?;
    counseling_portal_get_inner(&state)
}

/// Membuka atau menutup halaman Bimbingan Konseling di Portal Wali (rute kanonik `setting/update`).
#[tauri::command]
pub fn desktop_counseling_save_portal(
    state: State<'_, DesktopState>,
    aktif: bool,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.manage")?;
    counseling_portal_save_inner(&state, aktif)
}

/// Daftar gelombang PMB (Cloud-Only).
#[tauri::command]
pub async fn desktop_list_pmb_waves(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.view")?;
    state.get_turso_client()?.list_pmb_waves().await
}

/// Membuat atau memperbarui gelombang PMB (Cloud-Only).
#[tauri::command]
pub async fn desktop_save_pmb_wave(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.manage")?;
    state.get_turso_client()?.save_pmb_wave(&draft).await
}

/// Menghapus gelombang PMB yang belum punya pendaftar (Cloud-Only).
#[tauri::command]
pub async fn desktop_delete_pmb_wave(
    state: State<'_, DesktopState>,
    id_gelombang: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.manage")?;
    state
        .get_turso_client()?
        .delete_pmb_wave(&id_gelombang)
        .await
}

/// Daftar calon siswa yang mendaftar lewat situs publik (Cloud-Only).
#[tauri::command]
pub async fn desktop_list_pmb_registrants(
    state: State<'_, DesktopState>,
    id_gelombang: Option<String>,
    status: Option<String>,
    search: Option<String>,
    limit: Option<i64>,
    dapodik: Option<bool>,
    pembayaran: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.view")?;
    state
        .get_turso_client()?
        .list_pmb_registrants(
            id_gelombang.as_deref(),
            status.as_deref(),
            search.as_deref(),
            limit,
            dapodik.unwrap_or(false),
            pembayaran.as_deref(),
        )
        .await
}

/// Detail satu pendaftar beserta daftar berkasnya — tanpa isi berkasnya (Cloud-Only).
#[tauri::command]
pub async fn desktop_get_pmb_registrant(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.view")?;
    state
        .get_turso_client()?
        .get_pmb_registrant(&id_pendaftar)
        .await
}

/// Satu berkas pendaftar beserta isinya, diambil saat benar-benar dibuka (Cloud-Only).
#[tauri::command]
pub async fn desktop_get_pmb_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.view")?;
    state.get_turso_client()?.get_pmb_file(&id_berkas).await
}

/// Mengubah status verifikasi seorang pendaftar (Cloud-Only).
#[tauri::command]
pub async fn desktop_update_pmb_status(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
    status: String,
    catatan: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "pmb.manage")?;
    state
        .get_turso_client()?
        .update_pmb_status(
            &id_pendaftar,
            &status,
            catatan.as_deref(),
            &operator.username,
        )
        .await
}

/// Mencatat pembayaran biaya pendaftaran PMB (Cloud-Only).
#[tauri::command]
pub async fn desktop_confirm_pmb_payment(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
    jumlah: i64,
    tanggal: String,
    metode: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "pmb.manage")?;
    state
        .get_turso_client()?
        .confirm_pmb_payment(&id_pendaftar, jumlah, &tanggal, &metode, &operator.username)
        .await
}

/// Membatalkan pembayaran PMB yang salah dicatat, dengan alasan (Cloud-Only).
#[tauri::command]
pub async fn desktop_cancel_pmb_payment(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
    alasan: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "pmb.manage")?;
    state
        .get_turso_client()?
        .cancel_pmb_payment(&id_pendaftar, &alasan, &operator.username, operator.is_superadmin)
        .await
}

/// Memperpanjang batas bayar biaya pendaftaran PMB (Cloud-Only).
#[tauri::command]
pub async fn desktop_extend_pmb_payment_deadline(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
    batas_bayar: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.manage")?;
    state
        .get_turso_client()?
        .extend_pmb_payment_deadline(&id_pendaftar, &batas_bayar)
        .await
}

/// Menghapus pendaftar beserta berkasnya (Cloud-Only, Izin Sensitif).
#[tauri::command]
pub async fn desktop_delete_pmb_registrant(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.delete")?;
    state
        .get_turso_client()?
        .delete_pmb_registrant(&id_pendaftar)
        .await
}

/// Mengangkat pendaftar yang diterima menjadi siswa aktif.
///
/// Ini SATU-SATUNYA command PMB yang menyentuh data tersinkronisasi, dan ia
/// tidak menulis satu baris pun sendiri: pembuatan siswa diserahkan utuh ke
/// `academic::save_student`, jalur yang sudah teruji dan yang menangani
/// `master_data`, `siswa_data`, baris `id_card`, token QR acak, serta
/// pendaftaran outbox-nya sekaligus. Menulis ulang rangkaian itu di sini adalah
/// tempat lahir siswa hantu tanpa QR.
///
/// Urutannya disengaja: siswanya dibuat LEBIH DULU, barisnya di cloud ditandai
/// sesudahnya. Kalau penandaan gagal, yang tersisa adalah siswa yang sudah ada
/// beserta pendaftar yang masih berstatus `Diterima` — panitia akan mencoba
/// lagi, dan `assert_unique` pada NIS akan menolak duplikatnya. Urutan
/// sebaliknya akan menghasilkan pendaftar yang tercatat `Terdaftar` tanpa siswa
/// mana pun yang mewakilinya, dan tidak ada yang akan mencarinya lagi.
#[tauri::command]
pub async fn desktop_promote_pmb_registrant(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
    id_rombel: String,
    id_shift: Option<i64>,
    angkatan: Option<i64>,
    unit: Option<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.promote")?;
    // Cakupan data nyata: aksi ini membuat baris `master_data` + `siswa_data` +
    // `id_card`. Least privilege berjalan dua arah — jangan meminta izin yang
    // terlalu luas, dan jangan menyembunyikan tulisan berdampak luas di balik
    // izin yang sempit.
    require_permission(&state, "students.manage")?;

    if id_rombel.trim().is_empty() {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Rombel tujuan wajib dipilih sebelum pendaftar diangkat menjadi siswa.",
        ));
    }

    let turso = state.get_turso_client()?;
    let detail = turso.get_pmb_registrant(&id_pendaftar).await?;
    let pendaftar = detail
        .get("pendaftar")
        .cloned()
        .unwrap_or(serde_json::Value::Null);

    let status = pendaftar
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("");
    if status != "Diterima" {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Hanya pendaftar berstatus 'Diterima' yang dapat diangkat menjadi siswa.",
        ));
    }

    let ambil = |kunci: &str| -> Option<String> {
        pendaftar
            .get(kunci)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|nilai| !nilai.is_empty())
            .map(str::to_owned)
    };

    let mut draft = serde_json::json!({
        "nama_lengkap": ambil("nama_lengkap").unwrap_or_default(),
        "nisn": ambil("nisn"),
        "jenis_kelamin": ambil("jenis_kelamin").unwrap_or_else(|| "L".to_owned()),
        "id_rombel": id_rombel.trim(),
        "nama_wali": ambil("nama_wali"),
        "no_whatsapp_wali": ambil("no_whatsapp_wali"),
        "alamat": ambil("alamat"),
        "status": "Aktif",
    });

    if let Some(shift) = id_shift {
        draft["id_shift"] = serde_json::json!(shift);
    }
    if let Some(tahun) = angkatan {
        draft["angkatan"] = serde_json::json!(tahun);
    }
    if let Some(unit) = unit.map(|u| u.trim().to_owned()).filter(|u| !u.is_empty()) {
        draft["unit"] = serde_json::json!(unit);
    }

    let hasil = super::academic::save_student(&state, &draft)?;
    let id_siswa = hasil
        .get("id_siswa")
        .and_then(Value::as_str)
        .or_else(|| hasil.get("id").and_then(Value::as_str))
        .unwrap_or_default()
        .to_owned();

    if id_siswa.is_empty() {
        return Err(CommandError::new(
            "INTERNAL_ERROR",
            "Siswa berhasil dibuat tetapi identitasnya tidak terbaca. Periksa menu Siswa sebelum mencoba lagi.",
        ));
    }

    turso.mark_pmb_registered(&id_pendaftar, &id_siswa).await?;

    Ok(serde_json::json!({ "idSiswa": id_siswa }))
}

/// Data DAPODIK sejumlah siswa untuk halaman Siswa (Cloud-Only, v57).
///
/// `pmb.view`, bukan `students.view`: isinya NIK, No KK, dan penghasilan orang
/// tua, yang hanya boleh dilihat orang yang sudah bisa melihatnya di PMB.
#[tauri::command]
pub async fn desktop_list_student_dapodik(
    state: State<'_, DesktopState>,
    ids: Vec<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.view")?;
    state.get_turso_client()?.list_siswa_dapodik(&ids).await
}

/// Simpan data DAPODIK seorang siswa (Cloud-Only, v57). Butuh `pmb.manage`
/// dan `students.manage` sekaligus, pola yang sama dengan angkat siswa.
#[tauri::command]
pub async fn desktop_save_student_dapodik(
    state: State<'_, DesktopState>,
    id_siswa: String,
    tempat_lahir: Option<String>,
    tanggal_lahir: Option<String>,
    sekolah_asal: Option<String>,
    data: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "pmb.manage")?;
    require_permission(&state, "students.manage")?;
    let masukan = super::siswa_dapodik::validasi_simpan(&serde_json::json!({
        "idSiswa": id_siswa,
        "tempatLahir": tempat_lahir,
        "tanggalLahir": tanggal_lahir,
        "sekolahAsal": sekolah_asal,
        "data": data,
    }))
    .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))?;
    state
        .get_turso_client()?
        .save_siswa_dapodik(&masukan, &operator.username)
        .await
}

/// Kosongkan data DAPODIK seorang siswa (Cloud-Only, v57).
#[tauri::command]
pub async fn desktop_clear_student_dapodik(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "pmb.manage")?;
    require_permission(&state, "students.manage")?;
    state
        .get_turso_client()?
        .clear_siswa_dapodik(&id_siswa, &operator.username)
        .await
}

fn urai_berkas_kiriman(
    jenis: &str,
    nama_file: &str,
    mime: &str,
    konten_base64: &str,
) -> Result<super::berkas_sekolah::BerkasSah, CommandError> {
    super::berkas_sekolah::urai_berkas(jenis, nama_file, mime, konten_base64)
        .map_err(|pesan| CommandError::new("VALIDATION_ERROR", pesan))
}

/// Unggah atau ganti satu berkas pendaftar PMB (Cloud-Only, v59).
#[tauri::command]
pub async fn desktop_save_pmb_file(
    state: State<'_, DesktopState>,
    id_pendaftar: String,
    jenis: String,
    nama_file: String,
    mime: String,
    konten_base64: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.manage")?;
    let berkas = urai_berkas_kiriman(&jenis, &nama_file, &mime, &konten_base64)?;
    super::berkas_sekolah::simpan_berkas_pmb(&state.get_turso_client()?, id_pendaftar.trim(), &berkas).await
}

/// Hapus satu berkas pendaftar PMB (Cloud-Only, v59).
#[tauri::command]
pub async fn desktop_delete_pmb_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.manage")?;
    super::berkas_sekolah::hapus_berkas_pmb(&state.get_turso_client()?, &id_berkas).await
}

/// Daftar berkas seorang siswa tanpa isinya (Cloud-Only, v59). `pmb.view`
/// seperti data DAPODIK siswa: isinya KK dan akta.
#[tauri::command]
pub async fn desktop_list_student_files(
    state: State<'_, DesktopState>,
    id_siswa: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.view")?;
    super::berkas_sekolah::daftar_berkas_siswa(&state.get_turso_client()?, &id_siswa).await
}

/// Satu berkas siswa beserta isinya, diambil saat dibuka (Cloud-Only, v59).
#[tauri::command]
pub async fn desktop_get_student_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.view")?;
    super::berkas_sekolah::ambil_berkas_siswa(&state.get_turso_client()?, &id_berkas).await
}

/// Unggah atau ganti satu berkas siswa (Cloud-Only, v59). Dua izin seperti
/// simpan data DAPODIK siswa.
#[tauri::command]
pub async fn desktop_save_student_file(
    state: State<'_, DesktopState>,
    id_siswa: String,
    jenis: String,
    nama_file: String,
    mime: String,
    konten_base64: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "pmb.manage")?;
    require_permission(&state, "students.manage")?;
    let berkas = urai_berkas_kiriman(&jenis, &nama_file, &mime, &konten_base64)?;
    super::berkas_sekolah::simpan_berkas_siswa(
        &state.get_turso_client()?,
        &id_siswa,
        &berkas,
        &operator.username,
    )
    .await
}

/// Hapus satu berkas siswa (Cloud-Only, v59).
#[tauri::command]
pub async fn desktop_delete_student_file(
    state: State<'_, DesktopState>,
    id_berkas: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "pmb.manage")?;
    require_permission(&state, "students.manage")?;
    super::berkas_sekolah::hapus_berkas_siswa(&state.get_turso_client()?, &id_berkas).await
}

#[cfg(test)]
mod tests_offline_login {
    use super::*;

    /// Regresi: provisioning Mode Database Lokal pernah berhenti dengan
    /// "Alamat database wajib diisi" pada perangkat baru.
    ///
    /// Formulirnya memang tidak menampilkan kolom alamat — mode lokal tidak
    /// punya alamat — sehingga frontend mengirim string kosong. Versi
    /// sebelumnya memeriksa alamat SEBELUM melihat provider, jadi pengguna
    /// diminta mengisi sesuatu yang tidak pernah bisa diisi.
    #[test]
    fn mode_lokal_tidak_menuntut_alamat_saat_provisioning() {
        let directory = tempfile::tempdir().expect("direktori sementara");
        storage::initialize(directory.path()).expect("skema lokal");
        let state = DesktopState {
            server_origin: std::sync::RwLock::new("http://localhost:3000".to_string()),
            offline_max_age_hours: 24,
            data_dir: directory.path().to_path_buf(),
            http: reqwest::Client::new(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };

        let config = resolve_bootstrap_turso_config(
            &state,
            Some(String::new()),
            Some(String::new()),
            Some(turso::DatabaseProvider::LocalFile),
            Some(false),
        )
        .expect("mode lokal harus diterima tanpa alamat");

        assert!(config.provider.is_local_file());
        assert!(!config.requires_auth_token());
        assert_eq!(
            config.local_file_path().expect("lokasi hub"),
            state.local_hub_path(),
            "lokasi hub bawaan harus sama dengan yang dipakai set_database_config"
        );
    }

    /// Provider selain lokal TETAP menuntut alamat: perangkat yang belum
    /// dikonfigurasi tidak punya database untuk diperiksa.
    #[test]
    fn provider_remote_tetap_menuntut_alamat() {
        let directory = tempfile::tempdir().expect("direktori sementara");
        storage::initialize(directory.path()).expect("skema lokal");
        let state = DesktopState {
            server_origin: std::sync::RwLock::new("http://localhost:3000".to_string()),
            offline_max_age_hours: 24,
            data_dir: directory.path().to_path_buf(),
            http: reqwest::Client::new(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };

        let error = resolve_bootstrap_turso_config(
            &state,
            Some(String::new()),
            None,
            Some(turso::DatabaseProvider::Turso),
            None,
        )
        .expect_err("Turso tanpa alamat harus ditolak");
        assert_eq!(error.code, "TURSO_NOT_CONFIGURED");
    }

    fn operator(totp_enabled: bool) -> OperatorUser {
        OperatorUser {
            id: 7,
            kode_operator: "OP-007".into(),
            nama_operator: "Operator Uji".into(),
            username: "operator.uji".into(),
            role: "Operator".into(),
            role_id: 2,
            role_key: "operator".into(),
            is_superadmin: false,
            permissions: vec!["sync.view".into()],
            permission_revision: 1,
            require_scan_photo: false,
            require_scan_ip_allowlist: false,
            id_karyawan: None,
            totp_enabled,
            require_totp: false,
            password_fingerprint: String::new(),
            login_at: None,
        }
    }

    /// Jalur offline hanya memeriksa username + password. Tanpa gerbang ini,
    /// perangkat yang punya cache offline menjadi cara termudah melewati 2FA.
    #[test]
    fn akun_ber_2fa_ditolak_pada_jalur_offline() {
        let error = assert_offline_login_allowed(&operator(true)).expect_err("harus ditolak");
        assert_eq!(error.code, "TOTP_REQUIRED_ONLINE");
    }

    /// Temuan A2-16: role yang mewajibkan 2FA juga wajib ditolak di jalur
    /// offline walau `totp_enabled` masih `false`, supaya operator belum daftar
    /// 2FA tidak bisa memintas kewajiban role lewat cache offline.
    #[test]
    fn akun_wajib_2fa_ditolak_pada_jalur_offline() {
        let mut wajib = operator(false);
        wajib.require_totp = true;
        let error = assert_offline_login_allowed(&wajib).expect_err("harus ditolak");
        assert_eq!(error.code, "TOTP_REQUIRED_ONLINE");
    }

    #[test]
    fn akun_tanpa_2fa_tetap_boleh_masuk_offline() {
        assert!(assert_offline_login_allowed(&operator(false)).is_ok());
    }

    /// Kode penolakannya WAJIB berbeda dari ketiga kode 2FA jalur online.
    /// Ketiganya sudah punya penanganan khusus di frontend — memakai kode yang
    /// sama akan memunculkan layar "masukkan kode" yang tidak akan pernah bisa
    /// diselesaikan pengguna selama perangkatnya offline.
    /// Frontend menyalakan layar "masukkan kode" dengan MENCOCOKKAN TEKS pesan
    /// (`desktop-session-store.ts`), bukan kode error. Pesan penolakan offline
    /// karena itu tidak boleh memuat frasa pemicunya: kalau memuat, pengguna
    /// akan disodori kolom kode yang tidak akan pernah bisa diselesaikan selama
    /// perangkatnya offline.
    #[test]
    fn pesan_offline_tidak_memuat_frasa_pemicu_layar_kode() {
        let error = assert_offline_login_allowed(&operator(true)).expect_err("harus ditolak");
        for frasa in ["aplikasi autentikator", "kode 6 digit"] {
            assert!(
                !error.message.contains(frasa),
                "pesan offline tidak boleh memuat frasa pemicu: {frasa}"
            );
        }
    }

    #[test]
    fn kode_penolakan_offline_tidak_bentrok_dengan_kode_2fa_online() {
        let error = assert_offline_login_allowed(&operator(true)).expect_err("harus ditolak");
        for online_code in ["TOTP_REQUIRED", "TOTP_INVALID", "TOTP_ENROLLMENT_REQUIRED"] {
            assert_ne!(error.code, online_code);
        }
    }
}

#[cfg(test)]
mod tests_alfa_simulated_time {
    use super::resolve_simulated_time;

    /// Pada build RILIS, waktu simulasi ditolak — bukan diabaikan diam-diam.
    ///
    /// `generate_alfa_harian` memakainya menggantikan jam database sepenuhnya,
    /// sehingga pemanggil bisa membuat baris Alfa untuk tanggal lampau maupun
    /// tanggal yang belum terjadi, bertanda `Generate Sistem` sehingga tidak
    /// bisa dibedakan dari hasil otomatis yang sah.
    #[test]
    fn rilis_menolak_waktu_simulasi() {
        let hasil = resolve_simulated_time(Some("2020-01-01 23:59:00".into()), false);
        assert!(hasil.is_err(), "build rilis wajib menolak waktu simulasi");
        assert_eq!(
            hasil.unwrap_err().code,
            "ALFA_SIMULATED_TIME_FORBIDDEN",
            "penolakannya harus punya kode sendiri supaya terbaca pemanggil"
        );
    }

    /// Pemanggil nyata — halaman Pengaturan dan `AutoAlfaRunner` — tidak pernah
    /// mengirim apa pun. Jalur itu WAJIB tetap bekerja di rilis.
    #[test]
    fn rilis_menerima_pemanggilan_tanpa_waktu() {
        assert_eq!(resolve_simulated_time(None, false).unwrap(), None);
        // String kosong diperlakukan sama dengan tidak dikirim: sebagian klien
        // mengirim field kosong alih-alih menghilangkannya, dan menolaknya akan
        // mematikan Generate Alfa otomatis pada klien tersebut.
        assert_eq!(
            resolve_simulated_time(Some("   ".into()), false).unwrap(),
            None
        );
    }

    /// Pada build pengembangan ia tetap tersedia, apa adanya.
    #[test]
    fn debug_meneruskan_waktu_simulasi() {
        assert_eq!(
            resolve_simulated_time(Some("2026-03-01 20:00:00".into()), true).unwrap(),
            Some("2026-03-01 20:00:00".to_string())
        );
    }
}

#[cfg(test)]
mod tests_gabung_antrean_wa {
    use super::gabung_antrean_wa;
    use serde_json::json;

    fn baris(id: &str, status: &str) -> serde_json::Value {
        json!({ "id_notifikasi": id, "status": status })
    }

    /// Baris lokal yang belum terkirim muncul, dan tidak menggandakan cloud.
    ///
    /// Sebuah baris bisa hadir di keduanya bila push-nya berhasil tepat di
    /// antara dua bacaan. Menampilkannya dua kali akan terbaca sebagai dua
    /// pesan ke nomor wali yang sama.
    #[test]
    fn menggabung_tanpa_menggandakan() {
        let lokal = json!({ "items": [baris("n-lokal", "Menunggu"), baris("n-dobel", "Menunggu")] });
        let cloud = json!({ "items": [baris("n-dobel", "Terkirim"), baris("n-cloud", "Terkirim")] });

        let hasil = gabung_antrean_wa(&lokal, &cloud);
        let ids: Vec<&str> = hasil["items"]
            .as_array()
            .expect("items")
            .iter()
            .map(|b| b["id_notifikasi"].as_str().unwrap_or_default())
            .collect();

        assert_eq!(ids, vec!["n-lokal", "n-dobel", "n-cloud"]);
        // Yang menang adalah versi LOKAL, karena ia yang belum terkirim dan
        // karenanya menggambarkan keadaan perangkat ini apa adanya.
        assert_eq!(hasil["items"][1]["status"], "Menunggu");
    }

    /// Cloud kosong tidak boleh menelan antrean lokal, dan sebaliknya.
    #[test]
    fn salah_satu_kosong_tetap_utuh() {
        let isi = json!({ "items": [baris("n-1", "Menunggu")] });
        let kosong = json!({ "items": [] });

        assert_eq!(
            gabung_antrean_wa(&isi, &kosong)["items"]
                .as_array()
                .map(Vec::len),
            Some(1)
        );
        assert_eq!(
            gabung_antrean_wa(&kosong, &isi)["items"]
                .as_array()
                .map(Vec::len),
            Some(1)
        );
        // Bentuk yang tidak dikenali diperlakukan sebagai kosong, bukan panik.
        assert_eq!(
            gabung_antrean_wa(&json!({}), &json!(null))["items"]
                .as_array()
                .map(Vec::len),
            Some(0)
        );
    }
}

// ── Modul nilai akademik (v28) ────────────────────────────────────────────
//
// Berbeda dari command PMB yang cloud-only: keempat command di bawah menulis
// ke SQLite LOKAL dan mendaftarkan event outbox, sehingga bekerja penuh tanpa
// jaringan. Guru menilai di kelas, dan kelas tidak selalu punya sinyal.

/// Daftar penilaian satu semester; rombel, mapel, dan jenis opsional.
#[tauri::command]
pub fn desktop_list_assessments(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: Option<String>,
    id_mapel: Option<String>,
    jenis: Option<String>,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.view")?;
    let id_guru_cakupan = match super::grades::id_guru_cakupan_baca(&operator) {
        None => None,
        Some(None) => return Ok(serde_json::json!({ "items": [] })),
        Some(Some(id)) => Some(id),
    };
    super::grades::list_assessments(
        &state,
        &id_tahun_ajaran,
        &semester,
        id_rombel.as_deref(),
        id_mapel.as_deref(),
        jenis.as_deref(),
        id_guru_cakupan.as_deref(),
    )
}

/// Satu penilaian beserta skor seluruh siswa rombelnya.
#[tauri::command]
pub fn desktop_get_assessment(
    state: State<'_, DesktopState>,
    id_penilaian: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.view")?;
    super::grades::cakupkan_baca_penilaian(&state, &id_penilaian, &operator)?;
    super::grades::get_assessment(&state, &id_penilaian)
}

/// Membuat atau memperbarui satu penilaian.
#[tauri::command]
pub fn desktop_save_assessment(
    state: State<'_, DesktopState>,
    mut draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.manage")?;
    super::grades::cakupkan_penilaian(&state, &mut draft, &operator)?;
    let periode = (
        draft["id_tahun_ajaran"].as_str().unwrap_or(""),
        draft["semester"].as_str().unwrap_or(""),
    );
    super::grades::tolak_nilai_terkunci(
        &state,
        &operator,
        draft["id_penilaian"].as_str().unwrap_or(""),
        Some(periode),
    )?;
    super::grades::save_assessment(&state, &draft)
}

/// Menyimpan skor satu kelas sekaligus, dalam satu transaksi.
#[tauri::command]
pub fn desktop_save_scores(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.manage")?;
    super::grades::cakupkan_nilai(&state, &draft, &operator)?;
    super::grades::tolak_nilai_terkunci(
        &state,
        &operator,
        draft["id_penilaian"].as_str().unwrap_or(""),
        None,
    )?;
    super::grades::save_scores(&state, &draft)
}

/// Menghapus penilaian beserta seluruh nilainya (Izin Sensitif).
#[tauri::command]
pub fn desktop_delete_assessment(
    state: State<'_, DesktopState>,
    id_penilaian: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.delete")?;
    super::grades::cakupkan_hapus_penilaian(&state, &id_penilaian, &operator)?;
    super::grades::tolak_nilai_terkunci(&state, &operator, &id_penilaian, None)?;
    super::grades::delete_assessment(&state, &id_penilaian)
}

/// Jenis penilaian, bobot, Hari Sekolah, dan unit untuk tab Pengaturan Nilai.
#[tauri::command]
pub fn desktop_grade_config(state: State<'_, DesktopState>) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::nilai_akhir::config(&state)
}

/// Mengubah jenis penilaian: izin sensitif, karena bobotnya mengubah nilai
/// akhir seluruh siswa.
#[tauri::command]
pub fn desktop_grade_save_type(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.configure")?;
    super::nilai_akhir::save_type(&state, draft)
}

#[tauri::command]
pub fn desktop_grade_delete_type(
    state: State<'_, DesktopState>,
    id_jenis: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.configure")?;
    super::nilai_akhir::delete_type(&state, &id_jenis)
}

#[tauri::command]
pub fn desktop_grade_save_weights(
    state: State<'_, DesktopState>,
    bobot_kehadiran: Value,
    items: Vec<Value>,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.configure")?;
    super::nilai_akhir::save_weights(&state, bobot_kehadiran, items)
}

#[tauri::command]
pub fn desktop_grade_save_school_days(
    state: State<'_, DesktopState>,
    hari_sekolah: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.configure")?;
    super::nilai_akhir::save_school_days(&state, hari_sekolah)
}

/// Mengunci atau membuka nilai satu tahun ajaran + semester (T-40).
#[tauri::command]
pub fn desktop_grade_set_lock(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    terkunci: bool,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.configure")?;
    super::nilai_akhir::set_lock(&state, &id_tahun_ajaran, &semester, terkunci)
}

/// Menyimpan konfigurasi penilaian & identitas cetak rapor per unit.
#[tauri::command]
pub fn desktop_grade_save_unit_config(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.configure")?;
    super::nilai_akhir::save_unit_config(&state, draft)
}

/// Mengambil daftar Master Tujuan Pembelajaran (TP).
#[tauri::command]
pub fn desktop_grade_list_tp(
    state: State<'_, DesktopState>,
    filter: Option<Value>,
) -> Result<Value, CommandError> {
    require_any_permission(
        &state,
        &[
            "grades.view",
            "grades.manage",
            "grades.configure",
            "teaching_journal.view",
            "teaching_journal.manage",
        ],
    )?;
    super::master_tp::list_master_tp(&state, filter.unwrap_or(Value::Null))
}

/// Menyimpan atau memperbarui satu Tujuan Pembelajaran (TP).
#[tauri::command]
pub fn desktop_grade_save_tp(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.manage", "grades.configure"])?;
    super::master_tp::save_master_tp(&state, &operator, draft)
}

/// Menghapus Tujuan Pembelajaran (TP) yang belum dipakai penilaian.
#[tauri::command]
pub fn desktop_grade_delete_tp(
    state: State<'_, DesktopState>,
    id_tp: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.manage", "grades.configure"])?;
    super::master_tp::delete_master_tp(&state, &operator, &id_tp)
}

/// Menyalin Master TP dari periode lain ke periode target.
#[tauri::command]
pub fn desktop_grade_copy_tp(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.manage", "grades.configure"])?;
    super::master_tp::copy_master_tp(&state, &operator, draft)
}

/// Mengimpor batch Master TP dari Excel/CSV.
#[tauri::command]
pub fn desktop_grade_import_tp(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.manage", "grades.configure"])?;
    super::master_tp::import_master_tp(&state, &operator, draft)
}

/// Mengambil matriks ceklis formatif per TP untuk satu kelas × mapel × semester.
#[tauri::command]
pub fn desktop_grade_list_formative(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: String,
    id_mapel: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.view")?;
    super::intrakurikuler::list_formative(
        &state,
        &operator,
        &id_tahun_ajaran,
        &semester,
        &id_rombel,
        &id_mapel,
    )
}

/// Menyimpan batch ceklis formatif per TP.
#[tauri::command]
pub fn desktop_grade_save_formative(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.manage")?;
    super::intrakurikuler::save_formative(&state, &operator, draft)
}

/// Mengambil workspace nilai akhir + deskripsi otomatis/manual per kelas × mapel.
#[tauri::command]
pub fn desktop_grade_class_workspace(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: String,
    id_mapel: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.view")?;
    super::intrakurikuler::class_workspace(
        &state,
        &operator,
        &id_tahun_ajaran,
        &semester,
        &id_rombel,
        &id_mapel,
    )
}

/// Menyimpan deskripsi capaian kompetensi manual & status verifikasi mapel.
#[tauri::command]
pub fn desktop_grade_save_description(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.manage")?;
    super::intrakurikuler::save_description(&state, &operator, draft)
}

/// Mengambil daftar dimensi, elemen, dan sub-elemen kokurikuler bawaan.
#[tauri::command]
pub fn desktop_grade_cocurricular_dimensions(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    Ok(super::kokurikuler::list_dimensions())
}

/// Mengambil daftar projek kokurikuler (P5) per rombel dan semester.
#[tauri::command]
pub fn desktop_grade_cocurricular_list_projects(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.view")?;
    super::kokurikuler::list_projects(&state, &operator, filter)
}

/// Menyimpan atau memperbarui projek kokurikuler (P5).
#[tauri::command]
pub fn desktop_grade_cocurricular_save_project(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.cocurricular")?;
    super::kokurikuler::save_project(&state, &operator, draft)
}

/// Menghapus projek kokurikuler beserta nilai siswanya.
#[tauri::command]
pub fn desktop_grade_cocurricular_delete_project(
    state: State<'_, DesktopState>,
    id_projek: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.cocurricular")?;
    super::kokurikuler::delete_project(&state, &operator, &id_projek)
}

/// Mengambil matriks siswa dan capaian projek kokurikuler.
#[tauri::command]
pub fn desktop_grade_cocurricular_get_scores(
    state: State<'_, DesktopState>,
    id_projek: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.view")?;
    super::kokurikuler::get_project_scores(&state, &operator, &id_projek)
}

/// Menyimpan batch capaian sub-elemen dan catatan proses kokurikuler.
#[tauri::command]
pub fn desktop_grade_cocurricular_save_scores(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.cocurricular")?;
    super::kokurikuler::save_project_scores(&state, &operator, draft)
}

/// Mengambil daftar master ekstrakurikuler.
#[tauri::command]
pub fn desktop_grade_ekskul_list_master(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::non_intrakurikuler::list_ekskul_master(&state, filter)
}

/// Menyimpan master ekstrakurikuler.
#[tauri::command]
pub fn desktop_grade_ekskul_save_master(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.extracurricular")?;
    super::non_intrakurikuler::save_ekskul_master(&state, &operator, draft)
}

/// Menghapus master ekstrakurikuler yang belum dipakai.
#[tauri::command]
pub fn desktop_grade_ekskul_delete_master(
    state: State<'_, DesktopState>,
    id_ekskul: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.extracurricular")?;
    super::non_intrakurikuler::delete_ekskul_master(&state, &operator, &id_ekskul)
}

/// Mengambil daftar nilai keanggotaan ekstrakurikuler.
#[tauri::command]
pub fn desktop_grade_ekskul_list_scores(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::non_intrakurikuler::list_ekskul_scores(&state, filter)
}

/// Menyimpan batch nilai ekstrakurikuler per rombel.
#[tauri::command]
pub fn desktop_grade_ekskul_save_scores(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.extracurricular")?;
    super::non_intrakurikuler::save_ekskul_scores(&state, &operator, draft)
}

/// Menghapus keanggotaan dan nilai ekstrakurikuler siswa.
#[tauri::command]
pub fn desktop_grade_ekskul_delete_score(
    state: State<'_, DesktopState>,
    id_anggota: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.extracurricular")?;
    super::non_intrakurikuler::delete_ekskul_score(&state, &operator, &id_anggota)
}

/// Mengambil daftar prestasi siswa per rombel dan semester.
#[tauri::command]
pub fn desktop_grade_prestasi_list(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::non_intrakurikuler::list_prestasi(&state, filter)
}

/// Menyimpan data prestasi siswa.
#[tauri::command]
pub fn desktop_grade_prestasi_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["grades.extracurricular", "grades.homeroom", "grades.manage_all"],
    )?;
    super::non_intrakurikuler::save_prestasi(&state, &operator, draft)
}

/// Menghapus data prestasi siswa.
#[tauri::command]
pub fn desktop_grade_prestasi_delete(
    state: State<'_, DesktopState>,
    id_prestasi: String,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["grades.extracurricular", "grades.homeroom", "grades.manage_all"],
    )?;
    super::non_intrakurikuler::delete_prestasi(&state, &operator, &id_prestasi)
}

/// Mengambil daftar nilai PKL SMK per rombel dan semester.
#[tauri::command]
pub fn desktop_grade_pkl_list(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::non_intrakurikuler::list_pkl_smk(&state, filter)
}

/// Menyimpan data PKL SMK siswa.
#[tauri::command]
pub fn desktop_grade_pkl_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.pkl")?;
    super::non_intrakurikuler::save_pkl_smk(&state, &operator, draft)
}

/// Menghapus data PKL SMK siswa.
#[tauri::command]
pub fn desktop_grade_pkl_delete(
    state: State<'_, DesktopState>,
    id_pkl: String,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.pkl")?;
    super::non_intrakurikuler::delete_pkl_smk(&state, &operator, &id_pkl)
}

/// Mengambil daftar data fisik dan kesehatan SD per rombel.
#[tauri::command]
pub fn desktop_grade_fisik_list(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::non_intrakurikuler::list_fisik_sd(&state, filter)
}

/// Menyimpan batch data fisik dan kesehatan SD.
#[tauri::command]
pub fn desktop_grade_fisik_save(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.homeroom", "grades.manage_all"])?;
    super::non_intrakurikuler::save_fisik_sd(&state, &operator, draft)
}

/// Menarik data tinggi dan berat badan terbaru dari UKS pusat (online-only).
#[tauri::command]
pub async fn desktop_grade_fisik_pull_uks(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "uks.view")?;
    let operator = require_any_permission(&state, &["grades.homeroom", "grades.manage_all"])?;
    super::non_intrakurikuler::pull_fisik_dari_uks(&state, &operator, filter).await
}

/// Mengambil workspace konsolidasi wali kelas, leger kehadiran, dan status Rapor Beku.
#[tauri::command]
pub async fn desktop_grade_homeroom_workspace(
    state: State<'_, DesktopState>,
    query: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(
        &state,
        &["grades.homeroom", "grades.view", "grades.manage_all"],
    )?;
    super::rapor_beku::get_homeroom_workspace(&state, &operator, query).await
}

/// Menyimpan batch catatan wali kelas, tanggapan ortu, dan keputusan kenaikan kelas.
#[tauri::command]
pub fn desktop_grade_homeroom_save_notes(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.homeroom", "grades.manage_all"])?;
    super::rapor_beku::save_homeroom_notes(&state, &operator, draft)
}

/// Mengambil ringkasan agregat kasus BK dari server pusat (online-only, tanpa kronologi).
#[tauri::command]
pub async fn desktop_grade_homeroom_bk_summary(
    state: State<'_, DesktopState>,
    query: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "counseling.view")?;
    let operator = require_any_permission(&state, &["grades.homeroom", "grades.manage_all"])?;
    super::rapor_beku::get_bk_reference_summary(&state, &operator, query).await
}

/// Membekukan rapor satu rombel menjadi snapshot immutable (wajib online).
#[tauri::command]
pub async fn desktop_grade_rapor_freeze(
    state: State<'_, DesktopState>,
    body: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.freeze")?;
    super::rapor_beku::freeze_rapor_rombel(&state, &operator, body).await
}

/// Memublikasikan Rapor Beku ke Portal Wali (wajib online).
#[tauri::command]
pub async fn desktop_grade_rapor_publish(
    state: State<'_, DesktopState>,
    body: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.publish")?;
    super::rapor_beku::publish_rapor_rombel(&state, &operator, body, true).await
}

/// Menarik kembali publikasi Rapor Beku dari Portal Wali (wajib online).
#[tauri::command]
pub async fn desktop_grade_rapor_unpublish(
    state: State<'_, DesktopState>,
    body: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.publish")?;
    super::rapor_beku::publish_rapor_rombel(&state, &operator, body, false).await
}

/// Membuka kunci Rapor Beku khusus Superadmin dengan alasan audit wajib.
#[tauri::command]
pub async fn desktop_grade_rapor_unfreeze(
    state: State<'_, DesktopState>,
    body: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.unfreeze")?;
    super::rapor_beku::unfreeze_rapor_rombel(&state, &operator, body).await
}

/// Mengambil daftar versi Rapor Beku dan log audit rapor.
#[tauri::command]
pub async fn desktop_grade_rapor_snapshots(
    state: State<'_, DesktopState>,
    query: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::rapor_beku::list_rapor_snapshots(&state, query).await
}

/// Pra-validasi (Pre-flight Check) sebelum pembekuan atau ekspor e-Rapor.
#[tauri::command]
pub fn desktop_grade_rapor_preflight(
    state: State<'_, DesktopState>,
    query: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.view", "grades.homeroom", "grades.manage_all"])?;
    super::rapor_beku::get_preflight_rapor(&state, &operator, query)
}

/// Mengambil bundle lengkap rapor (dari Rapor Beku jika ada, atau pratinjau lokal).
#[tauri::command]
pub async fn desktop_grade_rapor_bundle(
    state: State<'_, DesktopState>,
    query: Value,
) -> Result<Value, CommandError> {
    let operator = require_any_permission(&state, &["grades.view", "grades.homeroom", "grades.manage_all"])?;
    super::rapor_beku::get_rapor_bundle(&state, &operator, query).await
}

/// Mengantrekan pengumuman WA terbit rapor ke cloud untuk siswa rombel (wajib online).
#[tauri::command]
pub async fn desktop_grade_rapor_notify_wa(
    state: State<'_, DesktopState>,
    body: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.publish")?;
    super::rapor_beku::notify_wa_rapor_rombel(&state, body).await
}

/// Mengambil daftar profil mapper ekspor e-Rapor (bawaan + kustom).
#[tauri::command]
pub fn desktop_grade_erapor_list_profiles(
    state: State<'_, DesktopState>,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["grades.view", "grades.manage", "grades.erapor_mapper"])?;
    super::erapor_profile::list_erapor_profiles(&state)
}

/// Menyimpan/memperbarui profil mapper ekspor e-Rapor (khusus Superadmin).
#[tauri::command]
pub async fn desktop_grade_erapor_save_profile(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.erapor_mapper")?;
    super::erapor_profile::save_erapor_profile(&state, &operator, draft).await
}

/// Menghapus profil mapper ekspor e-Rapor kustom (khusus Superadmin).
#[tauri::command]
pub fn desktop_grade_erapor_delete_profile(
    state: State<'_, DesktopState>,
    body: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "grades.erapor_mapper")?;
    super::erapor_profile::delete_erapor_profile(&state, &operator, body)
}

/// Rekap nilai akhir satu rombel × mapel × semester, dihitung saat diminta.
#[tauri::command]
pub fn desktop_grade_recap(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: String,
    id_mapel: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::nilai_akhir::recap(&state, &id_tahun_ajaran, &semester, &id_rombel, &id_mapel)
}

/// Bahan ekspor e-Rapor satu rombel × semester (semua mapel berpenilaian).
#[tauri::command]
pub fn desktop_grade_erapor(
    state: State<'_, DesktopState>,
    id_tahun_ajaran: String,
    semester: String,
    id_rombel: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "grades.view")?;
    super::nilai_akhir::erapor(&state, &id_tahun_ajaran, &semester, &id_rombel)
}

/// Mengambil daftar artikel berita (Cloud-Only).
#[tauri::command]
pub async fn desktop_list_articles(
    state: State<'_, DesktopState>,
    status: Option<String>,
    search: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.view")?;
    state
        .get_turso_client()?
        .list_articles(status.as_deref(), search.as_deref(), limit, offset)
        .await
}

/// Mengambil satu detail artikel berita (Cloud-Only).
#[tauri::command]
pub async fn desktop_get_article(
    state: State<'_, DesktopState>,
    id_berita: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.view")?;
    state.get_turso_client()?.get_article(&id_berita).await
}

/// Menyimpan atau memperbarui artikel berita (Cloud-Only).
#[tauri::command]
pub async fn desktop_save_article(
    state: State<'_, DesktopState>,
    draft: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.manage")?;
    state.get_turso_client()?.save_article(&draft).await
}

/// Menghapus artikel berita dari CMS (Cloud-Only, Izin Sensitif).
#[tauri::command]
pub async fn desktop_delete_article(
    state: State<'_, DesktopState>,
    id_berita: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.delete")?;
    state.get_turso_client()?.delete_article(&id_berita).await
}

/// Mengambil key-value konten halaman publik (Cloud-Only).
#[tauri::command]
pub async fn desktop_get_page_content(
    state: State<'_, DesktopState>,
    halaman: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.view")?;
    state.get_turso_client()?.get_page_content(&halaman).await
}

/// Menyimpan konten key-value halaman publik (Cloud-Only).
#[tauri::command]
pub async fn desktop_save_page_content(
    state: State<'_, DesktopState>,
    halaman: String,
    items: Value,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.manage")?;
    state.get_turso_client()?.save_page_content(&halaman, &items).await
}

/// Mengunggah satu foto konten situs publik (Cloud-Only), mengembalikan id-nya.
#[tauri::command]
pub async fn desktop_upload_content_image(
    state: State<'_, DesktopState>,
    data_url: String,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.manage")?;
    let client = state.get_turso_client()?;
    crate::desktop::konten_gambar::simpan(&client, &data_url).await
}

/// Data URL beberapa foto konten untuk pratinjau panel konten (Cloud-Only).
#[tauri::command]
pub async fn desktop_get_content_images(
    state: State<'_, DesktopState>,
    ids: Vec<String>,
) -> Result<Value, CommandError> {
    require_permission(&state, "content.view")?;
    let client = state.get_turso_client()?;
    crate::desktop::konten_gambar::ambil(&client, &ids).await
}

/// Membuka URL eksternal lewat sistem operasi: browser/WhatsApp di Desktop,
/// `Intent.ACTION_VIEW` (tauri-plugin-opener) di Android.
///
/// Cabang Android WAJIB tinggal di berkas kanonik ini, bukan di salinan Mobile:
/// ia pernah ditambahkan langsung ke `mobile/.../commands.rs`, lalu hilang saat
/// `sync-rust-modules.ts` menimpa salinan itu. Tanpa cabang ini seluruh badan
/// fungsi menguap di Android dan command mengembalikan `Ok(())` tanpa membuka
/// apa pun, sehingga tombol "Buka di WhatsApp" diam tanpa pesan galat.
#[tauri::command]
pub fn desktop_open_external_url(
    #[allow(unused_variables)] app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    url: String,
) -> Result<(), CommandError> {
    require_session(&state)?;
    let trimmed = url.trim();
    // `tel:` ikut diizinkan supaya tombol telepon bisa menyerahkan nomornya ke
    // aplikasi panggilan bawaan sistem, bukan ditolak di gerbang ini.
    let diizinkan = ["https://", "http://", "whatsapp://", "tel:"]
        .iter()
        .any(|awalan| trimmed.starts_with(awalan));
    if !diizinkan || trimmed.chars().any(char::is_control) {
        return Err(CommandError::new("INVALID_URL", "Skema URL tidak diizinkan."));
    }

    #[cfg(target_os = "android")]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url(trimmed, None::<&str>)
            .map_err(|e| {
                CommandError::new(
                    "OPEN_FAILED",
                    format!("Tidak ada aplikasi yang bisa membuka tautan ini: {e}"),
                )
            })?;
    }

    // BUKAN `cmd /C start`: cmd.exe menafsirkan `&`, `|`, `^`, dan `%` di URL
    // sebagai perintah, jadi `https://x/&calc` menjalankan program. Handler URL
    // milik shell membuka tautan tanpa melewati parser cmd.
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", trimmed])
            .spawn()
            .map_err(|e| CommandError::new("OPEN_FAILED", format!("Gagal membuka browser: {e}")))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| CommandError::new("OPEN_FAILED", format!("Gagal membuka browser: {e}")))?;
    }
    #[cfg(all(target_os = "linux", not(target_os = "android")))]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| CommandError::new("OPEN_FAILED", format!("Gagal membuka browser: {e}")))?;
    }

    Ok(())
}

/// Mengambil payload Dasbor Eksekutif (/dasbor-eksekutif) sesuai izin dan scope sesi.
#[tauri::command]
pub async fn desktop_get_executive_analytics(
    state: State<'_, DesktopState>,
    filter: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "analytics.dashboard.view")?;
    super::executive_analytics::get_executive_analytics(&state, &operator, filter).await
}

/// Mengambil rincian drill-down sensitif Dasbor Eksekutif dan mencatat audit log.
#[tauri::command]
pub fn desktop_get_executive_drilldown(
    state: State<'_, DesktopState>,
    request: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "analytics.drilldown.sensitive")?;
    super::executive_analytics::get_executive_drilldown(&state, &operator, request)
}

/// Mencatat jejak audit ekspor PDF/XLSX dari Dasbor Eksekutif.
#[tauri::command]
pub fn desktop_log_analytics_export(
    state: State<'_, DesktopState>,
    request: Value,
) -> Result<Value, CommandError> {
    let operator = require_permission(&state, "analytics.export")?;
    super::executive_analytics::log_analytics_export(&state, &operator, request)
}

/// Menyimpan target persentase kehadiran default pada Dasbor Eksekutif.
#[tauri::command]
pub fn desktop_save_analytics_target(
    state: State<'_, DesktopState>,
    target_persen: i64,
) -> Result<Value, CommandError> {
    require_any_permission(&state, &["analytics.scope.all", "settings.manage"])?;
    super::executive_analytics::save_analytics_target(&state, target_persen)
}

#[cfg(test)]
mod tests_password_baru {
    use super::periksa_password_baru;
    use serde_json::Value;

    // Vektor kembar `password-baru.test.ts`.
    const VEKTOR: &str = include_str!("../../../src/lib/validations/password-baru.vektor.json");

    #[test]
    fn password_baru_vektor() {
        let vektor: Value = serde_json::from_str(VEKTOR).expect("vektor terbaca");
        for kasus in vektor["kasus"].as_array().expect("kasus") {
            assert_eq!(
                periksa_password_baru(
                    kasus["lama"].as_str().unwrap_or(""),
                    kasus["baru"].as_str().unwrap_or("")
                ),
                kasus["hasil"].as_str(),
                "{}",
                kasus["baru"]
            );
        }
    }
}

#[cfg(test)]
mod tests_counseling_portal {
    use super::{counseling_portal_get_inner, counseling_portal_save_inner, storage, DesktopState};
    use serde_json::json;

    fn state_uji() -> (tempfile::TempDir, DesktopState) {
        let dir = tempfile::tempdir().expect("tempdir");
        storage::initialize(dir.path()).expect("skema lokal");
        let state = DesktopState {
            server_origin: std::sync::RwLock::new("http://localhost:3000".to_string()),
            offline_max_age_hours: 24,
            data_dir: dir.path().to_path_buf(),
            http: reqwest::Client::new(),
            turso_config: std::sync::RwLock::new(None),
            session: std::sync::Mutex::new(None),
            vault_lock: std::sync::Mutex::new(()),
        };
        (dir, state)
    }

    #[test]
    fn sakelar_portal_wali_bk_masuk_outbox() {
        let (_dir, state) = state_uji();
        assert_eq!(
            counseling_portal_get_inner(&state).expect("get awal")["portal_wali_bk"],
            json!(false)
        );
        counseling_portal_save_inner(&state, true).expect("buka portal");
        assert_eq!(
            counseling_portal_get_inner(&state).expect("get aktif")["portal_wali_bk"],
            json!(true)
        );
        counseling_portal_save_inner(&state, false).expect("tutup portal");
        assert_eq!(
            counseling_portal_get_inner(&state).expect("get nonaktif")["portal_wali_bk"],
            json!(false)
        );

        let connection = storage::database(&state.data_dir).expect("db");
        let (jumlah, payload): (i64, String) = connection
            .query_row(
                "SELECT COUNT(*), MAX(payload_json) FROM desktop_sync_outbox
                 WHERE domain = 'setting' AND entity_key = 'portal_wali_bk';",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("outbox");
        assert_eq!(jumlah, 1);
        assert!(payload.contains("\"false\""), "{payload}");
    }
}

#[cfg(test)]
mod tests_connectivity {
    use super::{connectivity_probe_targets, turso};

    #[test]
    fn turso_config_resolves_to_https_origin() {
        let cfg = turso::TursoConfig::turso(
            "libsql://demo.turso.io".to_string(),
            "token".to_string(),
        );
        assert_eq!(
            connectivity_probe_targets(Some(&cfg)),
            vec!["https://demo.turso.io/".to_string()]
        );
    }

    #[test]
    fn self_hosted_config_resolves_to_configured_url() {
        let cfg = turso::TursoConfig::new(
            "http://192.168.1.10:8080".to_string(),
            String::new(),
            turso::DatabaseProvider::SelfHosted,
            true,
        );
        assert_eq!(
            connectivity_probe_targets(Some(&cfg)),
            vec!["http://192.168.1.10:8080/".to_string()]
        );
    }

    #[test]
    fn local_file_config_returns_empty_targets() {
        let cfg = turso::TursoConfig::new(
            "C:\\temp\\sppg-hub.db".to_string(),
            String::new(),
            turso::DatabaseProvider::LocalFile,
            false,
        );
        assert!(connectivity_probe_targets(Some(&cfg)).is_empty());
    }

    #[test]
    fn unconfigured_state_uses_fallback_probes() {
        let targets = connectivity_probe_targets(None);
        assert_eq!(targets.len(), 2);
        assert!(targets[0].starts_with("https://"));
        assert!(targets[1].starts_with("https://"));
    }
}
