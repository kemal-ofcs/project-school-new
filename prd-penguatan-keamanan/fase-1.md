# Fase 1 — Alert Keamanan Telegram, Akun Canary & Hardening Build Anti-RE

Induk: [../prd-penguatan-keamanan.md](../prd-penguatan-keamanan.md) (Keputusan K-2, K-3, K-4, K-11).
Rujukan wajib sebelum menyunting: `references/09-auth-provisioning-lupa-password-totp.md`, `references/10-deploy-web-dan-lisensi.md`, `references/12-build-android-wa-mobile.md`, `references/17-gaji-unit-telegram-pajak.md`, `references/20-pola-serangan.md`.

## 1. Tujuan

1. Memberikan **alarm real-time satu arah ke Telegram Superadmin** (bidang baru `keamanan`) untuk 6 kejadian keamanan paling kritis, tanpa spam dan tanpa membocorkan rahasia.
2. Menyediakan **Akun Canary (*Silent Trap*)** yang dikonfigurasi Superadmin sendiri (tidak di-hardcode) untuk mendeteksi upaya intrusi login/reset password lebih dini dan memberi sinyal terstruktur untuk CrowdSec (Fase 2).
3. Memperkeras hasil build distribusi **Desktop (`.exe`), Mobile (`.apk`), dan Web (`.next/standalone`)** dari pembongkaran dangkal (*strings*, source map, path lokal, debugging WebView2).

## 2. Bagian A — Alert Keamanan Telegram (Bidang `keamanan`)

### 2.1 Perluasan Bidang & Kejadian
Perluas `TELEGRAM_BIDANG`, `TELEGRAM_KEJADIAN`, `BIDANG_KEJADIAN`, `LABEL_BIDANG`, `LABEL_KEJADIAN` secara kembar di:
- `web-desktop/src/lib/validations/telegram.ts`
- `web-desktop/src-tauri/src/desktop/telegram.rs`
- Vektor uji bersama: `web-desktop/src/lib/validations/telegram.vektor.json`

Bidang baru: `"keamanan"` (`"Keamanan"`, khusus grup/chat pribadi Superadmin).

| Kode Kejadian | Pemicu | Sumber Data | Jendela Cooldown (Anti-Flood) |
|---|---|---|---|
| `keamanan_canary` | Percobaan login / lupa password ke username Canary | Hook langsung + `keamanan_log_kejadian` | 15 menit per `(ip, username)` |
| `keamanan_brute_force` | Lockout `auth_login_rate_limit` terpicu atau gagal 2FA (TOTP) >= 3x beruntun | Hook langsung + `keamanan_log_kejadian` | 15 menit per `(ip, username/akun)` |
| `keamanan_login_superadmin` | Login sukses akun Superadmin dari IP baru (Web) atau perangkat baru (Desktop/Mobile) | Hook login + `keamanan_log_kejadian` | 15 menit per `(username, ip/perangkat)` |
| `keamanan_ubah_akses` | Tambah/ubah/nonaktifkan `master_operator`, ubah izin `app_role` / `role_permission_audit` | Hook simpan + pembaca `role_permission_audit`/`jejak_mutasi` | 1 pesan per kejadian (ID deterministik) |
| `keamanan_perangkat` | Pengajuan perangkat baru (`status_persetujuan = 'menunggu'`) atau pencabutan (`dicabut_pada`) | `perangkat_terdaftar` + `keamanan_log_kejadian` | 1 pesan per status perangkat |
| `keamanan_db_lisensi` | Ekspor/restore `.sppgbak`, promosi database, atau ganti/pasang lisensi aktif | Hook `portability.rs`, `database-promotion.ts`, `license` | 1 pesan per aksi |

### 2.2 Skema Database Baru (Cloud-Only — Schema `v95`)
Kedua tabel berikut **KHUSUS CLOUD** (dibuat identik di `turso.rs` dan `web-desktop/src/lib/db-schema.ts` + `db-migrations.ts`, **TIDAK** masuk `SNAPSHOT_TABLES` / `storage.rs` agar daftar Canary & log intrusi tidak pernah bocor ke SQLite lokal perangkat biasa):

