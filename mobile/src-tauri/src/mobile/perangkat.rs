// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/perangkat.rs`.

//! Daftar perangkat terdaftar dan sakelar cabut (audit keamanan Fase 1b, T-18).
//!
//! sqld dan Turso tidak bisa mencabut SATU token: semua perangkat memakai
//! token yang sama. Yang bisa dilakukan aplikasi: setiap perangkat melapor ke
//! tabel cloud-only `perangkat_terdaftar` (kode perangkat dari lisensi, yang
//! berbasis perangkat keras dan tetap sama walau aplikasi dipasang ulang), dan
//! perangkat yang ditandai dicabut menghapus sesi serta vault token-nya sendiri
//! pada siklus sync berikutnya.
//!
//! Batasnya: ini menghentikan orang yang menemukan perangkat hilang, bukan
//! orang yang sudah sempat menyalin token. Untuk itu kunci database diganti
//! (`deploy/README.md`).
//!
//! SQL `SQL_DAFTAR`, `SQL_CABUT`, dan `SQL_PULIHKAN` dieja kembar di
//! `src/lib/validations/perangkat.ts`; tes TS memeriksanya harfiah.

use std::sync::atomic::{AtomicI64, Ordering};

use serde_json::{json, Value};

use super::{config::MobileState, license, models::CommandError, secrets, storage};

pub const SQL_DAFTAR: &str = "SELECT kode_perangkat, nama, platform, operator_terakhir, terakhir_terlihat, status_persetujuan, disetujui_pada, disetujui_oleh, dicabut_pada, dicabut_oleh, alasan_cabut FROM perangkat_terdaftar ORDER BY CASE WHEN dicabut_pada IS NOT NULL THEN 3 WHEN status_persetujuan = 'menunggu' THEN 0 WHEN status_persetujuan = 'disetujui' THEN 1 ELSE 2 END, terakhir_terlihat DESC LIMIT 500;";
pub const SQL_SETUJUI: &str = "UPDATE perangkat_terdaftar SET status_persetujuan = 'disetujui', disetujui_pada = datetime('now', '+7 hours'), disetujui_oleh = ?, dicabut_pada = NULL, dicabut_oleh = NULL, alasan_cabut = NULL WHERE kode_perangkat = ?;";
pub const SQL_TOLAK: &str = "UPDATE perangkat_terdaftar SET status_persetujuan = 'ditolak', dicabut_pada = datetime('now', '+7 hours'), dicabut_oleh = ?, alasan_cabut = ? WHERE kode_perangkat = ?;";
pub const SQL_CABUT: &str = "UPDATE perangkat_terdaftar SET dicabut_pada = datetime('now', '+7 hours'), dicabut_oleh = ?, alasan_cabut = ? WHERE kode_perangkat = ? AND dicabut_pada IS NULL;";
pub const SQL_PULIHKAN: &str = "UPDATE perangkat_terdaftar SET status_persetujuan = 'disetujui', dicabut_pada = NULL, dicabut_oleh = NULL, alasan_cabut = NULL WHERE kode_perangkat = ?;";
const SQL_LAPOR: &str = "INSERT INTO perangkat_terdaftar (kode_perangkat, nama, platform, operator_terakhir, terakhir_terlihat, created_at) VALUES (?, ?, ?, ?, datetime('now', '+7 hours'), datetime('now', '+7 hours')) ON CONFLICT(kode_perangkat) DO UPDATE SET nama = excluded.nama, platform = excluded.platform, operator_terakhir = COALESCE(excluded.operator_terakhir, perangkat_terdaftar.operator_terakhir), terakhir_terlihat = excluded.terakhir_terlihat;";
const SQL_AJUKAN_PERANGKAT: &str = "INSERT INTO perangkat_terdaftar (kode_perangkat, nama, platform, operator_terakhir, terakhir_terlihat, status_persetujuan, created_at) VALUES (?, ?, ?, NULL, datetime('now', '+7 hours'), 'menunggu', datetime('now', '+7 hours')) ON CONFLICT(kode_perangkat) DO UPDATE SET nama = excluded.nama, platform = excluded.platform, terakhir_terlihat = excluded.terakhir_terlihat, status_persetujuan = CASE WHEN perangkat_terdaftar.status_persetujuan = 'disetujui' AND perangkat_terdaftar.dicabut_pada IS NULL THEN 'disetujui' ELSE 'menunggu' END, dicabut_pada = NULL, dicabut_oleh = NULL, alasan_cabut = NULL;";
const SQL_STATUS: &str =
    "SELECT status_persetujuan, dicabut_pada FROM perangkat_terdaftar WHERE kode_perangkat = ? LIMIT 1;";

