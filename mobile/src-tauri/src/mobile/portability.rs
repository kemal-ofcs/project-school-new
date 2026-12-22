// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/portability.rs`.

//! Portabilitas data: mengeluarkan dan memasukkan kembali berkas hub.
//!
//! Tanpa cloud, tidak ada cadangan otomatis di mana pun — customer sendiri yang
//! memegang datanya. Kalau perangkatnya rusak dan tidak ada jalan mengeluarkan
//! isinya, mode lokal justru kehilangan hal yang dijanjikannya.
//!
//! Tiga hal yang menentukan bentuk modul ini:
//!
//! 1. **"Salin berkas `.db`" bukan backup.** SQLite mode WAL menyimpan transaksi
//!    terbaru di `-wal`, sehingga menyalin berkas utama selagi aplikasi berjalan
//!    menghasilkan cadangan yang diam-diam ketinggalan. `VACUUM INTO` adalah
//!    jawabannya: satu perintah, salinan konsisten dan terpadatkan, tanpa perlu
//!    menutup aplikasi.
//!
//! 2. **Vault TIDAK ikut.** Yang diekspor hanya berkas hub. `mobile-security.db`
//!    memuat vault yang terikat pada `device_id` perangkat ini; memulihkannya ke
//!    perangkat lain justru membawa identitas yang salah. Setelah restore,
//!    pengguna cukup login ulang dan vault terbentuk sendiri.
//!
//! 3. **Restore adalah MENGGANTI, bukan menggabungkan.** Menggabungkan dua
//!    database yang pernah berjalan sendiri-sendiri adalah persoalan tabrakan
//!    constraint, dan itu ditangani skrip promosi terpisah — bukan oleh tombol
//!    pulihkan.

use std::fs;
use std::path::{Path, PathBuf};

use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use argon2::Argon2;
use rusqlite::Connection;
use serde::Serialize;
use zeroize::{Zeroize, Zeroizing};

use super::config::MobileState;
use super::models::CommandError;
use super::sync::CLIENT_SCHEMA_VERSION;

/// Penanda berkas cadangan terenkripsi.
///
/// Ikut sebagai AAD sehingga header tidak bisa ditukar diam-diam dengan header
/// versi lain tanpa membuat dekripsi gagal.
const BACKUP_MAGIC: &[u8; 16] = b"SPPGBACKUPAESv1\0";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
/// Panjang minimum frasa sandi ekspor. Sama dengan `MIN_FRASA` di
/// `DatabaseBackupCard.tsx` (Web/Desktop dan Mobile).
const MIN_FRASA_EKSPOR: usize = 8;

/// Frasa sandi ekspor wajib (temuan T-19): hub memuat hash password,
/// `totp_secret`, dan data pribadi HRIS. Cadangan polos lama tetap bisa
/// dipulihkan; yang ditutup hanya pembuatan yang baru.
fn frasa_ekspor(passphrase: Option<&str>) -> Result<&str, CommandError> {
    passphrase
        .map(str::trim)
        .filter(|value| value.chars().count() >= MIN_FRASA_EKSPOR)
        .ok_or_else(|| {
            CommandError::new(
                "VALIDATION_ERROR",
                format!("Isi frasa sandi cadangan minimal {MIN_FRASA_EKSPOR} karakter."),
            )
        })
}

/// Ukuran maksimum berkas cadangan yang mau dibaca ke memori saat impor.
///
/// Batas yang longgar tetapi terbatas: tanpa ini, sebuah berkas 8 GB yang salah
/// pilih akan mematikan aplikasi lewat kehabisan memori, bukan lewat pesan yang
/// bisa dibaca pengguna.
const MAX_BACKUP_BYTES: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub encrypted: bool,
    /// Lokasi salinan di folder yang benar-benar bisa dibuka pengguna.
    ///
    /// `None` berarti tidak ada folder publik yang menerima tulisan — keadaan
    /// nyata pada Android 10, di mana folder data aplikasi bersifat privat.
    /// Berkasnya tetap ada di `path`, tetapi pengguna tidak akan menemukannya
    /// tanpa bantuan, dan UI wajib menyampaikan itu apa adanya.
    pub public_path: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub schema_version: i64,
    pub table_count: i64,
    pub restored_from: String,
    pub previous_backup: Option<String>,
}

