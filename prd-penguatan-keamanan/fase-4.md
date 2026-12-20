# Fase 4 — Enkripsi SQLite Lokal (SQLCipher Desktop & Mobile + Android Keystore)

Induk: [../prd-penguatan-keamanan.md](../prd-penguatan-keamanan.md) (Keputusan K-8).
Bergantung pada: [fase-3.md](fase-3.md) (3A dan 3B stabil).
Rujukan wajib sebelum menyunting: `references/01-bootstrap-and-security.md`, `references/04-hardware-and-android-lifecycle.md`, `references/12-build-android-wa-mobile.md`, `web-desktop/src-tauri/src/desktop/secrets.rs`, `storage.rs`, `portability.rs`, `mobile/scripts/patch-android-release.ts`.

## 1. Tujuan

Menutup total temuan `T-16` (berkas `desktop-security.db` & `sppg-hub.db` tidak terenkripsi di disk) dan `T-22` (kunci perangkat Android belum memakai hardware-backed Android Keystore):
1. Seluruh berkas SQLite lokal di Desktop (Windows/macOS/Linux) dan Mobile (Android) dienkripsi penuh menggunakan **SQLCipher (AES-256-CBC + HMAC-SHA512)**.
2. Kunci enkripsi 256-bit acak disimpan secara aman di **OS Keychain** (Windows Credential Manager / macOS Keychain) dan **Android Keystore** (hardware-backed TEE/StrongBox bila didukung perangkat).
3. Perangkat lama yang sudah memiliki berkas SQLite polos dimigrasi **otomatis tanpa kehilangan satu pun baris data atau antrean `desktop_sync_outbox`**.

## 2. Arsitektur Kriptografi & Manajemen Kunci

### 2.1 Parameter SQLCipher (Performa + Kekuatan Maksimal)
- Mesin: `rusqlite` dengan fitur `bundled-sqlcipher-vendored-openssl` (versi terkunci, diuji kompilasi silang Windows x64 + Android ARM64 NDK).
- Kunci database: raw 256-bit key acak (`OsRng`, 32 byte) diberikan sebagai literal hex SQLCipher `PRAGMA key = "x'<64-hex>'"` di dalam helper tunggal pembuka koneksi (`storage::open_encrypted_connection` & `sql_backend::open_local_hub`):
  - **Alasan teknis:** memakai raw 256-bit key langsung melewati iterasi PBKDF2 256.000x yang berulang setiap kali koneksi dibuka (karena entropi kuncinya sudah penuh 256-bit dari `OsRng`, bukan password manusia), sehingga performa buka koneksi dan scan QR tetap secepat SQLite biasa (< 2 ms) dengan kekuatan enkripsi penuh AES-256.
  - Kunci di memori aplikasi dibungkus `Zeroizing<[u8; 32]>` dan **tidak pernah** dicetak ke log, pesan galat, atau IPC JS.
- PRAGMA wajib setelah `PRAGMA key`:
  - Verifikasi langsung `SELECT count(*) FROM sqlite_master;` untuk mendeteksi kunci salah/korup sedini mungkin sebelum menjalankan query lain.
  - Tetap mempertahankan `LOCAL_PRAGMAS` (`foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout = 5000`, `temp_store = MEMORY`).

### 2.2 Penyimpanan Kunci per Platform

| Platform | Tempat Penyimpanan Kunci | Mekanisme Proteksi |
|---|---|---|
| **Windows Desktop** | Windows Credential Manager (`keyring` 3.x `windows-native`) | Entri terpisah `id.sekolah.manajemen.sqlcipher` di bawah profil user OS; tidak pernah ditulis ke folder `data_dir` dalam bentuk polos. |
| **macOS Desktop** | macOS Keychain (`keyring` 3.x `apple-native`) | Entri Keychain terikat aplikasi. |
| **Linux Desktop** | Secret Service (`keyring` bila tersedia) | Bila keyring daemon tidak tersedia (mis. lingkungan headless/minimal), tampilkan peringatan jelas mengenai batas proteksi lokal. |
| **Android Mobile (`T-22`)** | **Android Keystore** (AES-256-GCM master key di TEE/StrongBox) | Jembatan Kotlin tipis `KeystoreBridge.kt` (disuntik & diverifikasi oleh `mobile/scripts/patch-android-release.ts`, tidak pernah menyunting `gen/android` tangan!) membungkus (*wrap*) kunci SQLCipher 32-byte dan menyimpan ciphertext + IV di `context.noBackupFilesDir`. Dipanggil dari Rust via JNI sekali saat startup aplikasi. |