1. **`app_security_canary`** (cloud-only, hanya dapat dibaca/kelola Superadmin):
   - `username_norm TEXT PRIMARY KEY` (lowercase + trimmed)
   - `catatan TEXT NOT NULL DEFAULT ''` (maks 120 karakter)
   - `aktif INTEGER NOT NULL DEFAULT 1`
   - `dibuat_oleh TEXT NOT NULL`
   - `created_at TEXT NOT NULL DEFAULT (datetime('now'))`
2. **`keamanan_log_kejadian`** (cloud-only, append-only — tanpa endpoint/command DELETE):
   - `id_kejadian TEXT PRIMARY KEY` (ID deterministik atau UUID v4)
   - `jenis TEXT NOT NULL` (salah satu dari 6 kode kejadian di atas + penanda `root_terdeteksi` untuk Fase 3)
   - `tingkat TEXT NOT NULL` (`'kritis' | 'tinggi' | 'info'`)
   - `username_target TEXT NOT NULL DEFAULT ''`
   - `pelaku TEXT NOT NULL DEFAULT ''`
   - `ip_klien TEXT NOT NULL DEFAULT ''`
   - `perangkat TEXT NOT NULL DEFAULT ''`
   - `jalur TEXT NOT NULL DEFAULT ''` (`'web_login' | 'web_reset' | 'desktop_login' | 'mobile_login' | 'admin' | 'sync'`)
   - `ringkasan TEXT NOT NULL DEFAULT ''` (maks 300 karakter)
   - `created_at TEXT NOT NULL DEFAULT (datetime('now'))`
   - Index: `idx_keamanan_log_created_at (created_at DESC)` dan `idx_keamanan_log_jenis_waktu (jenis, created_at DESC)`.

### 2.3 Pengiriman Instan + Fallback Antrean + Hygiene Data
- **Kirim instan non-blocking:** Untuk 4 kejadian mendesak (`keamanan_canary`, `keamanan_brute_force`, `keamanan_login_superadmin`, `keamanan_db_lisensi`), server Web / Rust memasukkan baris ke `notifikasi_telegram` memakai `INSERT OR IGNORE` (ID deterministik memakai slot 15 menit: `sec-<jenis>:<hash8>:<slot15m>`), lalu mencoba mengirim segera secara *best-effort* (timeout 3 detik, klaim atomik). Jika Telegram sedang gagal/offline, pesan tetap aman di `notifikasi_telegram` dan akan dikirim oleh `AutoTelegramRunner` pada siklus berikutnya.
- **Anti bocoran rahasia (invarian keras):**
  - Pesan Telegram **DILARANG** memuat password yang diketik penyerang, kode TOTP, token sesi/bot/database, hash password, atau data pribadi siswa/pegawai.
  - Gunakan `samarkanToken` / `samarkan_token` pada seluruh log galat.
  - Kegagalan pengiriman Telegram **TIDAK PERNAH** memengaruhi respons HTTP/IPC ke pemanggil (penyerang tidak boleh mendeteksi adanya delay atau error berbeda).

## 3. Bagian B — Akun Canary (*Silent Trap*)

### 3.1 Aturan Murni Kembar TS ↔ Rust
Modul baru kembar:
- `web-desktop/src/lib/validations/keamanan-canary.ts` (tersinkron ke `mobile` bila dipakai gateway)
- `web-desktop/src-tauri/src/desktop/keamanan_canary.rs`
- Vektor uji bersama: `web-desktop/src/lib/validations/keamanan-canary.vektor.json`

Invarian validasi:
- Maksimal **5 username Canary** aktif per sekolah.
- Format username: 3–64 karakter, hanya `[a-z0-9._-]`, dinormalisasi `trim().toLowerCase()`.
- **Anti salah kunci akun asli:**
  - Menambah username Canary **ditolak** jika sudah terdaftar di `master_operator` (case-insensitive).
  - Menambah/mengubah username `master_operator` **ditolak** jika cocok dengan `app_security_canary`.
- Hanya Superadmin (`wajib_superadmin` / `requireSuperadmin`) yang boleh melihat, menambah, menonaktifkan, atau menghapus username Canary.

### 3.2 Perilaku Saat Disentuh (*Silent Trap*)
Titik kait:
- Web: `web-desktop/src/app/api/auth/login/route.ts` dan `web-desktop/src/app/api/password-reset/route.ts`.
- Desktop/Mobile: jalur login online & lupa password di `commands.rs` / `turso.rs`.

