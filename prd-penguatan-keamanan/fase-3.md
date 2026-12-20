# Fase 3 — Migrasi 3-Tier (Rust Sync Server), Penyatuan Lisensi, TLS Pinning & Anti-Tamper Android

Induk: [../prd-penguatan-keamanan.md](../prd-penguatan-keamanan.md) (Keputusan K-1, K-2, K-6, K-7, K-9, K-10, K-11).
Bergantung pada: [fase-1.md](fase-1.md) dan [fase-2.md](fase-2.md).
Rujukan wajib sebelum menyunting: `references/02-sync-canonical-and-outbox.md`, `references/03-schema-4layer-consistency.md`, `references/08-sync-arsitektur-lanjutan.md`, `references/10-deploy-web-dan-lisensi.md`, `references/12-build-android-wa-mobile.md`, `web-desktop/src-tauri/src/desktop/sql_backend.rs`, `pairing.rs`, `perangkat.rs`.

## 1. Tujuan & Batas Keras

1. **Menutup total `T-01` dan `T-18`:** tidak ada lagi perangkat Desktop atau Mobile yang menyimpan token database (`sqld`/Turso). Seluruh sesi, status perangkat terdaftar, RBAC, dan lisensi diverifikasi secara otoritatif di **server**.
2. **Menghindari kesalahan historis HTTP sync di TypeScript (`references/08`):** mesin sync server dibangun di **Rust** memakai **satu sumber kebenaran** yang sama dengan logika push/snapshot yang sudah teruji — nol duplikasi 33+ domain di TS.
3. **Menjaga 100% janji offline-first (K-6):** SQLite lokal (`desktop-security.db`) dan `desktop_sync_outbox` tetap utuh; seluruh fitur harian tetap berjalan saat jaringan putus dan otomatis sinkronisasi saat koneksi kembali.
4. **Memperkeras Mobile & Web Self-Host:** anti-repackaging APK, deteksi Frida/Root hybrid (K-9), tolak User CA + TLS Pinning dinamis via Pairing `KOSP2` (K-10), dan pemindahan gerbang lisensi ke binary native Rust (K-11).

Fase ini sengaja dipecah menjadi **Sub-Fase 3A** (stabilitas transport 3-tier + keamanan inti) dan **Sub-Fase 3B** (penyaringan snapshot per izin + pensiunkan akses DB 2-tier di rilis) sesuai Keputusan K-7.

---

## 2. Sub-Fase 3A — Rust Sync Server, Pairing `KOSP2`, Pinning & Anti-Tamper Android

### 2.1 Ekstraksi Workspace Rust Bersama (`sekolah-core` + `sekolah-sync-server`)
Struktur Cargo Workspace di root atau `rust/`:
- **`crates/sekolah-core`:** pustaka murni (tanpa dependensi `tauri`) yang memuat:
  - `turso.rs` (klien `sqld` & Turso Cloud — mendukung keduanya sesuai K-1), `sql_backend.rs`, `sync.rs` (konstanta tabel/route, push handlers, snapshot builders), `license.rs`, `perangkat.rs`, `pairing.rs`, `keamanan_canary.rs`, `telegram.rs`, serta modul aturan bisnis & RBAC.
- **`crates/sekolah-sync-server`:** binary server HTTP ringan berbasis `axum` + `tokio` (~15–30 MB RAM):
  - Berjalan sebagai layanan baru `sync` di `deploy/docker-compose.yml` (port internal `8090`, tidak dibuka ke host) dan binary pendamping di paket Windows (`deploy/windows/mulai.mjs`).
  - Terhubung ke `database` (`http://database:8080` di jaringan internal Docker) **atau** ke Turso Cloud (`KOS_DATABASE_PROVIDER=turso`) melalui konfigurasi server — kredensial database tidak pernah keluar dari server.
  - **DILARANG** mengekspos endpoint SQL mentah (`execute_pipeline`) ke klien.

### 2.2 Kontrak Endpoint `sekolah-sync-server` (`/_sync/*`)
Caddy (`deploy/Caddyfile`) meneruskan `handle /_sync/*` pada domain admin `KOS_SITE_ADDRESS` langsung ke `sync:8090` (sehingga sekolah tidak lagi membutuhkan domain ketiga `KOS_DATABASE_ADDRESS`, dan seluruh trafik sync otomatis dilindungi HTTPS + Coraza WAF + CrowdSec!).