/// Panjang alasan pencabutan. Sama dengan `ALASAN_CABUT_MIN/MAKS` di
/// `validations/perangkat.ts`.
pub const ALASAN_CABUT_MIN: usize = 3;
pub const ALASAN_CABUT_MAKS: usize = 200;
pub const ALASAN_TOLAK_BAWAAN: &str = "Ditolak oleh Superadmin";
const PENDING_APPROVAL_KEY: &str = "device_approval_pending";

/// Jeda minimum antarlaporan. Siklus sync bisa berjalan tiap beberapa detik;
/// melapor sekali per lima menit cukup, dan itu juga batas waktu sampai
/// perangkat yang dicabut menyadarinya.
const JEDA_LAPOR_DETIK: i64 = 300;
static LAPOR_TERAKHIR: AtomicI64 = AtomicI64::new(0);

/// Reset throttle pelaporan (saat pindah database, login ulang, atau cabut).
pub fn reset_jeda() {
    LAPOR_TERAKHIR.store(0, Ordering::Release);
}

pub fn validasi_alasan(alasan: &str) -> Result<String, CommandError> {
    let alasan = alasan.trim();
    let panjang = alasan.chars().count();
    if !(ALASAN_CABUT_MIN..=ALASAN_CABUT_MAKS).contains(&panjang) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Alasan pencabutan wajib diisi, 3–200 karakter.",
        ));
    }
    Ok(alasan.to_owned())
}

pub fn validasi_alasan_tolak(alasan: Option<&str>) -> Result<String, CommandError> {
    let alasan = alasan.unwrap_or("").trim();
    if alasan.is_empty() {
        return Ok(ALASAN_TOLAK_BAWAAN.to_owned());
    }
    if alasan.chars().count() > ALASAN_CABUT_MAKS {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Alasan penolakan maksimal 200 karakter.",
        ));
    }
    Ok(alasan.to_owned())
}

pub fn sedang_menunggu_persetujuan(state: &MobileState) -> bool {
    storage::get_system_setting(&state.data_dir, PENDING_APPROVAL_KEY)
        .ok()
        .flatten()
        .is_some_and(|v| v == "1")
}

pub fn tandai_menunggu_persetujuan(
    state: &MobileState,
    menunggu: bool,
) -> Result<(), CommandError> {
    storage::set_system_setting(
        &state.data_dir,
        PENDING_APPROVAL_KEY,
        if menunggu { "1" } else { "" },
    )
}

pub fn tolak_jika_menunggu_persetujuan(state: &MobileState) -> Result<(), CommandError> {
    if sedang_menunggu_persetujuan(state) {
        return Err(CommandError::new(
            "DEVICE_PENDING_APPROVAL",
            "Perangkat ini masih menunggu persetujuan Superadmin. Silakan tunggu atau periksa status persetujuan.",
        ));
    }
    Ok(())
}

fn validasi_kode(kode: &str) -> Result<String, CommandError> {
    let kode = kode.trim();
    if kode.is_empty() || kode.chars().count() > 128 {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Kode perangkat tidak valid.",
        ));
    }
    Ok(kode.to_owned())
}

