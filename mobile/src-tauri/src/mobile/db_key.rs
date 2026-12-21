// BERKAS INI HASIL SALIN OTOMATIS dari web-desktop oleh
// `mobile/scripts/sync-rust-modules.ts`. JANGAN disunting dengan tangan —
// perubahannya akan tertimpa diam-diam pada sinkronisasi berikutnya.
// Sunting sumbernya: `web-desktop/src-tauri/src/desktop/db_key.rs`.

//! Manajemen kunci enkripsi database lokal (SQLCipher AES-256-CBC + HMAC-SHA512),
//! auto-migrasi zero-data-loss (SQLite polos → SQLCipher), dan provider kripto
//! pure-Rust (`RustCrypto`) agar build Windows x64, macOS, Linux, dan Android
//! ARM64 NDK bebas OpenSSL/Perl/NASM (Fase 4 / K-8 / T-16 / T-22).

use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock, RwLock};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use super::models::CommandError;

const SQLITE_PLAINTEXT_HEADER: &[u8; 16] = b"SQLite format 3\0";
const STORAGE_MODE_HINT_FILE: &str = "storage_mode.json";
#[cfg(any(
    all(not(test), feature = "os-keyring", any(windows, target_os = "macos", target_os = "linux")),
    all(test, any(windows, target_os = "macos"))
))]
const KEYRING_SERVICE: &str = "id.sekolah.manajemen.sqlcipher";
#[cfg(all(not(test), feature = "os-keyring", target_os = "linux"))]
const LINUX_FALLBACK_KEY_FILE: &str = "sqlcipher.fallback.key";

#[cfg(feature = "local-sqlcipher")]
mod crypto_provider {
    use core::ffi::{c_char, c_int, c_void};
    use core::ptr;
    use core::slice;

    use aes::cipher::{generic_array::GenericArray, BlockDecryptMut, BlockEncryptMut, KeyIvInit};
    use aes::Aes256;
    use hmac::{Hmac, Mac};
    use pbkdf2::pbkdf2_hmac;
    use rand_core::{OsRng, RngCore};
    use sha1::Sha1;
    use sha2::{Sha256, Sha512};

    const SQLITE_OK: c_int = 0;
    const SQLITE_ERROR: c_int = 1;

    const SQLCIPHER_DECRYPT: c_int = 0;
    const SQLCIPHER_ENCRYPT: c_int = 1;

    const SQLCIPHER_HMAC_SHA1: c_int = 0;
    const SQLCIPHER_HMAC_SHA256: c_int = 1;
    const SQLCIPHER_HMAC_SHA512: c_int = 2;

    const SQLCIPHER_PBKDF2_HMAC_SHA1: c_int = 0;
    const SQLCIPHER_PBKDF2_HMAC_SHA256: c_int = 1;
    const SQLCIPHER_PBKDF2_HMAC_SHA512: c_int = 2;

    const AES_256_KEY_LEN: usize = 32;
    const AES_BLOCK_LEN: usize = 16;

    /// Representasi `struct sqlcipher_provider` dari `sqlcipher.c`.
    /// Urutan dan tanda tangan 18 field wajib identik dengan ABI C SQLCipher.
    #[repr(C)]
    pub struct SqlcipherProvider {
        pub init: Option<unsafe extern "C" fn() -> c_int>,
        pub shutdown: Option<unsafe extern "C" fn()>,
        pub get_provider_name: Option<unsafe extern "C" fn(ctx: *mut c_void) -> *const c_char>,
        pub add_random: Option<
            unsafe extern "C" fn(ctx: *mut c_void, buffer: *const c_void, length: c_int) -> c_int,
        >,
        pub random: Option<
            unsafe extern "C" fn(ctx: *mut c_void, buffer: *mut c_void, length: c_int) -> c_int,
        >,
        pub hmac: Option<
            unsafe extern "C" fn(
                ctx: *mut c_void,
                algorithm: c_int,
                hmac_key: *const u8,
                key_sz: c_int,
                in_buf: *const u8,
                in_sz: c_int,
                in2_buf: *const u8,
                in2_sz: c_int,
                out: *mut u8,
            ) -> c_int,
        >,
        pub kdf: Option<
            unsafe extern "C" fn(
                ctx: *mut c_void,
                algorithm: c_int,
                pass: *const u8,
                pass_sz: c_int,
                salt: *const u8,
                salt_sz: c_int,
                workfactor: c_int,
                key_sz: c_int,
                key: *mut u8,
            ) -> c_int,
        >,
        pub cipher: Option<
            unsafe extern "C" fn(
                ctx: *mut c_void,
                mode: c_int,
                key: *const u8,
                key_sz: c_int,
                iv: *const u8,
                in_buf: *const u8,
                in_sz: c_int,
                out: *mut u8,
            ) -> c_int,
        >,
        pub get_cipher: Option<unsafe extern "C" fn(ctx: *mut c_void) -> *const c_char>,
        pub get_key_sz: Option<unsafe extern "C" fn(ctx: *mut c_void) -> c_int>,
        pub get_iv_sz: Option<unsafe extern "C" fn(ctx: *mut c_void) -> c_int>,
        pub get_block_sz: Option<unsafe extern "C" fn(ctx: *mut c_void) -> c_int>,
        pub get_hmac_sz: Option<unsafe extern "C" fn(ctx: *mut c_void, algorithm: c_int) -> c_int>,
        pub ctx_init: Option<unsafe extern "C" fn(ctx: *mut *mut c_void) -> c_int>,
        pub ctx_free: Option<unsafe extern "C" fn(ctx: *mut *mut c_void) -> c_int>,
        pub fips_status: Option<unsafe extern "C" fn(ctx: *mut c_void) -> c_int>,
        pub get_provider_version: Option<unsafe extern "C" fn(ctx: *mut c_void) -> *const c_char>,
        pub next: *mut SqlcipherProvider,
    }

    unsafe extern "C" fn provider_name(_ctx: *mut c_void) -> *const c_char {
        c"rustcrypto".as_ptr()
    }

    unsafe extern "C" fn provider_version(_ctx: *mut c_void) -> *const c_char {
        c"1.0.0".as_ptr()
    }

    unsafe extern "C" fn cipher_name(_ctx: *mut c_void) -> *const c_char {
        c"aes-256-cbc".as_ptr()
    }

    unsafe extern "C" fn add_random(
        _ctx: *mut c_void,
        _buffer: *const c_void,
        _length: c_int,
    ) -> c_int {
        SQLITE_OK
    }

    unsafe extern "C" fn fill_random(
        _ctx: *mut c_void,
        buffer: *mut c_void,
        length: c_int,
    ) -> c_int {
        if length == 0 {
            return SQLITE_OK;
        }
        if length < 0 || buffer.is_null() {
            return SQLITE_ERROR;
        }
        let len = length as usize;
        let out = slice::from_raw_parts_mut(buffer.cast::<u8>(), len);
        OsRng.fill_bytes(out);
        SQLITE_OK
    }

    unsafe extern "C" fn get_key_sz(_ctx: *mut c_void) -> c_int {
        AES_256_KEY_LEN as c_int
    }

    unsafe extern "C" fn get_iv_sz(_ctx: *mut c_void) -> c_int {
        AES_BLOCK_LEN as c_int
    }

    unsafe extern "C" fn get_block_sz(_ctx: *mut c_void) -> c_int {
        AES_BLOCK_LEN as c_int
    }

    unsafe extern "C" fn get_hmac_sz(_ctx: *mut c_void, algorithm: c_int) -> c_int {
        match algorithm {
            SQLCIPHER_HMAC_SHA1 => 20,
            SQLCIPHER_HMAC_SHA256 => 32,
            SQLCIPHER_HMAC_SHA512 => 64,
            _ => 0,
        }
    }

    unsafe extern "C" fn ctx_init(ctx: *mut *mut c_void) -> c_int {
        if !ctx.is_null() {
            *ctx = ptr::null_mut();
        }
        SQLITE_OK
    }

    unsafe extern "C" fn ctx_free(_ctx: *mut *mut c_void) -> c_int {
        SQLITE_OK
    }

    unsafe extern "C" fn fips_status(_ctx: *mut c_void) -> c_int {
        0
    }