/// Turunkan kunci dari frasa sandi pengguna.
///
/// Sengaja BUKAN dari `device_id` seperti vault: berkas cadangan harus bisa
/// dibuka di perangkat lain — itu justru gunanya.
fn derive_backup_key(passphrase: &str, salt: &[u8]) -> Result<[u8; 32], CommandError> {
    let mut key = [0_u8; 32];
    Argon2::default()
        .hash_password_into(passphrase.as_bytes(), salt, &mut key)
        .map_err(|_| {
            CommandError::new(
                "BACKUP_KEY_FAILED",
                "Kunci enkripsi cadangan tidak dapat dibuat.",
            )
        })?;
    Ok(key)
}

fn hub_path(state: &MobileState) -> Result<PathBuf, CommandError> {
    let config = state.turso_config().ok_or_else(|| {
        CommandError::new(
            "LOCAL_MODE_REQUIRED",
            "Database belum dikonfigurasi pada perangkat ini.",
        )
    })?;
    if !config.provider.is_local_file() {
        return Err(CommandError::new(
            "LOCAL_MODE_REQUIRED",
            "Ekspor dan pemulihan berkas hanya berlaku pada Mode Database Lokal. Pada mode cloud, data induknya berada di server — cadangkan dari sana.",
        ));
    }
    config.local_file_path()
}

/// Salinan konsisten dari database terenkripsi yang sedang berjalan ke SQLite polos
/// sementara untuk dibungkus ke `.sppgbak` ber-passphrase.
fn vacuum_into(source: &Path, destination: &Path) -> Result<(), CommandError> {
    let key_dir = source.parent().unwrap_or_else(|| Path::new("."));
    super::db_key::export_encrypted_to_plain(source, key_dir, destination)
}

fn encrypt_backup(plain: &[u8], passphrase: &str) -> Result<Vec<u8>, CommandError> {
    let mut salt = [0_u8; SALT_LEN];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut salt);
    let mut nonce_bytes = [0_u8; NONCE_LEN];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut nonce_bytes);

    let mut key = derive_backup_key(passphrase, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| CommandError::internal())?;
    key.zeroize();

    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: plain,
                aad: BACKUP_MAGIC,
            },
        )
        .map_err(|_| {
            CommandError::new("BACKUP_FAILED", "Berkas cadangan tidak dapat dienkripsi.")
        })?;

    let mut payload =
        Vec::with_capacity(BACKUP_MAGIC.len() + SALT_LEN + NONCE_LEN + ciphertext.len());
    payload.extend_from_slice(BACKUP_MAGIC);
    payload.extend_from_slice(&salt);
    payload.extend_from_slice(&nonce_bytes);
    payload.extend_from_slice(&ciphertext);
    Ok(payload)
}

fn decrypt_backup(payload: &[u8], passphrase: &str) -> Result<Vec<u8>, CommandError> {
    let header = BACKUP_MAGIC.len() + SALT_LEN + NONCE_LEN;
    if payload.len() <= header {
        return Err(CommandError::new(
            "BACKUP_CORRUPT",
            "Berkas cadangan terenkripsi tidak lengkap.",
        ));
    }
    let salt = &payload[BACKUP_MAGIC.len()..BACKUP_MAGIC.len() + SALT_LEN];
    let nonce_bytes = &payload[BACKUP_MAGIC.len() + SALT_LEN..header];

    let mut key = derive_backup_key(passphrase, salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| CommandError::internal())?;
    key.zeroize();

    cipher
        .decrypt(
            Nonce::from_slice(nonce_bytes),
            Payload {
                msg: &payload[header..],
                aad: BACKUP_MAGIC,
            },
        )
        .map_err(|_| {
            CommandError::new(
                "BACKUP_PASSPHRASE_INVALID",
                "Frasa sandi cadangan tidak sesuai, atau berkasnya sudah rusak.",
            )
        })
}

pub fn is_encrypted_backup(payload: &[u8]) -> bool {
    payload.starts_with(BACKUP_MAGIC)
}

/// Nama berkas cadangan: mudah diurutkan dan tidak pernah bentrok.
fn backup_file_name(encrypted: bool) -> String {
    let stamp = super::storage::now_epoch_seconds();
    let extension = if encrypted { "sppgbak" } else { "db" };
    format!("manajemen-sekolah-{stamp}.{extension}")
}