/// Hapus kredensial database dari perangkat ini: vault, salinan lama di
/// `system_settings`, dan konfigurasi di memori. Dipakai tombol reset di
/// Pengaturan dan pencabutan perangkat.
pub fn lupakan_database(state: &MobileState) -> Result<(), CommandError> {
    secrets::clear_turso_config(state)?;
    storage::set_system_setting(&state.data_dir, "turso_database_url", "")?;
    storage::set_system_setting(&state.data_dir, "turso_auth_token", "")?;
    storage::set_system_setting(&state.data_dir, "turso_database_provider", "")?;
    storage::set_system_setting(&state.data_dir, "turso_allow_insecure_transport", "")?;
    storage::set_system_setting(&state.data_dir, PENDING_APPROVAL_KEY, "")?;
    *state
        .turso_config
        .write()
        .map_err(|_| CommandError::internal())? = None;
    *state
        .server_origin
        .write()
        .map_err(|_| CommandError::internal())? = super::config::UNCONFIGURED_ORIGIN.to_owned();
    super::db_key::save_storage_mode_hint(&state.data_dir, "", state.local_hub_path().is_file());
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StatusAksesPerangkat {
    Disetujui,
    Menunggu,
    Ditolak,
    Dicabut,
}

async fn baca_status_klien(
    turso: &super::turso::TursoClient,
    kode: &str,
) -> Result<Option<StatusAksesPerangkat>, CommandError> {
    let row = turso
        .query_one(SQL_STATUS, vec![json!(kode)])
        .await?
        .to_objects()
        .into_iter()
        .next();
    let Some(row) = row else {
        return Ok(None);
    };
    let status_persetujuan = row
        .get("status_persetujuan")
        .and_then(Value::as_str)
        .unwrap_or("disetujui");
    let dicabut = row
        .get("dicabut_pada")
        .and_then(Value::as_str)
        .is_some_and(|text| !text.trim().is_empty());

    if status_persetujuan == "ditolak" {
        Ok(Some(StatusAksesPerangkat::Ditolak))
    } else if dicabut {
        Ok(Some(StatusAksesPerangkat::Dicabut))
    } else if status_persetujuan == "menunggu" {
        Ok(Some(StatusAksesPerangkat::Menunggu))
    } else {
        Ok(Some(StatusAksesPerangkat::Disetujui))
    }
}

fn terapkan_status_akses(
    state: &MobileState,
    status: StatusAksesPerangkat,
) -> Result<(), CommandError> {
    match status {
        StatusAksesPerangkat::Disetujui => {
            let _ = tandai_menunggu_persetujuan(state, false);
            Ok(())
        }
        StatusAksesPerangkat::Menunggu => {
            let _ = tandai_menunggu_persetujuan(state, true);
            Err(CommandError::new(
                "DEVICE_PENDING_APPROVAL",
                "Perangkat ini masih menunggu persetujuan Superadmin.",
            ))
        }
        StatusAksesPerangkat::Ditolak => {
            lepaskan(state);
            Err(CommandError::new(
                "DEVICE_REJECTED",
                "Pengajuan perangkat ini ditolak oleh Superadmin.",
            ))
        }
        StatusAksesPerangkat::Dicabut => {
            lepaskan(state);
            Err(CommandError::new(
                "DEVICE_REVOKED",
                "Perangkat ini telah dicabut oleh Superadmin. Hubungi administrator untuk memulihkannya.",
            ))
        }
    }
}

/// Periksa status persetujuan & pencabutan perangkat SECARA LANGSUNG (tanpa jeda 5 menit).
/// Dipakai saat `desktop_login` online sebelum `secrets::provision` dan sesi
/// terbentuk. Kegagalan jaringan tidak melepaskan perangkat (dikembalikan Ok),
/// kecuali perangkat masih berstatus pending lokal.
pub async fn periksa_diizinkan(
    state: &MobileState,
    turso: &super::turso::TursoClient,
    operator: Option<&str>,
) -> Result<(), CommandError> {
    if turso.is_local() {
        return Ok(());
    }
    let Ok(status) = laporkan_dan_baca_status(state, turso, operator).await else {
        tolak_jika_menunggu_persetujuan(state)?;
        return Ok(());
    };
    LAPOR_TERAKHIR.store(storage::now_epoch_seconds(), Ordering::Release);
    terapkan_status_akses(state, status)
}

/// Tegakkan persetujuan & pencabutan SEBELUM `push_outbox` dan `pull_snapshot` berjalan.
/// Jika `paksa` benar (mis. outbox tidak kosong), throttle 5 menit dilewati
/// supaya perangkat yang baru dicabut tidak sempat mendorong mutasi ke cloud.
pub async fn tegakkan_sebelum_sync(state: &MobileState, paksa: bool) -> Result<(), CommandError> {
    tolak_jika_menunggu_persetujuan(state)?;
    let Some(config) = state.turso_config() else {
        return Ok(());
    };
    if config.provider.is_local_file() {
        return Ok(());
    }
    let sekarang = storage::now_epoch_seconds();
    let terakhir = LAPOR_TERAKHIR.load(Ordering::Acquire);
    if !paksa && sekarang >= terakhir && sekarang - terakhir < JEDA_LAPOR_DETIK {
        return Ok(());
    }
    let Ok(status) = laporkan(state).await else {
        return Ok(());
    };
    LAPOR_TERAKHIR.store(sekarang, Ordering::Release);
    terapkan_status_akses(state, status)
}

/// Laporkan perangkat ini ke cloud dan, bila sudah dicabut/ditolak, lepaskan
/// sesi serta token-nya. Dipanggil di akhir siklus sync atau heartbeat role non-sync.
///
/// Sengaja tidak mengembalikan error, sama seperti `enforce_rbac_revision`:
/// kegagalan jaringan tidak boleh menjatuhkan sync, apalagi menghapus token.
/// Token hanya dihapus ketika cloud menjawab dengan pasti bahwa perangkat ini
/// dicabut atau ditolak.
pub async fn tegakkan(state: &MobileState) {
    let _ = tegakkan_sebelum_sync(state, false).await;
}

async fn laporkan(state: &MobileState) -> Result<StatusAksesPerangkat, CommandError> {
    if state.is_app_server_mode() {
        let res = state.get_sync_client()?.pair_status().await?;
        if let Some(lic) = res.license_text.filter(|s| !s.trim().is_empty()) {
            let _ = storage::set_system_setting(&state.data_dir, license::LICENSE_SETTING_KEY, &lic);
        }
        if let Some(dir) = res.directive_text.filter(|s| !s.trim().is_empty()) {
            let _ = storage::set_system_setting(
                &state.data_dir,
                license::LICENSE_DIRECTIVE_SETTING_KEY,
                &dir,
            );
        }
        return Ok(match res.status.as_str() {
            "ditolak" => StatusAksesPerangkat::Ditolak,
            "dicabut" => StatusAksesPerangkat::Dicabut,
            "menunggu" => StatusAksesPerangkat::Menunggu,
            _ => StatusAksesPerangkat::Disetujui,
        });
    }
    let operator = state.session.lock().ok().and_then(|guard| {
        guard
            .as_ref()
            .map(|session| session.operator.username.clone())
    });
    let turso = state.get_turso_client()?;
    laporkan_dan_baca_status(state, &turso, operator.as_deref()).await
}

async fn laporkan_dan_baca_status(
    state: &MobileState,
    turso: &super::turso::TursoClient,
    operator: Option<&str>,
) -> Result<StatusAksesPerangkat, CommandError> {
    let kode = license::current_device_code(state)?;
    let nama = license::device_name().unwrap_or_default();
    turso
        .query_one(
            SQL_LAPOR,
            vec![
                json!(kode),
                json!(nama),
                json!(std::env::consts::OS),
                json!(operator),
            ],
        )
        .await?;
    Ok(baca_status_klien(turso, &kode)
        .await?
        .unwrap_or(StatusAksesPerangkat::Disetujui))
}

pub(crate) fn lepaskan(state: &MobileState) {
    if let Ok(mut guard) = state.session.lock() {
        *guard = None;
    }
    let _ = lupakan_database(state);
    // Keputusan D (A2-14): bersihkan seluruh cache SQLite operasional &
    // snapshot kredensial offline dari perangkat hilang yang dicabut.
    let _ = storage::reset_cloud_linked_data(&state.data_dir, super::sync::DEVICE_LOCAL_SETTING_KEYS);
    super::turso::lupakan_skema_terverifikasi();
    reset_jeda();
    storage::audit(&state.data_dir, None, "device-revoked", None);
}

pub async fn daftar(state: &MobileState) -> Result<Value, CommandError> {
    let kode_ini = license::current_device_code(state).unwrap_or_default();
    if state.is_app_server_mode() {
        let val = super::sync_client::call_with_refresh(state, |c| async move {
            c.cloud_action("devices/list", json!({})).await
        })
        .await?;
        let baris = val
            .get("devices")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .map(|mut row| {
                if let Some(obj) = row.as_object_mut() {
                    let ini = obj.get("kode_perangkat").and_then(Value::as_str)
                        == Some(kode_ini.as_str());
                    obj.insert("perangkat_ini".to_owned(), json!(ini));
                }
                row
            })
            .collect::<Vec<_>>();
        return Ok(json!(baris));
    }
    let baris = state
        .get_turso_client()?
        .query_one(SQL_DAFTAR, vec![])
        .await?
        .to_objects()
        .into_iter()
        .map(|row| {
            let ini = row.get("kode_perangkat").and_then(Value::as_str) == Some(kode_ini.as_str());
            let mut objek = row.into_iter().collect::<serde_json::Map<_, _>>();
            objek.insert("perangkat_ini".to_owned(), json!(ini));
            Value::Object(objek)
        })
        .collect::<Vec<_>>();
    Ok(json!(baris))
}

pub async fn cabut(
    state: &MobileState,
    oleh: &str,
    kode: &str,
    alasan: &str,
) -> Result<Value, CommandError> {
    let kode = validasi_kode(kode)?;
    let alasan = validasi_alasan(alasan)?;
    if license::current_device_code(state).ok().as_deref() == Some(kode.as_str()) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Perangkat yang sedang Anda pakai tidak bisa dicabut dari sini.",
        ));
    }
    if state.is_app_server_mode() {
        let kode_c = kode.clone();
        let alasan_c = alasan.clone();
        super::sync_client::call_with_refresh(state, |c| {
            let k = kode_c.clone();
            let a = alasan_c.clone();
            async move {
                c.cloud_action("devices/revoke", json!({ "kodePerangkat": k, "alasan": a }))
                    .await
            }
        })
        .await?;
        return Ok(json!({ "sukses": true }));
    }
    let turso = state.get_turso_client()?;
    turso
        .query_one(SQL_CABUT, vec![json!(oleh), json!(alasan), json!(kode)])
        .await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_perangkat",
            tingkat: "tinggi",
            username_target: "",
            pelaku: oleh,
            ip_klien: "",
            perangkat: &kode,
            jalur: "admin",
            ringkasan: &format!("Perangkat dicabut. {alasan}"),
        },
    )
    .await;
    Ok(json!({ "sukses": true }))
}