    unsafe extern "C" fn compute_hmac(
        _ctx: *mut c_void,
        algorithm: c_int,
        hmac_key: *const u8,
        key_sz: c_int,
        in_buf: *const u8,
        in_sz: c_int,
        in2_buf: *const u8,
        in2_sz: c_int,
        out: *mut u8,
    ) -> c_int {
        if key_sz < 0 || in_sz < 0 || in2_sz < 0 || out.is_null() {
            return SQLITE_ERROR;
        }
        let key = if key_sz == 0 {
            &[]
        } else if hmac_key.is_null() {
            return SQLITE_ERROR;
        } else {
            slice::from_raw_parts(hmac_key, key_sz as usize)
        };
        let input = if in_sz == 0 {
            &[]
        } else if in_buf.is_null() {
            return SQLITE_ERROR;
        } else {
            slice::from_raw_parts(in_buf, in_sz as usize)
        };
        let input2 = if in2_sz == 0 {
            &[]
        } else if in2_buf.is_null() {
            return SQLITE_ERROR;
        } else {
            slice::from_raw_parts(in2_buf, in2_sz as usize)
        };

        match algorithm {
            SQLCIPHER_HMAC_SHA1 => {
                let Ok(mut mac) = Hmac::<Sha1>::new_from_slice(key) else {
                    return SQLITE_ERROR;
                };
                mac.update(input);
                if !input2.is_empty() {
                    mac.update(input2);
                }
                let bytes = mac.finalize().into_bytes();
                ptr::copy_nonoverlapping(bytes.as_ptr(), out, bytes.len());
                SQLITE_OK
            }
            SQLCIPHER_HMAC_SHA256 => {
                let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(key) else {
                    return SQLITE_ERROR;
                };
                mac.update(input);
                if !input2.is_empty() {
                    mac.update(input2);
                }
                let bytes = mac.finalize().into_bytes();
                ptr::copy_nonoverlapping(bytes.as_ptr(), out, bytes.len());
                SQLITE_OK
            }
            SQLCIPHER_HMAC_SHA512 => {
                let Ok(mut mac) = Hmac::<Sha512>::new_from_slice(key) else {
                    return SQLITE_ERROR;
                };
                mac.update(input);
                if !input2.is_empty() {
                    mac.update(input2);
                }
                let bytes = mac.finalize().into_bytes();
                ptr::copy_nonoverlapping(bytes.as_ptr(), out, bytes.len());
                SQLITE_OK
            }
            _ => SQLITE_ERROR,
        }
    }

    unsafe extern "C" fn derive_kdf(
        _ctx: *mut c_void,
        algorithm: c_int,
        pass: *const u8,
        pass_sz: c_int,
        salt: *const u8,
        salt_sz: c_int,
        workfactor: c_int,
        key_sz: c_int,
        key: *mut u8,
    ) -> c_int {
        if pass_sz < 0 || salt_sz < 0 || workfactor <= 0 || key_sz <= 0 || key.is_null() {
            return SQLITE_ERROR;
        }
        let pass_slice = if pass_sz == 0 {
            &[]
        } else if pass.is_null() {
            return SQLITE_ERROR;
        } else {
            slice::from_raw_parts(pass, pass_sz as usize)
        };
        let salt_slice = if salt_sz == 0 {
            &[]
        } else if salt.is_null() {
            return SQLITE_ERROR;
        } else {
            slice::from_raw_parts(salt, salt_sz as usize)
        };
        let out = slice::from_raw_parts_mut(key, key_sz as usize);
        let rounds = workfactor as u32;

        match algorithm {
            SQLCIPHER_PBKDF2_HMAC_SHA1 => {
                pbkdf2_hmac::<Sha1>(pass_slice, salt_slice, rounds, out);
                SQLITE_OK
            }
            SQLCIPHER_PBKDF2_HMAC_SHA256 => {
                pbkdf2_hmac::<Sha256>(pass_slice, salt_slice, rounds, out);
                SQLITE_OK
            }
            SQLCIPHER_PBKDF2_HMAC_SHA512 => {
                pbkdf2_hmac::<Sha512>(pass_slice, salt_slice, rounds, out);
                SQLITE_OK
            }
            _ => SQLITE_ERROR,
        }
    }

    unsafe extern "C" fn aes256_cbc_cipher(
        _ctx: *mut c_void,
        mode: c_int,
        key: *const u8,
        key_sz: c_int,
        iv: *const u8,
        in_buf: *const u8,
        in_sz: c_int,
        out: *mut u8,
    ) -> c_int {
        if in_sz == 0 {
            return SQLITE_OK;
        }
        if key_sz != AES_256_KEY_LEN as c_int
            || in_sz < 0
            || (in_sz as usize) % AES_BLOCK_LEN != 0
            || key.is_null()
            || iv.is_null()
            || in_buf.is_null()
            || out.is_null()
        {
            return SQLITE_ERROR;
        }
        let len = in_sz as usize;
        let key_slice = slice::from_raw_parts(key, AES_256_KEY_LEN);
        let iv_slice = slice::from_raw_parts(iv, AES_BLOCK_LEN);
        // `ptr::copy` aman meskipun `in_buf == out` (aliasing pada buffer halaman SQLCipher).
        ptr::copy(in_buf, out, len);
        let data = slice::from_raw_parts_mut(out, len);

        match mode {
            SQLCIPHER_ENCRYPT => {
                let Ok(mut enc) = cbc::Encryptor::<Aes256>::new_from_slices(key_slice, iv_slice)
                else {
                    return SQLITE_ERROR;
                };
                for chunk in data.chunks_exact_mut(AES_BLOCK_LEN) {
                    enc.encrypt_block_mut(GenericArray::from_mut_slice(chunk));
                }
                SQLITE_OK
            }
            SQLCIPHER_DECRYPT => {
                let Ok(mut dec) = cbc::Decryptor::<Aes256>::new_from_slices(key_slice, iv_slice)
                else {
                    return SQLITE_ERROR;
                };
                for chunk in data.chunks_exact_mut(AES_BLOCK_LEN) {
                    dec.decrypt_block_mut(GenericArray::from_mut_slice(chunk));
                }
                SQLITE_OK
            }
            _ => SQLITE_ERROR,
        }
    }

    #[no_mangle]
    pub unsafe extern "C" fn sekolah_sqlcipher_crypto_setup(p: *mut SqlcipherProvider) -> c_int {
        if p.is_null() {
            return SQLITE_ERROR;
        }
        let provider = &mut *p;
        provider.init = None;
        provider.shutdown = None;
        provider.get_provider_name = Some(provider_name);
        provider.add_random = Some(add_random);
        provider.random = Some(fill_random);
        provider.hmac = Some(compute_hmac);
        provider.kdf = Some(derive_kdf);
        provider.cipher = Some(aes256_cbc_cipher);
        provider.get_cipher = Some(cipher_name);
        provider.get_key_sz = Some(get_key_sz);
        provider.get_iv_sz = Some(get_iv_sz);
        provider.get_block_sz = Some(get_block_sz);
        provider.get_hmac_sz = Some(get_hmac_sz);
        provider.ctx_init = Some(ctx_init);
        provider.ctx_free = Some(ctx_free);
        provider.fips_status = Some(fips_status);
        provider.get_provider_version = Some(provider_version);
        provider.next = ptr::null_mut();
        SQLITE_OK
    }

    #[inline(never)]
    pub(crate) fn ensure_crypto_provider_linked() {
        core::hint::black_box(sekolah_sqlcipher_crypto_setup as *const () as usize);
    }
}

#[cfg(feature = "local-sqlcipher")]
pub(crate) use crypto_provider::ensure_crypto_provider_linked;

/// Kunci raw 256-bit untuk SQLCipher yang otomatis di-zeroize saat di-drop.
#[derive(Clone)]
pub struct DbKey(Zeroizing<[u8; 32]>);

impl std::fmt::Debug for DbKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("DbKey([REDACTED])")
    }
}

impl DbKey {
    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(Zeroizing::new(bytes))
    }

    pub fn generate() -> Self {
        let mut bytes = [0_u8; 32];
        rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut bytes);
        Self(Zeroizing::new(bytes))
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }

    /// Literal hex SQLCipher `x'<64-hex>'` (dilewatkan PBKDF2 256.000x per buka koneksi).
    pub fn pragma_key_literal(&self) -> Zeroizing<String> {
        Zeroizing::new(format!("x'{}'", hex::encode(&*self.0)))
    }
}