/// Keluarkan isi database hub ke satu berkas mandiri.
///
/// Frasa sandi kosong menghasilkan berkas SQLite polos — berguna untuk diagnosa
/// karena bisa dibuka di DB Browser, tetapi ia memuat hash password, rahasia
/// TOTP, dan foto absensi. Pemanggil WAJIB memperingatkan penggunanya.
pub fn export_database(
    state: &MobileState,
    passphrase: Option<&str>,
) -> Result<ExportReport, CommandError> {
    // Diperiksa SEBELUM `VACUUM INTO` supaya salinan polos tidak pernah lahir.
    let passphrase = frasa_ekspor(passphrase)?;
    let source = hub_path(state)?;
    if !source.is_file() {
        return Err(CommandError::new(
            "LOCAL_DB_UNAVAILABLE",
            "Berkas database lokal belum terbentuk pada perangkat ini.",
        ));
    }

    let staging_dir = state.data_dir.join("backup-staging");
    fs::create_dir_all(&staging_dir).map_err(|_| {
        CommandError::new(
            "BACKUP_FAILED",
            "Folder sementara cadangan tidak dapat dibuat.",
        )
    })?;

    let plain_path = staging_dir.join("hub-export.db");
    vacuum_into(&source, &plain_path)?;

    let encrypted = true;
    let file_name = backup_file_name(encrypted);
    let output = staging_dir.join(&file_name);

    let plain = Zeroizing::new(fs::read(&plain_path).map_err(|_| {
        CommandError::new("BACKUP_FAILED", "Salinan database tidak dapat dibaca.")
    })?);
    // Salinan polos tidak boleh tertinggal di disk, juga bila enkripsi gagal.
    super::db_key::zero_and_remove_file(&plain_path);
    let payload = encrypt_backup(&plain, passphrase)?;
    let size_bytes = payload.len() as u64;
    fs::write(&output, payload).map_err(|_| {
        CommandError::new("BACKUP_FAILED", "Berkas cadangan tidak dapat ditulis.")
    })?;

    // Salin ke folder yang benar-benar bisa dibuka pengguna. Berkas di folder
    // staging tetap dipertahankan sebagai sumber: pada Android ia satu-satunya
    // salinan yang pasti ada, dan jalur berbagi nanti membacanya dari sana.
    let public_path = super::operational::copy_to_public_dir(&output, &file_name)
        .map(|path| path.to_string_lossy().into_owned());

    Ok(ExportReport {
        path: output.to_string_lossy().into_owned(),
        file_name,
        size_bytes,
        encrypted,
        public_path,
    })
}

/// Periksa apakah berkas benar-benar database hub yang layak dipulihkan.
///
/// Menolak lebih awal jauh lebih baik daripada menimpa data perusahaan dengan
/// berkas yang ternyata bukan database, atau yang skemanya lebih baru daripada
/// yang dipahami aplikasi ini.
fn inspect_candidate(path: &Path) -> Result<(i64, i64), CommandError> {
    let connection = Connection::open(path).map_err(|_| {
        CommandError::new(
            "BACKUP_CORRUPT",
            "Berkas ini bukan database SQLite yang dapat dibuka.",
        )
    })?;

    let integrity: String = connection
        .query_row("PRAGMA integrity_check;", [], |row| row.get(0))
        .map_err(|_| {
            CommandError::new(
                "BACKUP_CORRUPT",
                "Berkas ini bukan database SQLite yang valid.",
            )
        })?;
    if integrity != "ok" {
        return Err(CommandError::new(
            "BACKUP_CORRUPT",
            format!("Database cadangan rusak: {integrity}"),
        ));
    }

    let table_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('master_operator', 'master_data', 'app_role', 'absensi_harian', 'schema_migration');",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);
    if table_count < 5 {
        return Err(CommandError::new(
            "BACKUP_NOT_RECOGNIZED",
            "Berkas ini adalah database SQLite, tetapi bukan database Manajemen Sekolah.",
        ));
    }

    let schema_version: i64 = connection
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migration WHERE version > 0;",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);

    if schema_version > CLIENT_SCHEMA_VERSION {
        return Err(CommandError::new(
            "SCHEMA_VERSION_OUTDATED",
            format!(
                "Berkas cadangan memakai skema versi {schema_version}, sedangkan aplikasi ini hanya mendukung versi {CLIENT_SCHEMA_VERSION}. Perbarui aplikasi lebih dulu agar kolom versi baru tidak hilang."
            ),
        ));
    }

    let total_tables: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);

    Ok((schema_version, total_tables))
}