pub async fn pulihkan(state: &MobileState, kode: &str) -> Result<Value, CommandError> {
    let kode = validasi_kode(kode)?;
    if state.is_app_server_mode() {
        let kode_c = kode.clone();
        super::sync_client::call_with_refresh(state, |c| {
            let k = kode_c.clone();
            async move {
                c.cloud_action("devices/restore", json!({ "kodePerangkat": k }))
                    .await
            }
        })
        .await?;
        return Ok(json!({ "sukses": true }));
    }
    let turso = state.get_turso_client()?;
    turso.query_one(SQL_PULIHKAN, vec![json!(kode)]).await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_perangkat",
            tingkat: "info",
            username_target: "",
            pelaku: "",
            ip_klien: "",
            perangkat: &kode,
            jalur: "admin",
            ringkasan: "Pencabutan perangkat dipulihkan.",
        },
    )
    .await;
    Ok(json!({ "sukses": true }))
}

pub async fn setujui(
    state: &MobileState,
    oleh: &str,
    kode: &str,
) -> Result<Value, CommandError> {
    let kode = validasi_kode(kode)?;
    if state.is_app_server_mode() {
        let kode_c = kode.clone();
        super::sync_client::call_with_refresh(state, |c| {
            let k = kode_c.clone();
            async move {
                c.cloud_action("devices/approve", json!({ "kodePerangkat": k }))
                    .await
            }
        })
        .await?;
        return Ok(json!({ "sukses": true }));
    }
    let turso = state.get_turso_client()?;
    turso
        .query_one(SQL_SETUJUI, vec![json!(oleh), json!(kode)])
        .await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_perangkat",
            tingkat: "info",
            username_target: "",
            pelaku: oleh,
            ip_klien: "",
            perangkat: &kode,
            jalur: "admin",
            ringkasan: "Perangkat disetujui untuk mengakses server.",
        },
    )
    .await;
    Ok(json!({ "sukses": true }))
}