#[derive(Clone, Debug)]
pub enum DbOpenError {
    KeyMissing(String),
    KeyMismatch(String),
    KeystoreCorrupt(String),
    MigrationFailed(String),
    SqlOrIo(String),
}

impl DbOpenError {
    pub fn is_key_recovery_required(&self) -> bool {
        matches!(
            self,
            Self::KeyMissing(_) | Self::KeyMismatch(_) | Self::KeystoreCorrupt(_)
        )
    }

    pub fn reason_code(&self) -> &'static str {
        match self {
            Self::KeyMissing(_) => "DB_KEY_MISSING",
            Self::KeyMismatch(_) => "DB_KEY_MISMATCH",
            Self::KeystoreCorrupt(_) => "DB_KEYSTORE_CORRUPT",
            Self::MigrationFailed(_) => "DB_MIGRATION_FAILED",
            Self::SqlOrIo(_) => "LOCAL_DB_UNAVAILABLE",
        }
    }

    pub fn message(&self) -> &str {
        match self {
            Self::KeyMissing(msg)
            | Self::KeyMismatch(msg)
            | Self::KeystoreCorrupt(msg)
            | Self::MigrationFailed(msg)
            | Self::SqlOrIo(msg) => msg,
        }
    }

    pub fn into_command_error(self) -> CommandError {
        CommandError::new(self.reason_code(), self.message().to_owned())
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbRecoveryState {
    pub required: bool,
    pub reason_code: String,
    pub message: String,
    pub last_provider: String,
    pub has_local_hub: bool,
    pub locked_files: Vec<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageModeHint {
    pub provider: String,
    pub has_local_hub: bool,
}

fn db_key_cache() -> &'static RwLock<HashMap<String, Zeroizing<[u8; 32]>>> {
    static CACHE: OnceLock<RwLock<HashMap<String, Zeroizing<[u8; 32]>>>> = OnceLock::new();
    CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

fn verified_paths() -> &'static RwLock<HashSet<String>> {
    static VERIFIED: OnceLock<RwLock<HashSet<String>>> = OnceLock::new();
    VERIFIED.get_or_init(|| RwLock::new(HashSet::new()))
}

fn migration_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

fn recovery_states() -> &'static RwLock<HashMap<String, DbRecoveryState>> {
    static STATES: OnceLock<RwLock<HashMap<String, DbRecoveryState>>> = OnceLock::new();
    STATES.get_or_init(|| RwLock::new(HashMap::new()))
}

fn keychain_warnings() -> &'static RwLock<HashMap<String, String>> {
    static WARNINGS: OnceLock<RwLock<HashMap<String, String>>> = OnceLock::new();
    WARNINGS.get_or_init(|| RwLock::new(HashMap::new()))
}

#[cfg(test)]
fn test_keystore() -> &'static Mutex<HashMap<String, Zeroizing<[u8; 32]>>> {
    static STORE: OnceLock<Mutex<HashMap<String, Zeroizing<[u8; 32]>>>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn normalize_key_scope(dir: &Path) -> String {
    let resolved = fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
    let mut text = resolved.to_string_lossy().into_owned();
    if let Some(stripped) = text.strip_prefix(r"\\?\") {
        text = stripped.to_owned();
    }
    #[cfg(windows)]
    {
        text = text.to_ascii_lowercase();
    }
    text
}

#[allow(dead_code)]
fn account_id(key_dir: &Path) -> String {
    let mut hasher = Sha256::new();
    hasher.update(normalize_key_scope(key_dir).as_bytes());
    let full = hex::encode(hasher.finalize());
    full.chars().take(32).collect()
}

pub fn get_recovery_state(data_dir: &Path) -> Option<DbRecoveryState> {
    let scope = normalize_key_scope(data_dir);
    recovery_states()
        .read()
        .unwrap_or_else(|p| p.into_inner())
        .get(&scope)
        .cloned()
}

pub fn set_recovery_state(data_dir: &Path, state: Option<DbRecoveryState>) {
    let scope = normalize_key_scope(data_dir);
    let mut guard = recovery_states().write().unwrap_or_else(|p| p.into_inner());
    match state {
        Some(value) => {
            guard.insert(scope, value);
        }
        None => {
            guard.remove(&scope);
        }
    }
}

pub fn get_keychain_warning(data_dir: &Path) -> Option<String> {
    let scope = normalize_key_scope(data_dir);
    keychain_warnings()
        .read()
        .unwrap_or_else(|p| p.into_inner())
        .get(&scope)
        .cloned()
}

#[allow(dead_code)]
fn set_keychain_warning(data_dir: &Path, warning: Option<String>) {
    let scope = normalize_key_scope(data_dir);
    let mut guard = keychain_warnings()
        .write()
        .unwrap_or_else(|p| p.into_inner());
    match warning {
        Some(value) => {
            guard.insert(scope, value);
        }
        None => {
            guard.remove(&scope);
        }
    }
}

pub fn save_storage_mode_hint(data_dir: &Path, provider: &str, has_local_hub: bool) {
    let _ = fs::create_dir_all(data_dir);
    let hint = StorageModeHint {
        provider: provider.trim().to_owned(),
        has_local_hub,
    };
    if let Ok(bytes) = serde_json::to_vec(&hint) {
        let _ = fs::write(data_dir.join(STORAGE_MODE_HINT_FILE), bytes);
    }
}