Langkah berurutan saat `username_norm` cocok dengan baris `aktif = 1` di `app_security_canary`:
1. **Anti Timing Side-Channel:** jalankan 1x dummy verifikasi hash (PBKDF2/Argon2 dummy) agar durasi respons sama dengan pemeriksaan password akun biasa.
2. **Penalti Lockout Maksimal:** pada jalur Web, langsung catat percobaan penalti penuh di `auth_login_rate_limit` untuk `clientAddress` (kunci 60 menit).
3. **Log Terstruktur untuk CrowdSec (Fase 2):** cetak satu baris JSON terstruktur ke `console.warn` / stderr server Web:
   ```json
   {"event":"SECURITY_CANARY","ip":"<clientAddress>","jalur":"web_login","username":"<username_norm>","ts":"<iso-utc>"}
   ```
   (Juga terbitkan `SECURITY_BRUTEFORCE` saat lockout tercapai dan `SECURITY_2FA_FAIL` saat TOTP gagal berulang.)
4. **Rekam & Alert Telegram:** tulis ke `keamanan_log_kejadian` (`tingkat = 'kritis'`) + antrekan/kirim instan ke grup Telegram `keamanan`.
5. **Balasan Generik Identik:** kembalikan `"Username atau password tidak sesuai."` (HTTP 401) — identik byte-per-byte dengan akun tidak ditemukan atau password salah.

### 3.3 Antarmuka Pengaturan (Khusus Superadmin, Web/Desktop)
- Di `NotifikasiTelegramCard.tsx`: tambah kolom chat ID grup **Keamanan** + 6 sakelar kejadian keamanan.
- Kartu baru **Pengamanan & Akun Jebakan (Canary)** (hanya tampil bagi Superadmin, lewat `gateways/keamanan.ts`):
  - Daftar & tambah/hapus username Canary (maks 5), dengan penjelasan singkat agar memilih nama realistis namun tidak dipakai staf (mis. `root`, `admin_db`, `backup_adm`).
  - Tabel ringkas **20 Kejadian Keamanan Terakhir** dari `keamanan_log_kejadian` (read-only, berbatas `LIMIT 20`, memenuhi `audit:list-bound`).

## 4. Bagian C — Hardening Build Anti-Reverse Engineering Dasar

### 4.1 Profil Build Distribusi Rust (`release-dist`)
Tambahkan profil terpisah di `web-desktop/src-tauri/Cargo.toml` dan `mobile/src-tauri/Cargo.toml` (agar build harian `[profile.release]` tetap cepat):
```toml
[profile.release-dist]
inherits = "release"
opt-level = "s"
lto = "fat"
codegen-units = 1
incremental = false
strip = true
debug = 0
panic = "abort"
```
Tambahkan skrip build rilis publik (`tauri:build:dist` dan `tauri:android:build:dist:arm64`) yang menyetel:
- `RUSTFLAGS="--remap-path-prefix=<repo_root>=/src --remap-path-prefix=<cargo_home>=/cargo"` sehingga path mesin pengembang (`C:\dev\sekolah`, nama user Windows) tidak bocor ke dalam binary `.exe` / `.so`.

### 4.2 Obfuscation String Sensitif Compile-Time (`obfstr`)
- Tambahkan crate `obfstr` (zero runtime dependency, lisensi MIT, kompatibel penuh Windows & Android ARM64) di `web-desktop/src-tauri/Cargo.toml` dan `mobile/src-tauri/Cargo.toml`.
- Bungkus string sensitif yang rawan dicari lewat perintah `strings`:
  - `PRODUCT_PUBLIC_KEY_HEX` & konstanta prefix/issuer di `license.rs`
  - Label KDF & magic header internal di `secrets.rs` dan `pairing.rs`
  - Konstanta internal pemeriksaan integritas & endpoint khusus (untuk Fase 3)
- *Catatan:* Jangan membungkus query SQL massal atau pesan UI biasa agar ukuran biner & performa tetap optimal.