pub async fn tolak(
    state: &MobileState,
    oleh: &str,
    kode: &str,
    alasan: Option<&str>,
) -> Result<Value, CommandError> {
    let kode = validasi_kode(kode)?;
    let alasan = validasi_alasan_tolak(alasan)?;
    if license::current_device_code(state).ok().as_deref() == Some(kode.as_str()) {
        return Err(CommandError::new(
            "VALIDATION_ERROR",
            "Perangkat yang sedang Anda pakai tidak bisa ditolak dari sini.",
        ));
    }
    if state.is_app_server_mode() {
        let kode_c = kode.clone();
        let alasan_c = alasan.clone();
        super::sync_client::call_with_refresh(state, |c| {
            let k = kode_c.clone();
            let a = alasan_c.clone();
            async move {
                c.cloud_action("devices/reject", json!({ "kodePerangkat": k, "alasan": a }))
                    .await
            }
        })
        .await?;
        return Ok(json!({ "sukses": true }));
    }
    let turso = state.get_turso_client()?;
    turso
        .query_one(SQL_TOLAK, vec![json!(oleh), json!(alasan), json!(kode)])
        .await?;
    super::keamanan_canary::catat_kejadian_keamanan(
        &turso,
        super::keamanan_canary::InputKejadianKeamanan {
            id_kejadian: None,
            jenis: "keamanan_perangkat",
            tingkat: "info",
            username_target: "",
            pelaku: oleh,
            ip_klien: "",
            perangkat: &kode,
            jalur: "admin",
            ringkasan: &format!("Pengajuan perangkat ditolak. {alasan}"),
        },
    )
    .await;
    Ok(json!({ "sukses": true }))
}