pub fn read_storage_mode_hint(data_dir: &Path) -> Option<StorageModeHint> {
    let bytes = fs::read(data_dir.join(STORAGE_MODE_HINT_FILE)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

pub fn build_recovery_state(
    data_dir: &Path,
    err: &DbOpenError,
    locked_file_names: &[&str],
) -> DbRecoveryState {
    let hint = read_storage_mode_hint(data_dir).unwrap_or_default();
    let has_local_hub = hint.has_local_hub || data_dir.join("sppg-hub.db").is_file();
    let last_provider = if !hint.provider.is_empty() {
        hint.provider
    } else if has_local_hub {
        "local_file".to_owned()
    } else {
        "server_aplikasi".to_owned()
    };
    DbRecoveryState {
        required: true,
        reason_code: err.reason_code().to_owned(),
        message: err.message().to_owned(),
        last_provider,
        has_local_hub,
        locked_files: locked_file_names.iter().map(|s| (*s).to_owned()).collect(),
    }
}

pub fn invalidate_verified_path(db_path: &Path) {
    let scope = normalize_key_scope(db_path);
    verified_paths()
        .write()
        .unwrap_or_else(|p| p.into_inner())
        .remove(&scope);
}

fn mark_path_verified(db_path: &Path) {
    let scope = normalize_key_scope(db_path);
    verified_paths()
        .write()
        .unwrap_or_else(|p| p.into_inner())
        .insert(scope);
}

fn is_path_verified(db_path: &Path) -> bool {
    let scope = normalize_key_scope(db_path);
    verified_paths()
        .read()
        .unwrap_or_else(|p| p.into_inner())
        .contains(&scope)
}

fn cache_key(key_dir: &Path, key: &DbKey) {
    let scope = normalize_key_scope(key_dir);
    db_key_cache()
        .write()
        .unwrap_or_else(|p| p.into_inner())
        .insert(scope, key.0.clone());
}

fn get_cached_key(key_dir: &Path) -> Option<DbKey> {
    let scope = normalize_key_scope(key_dir);
    db_key_cache()
        .read()
        .unwrap_or_else(|p| p.into_inner())
        .get(&scope)
        .cloned()
        .map(DbKey)
}

fn remove_cached_key(key_dir: &Path) {
    let scope = normalize_key_scope(key_dir);
    db_key_cache()
        .write()
        .unwrap_or_else(|p| p.into_inner())
        .remove(&scope);
}

#[cfg(test)]
fn load_or_create_key_platform(key_dir: &Path, create_if_missing: bool) -> Result<DbKey, DbOpenError> {
    let scope = normalize_key_scope(key_dir);
    let mut store = test_keystore().lock().unwrap_or_else(|p| p.into_inner());
    if let Some(existing) = store.get(&scope) {
        return Ok(DbKey(existing.clone()));
    }
    if !create_if_missing {
        return Err(DbOpenError::KeyMissing(
            "Kunci keamanan database lokal tidak ditemukan di perangkat ini.".to_owned(),
        ));
    }
    let key = DbKey::generate();
    store.insert(scope, key.0.clone());
    Ok(key)
}

#[cfg(test)]
fn delete_key_platform(key_dir: &Path) {
    let scope = normalize_key_scope(key_dir);
    test_keystore()
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .remove(&scope);
}

#[cfg(all(not(test), target_os = "android", feature = "tauri-runtime"))]
fn load_or_create_key_platform(
    _key_dir: &Path,
    create_if_missing: bool,
) -> Result<DbKey, DbOpenError> {
    use tauri::tao::platform::android::prelude::{jni, main_android_context, JObject, JString};

    let context = main_android_context().ok_or_else(|| {
        DbOpenError::SqlOrIo("Konteks Android tidak tersedia untuk membuka Keystore.".to_owned())
    })?;
    let vm = unsafe { jni::JavaVM::from_raw(context.java_vm.cast()) }.map_err(|_| {
        DbOpenError::SqlOrIo("JavaVM tidak dapat diakses untuk membuka Keystore.".to_owned())
    })?;
    let mut env = vm.attach_current_thread().map_err(|_| {
        DbOpenError::SqlOrIo("Thread native gagal terhubung ke JVM Android.".to_owned())
    })?;
    let activity = unsafe { JObject::from_raw(context.context_jobject.cast()) };

    let result = (|| -> jni::errors::Result<Option<String>> {
        let class_obj = env.get_object_class(&activity)?;
        let class_loader = env
            .call_method(&class_obj, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
            .l()?;
        let target_name = env.new_string(obfstr::obfstr!(
            "id.sekolah.manajemen.mobile.KeystoreBridge"
        ))?;
        let bridge_cls_obj = env
            .call_method(
                &class_loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[(&target_name).into()],
            )?
            .l()?;
        let bridge_cls = jni::objects::JClass::from(bridge_cls_obj);
        let value = env
            .call_static_method(
                bridge_cls,
                "getOrCreateWrappedDbKey",
                "(Landroid/content/Context;Z)Ljava/lang/String;",
                &[(&activity).into(), create_if_missing.into()],
            )?
            .l()?;
        if value.is_null() {
            return Ok(None);
        }
        Ok(Some(env.get_string(&JString::from(value))?.into()))
    })();

    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_clear();
    }
    let response = Zeroizing::new(
        result
            .map_err(|_| DbOpenError::SqlOrIo("Gagal memanggil Android Keystore.".to_owned()))?
            .ok_or_else(|| {
                DbOpenError::KeystoreCorrupt(
                    "Android Keystore mengembalikan hasil kosong.".to_owned(),
                )
            })?,
    );

    if let Some(hex_key) = response.strip_prefix("OK:") {
        let decoded = Zeroizing::new(hex::decode(hex_key.trim()).map_err(|_| {
            DbOpenError::KeystoreCorrupt(
                "Kunci database dari Android Keystore tidak valid.".to_owned(),
            )
        })?);
        let bytes: [u8; 32] = decoded.as_slice().try_into().map_err(|_| {
            DbOpenError::KeystoreCorrupt(
                "Panjang kunci database dari Android Keystore tidak sesuai.".to_owned(),
            )
        })?;
        Ok(DbKey::from_bytes(bytes))
    } else if response.as_str() == "MISSING" {
        Err(DbOpenError::KeyMissing(
            "Kunci keamanan database lokal belum ditemukan di Android Keystore.".to_owned(),
        ))
    } else if response.starts_with("KEY_LOST:") {
        Err(DbOpenError::KeystoreCorrupt(
            "Kunci keamanan di Android Keystore telah berubah atau hilang sehingga database lokal tidak dapat dibuka."
                .to_owned(),
        ))
    } else {
        Err(DbOpenError::SqlOrIo(
            "Android Keystore gagal menyiapkan kunci keamanan database lokal.".to_owned(),
        ))
    }
}

#[cfg(all(not(test), target_os = "android", feature = "tauri-runtime"))]
fn delete_key_platform(_key_dir: &Path) {
    use tauri::tao::platform::android::prelude::{jni, main_android_context, JObject};

    let Some(context) = main_android_context() else {
        return;
    };
    let Ok(vm) = (unsafe { jni::JavaVM::from_raw(context.java_vm.cast()) }) else {
        return;
    };
    let Ok(mut env) = vm.attach_current_thread() else {
        return;
    };
    let activity = unsafe { JObject::from_raw(context.context_jobject.cast()) };
    let _ = (|| -> jni::errors::Result<()> {
        let class_obj = env.get_object_class(&activity)?;
        let class_loader = env
            .call_method(&class_obj, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
            .l()?;
        let target_name = env.new_string(obfstr::obfstr!(
            "id.sekolah.manajemen.mobile.KeystoreBridge"
        ))?;
        let bridge_cls_obj = env
            .call_method(
                &class_loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[(&target_name).into()],
            )?
            .l()?;
        let bridge_cls = jni::objects::JClass::from(bridge_cls_obj);
        let _ = env.call_static_method(
            bridge_cls,
            "resetWrappedDbKey",
            "(Landroid/content/Context;)Z",
            &[(&activity).into()],
        )?;
        Ok(())
    })();
    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_clear();
    }
}

#[cfg(all(not(test), feature = "os-keyring", any(windows, target_os = "macos")))]
fn load_or_create_key_platform(
    key_dir: &Path,
    create_if_missing: bool,
) -> Result<DbKey, DbOpenError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &account_id(key_dir)).map_err(|_| {
        DbOpenError::KeystoreCorrupt(
            "Penyimpanan kredensial sistem operasi tidak dapat diakses.".to_owned(),
        )
    })?;
    match entry.get_secret() {
        Ok(secret) => {
            let secret = Zeroizing::new(secret);
            let bytes: [u8; 32] = secret.as_slice().try_into().map_err(|_| {
                DbOpenError::KeystoreCorrupt(
                    "Format kunci database di penyimpanan kredensial OS tidak valid.".to_owned(),
                )
            })?;
            Ok(DbKey::from_bytes(bytes))
        }
        Err(keyring::Error::NoEntry) if create_if_missing => {
            let key = DbKey::generate();
            entry.set_secret(key.as_bytes()).map_err(|_| {
                DbOpenError::SqlOrIo(
                    "Gagal menyimpan kunci enkripsi database ke penyimpanan kredensial OS."
                        .to_owned(),
                )
            })?;
            Ok(key)
        }
        Err(keyring::Error::NoEntry) => Err(DbOpenError::KeyMissing(
            "Kunci keamanan database lokal tidak ditemukan di penyimpanan kredensial sistem operasi."
                .to_owned(),
        )),
        Err(_) => Err(DbOpenError::KeystoreCorrupt(
            "Gagal membaca kunci enkripsi database dari penyimpanan kredensial sistem operasi."
                .to_owned(),
        )),
    }
}

#[cfg(all(not(test), feature = "os-keyring", any(windows, target_os = "macos")))]
fn delete_key_platform(key_dir: &Path) {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &account_id(key_dir)) {
        let _ = entry.delete_credential();
    }
}

#[cfg(all(not(test), feature = "os-keyring", target_os = "linux"))]
fn linux_fallback_key_path(key_dir: &Path) -> PathBuf {
    key_dir.join("credentials").join(LINUX_FALLBACK_KEY_FILE)
}