### 4.3 Nol Source Map & Kunci Debug WebView2
- Eksplisitkan `productionBrowserSourceMaps: false` di `web-desktop/next.config.ts`, `mobile/next.config.ts`, dan `web-public/next.config.ts`.
- Tambahkan verifikasi otomatis pada `scripts/build-images.ts` dan `scripts/build-paket.ts` yang **menggagalkan build** jika ditemukan berkas `*.map` di dalam `.next/standalone` atau `out/`.
- Di `web-desktop/src-tauri/src/lib.rs` (build rilis `#[cfg(not(debug_assertions))]`):
  - Pastikan WebView2 Windows dibangun tanpa argumen remote debugging (tolak/kosongkan variabel `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` terkait `--remote-debugging-port` sebelum membuat window).
  - Nonaktifkan menu konteks Inspect & shortcut DevTools (`F12`, `Ctrl+Shift+I`, `Ctrl+Shift+J`) di layer frontend build rilis Tauri.

## 5. Di Luar Cakupan Fase 1

- Konfigurasi Coraza WAF & CrowdSec di server (Fase 2).
- Pemindahan pipa sync ke Rust Sync Server 3-tier & TLS Pinning (Fase 3).
- Anti-Repackaging APK & deteksi Frida/Root Android (Fase 3).
- Enkripsi SQLite lokal SQLCipher (Fase 4).

## 6. Kriteria Penerimaan & Gerbang Uji

1. **Vektor kembar TS ↔ Rust:** `telegram.test.ts`, `keamanan-canary.test.ts`, serta `cargo test --lib telegram` dan `cargo test --lib keamanan_canary` lulus 100%.
2. **Uji fungsional Canary (Silent Trap):**
   - Login dengan username Canary di Web menghasilkan status `401` + pesan identik akun salah, langsung mengunci IP di `auth_login_rate_limit`, menulis 1 baris `keamanan_log_kejadian`, mencetak JSON `SECURITY_CANARY` tanpa memuat password, dan memasukkan pesan ke `notifikasi_telegram`.
   - Tidak bisa menambahkan username yang sudah ada di `master_operator` sebagai Canary (dan sebaliknya).
   - Non-Superadmin ditolak (`403`) saat mencoba membaca/mengubah `app_security_canary` atau `keamanan_log_kejadian`.
3. **Uji Anti-Flood:** 20 percobaan Canary beruntun dari IP yang sama dalam 5 menit hanya menghasilkan **1 pesan Telegram** (tetapi semua terblokir lockout).
4. **Uji Build Anti-RE:**
   - Binary `release-dist` tidak mengandung string path lokal (`C:\dev\sekolah` / `Users\`) maupun `PRODUCT_PUBLIC_KEY_HEX` mentah saat diperiksa dengan pencarian string biner.
   - `0` berkas `.map` ditemukan di hasil `build:desktop`, `build:mobile`, dan `build:standalone`.
5. **Gerbang Repo:** `bunx biome format --write .`, `bun run sync:mobile`, `audit:schema`, `audit:contract`, `audit:sql`, `audit:route-auth`, `audit:command-guard`, `audit:list-bound`, dan `jalankan-check` oleh pemilik semuanya hijau.

## 7. Urutan Pengerjaan

| Langkah | Isi | Gerbang Terarah |
|---|---|---|
| 1.1 | Migrasi skema cloud-only `v95` (`app_security_canary`, `keamanan_log_kejadian`) di `turso.rs`, `db-schema.ts`, `db-migrations.ts` | `bun run audit:schema` |
| 1.2 | Aturan murni & vektor kembar `keamanan-canary` + perluasan `telegram` (`keamanan`, 6 kejadian, cooldown) TS ↔ Rust | `bun test`, `cargo test --lib telegram`, `cargo test --lib keamanan_canary` |
| 1.3 | Hook login/reset/2FA/akses/perangkat/backup/lisensi + log terstruktur stdout + pengiriman instan non-blocking | Tes route login & unit test Rust |
| 1.4 | Gateway + API route + Tauri commands + UI Pengaturan Superadmin (Canary, grup Telegram Keamanan, 20 log terbaru) | `audit:contract`, `audit:route-auth`, `audit:command-guard`, `audit:list-bound` |
| 1.5 | Hardening build Anti-RE (`release-dist`, `obfstr`, remap path, cek 0 `.map`, kunci debug WebView2) | Verifikasi string biner & build export |
| 1.6 | Format Biome, `sync:mobile`, dan `jalankan-check` pemilik | `.claude/HASIL.md` hijau |