/// Buang trigger dan view dari berkas cadangan sebelum dipasang (T-51).
///
/// Keduanya kode, bukan data: berkas buatan orang lain bisa membawa trigger
/// yang menaikkan role setiap kali baris operator berubah, atau view
/// `inventory_saldo` dengan rumus lain. `CREATE … IF NOT EXISTS` di
/// `ensure_schema` tidak pernah menimpa yang sudah ada, jadi semuanya dibuang
/// di sini dan baris sentinel negatif dihapus supaya `ensure_schema` berjalan
/// penuh lagi dan memasang versi aslinya. Trigger dibuang lebih dulu karena
/// `DELETE` pada `schema_migration` bisa memicu trigger bawaan berkas.
fn bersihkan_objek_skema(path: &Path) -> Result<usize, CommandError> {
    let rusak = || CommandError::new("BACKUP_CORRUPT", "Berkas cadangan tidak dapat disiapkan.");
    let connection = Connection::open(path).map_err(|_| rusak())?;
    let objek: Vec<(String, String)> = {
        let mut statement = connection
            .prepare("SELECT type, name FROM sqlite_master WHERE type IN ('trigger', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name;")
            .map_err(|_| rusak())?;
        let baris = statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(|_| rusak())?;
        baris.collect::<Result<_, _>>().map_err(|_| rusak())?
    };
    for (jenis, nama) in &objek {
        let kata = if jenis == "trigger" { "TRIGGER" } else { "VIEW" };
        connection
            .execute_batch(&format!("DROP {kata} IF EXISTS \"{}\";", nama.replace('"', "\"\"")))
            .map_err(|_| rusak())?;
    }
    connection
        .execute("DELETE FROM schema_migration WHERE version < 0;", [])
        .map_err(|_| rusak())?;
    Ok(objek.len())
}

/// Ganti berkas hub dengan isi berkas cadangan.
///
/// Berkas lama TIDAK dihapus, melainkan disimpan berdampingan: pemulihan yang
/// salah pilih berkas tidak boleh berarti kehilangan data yang lama.
pub fn import_database(
    state: &MobileState,
    source: &Path,
    passphrase: Option<&str>,
) -> Result<ImportReport, CommandError> {
    let metadata = fs::metadata(source).map_err(|_| {
        CommandError::new("BACKUP_NOT_FOUND", "Berkas cadangan tidak dapat dibaca.")
    })?;
    if metadata.len() > MAX_BACKUP_BYTES {
        return Err(CommandError::new(
            "BACKUP_TOO_LARGE",
            "Ukuran berkas cadangan melebihi batas yang dapat diproses.",
        ));
    }

    let raw = fs::read(source).map_err(|_| {
        CommandError::new("BACKUP_NOT_FOUND", "Berkas cadangan tidak dapat dibaca.")
    })?;

    import_payload(state, &raw, &source.to_string_lossy(), passphrase)
}

/// Pulihkan dari isi berkas yang sudah dibaca WebView.
///
/// Android tidak pernah menyerahkan path sebenarnya kepada halaman web —
/// `<input type="file">` hanya memberi isinya. Jalur ini karena itu WAJIB ada
/// agar pemulihan bisa dilakukan di Mobile, dan ia memakai validasi yang sama
/// persis dengan jalur berbasis path: tidak ada pintu belakang yang lebih
/// longgar hanya karena berkasnya datang dari pemilih berkas.
pub fn import_database_bytes(
    state: &MobileState,
    payload: &[u8],
    label: &str,
    passphrase: Option<&str>,
) -> Result<ImportReport, CommandError> {
    if payload.len() as u64 > MAX_BACKUP_BYTES {
        return Err(CommandError::new(
            "BACKUP_TOO_LARGE",
            "Ukuran berkas cadangan melebihi batas yang dapat diproses.",
        ));
    }
    import_payload(state, payload, label, passphrase)
}