#[cfg(all(not(test), feature = "os-keyring", target_os = "linux"))]
fn load_or_create_key_platform(
    key_dir: &Path,
    create_if_missing: bool,
) -> Result<DbKey, DbOpenError> {
    use std::os::unix::fs::PermissionsExt;

    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &account_id(key_dir)) {
        match entry.get_secret() {
            Ok(secret) => {
                let secret = Zeroizing::new(secret);
                if let Ok(bytes) = <[u8; 32]>::try_from(secret.as_slice()) {
                    set_keychain_warning(key_dir, None);
                    return Ok(DbKey::from_bytes(bytes));
                }
            }
            Err(keyring::Error::NoEntry) if create_if_missing => {
                let key = DbKey::generate();
                if entry.set_secret(key.as_bytes()).is_ok() {
                    set_keychain_warning(key_dir, None);
                    return Ok(key);
                }
            }
            Err(keyring::Error::NoEntry) => {
                let fallback = linux_fallback_key_path(key_dir);
                if !fallback.is_file() {
                    return Err(DbOpenError::KeyMissing(
                        "Kunci keamanan database lokal tidak ditemukan di Secret Service.".to_owned(),
                    ));
                }
            }
            Err(_) => {}
        }
    }

    set_keychain_warning(
        key_dir,
        Some(
            "Daemon Secret Service (keyring Linux) tidak tersedia. Kunci enkripsi disimpan di berkas lokal berizin 0600 — proteksi lokal berkurang dibanding desktop ber-keyring."
                .to_owned(),
        ),
    );
    let fallback = linux_fallback_key_path(key_dir);
    if fallback.is_file() {
        let raw = Zeroizing::new(fs::read(&fallback).map_err(|_| {
            DbOpenError::KeystoreCorrupt("Berkas kunci lokal Linux tidak dapat dibaca.".to_owned())
        })?);
        let bytes: [u8; 32] = raw.as_slice().try_into().map_err(|_| {
            DbOpenError::KeystoreCorrupt("Format berkas kunci lokal Linux tidak valid.".to_owned())
        })?;
        return Ok(DbKey::from_bytes(bytes));
    }
    if !create_if_missing {
        return Err(DbOpenError::KeyMissing(
            "Kunci keamanan database lokal tidak ditemukan pada sistem Linux.".to_owned(),
        ));
    }
    if let Some(parent) = fallback.parent() {
        fs::create_dir_all(parent)
            .map_err(|_| DbOpenError::SqlOrIo("Folder credentials tidak dapat dibuat.".to_owned()))?;
    }
    let key = DbKey::generate();
    fs::write(&fallback, key.as_bytes()).map_err(|_| {
        DbOpenError::SqlOrIo("Berkas kunci lokal Linux tidak dapat ditulis.".to_owned())
    })?;
    let _ = fs::set_permissions(&fallback, fs::Permissions::from_mode(0o600));
    Ok(key)
}

#[cfg(all(not(test), feature = "os-keyring", target_os = "linux"))]
fn delete_key_platform(key_dir: &Path) {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &account_id(key_dir)) {
        let _ = entry.delete_credential();
    }
    zero_and_remove_file(&linux_fallback_key_path(key_dir));
}

#[cfg(all(
    not(test),
    not(all(target_os = "android", feature = "tauri-runtime")),
    not(all(feature = "os-keyring", any(windows, target_os = "macos", target_os = "linux")))
))]
fn load_or_create_key_platform(
    _key_dir: &Path,
    _create_if_missing: bool,
) -> Result<DbKey, DbOpenError> {
    Err(DbOpenError::KeyMissing(
        "Backend penyimpanan kunci OS tidak diaktifkan pada build ini.".to_owned(),
    ))
}

#[cfg(all(
    not(test),
    not(all(target_os = "android", feature = "tauri-runtime")),
    not(all(feature = "os-keyring", any(windows, target_os = "macos", target_os = "linux")))
))]
fn delete_key_platform(_key_dir: &Path) {}

pub fn load_or_create_key(key_dir: &Path, create_if_missing: bool) -> Result<DbKey, DbOpenError> {
    if let Some(cached) = get_cached_key(key_dir) {
        return Ok(cached);
    }
    let key = load_or_create_key_platform(key_dir, create_if_missing)?;
    cache_key(key_dir, &key);
    Ok(key)
}

/// Hapus kunci lama dari cache + OS Keychain/Keystore lalu buat kunci baru 256-bit.
pub fn reset_key(key_dir: &Path) -> Result<DbKey, DbOpenError> {
    remove_cached_key(key_dir);
    delete_key_platform(key_dir);
    let key = load_or_create_key_platform(key_dir, true)?;
    cache_key(key_dir, &key);
    Ok(key)
}

#[cfg(test)]
pub fn test_remove_key(key_dir: &Path) {
    remove_cached_key(key_dir);
    delete_key_platform(key_dir);
}

#[cfg(test)]
pub fn test_replace_key(key_dir: &Path, bytes: [u8; 32]) {
    remove_cached_key(key_dir);
    let scope = normalize_key_scope(key_dir);
    let key = DbKey::from_bytes(bytes);
    test_keystore()
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .insert(scope, key.0.clone());
    cache_key(key_dir, &key);
}

/// Cek apakah 16 byte pertama berkas adalah header SQLite polos `"SQLite format 3\0"`.
pub fn is_plaintext_sqlite_file(path: &Path) -> Result<bool, std::io::Error> {
    let mut file = File::open(path)?;
    let mut header = [0_u8; 16];
    let read = file.read(&mut header)?;
    Ok(read == 16 && &header == SQLITE_PLAINTEXT_HEADER)
}

/// Timpa seluruh isi berkas dengan nol sebelum menghapusnya (mencegah sisa plaintext).
pub fn zero_and_remove_file(path: &Path) {
    if !path.is_file() {
        return;
    }
    if let Ok(mut file) = OpenOptions::new().write(true).open(path) {
        if let Ok(meta) = file.metadata() {
            let mut remaining = meta.len();
            let zeros = [0_u8; 65_536];
            let _ = file.seek(SeekFrom::Start(0));
            while remaining > 0 {
                let chunk = remaining.min(zeros.len() as u64) as usize;
                if file.write_all(&zeros[..chunk]).is_err() {
                    break;
                }
                remaining -= chunk as u64;
            }
            let _ = file.sync_all();
        }
    }
    let _ = fs::remove_file(path);
}

fn sidecar_path(db_path: &Path, suffix: &str) -> PathBuf {
    let mut os = db_path.as_os_str().to_os_string();
    os.push(suffix);
    PathBuf::from(os)
}

fn remove_sidecars(db_path: &Path) {
    for suffix in ["-wal", "-shm", "-journal"] {
        let _ = fs::remove_file(sidecar_path(db_path, suffix));
    }
}

fn escape_sql_literal(value: &str) -> String {
    value.replace('\'', "''")
}

fn collect_table_counts(conn: &Connection) -> Result<Vec<(String, i64)>, String> {
    let tables: Vec<String> = {
        let mut stmt = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;",
            )
            .map_err(|e| format!("Gagal membaca daftar tabel: {e}"))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| format!("Gagal membaca nama tabel: {e}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Gagal mengumpulkan nama tabel: {e}"))?
    };

    let mut counts = Vec::with_capacity(tables.len());
    for table in tables {
        let escaped = table.replace('"', "\"\"");
        let count: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM \"{escaped}\";"), [], |row| {
                row.get(0)
            })
            .map_err(|e| format!("Gagal menghitung baris tabel {table}: {e}"))?;
        counts.push((table, count));
    }
    Ok(counts)
}

#[cfg(feature = "local-sqlcipher")]
fn apply_key_and_verify(conn: &Connection, key: &DbKey) -> Result<(), DbOpenError> {
    let literal = key.pragma_key_literal();
    conn.execute_batch(&format!("PRAGMA key = \"{}\";", literal.as_str()))
        .map_err(|_| DbOpenError::SqlOrIo("Gagal menerapkan kunci enkripsi database.".to_owned()))?;
    conn.query_row("SELECT count(*) FROM sqlite_master;", [], |row| {
        row.get::<_, i64>(0)
    })
    .map_err(|_| {
        DbOpenError::KeyMismatch(
            "Kunci keamanan perangkat tidak cocok dengan database lokal terenkripsi.".to_owned(),
        )
    })?;
    Ok(())
}