*Catatan keamanan Android Keystore:* Kunci `KeyGenParameterSpec` dikonfigurasi dengan `PURPOSE_ENCRYPT | PURPOSE_DECRYPT`, `BLOCK_MODE_GCM`, `ENCRYPTION_PADDING_NONE`, `setRandomizedEncryptionRequired(true)`, dan mencoba `setIsStrongBoxBacked(true)` dengan fallback otomatis ke TEE standar pada perangkat yang tidak memiliki chip StrongBox.

## 3. Auto-Migrasi Zero-Data-Loss (SQLite Polos → SQLCipher)

Setiap kali aplikasi membuka `desktop-security.db` (atau `sppg-hub.db` pada mode `local_file`), fungsi `ensure_encrypted_db(path, key)` menjalankan protokol aman 6 langkah:

1. **Deteksi Format:** baca 16 byte pertama berkas.
   - Jika berkas belum ada → langsung buat baru dalam format terenkripsi SQLCipher.
   - Jika 16 byte pertama **bukan** `"SQLite format 3\0"` → berkas sudah terenkripsi; buka langsung dengan `PRAGMA key` dan verifikasi `sqlite_master`.
   - Jika 16 byte pertama **adalah** `"SQLite format 3\0"` → berkas masih polos; lanjut ke langkah migrasi!
2. **Checkpoint WAL:** buka berkas polos, jalankan `PRAGMA wal_checkpoint(TRUNCATE);` lalu tutup koneksi agar seluruh data di `.db-wal` menyatu ke berkas utama.
3. **Cadangan Sementara Aman:** salin berkas polos ke `<path>.pre-cipher.bak` (hanya sementara selama migrasi; jika langkah berikutnya gagal karena mati lampu/disk penuh, berkas asli tidak tersentuh).
4. **Ekspor Terenkripsi:** buka berkas polos, lalu jalankan:
   ```sql
   ATTACH DATABASE '<path>.enc.tmp' AS encrypted KEY "x'<64-hex>'";
   SELECT sqlcipher_export('encrypted');
   DETACH DATABASE encrypted;
   ```
5. **Verifikasi Integritas Ketat:** buka `<path>.enc.tmp` dengan `PRAGMA key`, lalu pastikan:
   - `PRAGMA integrity_check;` mengembalikan `"ok"`.
   - Jumlah baris pada tabel kritis (`desktop_sync_outbox`, `desktop_entity_revision`, `absensi_harian`, `master_data`, `system_settings`) **sama persis** dengan berkas polos asal.
6. **Pertukaran Atomik & Pembersihan:**
   - Ganti berkas utama secara atomik (`rename` `<path>.enc.tmp` → `<path>`).
   - Hapus berkas `-wal`, `-shm` lama, dan hapus `<path>.pre-cipher.bak` (timpa dengan nol sebelum hapus untuk mencegah sisa plaintext di ruang kosong disk).

## 4. Penanganan Pemulihan Jika Kunci OS Hilang / Korup

Jika OS Keychain direset, profil Windows dipindah, atau Android Keystore dibersihkan sehingga kunci lama tidak dapat membuka berkas terenkripsi:
- Aplikasi **TIDAK** panik/crash diam-diam dan **TIDAK** menimpa database tanpa izin pengguna.
- Tampilkan layar pemulihan yang jelas dan terarah:
  - **Mode Server Aplikasi (3-Tier):** informasikan kunci keamanan perangkat telah berubah dan sediakan tombol **Hubungkan Ulang Perangkat (`KOSP2`)** — menghapus berkas lokal yang terkunci dan menarik ulang snapshot utuh dari server setelah pairing ulang.
  - **Mode Database Lokal (`local_file`):** informasikan kunci perangkat berubah dan arahkan Superadmin memulihkan dari berkas cadangan `.sppgbak` ber-passphrase yang sudah ada (`T-19`).

## 5. Dampak Build, Cross-Compile & Audit