| Endpoint | Autentikasi | Fungsi & Penegakan Server |
|---|---|---|
| `POST /_sync/pair/redeem` | `enrollment_token` sekali pakai (dari `KOSP2`) | Daftarkan `kode_perangkat`, `nama`, `platform` ke `perangkat_terdaftar` (`status_persetujuan = 'menunggu'`), terbitkan `device_secret` acak 256-bit (disimpan sebagai hash di kolom baru `perangkat_terdaftar.device_secret_hash` — schema `v96`), kirim alert Telegram `keamanan_perangkat`. |
| `POST /_sync/pair/status` | `kode_perangkat` + `device_secret` | Cek status persetujuan perangkat (`menunggu` / `disetujui` / `ditolak` / `dicabut`). |
| `POST /_sync/auth/login` | `device_secret` + `username` + `password` + opsional `totpCode` | Cek Akun Canary (Fase 1), rate limit, verifikasi password, 2FA TOTP, lisensi aktif, dan status `perangkat_terdaftar == 'disetujui'`. Terbitkan `access_token` (15 menit) + `refresh_token` terikat perangkat (30 hari, rotasi tiap pakai, disimpan hash di tabel cloud `sync_device_session` — schema `v96`). |
| `POST /_sync/auth/refresh` | `device_secret` + `refresh_token` | Perbarui `access_token` secara senyap saat perangkat kembali online setelah offline panjang. Langsung membalas `401 DEVICE_REVOKED` jika perangkat dicabut atau akun operator dinonaktifkan! |
| `POST /_sync/auth/logout` | `access_token` | Cabut sesi di `sync_device_session`. |
| `POST /_sync/push` | `access_token` + `device_secret` | Menerima batch item `desktop_sync_outbox`. Untuk **setiap event**, server memverifikasi: (1) sesi & perangkat sah, (2) lisensi tidak read-only, (3) `require_permission` + kepemilikan/cakupan data sesuai route di `CANONICAL_SYNC_ROUTES`, lalu menjalankan `apply_event_to_turso`. |
| `POST /_sync/pull` | `access_token` + `device_secret` | Memeriksa `sync_pulse` dan `sync_append_log`, mengembalikan perubahan inkremental + jam server acuan (`time_policy`, T-02) + tanda tangan pin TLS terbaru bila ada rotasi. (Di 3A: penuh kecuali tabel/kolom cloud-only rahasia; di 3B: disaring per izin!) |
| `POST /_sync/cloud/{aksi}` | `access_token` + `device_secret` | Menjalankan operasi *cloud-only* (HRIS rahasia `PESAN_LURING`, PMB, Telegram, kelola perangkat/Canary, ekspor/restore Superadmin) dengan validasi RBAC penuh di server. |
| `POST /_internal/license/check` | Hanya jaringan internal (`127.0.0.1` / Docker internal, secret header internal) | Penyatuan gerbang lisensi (K-11): Next.js Web (`web-desktop` & `web-public`) memverifikasi status lisensi `LIS1`/`LDIR1` ke binary native Rust server yang di-hardening (`release-dist` + `obfstr`). |