/// Pastikan berkas database terenkripsi SQLCipher (auto-migrasi 6 langkah zero-data-loss
/// bila berkas lama masih berupa SQLite polos).
#[cfg(feature = "local-sqlcipher")]
pub fn ensure_encrypted_db(db_path: &Path, key_dir: &Path) -> Result<(), DbOpenError> {
    ensure_crypto_provider_linked();

    if is_path_verified(db_path) && db_path.is_file() {
        return Ok(());
    }

    let _guard = migration_lock().lock().unwrap_or_else(|p| p.into_inner());
    if is_path_verified(db_path) && db_path.is_file() {
        return Ok(());
    }

    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|_| {
                DbOpenError::SqlOrIo("Folder penyimpanan database tidak dapat dibuat.".to_owned())
            })?;
        }
    }

    // Langkah 1: Deteksi format berkas.
    let file_len = fs::metadata(db_path).map(|m| m.len()).unwrap_or(0);
    if !db_path.is_file() || file_len == 0 {
        let key = load_or_create_key(key_dir, true)?;
        let conn = Connection::open(db_path).map_err(|e| {
            DbOpenError::SqlOrIo(format!("Database lokal tidak dapat dibuat: {e}"))
        })?;
        apply_key_and_verify(&conn, &key)?;
        drop(conn);
        mark_path_verified(db_path);
        return Ok(());
    }

    let is_plain = is_plaintext_sqlite_file(db_path).map_err(|e| {
        DbOpenError::SqlOrIo(format!("Header database lokal tidak dapat dibaca: {e}"))
    })?;

    if !is_plain {
        // Berkas sudah terenkripsi: jangan pernah membuat kunci baru secara diam-diam.
        let key = load_or_create_key(key_dir, false)?;
        let conn = Connection::open(db_path).map_err(|e| {
            DbOpenError::SqlOrIo(format!("Database lokal tidak dapat dibuka: {e}"))
        })?;
        apply_key_and_verify(&conn, &key)?;
        drop(conn);
        mark_path_verified(db_path);
        return Ok(());
    }

    // Berkas masih SQLite polos → jalankan migrasi zero-data-loss.
    let key = load_or_create_key(key_dir, true)?;

    // Langkah 2: Checkpoint WAL & catat baseline jumlah baris seluruh tabel pengguna.
    let (baseline_counts, user_version) = {
        let plain_conn = Connection::open(db_path).map_err(|e| {
            DbOpenError::MigrationFailed(format!("Database polos asal tidak dapat dibuka: {e}"))
        })?;
        plain_conn
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .map_err(|e| {
                DbOpenError::MigrationFailed(format!("Gagal checkpoint WAL sebelum migrasi: {e}"))
            })?;
        let user_version: i64 = plain_conn
            .query_row("PRAGMA user_version;", [], |row| row.get(0))
            .unwrap_or(0);
        let counts = collect_table_counts(&plain_conn).map_err(DbOpenError::MigrationFailed)?;
        (counts, user_version)
    };

    // Langkah 3: Cadangan sementara aman.
    let bak_path = sidecar_path(db_path, ".pre-cipher.bak");
    let enc_tmp_path = sidecar_path(db_path, ".enc.tmp");
    if enc_tmp_path.is_dir() {
        return Err(DbOpenError::MigrationFailed(
            "Target sementara migrasi enkripsi tidak dapat ditulis (terhalang direktori)."
                .to_owned(),
        ));
    }
    let _ = fs::remove_file(&enc_tmp_path);
    remove_sidecars(&enc_tmp_path);
    fs::copy(db_path, &bak_path).map_err(|e| {
        DbOpenError::MigrationFailed(format!("Gagal membuat cadangan sementara migrasi: {e}"))
    })?;

    // Langkah 4: Ekspor ke berkas sementara terenkripsi SQLCipher.
    let enc_result = (|| -> Result<(), String> {
        let plain_conn = Connection::open(db_path)
            .map_err(|e| format!("Gagal membuka kembali database polos: {e}"))?;
        let escaped_path = escape_sql_literal(&enc_tmp_path.to_string_lossy());
        let key_literal = key.pragma_key_literal();
        plain_conn
            .execute_batch(&format!(
                "ATTACH DATABASE '{escaped_path}' AS encrypted KEY \"{}\"; SELECT sqlcipher_export('encrypted'); DETACH DATABASE encrypted;",
                key_literal.as_str()
            ))
            .map_err(|e| format!("Gagal mengekspor ke format terenkripsi: {e}"))?;
        Ok(())
    })();

    if let Err(reason) = enc_result {
        let _ = fs::remove_file(&enc_tmp_path);
        remove_sidecars(&enc_tmp_path);
        zero_and_remove_file(&bak_path);
        return Err(DbOpenError::MigrationFailed(reason));
    }

    // Langkah 5: Verifikasi integritas ketat.
    let verify_result = (|| -> Result<(), String> {
        let enc_conn = Connection::open(&enc_tmp_path)
            .map_err(|e| format!("Gagal membuka hasil migrasi terenkripsi: {e}"))?;
        apply_key_and_verify(&enc_conn, &key).map_err(|e| e.message().to_owned())?;
        if user_version != 0 {
            enc_conn
                .execute_batch(&format!("PRAGMA user_version = {user_version};"))
                .map_err(|e| format!("Gagal menyalin user_version: {e}"))?;
        }
        let integrity: String = enc_conn
            .query_row("PRAGMA integrity_check;", [], |row| row.get(0))
            .map_err(|e| format!("Gagal memeriksa integritas hasil migrasi: {e}"))?;
        if integrity != "ok" {
            return Err(format!("Integritas hasil migrasi tidak valid: {integrity}"));
        }
        let migrated_counts = collect_table_counts(&enc_conn)?;
        if migrated_counts != baseline_counts {
            return Err(
                "Jumlah baris tabel hasil migrasi tidak cocok dengan database asal.".to_owned(),
            );
        }
        enc_conn
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .map_err(|e| format!("Gagal checkpoint hasil migrasi: {e}"))?;
        drop(enc_conn);
        if is_plaintext_sqlite_file(&enc_tmp_path).map_err(|e| e.to_string())? {
            return Err("Berkas hasil migrasi masih berupa SQLite polos.".to_owned());
        }
        Ok(())
    })();

    if let Err(reason) = verify_result {
        let _ = fs::remove_file(&enc_tmp_path);
        remove_sidecars(&enc_tmp_path);
        zero_and_remove_file(&bak_path);
        return Err(DbOpenError::MigrationFailed(reason));
    }

    // Langkah 6: Pertukaran atomik & pembersihan aman.
    if let Err(primary_err) = fs::rename(&enc_tmp_path, db_path) {
        let old_path = sidecar_path(db_path, ".plain.old");
        let _ = fs::remove_file(&old_path);
        if fs::rename(db_path, &old_path).is_err() {
            let _ = fs::remove_file(&enc_tmp_path);
            remove_sidecars(&enc_tmp_path);
            zero_and_remove_file(&bak_path);
            return Err(DbOpenError::MigrationFailed(format!(
                "Gagal mengganti database utama secara atomik: {primary_err}"
            )));
        }
        if let Err(swap_err) = fs::rename(&enc_tmp_path, db_path) {
            let _ = fs::rename(&old_path, db_path);
            let _ = fs::remove_file(&enc_tmp_path);
            remove_sidecars(&enc_tmp_path);
            zero_and_remove_file(&bak_path);
            return Err(DbOpenError::MigrationFailed(format!(
                "Gagal memindahkan database terenkripsi baru: {swap_err}"
            )));
        }
        zero_and_remove_file(&old_path);
    }

    remove_sidecars(db_path);
    remove_sidecars(&enc_tmp_path);
    zero_and_remove_file(&bak_path);
    mark_path_verified(db_path);
    Ok(())
}

#[cfg(not(feature = "local-sqlcipher"))]
pub fn ensure_encrypted_db(db_path: &Path, _key_dir: &Path) -> Result<(), DbOpenError> {
    if let Some(parent) = db_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|_| {
                DbOpenError::SqlOrIo("Folder penyimpanan database tidak dapat dibuat.".to_owned())
            })?;
        }
    }
    Ok(())
}

#[cfg(feature = "local-sqlcipher")]
pub fn open_encrypted_connection(
    db_path: &Path,
    key_dir: &Path,
    pragmas: &str,
) -> Result<Connection, DbOpenError> {
    ensure_encrypted_db(db_path, key_dir)?;
    let key = load_or_create_key(key_dir, false)?;
    let conn = Connection::open(db_path)
        .map_err(|e| DbOpenError::SqlOrIo(format!("Database lokal tidak dapat dibuka: {e}")))?;
    apply_key_and_verify(&conn, &key)?;
    if !pragmas.trim().is_empty() {
        conn.execute_batch(pragmas)
            .map_err(|e| DbOpenError::SqlOrIo(format!("PRAGMA database lokal gagal: {e}")))?;
    }
    Ok(conn)
}