pub async fn ajukan_perangkat(
    state: &MobileState,
    turso: &super::turso::TursoClient,
) -> Result<(String, String, String), CommandError> {
    let kode = license::current_device_code(state)?;
    let nama = license::device_name().unwrap_or_default();
    turso
        .query_one(
            SQL_AJUKAN_PERANGKAT,
            vec![json!(kode), json!(nama), json!(std::env::consts::OS)],
        )
        .await?;
    let status = match baca_status_klien(turso, &kode).await? {
        Some(StatusAksesPerangkat::Disetujui) => "disetujui",
        _ => "menunggu",
    };
    if status == "menunggu" {
        super::keamanan_canary::catat_kejadian_keamanan(
            turso,
            super::keamanan_canary::InputKejadianKeamanan {
                id_kejadian: Some(&format!("menunggu-{kode}")),
                jenis: "keamanan_perangkat",
                tingkat: "info",
                username_target: "",
                pelaku: "",
                ip_klien: "",
                perangkat: &format!("{kode} ({nama})"),
                jalur: "admin",
                ringkasan: "Perangkat baru menunggu persetujuan Superadmin.",
            },
        )
        .await;
    }
    Ok((status.to_owned(), kode, nama))
}

pub async fn cek_status_persetujuan(state: &MobileState) -> Result<Value, CommandError> {
    let kode = license::current_device_code(state).unwrap_or_default();
    let nama = license::device_name().unwrap_or_default();
    let Some(_) = state.turso_config() else {
        return Ok(json!({
            "status": "belum_terkonfigurasi",
            "kodePerangkat": kode,
            "namaPerangkat": nama,
            "pesan": "Perangkat belum terhubung ke sekolah."
        }));
    };
    if state.is_app_server_mode() {
        let res = state
            .get_sync_client()?
            .pair_status()
            .await
            .map_err(|_| {
                CommandError::new(
                    "PAIRING_SERVER_UNREACHABLE",
                    "Tidak dapat terhubung ke server sekolah. Periksa koneksi internet perangkat Anda.",
                )
            })?;
        let status_str = match res.status.as_str() {
            "disetujui" => {
                tandai_menunggu_persetujuan(state, false)?;
                if let Some(lic) = res.license_text.filter(|s| !s.trim().is_empty()) {
                    let _ = storage::set_system_setting(
                        &state.data_dir,
                        license::LICENSE_SETTING_KEY,
                        &lic,
                    );
                }
                if let Some(dir) = res.directive_text.filter(|s| !s.trim().is_empty()) {
                    let _ = storage::set_system_setting(
                        &state.data_dir,
                        license::LICENSE_DIRECTIVE_SETTING_KEY,
                        &dir,
                    );
                }
                let _ = license::resolve(state).await;
                "disetujui"
            }
            "ditolak" => {
                lepaskan(state);
                "ditolak"
            }
            "dicabut" => {
                lepaskan(state);
                "dicabut"
            }
            _ => {
                tandai_menunggu_persetujuan(state, true)?;
                "menunggu"
            }
        };
        let pesan = match status_str {
            "disetujui" => "Perangkat telah disetujui oleh Superadmin.",
            "ditolak" => "Pengajuan perangkat ditolak oleh Superadmin. Silakan hubungi Superadmin untuk mendapatkan kode koneksi baru.",
            "dicabut" => "Akses perangkat ini telah dicabut oleh Superadmin.",
            _ => "Menunggu persetujuan Superadmin.",
        };
        return Ok(json!({
            "status": status_str,
            "kodePerangkat": kode,
            "namaPerangkat": nama,
            "pesan": pesan
        }));
    }
    let turso = state.get_turso_client()?;
    if turso.is_local() {
        return Ok(json!({
            "status": "disetujui",
            "kodePerangkat": kode,
            "namaPerangkat": nama,
            "pesan": "Perangkat aktif."
        }));
    }
    turso.ensure_schema_current().await.map_err(|_| {
        CommandError::new(
            "PAIRING_SERVER_UNREACHABLE",
            "Tidak dapat terhubung ke server sekolah. Periksa koneksi internet perangkat Anda.",
        )
    })?;
    let status_akses = baca_status_klien(&turso, &kode).await.map_err(|_| {
        CommandError::new(
            "PAIRING_SERVER_UNREACHABLE",
            "Tidak dapat terhubung ke server sekolah. Periksa koneksi internet perangkat Anda.",
        )
    })?;

    let status_str = match status_akses {
        Some(StatusAksesPerangkat::Disetujui) => {
            tandai_menunggu_persetujuan(state, false)?;
            let _ = super::sync::pull_snapshot(state).await;
            let _ = license::resolve(state).await;
            "disetujui"
        }
        Some(StatusAksesPerangkat::Ditolak) => {
            lepaskan(state);
            "ditolak"
        }
        Some(StatusAksesPerangkat::Dicabut) => {
            lepaskan(state);
            "dicabut"
        }
        Some(StatusAksesPerangkat::Menunggu) | None => {
            if status_akses.is_none() && !sedang_menunggu_persetujuan(state) {
                "disetujui"
            } else {
                tandai_menunggu_persetujuan(state, true)?;
                "menunggu"
            }
        }
    };

    let pesan = match status_str {
        "disetujui" => "Perangkat telah disetujui oleh Superadmin.",
        "ditolak" => "Pengajuan perangkat ditolak oleh Superadmin. Silakan hubungi Superadmin untuk mendapatkan kode koneksi baru.",
        "dicabut" => "Akses perangkat ini telah dicabut oleh Superadmin.",
        _ => "Menunggu persetujuan Superadmin.",
    };

    Ok(json!({
        "status": status_str,
        "kodePerangkat": kode,
        "namaPerangkat": nama,
        "pesan": pesan
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vektor yang sama dengan `validations/perangkat.test.ts`.
    #[test]
    fn alasan_cabut_3_sampai_200_karakter() {
        for salah in ["", "  ", "ab", " ab ", &"x".repeat(201)] {
            assert!(validasi_alasan(salah).is_err(), "{salah:?}");
        }
        assert_eq!(validasi_alasan("  HP hilang  ").expect("sah"), "HP hilang");
        assert!(validasi_alasan(&"é".repeat(200)).is_ok());
    }

    #[test]
    fn alasan_tolak_opsional_dan_maks_200_karakter() {
        assert_eq!(validasi_alasan_tolak(None).expect("default"), ALASAN_TOLAK_BAWAAN);
        assert_eq!(validasi_alasan_tolak(Some("   ")).expect("kosong"), ALASAN_TOLAK_BAWAAN);
        assert_eq!(validasi_alasan_tolak(Some("  Bukan perangkat sekolah  ")).expect("isi"), "Bukan perangkat sekolah");
        assert!(validasi_alasan_tolak(Some(&"x".repeat(201))).is_err());
    }
}