### 2.3 Protokol Pairing `KOSP2.` & Anti-MITM TLS Pinning (K-10)
1. **Format `KOSP2.` (pengganti `KOSP1.` untuk mode 3-tier):**
   - Dibuat oleh Superadmin dari Web/Desktop (`pairing.rs`): tetap dienkripsi Argon2id + AES-256-GCM dengan PIN 8 karakter (`XXXX-XXXX`), AAD `KOSP2\x02`.
   - Isi payload:
     - `v: 2`
     - `u`: URL dasar server aplikasi (`https://<KOS_SITE_ADDRESS>`)
     - `t`: `enrollment_token` acak sekali pakai (berlaku 15 menit / 1 jam / 24 jam, disimpan sebagai hash di tabel cloud `pairing_enrollment_token`, hangus begitu dipakai 1 perangkat!)
     - `m`: mode TLS (`"public_ca"` untuk domain Let's Encrypt, `"internal_ca"` untuk LAN `KOS_TLS=internal`)
     - `p`: daftar 1–2 sidik jari SHA-256 SPKI/CA server (`pin_sha256`) untuk TOFU (*Trust On First Use*)
     - `e`: batas waktu kedaluwarsa epoch
   - **Nol token database** di dalam QR/kode pairing maupun di vault perangkat!
2. **Penolakan User CA di Android (`patch-android-release.ts`):**
   - Generate otomatis `res/xml/network_security_config.xml` dan pasang `android:networkSecurityConfig="@xml/network_security_config"` pada `<application>` (beserta verifikasi gagal-build bila hilang):
     - Hanya memercayai `<certificates src="system" />` (**tidak pernah** `<certificates src="user" />`).
     - Blokir `cleartextTrafficPermitted="false"` pada build rilis.
   - HTTP client Rust tetap memakai `rustls` + `webpki-roots` (tidak bergantung CA tambahan OS).
3. **Verifikasi Pin TLS Dinamis (Desktop & Mobile):**
   - **Mode `internal_ca` (LAN `KOS_TLS=internal`):** verifier custom `rustls` memverifikasi rantai sertifikat terhadap root CA / SPKI pin `p` yang diikat saat pairing `KOSP2` — tanpa pernah menyalakan `danger_accept_invalid_certs`.
   - **Mode `public_ca` (Let's Encrypt / Internet):** validasi standar `webpki-roots` + verifikasi pin SPKI root/intermediate atau leaf+backup pin. Setiap respons `POST /_sync/pull` dapat menyertakan pembaruan daftar pin baru yang ditandatangani Ed25519 agar rotasi sertifikat Let's Encrypt tiap 90 hari selalu mulus tanpa putus.

### 2.4 Klien Offline-First Mode `server_aplikasi` (Desktop & Mobile)
- Tambah varian `DatabaseProvider::AppServer` (`"server_aplikasi"`) di `turso.rs` / `config.rs` + simpan kredensial sesi/perangkat terenkripsi di `secrets.rs` (`SPPGTV4` atau perluasan aman `SPPGTV3`).
- **Alur Offline → Online:**
  1. Seluruh fitur operasional lokal (`scanner.rs`, `class_attendance.rs`, `billing.rs`, `inventory.rs`, `grades.rs`, `loan.rs`, dll.) tetap membaca/menulis SQLite lokal (`storage.rs`) + `desktop_sync_outbox` **tanpa perubahan perilaku offline**.
  2. Ketika jaringan kembali tersedia, `sync.rs` menjalankan `push_outbox` ke `POST /_sync/push` dan `pull_snapshot` ke `POST /_sync/pull`.
  3. Bila `access_token` kedaluwarsa karena perangkat lama offline, klien otomatis memanggil `POST /_sync/auth/refresh` lalu melanjutkan dorongan outbox secara transparan tanpa meminta pengguna login ulang.
  4. Bila server membalas `401 DEVICE_REVOKED` atau `401 OPERATOR_INACTIVE`, klien langsung menjalankan `perangkat::lepaskan(state)` (menghapus sesi, token, dan seluruh cache operasional SQLite lokal).

### 2.5 Android Anti-Repackaging & Deteksi Frida/Root Hybrid (K-9)
Diterapkan pada build rilis Android (`#[cfg(all(target_os = "android", not(debug_assertions)))]`) melalui modul native Rust + helper Kotlin kecil yang disuntikkan & diverifikasi oleh `mobile/scripts/patch-android-release.ts`:

1. **Anti-Repackaging (Blokir Keras):**
   - Helper Kotlin membaca sertifikat penandatangan APK lewat `PackageManager.GET_SIGNING_CERTIFICATES` dan menyerahkan byte sertifikat ke Rust (JNI).
   - Rust menghitung SHA-256 dan membandingkannya (constant-time) terhadap hash keystore rilis resmi yang ditanam via env build & dibungkus `obfstr!`.
   - Jika tidak cocok → tolak membuka sesi & sync; tampilkan layar kesalahan integritas paket.
2. **Deteksi Debugger & Frida Aktif (Blokir Keras):**
   - Di Rust native: baca `/proc/self/status` (`TracerPid != 0`), pindai `/proc/self/maps` untuk pustaka instrumentasi (`frida-agent`, `frida-gadget`, `gum-js-loop`), dan cek `Debug.isDebuggerConnected()`.
   - Jika terdeteksi → hentikan sesi, kirim sinyal insiden `keamanan_tamper` (best-effort) ke server agar muncul di Telegram `keamanan`.
3. **Deteksi Root Hybrid (Kebijakan Sekolah):**
   - Pindai indikator root standar di native Rust (`su` binary di lokasi umum, paket/mount Magisk, `ro.build.tags` `test-keys`).
   - Jika terdeteksi pada perangkat:
     - Laporkan bendera `root_terdeteksi = true` saat login/heartbeat ke server → tercatat di `keamanan_log_kejadian` dan memicu alert Telegram `keamanan` (dengan cooldown per perangkat).
     - **Bawaan:** blokir modul & izin sensitif di sisi server maupun klien (`payroll.*`, `billing.*`, `accounting.*`, `database_backup.*`, `roles.*`, `operators.*`, `settings.*`), tampilkan banner peringatan jelas di UI, namun masih mengizinkan operasi dasar non-sensitif (mis. scanner gerbang).
     - **Sakelar Superadmin (cloud setting `keamanan_blokir_root = 1`):** jika dinyalakan, server langsung menolak login & sync dari perangkat ter-root secara total.

---

## 3. Sub-Fase 3B — Penyaringan Snapshot per Izin & Pensiunkan 2-Tier Produksi

### 3.1 Peta Cakupan Snapshot per Izin (`SNAPSHOT_TABLE_SCOPE`)
Di `sekolah-sync-server` (`POST /_sync/pull`), setiap tabel di `SNAPSHOT_TABLES` dipetakan ke kelompok izin efektif operator yang login di perangkat:

| Kelompok Cakupan | Syarat Izin Efektif | Contoh Tabel yang Disinkronkan |
|---|---|---|
| **Inti Sekolah** | Semua operator aktif | `company_profile`, `akademik_tahun_ajaran`, `akademik_unit`, `tbl_shift`, `tbl_hari_libur`, `setting_gex_system` (whitelist kunci operasional saja) |
| **Absensi & Scanner** | `home.view` / `attendance.*` / `scanner.*` | `master_data`, `id_card`, `absensi_harian`, `log_scan`, `koreksi_admin`, `audit_absensi`, `hari_libur_whitelist`, `personil_wajah` |
| **Akademik, KBM & Nilai** | `academic.*` / `class_attendance.*` / `grades.*` / `students.*` / `teachers.*` | `siswa_data`, `guru_data`, `akademik_rombel`, `akademik_mapel`, `jadwal_mengajar`, `presensi_mapel*`, `jurnal_mengajar`, `nilai_*`, `leger_kehadiran`, `bk_*`, `uks_*` |
| **Keuangan & Tagihan** | `billing.*` / `accounting.*` / `loan.*` | `keu_*` (akun, jurnal, tagihan, pembayaran, pinjaman, cicilan, tutup buku) |
| **Inventaris** | `inventory.*` | `inventory_*` |
| **Payroll** | `payroll.*` | `salary_configs`, `overtime_tier_rules`, `tax_rules`, `bpjs_rules`, `payroll_*`, `tarif_jp` |
| **Administrasi** | `roles.*` / `operators.*` / `settings.*` | `app_role`, `role_permission`, `master_operator` (kolom non-rahasia; kredensial offline hanya untuk akun yang pernah login sah di perangkat itu) |

*Aturan penting:*
- `POST /_sync/pull` hanya mengembalikan perubahan `sync_pulse` & baris tabel yang masuk cakupan izin sesi aktif.
- **Skenario PC Bersama (Ganti Akun Beda Role):**
  - Sebelum logout/ganti akun, jika `desktop_sync_outbox` masih punya baris `pending`, beri peringatan agar online & dorong antrean dulu (supaya data operator sebelumnya tidak hilang).
  - Saat akun baru dengan izin **lebih sempit** login di PC yang sama, klien otomatis mengosongkan tabel lokal di luar cakupan izin akun baru (plus mereset cursor tabel-tabel tersebut).
  - Saat akun baru dengan izin **lebih luas** login, siklus pull pertama otomatis menarik tabel tambahan yang cursor-nya `0`.

### 3.2 Pensiunkan Mode 2-Tier Langsung di Build Rilis (K-6)
- Pada build rilis produksi Desktop & Mobile:
  - Layar pengaturan koneksi hanya menyediakan: **(1) Hubungkan ke Server Sekolah (`KOSP2` 3-tier)** dan **(2) Mode Database Lokal (`local_file`, 1 komputer offline)**.
  - Opsi menempel URL + Auth Token database langsung (`turso` / `self_hosted` 2-tier) dinonaktifkan di build rilis (tetap tersedia di dev/test melalui fitur kompilasi `legacy-direct-db` bila dibutuhkan untuk pengujian regresi).
- **Jalur Migrasi Perangkat Lama:**
  - Perangkat yang masih menyimpan vault 2-tier lama menampilkan banner **Migrasi ke Koneksi Server Aman (3-Tier)**: dorong seluruh `desktop_sync_outbox` tertunda → pindai/tempel kode `KOSP2` dari Superadmin → hapus token database lama secara permanen dari OS Keychain/vault.

---

## 4. Di Luar Cakupan Fase 3

- Enkripsi file SQLite lokal di disk menggunakan SQLCipher (Fase 4).
- Penggantian mesin database `sqld` / Turso ke PostgreSQL (tetap LibSQL).

## 5. Kriteria Penerimaan & Gerbang Uji

### Sub-Fase 3A
1. **Nol Token DB di Perangkat:** pemeriksaan vault, memori konfigurasi, dan trafik HTTPS Desktop/Mobile di mode `server_aplikasi` membuktikan tidak ada `KOS_DATABASE_AUTH_TOKEN` atau URL `sqld` mentah yang pernah dikirim/disimpan di klien.
2. **Offline-First 100% Utuh:** uji skenario matikan jaringan → lakukan scan QR, presensi kelas, pembayaran tagihan, input nilai, dan kasbon secara offline → nyalakan jaringan kembali → seluruh `desktop_sync_outbox` terdorong sukses via `POST /_sync/push` dan muncul di Web Admin tanpa konflik/duplikasi.
3. **Penegakan RBAC & Cabut Perangkat di Server:**
   - Memodifikasi payload request `POST /_sync/push` langsung via `curl` memakai token user tanpa izin `payroll.manage` untuk mendorong mutasi gaji → ditolak `403` oleh server (meskipun klien dimodifikasi!).
   - Mencabut perangkat saat perangkat offline → begitu online, `POST /_sync/auth/refresh` & `POST /_sync/push` ditolak `401 DEVICE_REVOKED` dan klien otomatis membersihkan cache lokal.
4. **Anti-MITM & Anti-Tamper Android:**
   - Pemasangan User CA Burp Suite/mitmproxy pada emulator Android rilis ditolak oleh koneksi APK.
   - APK yang dibongkar lalu ditandatangani ulang dengan keystore lain gagal melewati pemeriksaan signature saat startup.
   - Perangkat emulator dengan indikator root memicu alert Telegram `keamanan` dan memblokir akses payroll/keuangan (serta blokir total saat `keamanan_blokir_root = 1`).
5. **Gerbang Lisensi Native Rust:** menonaktifkan/mengubah env di Next.js tidak bisa melewati verifikasi lisensi `sekolah-sync-server`; skema offline & `beli_putus`/`sewa` tetap lolos seluruh vektor uji `VEKTOR_V1..V3`.

### Sub-Fase 3B
1. **Least Privilege Snapshot:** perangkat yang login sebagai Operator Scanner (tanpa izin `payroll.*` & `accounting.*`) memiliki `0` baris di tabel `payroll_runs`, `payroll_items`, `salary_configs`, `keu_jurnal`, dan `keu_pembayaran` pada `desktop-security.db` lokalnya.
2. **Uji PC Bersama:** login Bendahara (pull keuangan) → logout → login Operator Scanner → tabel keuangan lokal dibersihkan otomatis; login Bendahara kembali → data keuangan ditarik ulang utuh.
3. **Gerbang Repo:** `audit:schema`, `audit:contract`, `audit:sql`, `audit:route-auth`, `audit:command-guard`, tes Cargo workspace penuh, dan `jalankan-check` pemilik hijau.

## 6. Urutan Pengerjaan

| Langkah | Isi | Gerbang Terarah |
|---|---|---|
| 3A.1 | Ekstrak `crates/sekolah-core` (tanpa mengubah perilaku 2-tier dulu) | `cargo test` Desktop + Mobile hijau |
| 3A.2 | Migrasi skema cloud-only `v96` (`perangkat_terdaftar.device_secret_hash`, `sync_device_session`, `pairing_enrollment_token`) + bangun `crates/sekolah-sync-server` (`axum`) | Tes integrasi Rust `sync-server` (auth, push RBAC, pull, revoke, license) |
| 3A.3 | Integrasi `sync` ke `deploy/docker-compose.yml`, `deploy/Caddyfile` (`/_sync/*`), `deploy/windows/`, dan internal license check Web | `docker compose config`, uji `localhost` |
| 3A.4 | Implementasi Pairing `KOSP2` + TLS Pinning TOFU + `DatabaseProvider::AppServer` di Desktop & Mobile (offline-first utuh) | Uji offline→online sync penuh |
| 3A.5 | Android `network_security_config.xml` + Anti-Repackaging + Deteksi Frida/Root Hybrid di `patch-android-release.ts` & Rust Mobile | Uji build & emulator Android |
| 3B.1 | Implementasi `SNAPSHOT_TABLE_SCOPE` di `sekolah-sync-server` + pembersihan tabel lokal saat ganti akun | Tes matriks role & PC bersama |
| 3B.2 | Pensiunkan UI 2-tier di build rilis + alur migrasi 1-klik perangkat lama + `jalankan-check` pemilik | `.claude/HASIL.md` hijau |