#[cfg(not(feature = "local-sqlcipher"))]
pub fn open_encrypted_connection(
    db_path: &Path,
    key_dir: &Path,
    pragmas: &str,
) -> Result<Connection, DbOpenError> {
    ensure_encrypted_db(db_path, key_dir)?;
    let conn = Connection::open(db_path)
        .map_err(|e| DbOpenError::SqlOrIo(format!("Database lokal tidak dapat dibuka: {e}")))?;
    if !pragmas.trim().is_empty() {
        conn.execute_batch(pragmas)
            .map_err(|e| DbOpenError::SqlOrIo(format!("PRAGMA database lokal gagal: {e}")))?;
    }
    Ok(conn)
}

/// Ekspor database terenkripsi aktif (termasuk transaksi terakhir di WAL) ke berkas
/// SQLite polos sementara untuk dibungkus ke `.sppgbak` ber-passphrase.
#[cfg(feature = "local-sqlcipher")]
pub fn export_encrypted_to_plain(
    src: &Path,
    key_dir: &Path,
    plain_dst: &Path,
) -> Result<(), CommandError> {
    let _ = fs::remove_file(plain_dst);
    remove_sidecars(plain_dst);
    let conn = open_encrypted_connection(src, key_dir, "PRAGMA busy_timeout = 5000;")
        .map_err(DbOpenError::into_command_error)?;
    let escaped = escape_sql_literal(&plain_dst.to_string_lossy());
    conn.execute_batch(&format!(
        "ATTACH DATABASE '{escaped}' AS plaintext KEY ''; SELECT sqlcipher_export('plaintext'); DETACH DATABASE plaintext;"
    ))
    .map_err(|e| {
        CommandError::new(
            "BACKUP_FAILED",
            format!("Salinan database tidak dapat dibuat: {e}"),
        )
    })?;
    Ok(())
}

#[cfg(not(feature = "local-sqlcipher"))]
pub fn export_encrypted_to_plain(
    src: &Path,
    key_dir: &Path,
    plain_dst: &Path,
) -> Result<(), CommandError> {
    let _ = fs::remove_file(plain_dst);
    let conn = open_encrypted_connection(src, key_dir, "PRAGMA busy_timeout = 5000;")
        .map_err(DbOpenError::into_command_error)?;
    conn.execute("VACUUM INTO ?1;", [plain_dst.to_string_lossy().as_ref()])
        .map_err(|e| {
            CommandError::new(
                "BACKUP_FAILED",
                format!("Salinan database tidak dapat dibuat: {e}"),
            )
        })?;
    Ok(())
}

/// Enkripsi berkas SQLite polos hasil dekripsi `.sppgbak` ke berkas SQLCipher baru
/// menggunakan kunci perangkat di `key_dir`.
#[cfg(feature = "local-sqlcipher")]
pub fn encrypt_plain_file_into(
    plain_src: &Path,
    encrypted_dst: &Path,
    key_dir: &Path,
) -> Result<(), CommandError> {
    ensure_crypto_provider_linked();
    let key = load_or_create_key(key_dir, true).map_err(DbOpenError::into_command_error)?;
    let tmp = sidecar_path(encrypted_dst, ".enc.tmp");
    let _ = fs::remove_file(&tmp);
    remove_sidecars(&tmp);

    {
        let plain_conn = Connection::open(plain_src).map_err(|e| {
            CommandError::new(
                "RESTORE_FAILED",
                format!("Berkas cadangan polos tidak dapat dibuka: {e}"),
            )
        })?;
        let escaped = escape_sql_literal(&tmp.to_string_lossy());
        let key_literal = key.pragma_key_literal();
        plain_conn
            .execute_batch(&format!(
                "ATTACH DATABASE '{escaped}' AS encrypted KEY \"{}\"; SELECT sqlcipher_export('encrypted'); DETACH DATABASE encrypted;",
                key_literal.as_str()
            ))
            .map_err(|e| {
                CommandError::new(
                    "RESTORE_FAILED",
                    format!("Gagal mengenkripsi berkas cadangan ke kunci perangkat: {e}"),
                )
            })?;
    }

    {
        let enc_conn = Connection::open(&tmp).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            CommandError::new(
                "RESTORE_FAILED",
                format!("Gagal membuka hasil enkripsi cadangan: {e}"),
            )
        })?;
        apply_key_and_verify(&enc_conn, &key).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            e.into_command_error()
        })?;
        let integrity: String = enc_conn
            .query_row("PRAGMA integrity_check;", [], |row| row.get(0))
            .unwrap_or_default();
        if integrity != "ok" {
            drop(enc_conn);
            let _ = fs::remove_file(&tmp);
            return Err(CommandError::new(
                "RESTORE_FAILED",
                "Integritas database hasil restore tidak valid.",
            ));
        }
    }

    if let Some(parent) = encrypted_dst.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::remove_file(encrypted_dst);
    remove_sidecars(encrypted_dst);
    fs::rename(&tmp, encrypted_dst).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        CommandError::new(
            "RESTORE_FAILED",
            format!("Gagal memasang berkas database terenkripsi: {e}"),
        )
    })?;
    remove_sidecars(&tmp);
    invalidate_verified_path(encrypted_dst);
    Ok(())
}