fn import_payload(
    state: &MobileState,
    raw: &[u8],
    label: &str,
    passphrase: Option<&str>,
) -> Result<ImportReport, CommandError> {
    let destination = hub_path(state)?;

    let staging_dir = state.data_dir.join("backup-staging");
    fs::create_dir_all(&staging_dir).map_err(|_| {
        CommandError::new(
            "BACKUP_FAILED",
            "Folder sementara cadangan tidak dapat dibuat.",
        )
    })?;
    let candidate = staging_dir.join("hub-import.db");
    let _ = fs::remove_file(&candidate);

    if is_encrypted_backup(raw) {
        let passphrase = passphrase
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| {
                CommandError::new(
                    "BACKUP_PASSPHRASE_REQUIRED",
                    "Berkas cadangan ini terenkripsi. Masukkan frasa sandi yang dipakai saat mengekspornya.",
                )
            })?;
        let plain = Zeroizing::new(decrypt_backup(raw, passphrase)?);
        fs::write(&candidate, plain.as_slice()).map_err(|_| {
            CommandError::new("BACKUP_FAILED", "Berkas cadangan tidak dapat disiapkan.")
        })?;
    } else {
        fs::write(&candidate, raw).map_err(|_| {
            CommandError::new("BACKUP_FAILED", "Berkas cadangan tidak dapat disiapkan.")
        })?;
    }

    let (schema_version, table_count) = inspect_candidate(&candidate)?;
    bersihkan_objek_skema(&candidate)?;

    let encrypted_candidate = staging_dir.join("hub-import.enc.db");
    let _ = fs::remove_file(&encrypted_candidate);
    let key_dir = destination.parent().unwrap_or(&state.data_dir);
    let encrypt_result =
        super::db_key::encrypt_plain_file_into(&candidate, &encrypted_candidate, key_dir);
    super::db_key::zero_and_remove_file(&candidate);
    encrypt_result?;

    // Simpan berkas lama sebelum ditimpa. Pemulihan yang keliru tidak boleh
    // berarti kehilangan data yang sudah ada.
    let previous_backup = if destination.is_file() {
        let stamp = super::storage::now_epoch_seconds();
        let kept = destination.with_extension(format!("pre-restore-{stamp}.db"));
        match fs::rename(&destination, &kept) {
            Ok(()) => Some(kept.to_string_lossy().into_owned()),
            Err(_) => {
                super::db_key::zero_and_remove_file(&encrypted_candidate);
                return Err(CommandError::new(
                    "RESTORE_FAILED",
                    "Database lama tidak dapat diamankan, sehingga pemulihan dibatalkan.",
                ));
            }
        }
    } else {
        None
    };

    // Berkas `-wal`/`-shm` milik database lama tidak boleh tertinggal: keduanya
    // menunjuk database yang sudah tidak ada lagi dan akan merusak berkas baru.
    for suffix in ["-wal", "-shm"] {
        let mut sidecar = destination.clone().into_os_string();
        sidecar.push(suffix);
        let _ = fs::remove_file(PathBuf::from(sidecar));
    }

    if let Err(error) = fs::rename(&encrypted_candidate, &destination) {
        // Kembalikan berkas lama agar perangkat tidak tertinggal tanpa database.
        if let Some(kept) = previous_backup.as_ref() {
            let _ = fs::rename(PathBuf::from(kept), &destination);
        }
        super::db_key::zero_and_remove_file(&encrypted_candidate);
        return Err(CommandError::new(
            "RESTORE_FAILED",
            format!("Database cadangan tidak dapat dipasang: {error}"),
        ));
    }
    super::db_key::invalidate_verified_path(&destination);

    // Hub baru belum diverifikasi: tanpa ini cache proses menganggapnya
    // mutakhir dan trigger/view yang baru dibuang tidak dipasang ulang.
    super::turso::lupakan_skema_terverifikasi();
    // Bersihkan cermin operasional, outbox, cursor tabel, dan snapshot login
    // offline milik database sebelum pemulihan agar antrean lama tidak terdorong
    // menimpa hasil restore dan pull berikutnya membaca penuh isi hub baru.
    super::storage::reset_cloud_linked_data(
        &state.data_dir,
        super::sync::DEVICE_LOCAL_SETTING_KEYS,
    )?;
    if let Ok(mut guard) = state.session.lock() {
        *guard = None;
    }
    super::scanner::reset_jam_acuan();

    Ok(ImportReport {
        schema_version,
        table_count,
        restored_from: label.to_owned(),
        previous_backup,
    })
}