1. **Desktop (Windows/macOS/Linux):** uji kompilasi `bundled-sqlcipher-vendored-openssl` (perhatikan kebutuhan Perl/NASM pada mesin build Windows bila memakai vendored OpenSSL, atau alternatif `bundled-sqlcipher` dengan backend kripto yang paling bersih & andal di Windows + Android NDK — keputusan backend kripto diverifikasi pada Langkah 4.1 sebelum menyentuh kode bisnis!).
2. **Android ARM64:** pastikan skrip `mobile/scripts/patch-android-release.ts` menyuntikkan + memverifikasi `KeystoreBridge.kt` dan aturan ProGuard `-keep` untuk class jembatan JNI tersebut, serta tetap mematuhi `isMinifyEnabled = false` dan `webpki-roots` + `ring` (`references/12`).
3. **Fixture & Audit Repo:** `absensi-sppg.db` di root hanya dipakai oleh skrip Node/Bun `audit:schema` di lingkungan pengembang (bukan database perangkat pengguna), sehingga tetap SQLite standar dan tidak mematahkan `bun run audit:schema`.
4. **Backup `.sppgbak` (`portability.rs`):** jalur ekspor/restore hub lokal membaca/menulis lewat helper koneksi terenkripsi baru; format berkas ekspor `.sppgbak` (`SPPGBACKUPAESv1` ber-passphrase) tidak berubah sehingga tetap kompatibel penuh dengan cadangan lama.

## 6. Kriteria Penerimaan & Gerbang Uji

1. **Uji Bukti Enkripsi:** membuka `desktop-security.db` (dan `sppg-hub.db`) hasil build Fase 4 menggunakan `sqlite3` biasa atau DB Browser tanpa kunci gagal dengan `file is not a database`; pencarian teks (`grep`/`strings`) atas nama siswa/operator/token pada file `.db` menghasilkan **0 kecocokan**.
2. **Uji Auto-Migrasi Zero-Data-Loss:**
   - Siapkan database SQLite polos berisi data operasional + 10 baris `desktop_sync_outbox` `pending` → jalankan startup versi Fase 4 → berkas berubah terenkripsi, `10/10` baris outbox tetap utuh dan berhasil terdorong saat online, tidak ada berkas `.pre-cipher.bak` tersisa.
   - Simulasi kegagalan di tengah migrasi (mis. target read-only) → berkas polos asal tidak rusak dan tetap dapat dimigrasi saat dicoba ulang.
3. **Uji Kunci OS & Android Keystore:**
   - Desktop Windows: restart aplikasi berkali-kali tetap membuka DB terenkripsi lewat Credential Manager tanpa menanyakan sandi ulang; kunci tidak muncul di folder `%LOCALAPPDATA%`.
   - Android ARM64 (emulator/perangkat uji): install APK rilis → login & sinkronisasi → restart HP → aplikasi tetap membuka DB terenkripsi lewat Android Keystore; menyalin file `.db` lewat `adb` menghasilkan berkas terenkripsi yang tidak bisa dibaca.
4. **Uji Performa:** waktu buka koneksi & 100x transaksi scan QR lokal pada DB terenkripsi berada dalam selisih < 15% dibanding SQLite polos.
5. **Uji Pemulihan Kunci Hilang:** menghapus entri Keychain pada perangkat 3-tier menampilkan layar pemulihan pairing ulang dengan rapi (tanpa crash).
6. **Gerbang Repo:** seluruh tes Rust (`storage`, `portability`, `sync`), build Desktop + APK Android ARM64, dan `jalankan-check` pemilik hijau.

## 7. Urutan Pengerjaan

| Langkah | Isi | Gerbang Terarah |
|---|---|---|
| 4.1 | Spike & kunci konfigurasi build `rusqlite` SQLCipher di Windows Desktop + cross-compile Android ARM64 NDK | `cargo check` Desktop & Android ARM64 berhasil |
| 4.2 | Implementasi `KeystoreBridge.kt` (Android Keystore) di `patch-android-release.ts` + modul manajemen kunci `db_key.rs` (OS Keychain Desktop + JNI Android) | Unit test kunci & uji JNI di emulator Android |
| 4.3 | Implementasi `ensure_encrypted_db` (auto-migrasi zero-data-loss + verifikasi + cleanup) di `storage.rs`, `sql_backend.rs`, dan `portability.rs` | Tes migrasi sukses, tes kegagalan/recovery, tes `portability` |
| 4.4 | UI layar pemulihan saat kunci OS hilang/berubah (3-tier pairing ulang vs `local_file` restore `.sppgbak`) | Uji manual Desktop & Android |
| 4.5 | Verifikasi bukti enkripsi file `.db`, benchmark performa scan, build APK ARM64 rilis, dan `jalankan-check` pemilik | `.claude/HASIL.md` hijau |