#[cfg(not(feature = "local-sqlcipher"))]
pub fn encrypt_plain_file_into(
    plain_src: &Path,
    encrypted_dst: &Path,
    _key_dir: &Path,
) -> Result<(), CommandError> {
    if let Some(parent) = encrypted_dst.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::copy(plain_src, encrypted_dst).map_err(|e| {
        CommandError::new(
            "RESTORE_FAILED",
            format!("Gagal memasang berkas database: {e}"),
        )
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[cfg(feature = "local-sqlcipher")]
    #[test]
    fn sqlcipher_versi_aktif_dan_enkripsi_disk_terbukti() {
        let dir = TempDir::new().expect("temp dir");
        let db_path = dir.path().join("uji-cipher.db");
        let key = load_or_create_key(dir.path(), true).expect("kunci");

        {
            let conn = open_encrypted_connection(
                &db_path,
                dir.path(),
                "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;",
            )
            .expect("buka terenkripsi");
            let cipher_version: String = conn
                .query_row("PRAGMA cipher_version;", [], |row| row.get(0))
                .expect("cipher_version");
            assert!(!cipher_version.is_empty(), "cipher_version wajib terisi");
            let provider: String = conn
                .query_row("PRAGMA cipher_provider;", [], |row| row.get(0))
                .expect("cipher_provider");
            assert_eq!(provider, "rustcrypto");
            conn.execute_batch(
                "CREATE TABLE master_data (id TEXT PRIMARY KEY, nama TEXT);
                 CREATE TABLE desktop_sync_outbox (id TEXT PRIMARY KEY, token TEXT);
                 INSERT INTO master_data (id, nama) VALUES ('S1', 'RAHASIA_SISWA_FASE4_9981');
                 INSERT INTO desktop_sync_outbox (id, token) VALUES ('E1', 'TOKEN_RAHASIA_XYZ');
                 PRAGMA wal_checkpoint(TRUNCATE);",
            )
            .expect("tulis data kenari");
        }

        assert!(
            !is_plaintext_sqlite_file(&db_path).expect("baca header"),
            "header SQLite polos tidak boleh ada"
        );
        let raw = fs::read(&db_path).expect("baca byte mentah");
        for canary in [
            b"SQLite format 3\0".as_slice(),
            b"RAHASIA_SISWA_FASE4_9981".as_slice(),
            b"TOKEN_RAHASIA_XYZ".as_slice(),
            b"master_data".as_slice(),
            b"desktop_sync_outbox".as_slice(),
        ] {
            assert!(
                !raw.windows(canary.len()).any(|w| w == canary),
                "string sensitif tidak boleh muncul plaintext di disk: {:?}",
                String::from_utf8_lossy(canary)
            );
        }

        // Membuka tanpa kunci wajib gagal.
        let plain_conn = Connection::open(&db_path).expect("open polos");
        assert!(
            plain_conn
                .query_row("SELECT count(*) FROM sqlite_master;", [], |r| r
                    .get::<_, i64>(0))
                .is_err(),
            "membuka berkas terenkripsi tanpa kunci wajib gagal"
        );
        drop(plain_conn);

        // Kunci salah ditolak.
        let bad_conn = Connection::open(&db_path).expect("open bad key");
        let wrong_key = DbKey::from_bytes([0xAA; 32]);
        assert!(apply_key_and_verify(&bad_conn, &wrong_key).is_err());

        // Kunci benar membuka data utuh.
        let good_conn = Connection::open(&db_path).expect("open good key");
        apply_key_and_verify(&good_conn, &key).expect("verifikasi kunci benar");
        let nama: String = good_conn
            .query_row("SELECT nama FROM master_data WHERE id = 'S1';", [], |r| {
                r.get(0)
            })
            .expect("baca kenari");
        assert_eq!(nama, "RAHASIA_SISWA_FASE4_9981");
    }

    #[cfg(feature = "local-sqlcipher")]
    #[test]
    fn auto_migrasi_polos_ke_sqlcipher_zero_data_loss_termasuk_10_outbox_wal() {
        let dir = TempDir::new().expect("temp dir");
        let db_path = dir.path().join("legacy-plain.db");

        {
            let plain = Connection::open(&db_path).expect("buat db polos");
            plain
                .execute_batch(
                    "PRAGMA journal_mode = WAL;
                     CREATE TABLE absensi_harian (id INTEGER PRIMARY KEY, nama TEXT);
                     CREATE TABLE desktop_sync_outbox (id TEXT PRIMARY KEY, status TEXT, payload TEXT);
                     CREATE TABLE desktop_entity_revision (entity TEXT PRIMARY KEY, rev INTEGER);
                     INSERT INTO absensi_harian (nama) VALUES ('Budi Santoso');
                     INSERT INTO desktop_entity_revision (entity, rev) VALUES ('absensi', 42);",
                )
                .expect("skema polos");
            for i in 1..=10 {
                plain
                    .execute(
                        "INSERT INTO desktop_sync_outbox (id, status, payload) VALUES (?1, 'pending', ?2);",
                        rusqlite::params![format!("evt-{i}"), format!("payload-siswa-{i}")],
                    )
                    .expect("insert outbox");
            }
        }
        assert!(is_plaintext_sqlite_file(&db_path).expect("cek polos awal"));

        invalidate_verified_path(&db_path);
        ensure_encrypted_db(&db_path, dir.path()).expect("migrasi otomatis");

        assert!(
            !is_plaintext_sqlite_file(&db_path).expect("cek sudah terenkripsi"),
            "berkas harus sudah terenkripsi setelah migrasi"
        );
        assert!(!sidecar_path(&db_path, ".pre-cipher.bak").exists());
        assert!(!sidecar_path(&db_path, ".enc.tmp").exists());

        let conn = open_encrypted_connection(&db_path, dir.path(), "PRAGMA journal_mode = WAL;")
            .expect("buka hasil migrasi");
        let outbox_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM desktop_sync_outbox WHERE status = 'pending';",
                [],
                |r| r.get(0),
            )
            .expect("hitung outbox");
        assert_eq!(outbox_count, 10);
        let nama: String = conn
            .query_row("SELECT nama FROM absensi_harian WHERE id = 1;", [], |r| {
                r.get(0)
            })
            .expect("baca absensi");
        assert_eq!(nama, "Budi Santoso");
        let rev: i64 = conn
            .query_row(
                "SELECT rev FROM desktop_entity_revision WHERE entity = 'absensi';",
                [],
                |r| r.get(0),
            )
            .expect("baca rev");
        assert_eq!(rev, 42);
    }

    #[cfg(feature = "local-sqlcipher")]
    #[test]
    fn auto_migrasi_gagal_tidak_merusak_database_polos_dan_bisa_diulang() {
        let dir = TempDir::new().expect("temp dir");
        let db_path = dir.path().join("retry-plain.db");
        {
            let plain = Connection::open(&db_path).expect("buat db polos");
            plain
                .execute_batch(
                    "CREATE TABLE catatan (id INTEGER PRIMARY KEY, isi TEXT);
                     INSERT INTO catatan (isi) VALUES ('utuh-sebelum-gagal');",
                )
                .expect("isi data");
        }

        let blocker = sidecar_path(&db_path, ".enc.tmp");
        fs::create_dir_all(&blocker).expect("buat blocker");

        let err = ensure_encrypted_db(&db_path, dir.path()).expect_err("wajib gagal");
        assert!(matches!(err, DbOpenError::MigrationFailed(_)));
        assert!(is_plaintext_sqlite_file(&db_path).expect("masih polos"));
        {
            let check = Connection::open(&db_path).expect("buka polos pasca gagal");
            let isi: String = check
                .query_row("SELECT isi FROM catatan WHERE id = 1;", [], |r| r.get(0))
                .expect("data tetap utuh");
            assert_eq!(isi, "utuh-sebelum-gagal");
        }

        fs::remove_dir_all(&blocker).expect("hapus blocker");
        invalidate_verified_path(&db_path);
        ensure_encrypted_db(&db_path, dir.path()).expect("migrasi ulang sukses");
        assert!(!is_plaintext_sqlite_file(&db_path).expect("sudah terenkripsi"));
    }

    #[cfg(feature = "local-sqlcipher")]
    #[test]
    fn kunci_hilang_memicu_recovery_tanpa_menimpa_database() {
        let dir = TempDir::new().expect("temp dir");
        let db_path = dir.path().join("locked.db");
        {
            let conn = open_encrypted_connection(&db_path, dir.path(), "")
                .expect("buat db terenkripsi");
            conn.execute_batch("CREATE TABLE t (x INTEGER); INSERT INTO t VALUES (123);")
                .expect("isi");
        }
        let bytes_before = fs::read(&db_path).expect("snapshot sebelum");

        test_remove_key(dir.path());
        invalidate_verified_path(&db_path);

        let err = ensure_encrypted_db(&db_path, dir.path()).expect_err("kunci hilang");
        assert!(err.is_key_recovery_required());
        assert_eq!(err.reason_code(), "DB_KEY_MISSING");
        assert_eq!(
            fs::read(&db_path).expect("snapshot sesudah"),
            bytes_before,
            "berkas terenkripsi tidak boleh ditimpa saat kunci hilang"
        );
    }

    #[cfg(all(any(windows, target_os = "macos"), feature = "os-keyring"))]
    #[test]
    fn os_credential_store_sqlcipher_key_roundtrip() {
        let account = format!("uji-fase4-{}", rand_core::RngCore::next_u64(&mut rand_core::OsRng));
        let entry = keyring::Entry::new(KEYRING_SERVICE, &account).expect("keyring entry");
        let key = DbKey::generate();
        entry.set_secret(key.as_bytes()).expect("set secret");
        let loaded = entry.get_secret().expect("get secret");
        assert_eq!(loaded.as_slice(), key.as_bytes());
        entry.delete_credential().expect("hapus entri uji");
    }

    #[cfg(feature = "local-sqlcipher")]
    #[test]
    fn benchmark_100x_transaksi_scan_lokal_terenkripsi_cepat() {
        let dir = TempDir::new().expect("temp dir");
        let db_path = dir.path().join("bench-enc.db");
        let pragmas = "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY;";
        {
            let conn = open_encrypted_connection(&db_path, dir.path(), pragmas).expect("init");
            conn.execute_batch(
                "CREATE TABLE log_scan (id INTEGER PRIMARY KEY AUTOINCREMENT, kode TEXT, ts INTEGER);
                 CREATE TABLE desktop_sync_outbox (id TEXT PRIMARY KEY, payload TEXT);",
            )
            .expect("ddl");
        }

        let start = std::time::Instant::now();
        for i in 0..100 {
            let conn = open_encrypted_connection(&db_path, dir.path(), pragmas).expect("open");
            conn.execute_batch("BEGIN IMMEDIATE;").expect("begin");
            conn.execute(
                "INSERT INTO log_scan (kode, ts) VALUES (?1, ?2);",
                rusqlite::params![format!("QR-{i}"), 1700000000_i64 + i],
            )
            .expect("scan");
            conn.execute(
                "INSERT INTO desktop_sync_outbox (id, payload) VALUES (?1, ?2);",
                rusqlite::params![format!("evt-{i}"), "{\"ok\":true}"],
            )
            .expect("outbox");
            conn.execute_batch("COMMIT;").expect("commit");
        }
        let elapsed = start.elapsed();
        assert!(
            elapsed.as_secs() < 10,
            "100x transaksi scan terenkripsi terlalu lambat: {elapsed:?}"
        );
    }
}