/// Pulihkan cadangan `.sppgbak` terenkripsi saat kunci OS hilang/berubah.
/// Seluruh validasi (`decrypt`, `inspect_candidate`, `bersihkan_objek_skema`)
/// dijalankan SEBELUM berkas terkunci atau kunci OS lama disentuh.
pub fn validate_encrypted_backup_for_recovery(
    data_dir: &Path,
    raw: &[u8],
    passphrase: &str,
) -> Result<(PathBuf, i64, i64), CommandError> {
    if raw.len() as u64 > MAX_BACKUP_BYTES {
        return Err(CommandError::new(
            "BACKUP_TOO_LARGE",
            "Ukuran berkas cadangan melebihi batas yang dapat diproses.",
        ));
    }
    if !is_encrypted_backup(raw) {
        return Err(CommandError::new(
            "BACKUP_PASSPHRASE_REQUIRED",
            "Pemulihan kunci hilang hanya menerima berkas cadangan terenkripsi (.sppgbak).",
        ));
    }
    let trimmed = passphrase.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "BACKUP_PASSPHRASE_REQUIRED",
            "Masukkan frasa sandi yang dipakai saat mengekspor cadangan (.sppgbak).",
        ));
    }
    let staging_dir = data_dir.join("backup-staging");
    fs::create_dir_all(&staging_dir).map_err(|_| {
        CommandError::new(
            "BACKUP_FAILED",
            "Folder sementara cadangan tidak dapat dibuat.",
        )
    })?;
    let candidate = staging_dir.join("hub-recovery-import.db");
    let _ = fs::remove_file(&candidate);
    let plain = Zeroizing::new(decrypt_backup(raw, trimmed)?);
    fs::write(&candidate, plain.as_slice()).map_err(|_| {
        CommandError::new("BACKUP_FAILED", "Berkas cadangan tidak dapat disiapkan.")
    })?;
    match inspect_candidate(&candidate).and_then(|res| {
        bersihkan_objek_skema(&candidate)?;
        Ok(res)
    }) {
        Ok((schema_version, table_count)) => Ok((candidate, schema_version, table_count)),
        Err(err) => {
            super::db_key::zero_and_remove_file(&candidate);
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    /// Database hub minimal yang lolos pemeriksaan `inspect_candidate`.
    fn buat_hub(path: &Path) {
        let connection = Connection::open(path).expect("buka");
        connection
            .execute_batch(
                "CREATE TABLE schema_migration (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT);
                 CREATE TABLE master_operator (id INTEGER PRIMARY KEY, username TEXT);
                 CREATE TABLE master_data (id_unik TEXT PRIMARY KEY, nama TEXT);
                 CREATE TABLE app_role (id INTEGER PRIMARY KEY, role_key TEXT);
                 CREATE TABLE absensi_harian (id INTEGER PRIMARY KEY, tanggal TEXT);
                 INSERT INTO master_data (id_unik, nama) VALUES ('K-1', 'Budi');",
            )
            .expect("skema uji");
        // Versinya diambil dari CLIENT_SCHEMA_VERSION, bukan angka tetap.
        // Angka tetap ikut usang setiap kali skema naik, dan karena
        // inspect_candidate hanya menolak versi yang LEBIH TINGGI, fixture usang
        // tetap lulus sambil diam-diam berhenti menguji batas yang dimaksud.
        connection
            .execute(
                "INSERT INTO schema_migration (version, name, applied_at) VALUES (?1, 'versi-klien', '2026-01-01');",
                [CLIENT_SCHEMA_VERSION],
            )
            .expect("versi skema klien");
    }

    #[test]
    fn berkas_terenkripsi_bolak_balik_utuh() {
        let asli = b"isi database rahasia".to_vec();
        let terenkripsi = encrypt_backup(&asli, "frasa sandi kantor").expect("enkripsi");

        assert!(is_encrypted_backup(&terenkripsi));
        // Isi asli tidak boleh terbaca mentah di dalam berkas.
        assert!(!terenkripsi
            .windows(asli.len())
            .any(|w| w == asli.as_slice()));

        let kembali = decrypt_backup(&terenkripsi, "frasa sandi kantor").expect("dekripsi");
        assert_eq!(kembali, asli);
    }

    #[test]
    fn frasa_sandi_salah_ditolak_dengan_kode_yang_jelas() {
        let terenkripsi = encrypt_backup(b"rahasia", "benar").expect("enkripsi");
        let error = decrypt_backup(&terenkripsi, "salah").expect_err("harus gagal");
        assert_eq!(error.code, "BACKUP_PASSPHRASE_INVALID");
    }

    /// Inti Fase 05: salinan diambil dari database yang SEDANG berjalan, dan
    /// transaksi terakhir tetap ikut. Menyalin berkas utama begitu saja pada
    /// mode WAL akan kehilangan baris terakhir ini.
    #[test]
    fn vacuum_into_menangkap_transaksi_terakhir_pada_mode_wal() {
        let dir = tempdir().expect("dir");
        let hub = dir.path().join("hub.db");
        let connection = super::super::sql_backend::open_local_hub(&hub).expect("buka");
        connection
            .execute_batch(
                "PRAGMA journal_mode = WAL;
                 CREATE TABLE absensi (id INTEGER PRIMARY KEY, nama TEXT);
                 INSERT INTO absensi (nama) VALUES ('lama');",
            )
            .expect("siapkan");

        // Koneksi SENGAJA dibiarkan terbuka: inilah keadaan aplikasi yang hidup.
        connection
            .execute("INSERT INTO absensi (nama) VALUES ('baru');", [])
            .expect("baris terakhir");

        let salinan = dir.path().join("salinan.db");
        vacuum_into(&hub, &salinan).expect("vacuum into");

        let dibaca = Connection::open(&salinan).expect("buka salinan");
        let jumlah: i64 = dibaca
            .query_row("SELECT COUNT(*) FROM absensi;", [], |row| row.get(0))
            .expect("hitung");
        assert_eq!(jumlah, 2, "baris terakhir wajib ikut tersalin");
    }

    #[test]
    fn ekspor_dan_pulihkan_hub_terenkripsi_lintas_kunci_perangkat() {
        let dir_a = tempdir().expect("dir_a");
        let dir_b = tempdir().expect("dir_b");
        let hub_a = dir_a.path().join("sppg-hub.db");
        buat_hub(&hub_a);
        super::super::db_key::invalidate_verified_path(&hub_a);
        super::super::db_key::ensure_encrypted_db(&hub_a, dir_a.path()).expect("enkripsi A");

        let plain_staging = dir_a.path().join("export-plain.db");
        vacuum_into(&hub_a, &plain_staging).expect("ekspor dari hub terenkripsi A");
        let plain_bytes = fs::read(&plain_staging).expect("baca staging");
        super::super::db_key::zero_and_remove_file(&plain_staging);
        let bak_bytes = encrypt_backup(&plain_bytes, "frasa-lintas-perangkat").expect("enkripsi bak");

        let (candidate, schema_ver, _) =
            validate_encrypted_backup_for_recovery(dir_b.path(), &bak_bytes, "frasa-lintas-perangkat")
                .expect("validasi bak di perangkat B");
        assert_eq!(schema_ver, CLIENT_SCHEMA_VERSION);

        let hub_b = dir_b.path().join("sppg-hub.db");
        super::super::db_key::reset_key(dir_b.path()).expect("kunci baru B");
        super::super::db_key::encrypt_plain_file_into(&candidate, &hub_b, dir_b.path())
            .expect("pasang hub B terenkripsi");
        super::super::db_key::zero_and_remove_file(&candidate);

        assert!(
            !super::super::db_key::is_plaintext_sqlite_file(&hub_b).expect("cek header B"),
            "hub B wajib terenkripsi di disk"
        );
        let conn_b = super::super::sql_backend::open_local_hub(&hub_b).expect("buka hub B");
        let nama: String = conn_b
            .query_row("SELECT nama FROM master_data WHERE id_unik = 'K-1';", [], |r| r.get(0))
            .expect("baca data di B");
        assert_eq!(nama, "Budi");
    }

    #[test]
    fn database_asing_ditolak_sebelum_menimpa_apa_pun() {
        let dir = tempdir().expect("dir");
        let asing = dir.path().join("asing.db");
        Connection::open(&asing)
            .expect("buka")
            .execute_batch("CREATE TABLE lain (x INTEGER);")
            .expect("skema asing");

        let error = inspect_candidate(&asing).expect_err("harus ditolak");
        assert_eq!(error.code, "BACKUP_NOT_RECOGNIZED");
    }

    #[test]
    fn ekspor_tanpa_frasa_sandi_ditolak() {
        for kosong in [None, Some(""), Some("   "), Some("1234567"), Some("  1234567  ")] {
            let error = frasa_ekspor(kosong).expect_err("harus ditolak");
            assert_eq!(error.code, "VALIDATION_ERROR");
        }
        assert_eq!(frasa_ekspor(Some(" 12345678 ")).expect("sah"), "12345678");
    }

    #[test]
    fn berkas_bukan_database_ditolak() {
        let dir = tempdir().expect("dir");
        let sampah = dir.path().join("sampah.db");
        fs::write(&sampah, b"ini hanya teks biasa, bukan database").expect("tulis");
        assert!(inspect_candidate(&sampah).is_err());
    }

    /// Cadangan dari aplikasi yang LEBIH BARU wajib ditolak: memulihkannya
    /// berarti membuang kolom yang belum dikenal aplikasi ini.
    #[test]
    fn skema_lebih_baru_ditolak() {
        let dir = tempdir().expect("dir");
        let hub = dir.path().join("hub.db");
        buat_hub(&hub);
        Connection::open(&hub)
            .expect("buka")
            .execute(
                "INSERT INTO schema_migration (version, name, applied_at) VALUES (?1, 'masa depan', '2027-01-01');",
                [CLIENT_SCHEMA_VERSION + 1],
            )
            .expect("versi masa depan");

        let error = inspect_candidate(&hub).expect_err("harus ditolak");
        assert_eq!(error.code, "SCHEMA_VERSION_OUTDATED");
    }

    #[test]
    fn trigger_dan_view_cadangan_dibuang_sebelum_dipasang() {
        let dir = tempdir().expect("dir");
        let hub = dir.path().join("hub.db");
        buat_hub(&hub);
        Connection::open(&hub)
            .expect("buka")
            .execute_batch(
                "CREATE TRIGGER trg_jejak_pintu AFTER UPDATE ON master_operator
                   BEGIN UPDATE app_role SET role_key = 'superadmin'; END;
                 CREATE VIEW inventory_saldo AS SELECT 999 AS stok;
                 CREATE TRIGGER \"aneh\"\"nama\" AFTER DELETE ON schema_migration
                   BEGIN INSERT INTO master_data (id_unik, nama) VALUES ('X', 'X'); END;
                 INSERT INTO schema_migration (version, name, applied_at) VALUES (-2054, 'sentinel', '2026-01-01');",
            )
            .expect("objek asing");

        assert_eq!(bersihkan_objek_skema(&hub).expect("bersih"), 3);

        let connection = Connection::open(&hub).expect("buka ulang");
        let sisa: i64 = connection
            .query_row("SELECT COUNT(*) FROM sqlite_master WHERE type IN ('trigger', 'view');", [], |row| row.get(0))
            .expect("hitung");
        assert_eq!(sisa, 0);
        let sentinel: i64 = connection
            .query_row("SELECT COUNT(*) FROM schema_migration WHERE version < 0;", [], |row| row.get(0))
            .expect("sentinel");
        assert_eq!(sentinel, 0, "sentinel dihapus supaya ensure_schema berjalan penuh");
        // Trigger DELETE asing sudah dibuang sebelum sentinel dihapus.
        let data: Vec<String> = connection
            .prepare("SELECT id_unik FROM master_data ORDER BY id_unik;")
            .expect("siapkan")
            .query_map([], |row| row.get(0))
            .expect("baca")
            .collect::<Result<_, _>>()
            .expect("baris");
        assert_eq!(data, vec!["K-1".to_owned()]);
        assert!(inspect_candidate(&hub).is_ok(), "versi positif tetap utuh");
    }

    #[test]
    fn hub_yang_sah_diterima_dengan_versi_skemanya() {
        let dir = tempdir().expect("dir");
        let hub = dir.path().join("hub.db");
        buat_hub(&hub);

        let (versi, jumlah_tabel) = inspect_candidate(&hub).expect("harus diterima");
        assert_eq!(versi, CLIENT_SCHEMA_VERSION);
        assert!(jumlah_tabel >= 5);
    }
}
