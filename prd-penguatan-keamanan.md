# PRD — Penguatan Keamanan Lanjutan (Deteksi Intrusi, WAF/CrowdSec, Arsitektur 3-Tier, Anti-RE & SQLCipher)

Disusun 2026-12-20. Dokumen ini adalah RENCANA penguatan keamanan pasca-audit Gelombang 1 (`prd-audit-keamanan.md`, T-01..T-64) dan Gelombang 2. Belum ada kode yang diubah. Satu sesi cukup membaca berkas induk ini + satu berkas `prd-penguatan-keamanan/fase-N.md` yang sedang dikerjakan.

## 1. Latar Belakang & Tujuan

Fondasi keamanan aplikasi (SQL berparameter, guard RBAC otomatis `audit:route-auth`/`audit:command-guard`, PBKDF2/Argon2, 2FA TOTP anti-replay, rate limit per IP & akun, trigger `jejak_mutasi` & append-only, vault AES-256-GCM, serta port database `sqld` tertutup) sudah kuat. Namun masih ada **4 celah strategis** yang menjadi target nyata penyerang modern:

1. **Deteksi intrusi belum real-time:** serangan *brute force*, percobaan masuk akun jebakan, perubahan hak akses kritis, pengajuan perangkat baru, atau ekspor/restore database belum memicu alarm langsung ke Superadmin.
2. **Perimeter server belum menyaring serangan otomatis:** `deploy/Caddyfile` belum dilengkapi WAF open source maupun auto-ban IP penyerang (*scanner*, URL umpan, *brute force* terdistribusi).
3. **Batas kepercayaan 2-tier pada Desktop/Mobile (`T-01`, `T-16`, `T-18`, `T-22`):** setiap perangkat masih memegang token database `rw` penuh dan salinan SQLite lokal tanpa enkripsi; selain itu gerbang lisensi Web `.next/standalone` masih berada di berkas JavaScript Node.js.
4. **Risiko Reverse Engineering & Tampering:** biner Desktop (`.exe`), APK Android (`.apk`), dan paket self-host masih dapat dibongkar, di-repack, disadap lewat proxy lokal (MITM), atau ditambal bila belum diperkeras secara menyeluruh.

**Tujuan utama:**
1. Menutup total `T-01` (nol token database di perangkat klien), `T-16` (enkripsi SQLite lokal), `T-18` (pencabutan perangkat ditegakkan penuh di server), dan `T-22` (kunci perangkat Android di Android Keystore).
2. Menambahkan lapisan deteksi aktif (*Canary Silent Trap* + alert Telegram bidang `keamanan`) dan blokir otomatis di perimeter (*Coraza WAF* + *CrowdSec*, 100% open source).
3. Mempersulit *reverse engineering*, *repackaging*, penyadapan MITM, dan penambalan gerbang lisensi tanpa merusak janji **offline-first** dan pemasangan **self-host tanpa internet**.

## 2. Keputusan Pemilik (Dikunci 2026-12-20)

Seluruh keputusan arsitektur berikut telah disepakati melalui sesi penyempurnaan (`/grill-me`) dan berlaku lintas fase:

| ID | Domain | Keputusan Final |
|---|---|---|
| **K-1** | Target Hosting | Utamakan **Self-Host (Docker Linux & Paket Windows)**; **Turso Cloud** tetap didukung opsional di belakang Rust Sync Server (bukan langsung dari perangkat). |
| **K-2** | Fokus Anti-RE | Lindungi **keduanya secara proporsional**: cegah hacker membongkar APK/EXE untuk mencuri data/API **dan** persulit pembajakan/penambalan lisensi, tetap mendukung sekolah yang beroperasi offline. |
| **K-3** | Perilaku Akun Canary | **Silent Trap**: selalu tolak login/reset password dengan pesan error generik identik akun normal, terapkan penalti lockout IP maksimal, tulis log terstruktur untuk CrowdSec, dan kirim alert instan ke Telegram `keamanan`. Tanpa UI/database palsu interaktif. |
| **K-4** | Kejadian Telegram `keamanan` | **6 kejadian inti** (masing-masing punya sakelar nyala/mati di Pengaturan + cooldown deduplikasi): (1) sentuhan Akun Canary, (2) brute-force/lockout & gagal 2FA berulang, (3) login Superadmin IP/perangkat baru, (4) perubahan operator/role/izin, (5) perangkat baru menunggu persetujuan / dicabut, (6) ekspor/restore database & perubahan lisensi aktif. |
| **K-5** | Kemasan WAF & CrowdSec | **Coraza WAF (OWASP CRS)** aktif bawaan di image Caddy custom (`xcaddy`, jalan 100% offline); **CrowdSec** dikemas sebagai profile Docker opsional (`--profile keamanan`, mirip `wa` untuk GOWA) + panduan VPN Tailscale/WireGuard. |
| **K-6** | Nasib Mode 2-Tier | Setelah 3-tier stabil, rilis produksi Desktop & Mobile hanya memakai **Server Aplikasi (3-tier)** dan **Mode Lokal (`local_file`)**; akses database langsung (`turso`/`self_hosted` 2-tier) dipensiunkan dari build rilis. **Jaminan mutlak:** SQLite lokal + `desktop_sync_outbox` tetap utuh 100% sehingga seluruh fitur offline & sinkronisasi otomatis tetap bekerja saat jaringan putus. |
| **K-7** | Cakupan Snapshot 3-Tier | Bertahap **3A → 3B**: 3A memindahkan pipa sync + validasi sesi/perangkat/RBAC penuh ke server sampai stabil 100%; 3B menambahkan penyaringan tabel snapshot per cakupan izin/role (prinsip *least privilege*). |
| **K-8** | Enkripsi SQLite Lokal | **SQLCipher penuh** di Desktop (kunci via OS Keychain `keyring`) dan Mobile (kunci via **Android Keystore** + jembatan JNI) pada Fase 4, dengan auto-migrasi berkas SQLite polos lama tanpa kehilangan baris `outbox`. |
| **K-9** | Kebijakan Android Anti-Tamper | **Hybrid Ketat**: blokir keras untuk **APK Repackaging** (signature sertifikat tidak cocok) dan **Frida/Debugger aktif**; untuk **HP Root**, kirim alert Telegram `keamanan` + blokir fitur sensitif (keuangan/payroll/admin), dengan sakelar Superadmin bila ingin memblokir HP Root secara total. |
| **K-10** | Anti-MITM (TLS Pinning) | **Tolak User CA** (`network_security_config.xml` + `webpki-roots`) **+ Pinning dinamis via Kode Pairing (`KOSP2` / TOFU)** dengan rotasi pin bertanda tangan dari server, agar aman dari Burp Suite/MITM tanpa memutus rotasi otomatis Let's Encrypt atau sertifikat LAN `KOS_TLS=internal`. |
| **K-11** | Proteksi Web Self-Host & Lisensi | Di Fase 1: pastikan nol source map (`.map`) di build produksi Web + hardening biner Rust Desktop/Mobile (`release-dist`, `obfstr`, remap path, blokir debug WebView2), tanpa JS obfuscator berat. Di Fase 3: jadikan **binary native Rust server** sebagai penjaga gerbang lisensi & akses DB. |

## 3. Peta Arsitektur Target (Pasca Fase 4)

```text
[Browser Admin / Portal Publik]      [Desktop (.exe) / Mobile (.apk)]
                                     ├─ SQLite Terenkripsi (SQLCipher + Keychain/Keystore)
                                     ├─ Outbox Offline-First (tetap 100% jalan saat putus)
                                     ├─ Anti-Repackaging, Anti-Frida, Tolak User CA + Pin TOFU
                                     └─ NOL Token Database! Hanya Token Sesi & Device ID
              │                                       │
              │ HTTPS                                 │ HTTPS (/_sync/*)
              ▼                                       ▼
┌────────────────────────────────────────────────────────────────────────┐
│  [Caddy Custom + Coraza WAF (OWASP CRS, 100% offline)]                 │
│   ↕ (opsional --profile keamanan) [CrowdSec Engine + Bouncer + URL Trap]│
└──────────────────────────┬──────────────────────────┬──────────────────┘
                           │                          │
                           ▼                          ▼
             [Next.js Web / Public]        [Rust Sync & Core Server (axum)]
             (UI + proxy auth/RPC)         ├─ Validasi Sesi, Device, RBAC, Lisensi Ed25519
                           │               ├─ Mesin Push/Pull & Domain Rust (Single Source)
                           └───────┬───────┘  (NOL duplikasi 33+ domain di TS!)
                                   │ Jaringan internal Docker (port 8080 tertutup total)
                                   ▼
                     [Database: sqld Lokal / Turso Cloud]
                                   │
                                   ▼
                 [Telegram Bot (bidang `keamanan`, satu arah)]
```

## 4. Peta Fase & Ketergantungan

| Fase | Berkas | Cakupan Utama | Bergantung | Perkiraan Risiko |
|---|---|---|---|---|
| **1** | [fase-1.md](prd-penguatan-keamanan/fase-1.md) | Alert Keamanan Telegram (`keamanan`, 6 kejadian) + Akun Canary (*Silent Trap*) + Hardening Build Anti-RE dasar (`release-dist`, `obfstr`, remap path, nol `.map`, kunci debug WebView2) | — | Rendah (tidak mengubah jalur sync) |
| **2** | [fase-2.md](prd-penguatan-keamanan/fase-2.md) | Hardening Deploy Open Source (`deploy/`): Caddy + Coraza WAF OWASP CRS bawaan offline, CrowdSec `--profile keamanan`, URL jebakan, skenario custom log Canary, panduan VPN & hardening host | Fase 1 (format log Canary) | Rendah–Sedang (uji kompatibilitas WAF terhadap upload/scanner) |
| **3A** | [fase-3.md](prd-penguatan-keamanan/fase-3.md) | **Rust Sync Server (`axum`)**, pairing `KOSP2` (nol token DB + pin TLS TOFU), migrasi pipa push/pull/cloud-only Desktop & Mobile, penegakan lisensi/RBAC/perangkat di server, Android Anti-Repackaging + Frida/Root Hybrid | Fase 1, Fase 2 | Tinggi (perubahan transport utama; offline-first wajib 0 regresi) |
| **3B** | [fase-3.md](prd-penguatan-keamanan/fase-3.md) | Penyaringan snapshot per cakupan izin/role di server + pensiunkan akses DB 2-tier langsung di build rilis (pertahankan `local_file`) | Fase 3A | Sedang–Tinggi (uji skenario PC bersama / ganti akun) |
| **4** | [fase-4.md](prd-penguatan-keamanan/fase-4.md) | **SQLCipher** Desktop (OS Keychain) & Mobile (Android Keystore + JNI) + auto-migrasi DB SQLite polos lama tanpa kehilangan outbox | Fase 3A/3B | Tinggi (cross-compile Android ARM64 & integritas migrasi data) |

## 5. Invarian Keras yang Tetap Berlaku

Setiap fase **WAJIB** mematuhi invarian di `CLAUDE.md` dan `AGENTS.md`:
1. **`web-desktop/` satu-satunya sumber kebenaran** kode bersama; salinan Mobile dihasilkan `bun run sync:mobile`.
2. **Paritas 4 lapisan skema** untuk setiap tabel tersinkron (`storage.rs`, `turso.rs`, `sync.rs`, `db-schema.ts` + `db-migrations.ts`). Tabel khusus keamanan/Telegram/sesi server yang **cloud-only** tetap dibuat kembar di `turso.rs` dan `db-schema.ts`/`db-migrations.ts` tanpa menyentuh `SNAPSHOT_TABLES`.
3. **Aturan murni kembar TS ↔ Rust** memakai vektor uji JSON yang sama (`*.vektor.json`).
4. **Dilarang menghidupkan ulang HTTP sync di TypeScript** (`references/08`): seluruh jalur 3-tier menggunakan **satu sumber kebenaran di Rust** agar tidak pernah terjadi drift antar domain.
5. **Gateway & Static Export:** UI tetap hanya memanggil `src/lib/gateways/*`; tidak ada `GET` handler di `src/app/api/**/route.ts`.
6. **Audit gate tidak boleh dilonggarkan:** `audit:schema`, `audit:contract`, `audit:sql`, `audit:route-auth`, `audit:command-guard`, `audit:list-bound` wajib tetap hijau tanpa daftar pengecualian.
7. **Pesan Telegram & log keamanan bebas bocoran rahasia:** tidak pernah memuat password yang diketik, token bot/sesi/DB, hash password, `totp_secret`, atau data pribadi siswa/pegawai.
8. **Offline-first & Self-host offline tidak boleh rusak:** seluruh fitur harian Desktop/Mobile tetap jalan saat jaringan putus; paket Docker `.tar` tetap dapat dipasang di jaringan sekolah tanpa internet.

## 6. Cara Kerja & Gerbang Kualitas per Fase

1. Setiap fase dikerjakan dalam sesi terpisah dengan membaca berkas induk ini + `prd-penguatan-keamanan/fase-N.md` + `references/*.md` domain terkait.
2. Sebelum perubahan kode besar di tiap fase, konfirmasikan daftar berkas & migrasi skema (versi skema saat ini: `v94` di `web-desktop/src/lib/db-schema.ts`).
3. Setelah implementasi satu fase selesai:
   - Jalankan `bunx biome format --write .`, lalu `bun run sync:mobile` jika kode bersama berubah.
   - Jalankan tes terarah (vektor TS, `cargo test --lib <modul>`, audit gate terkait).
   - Minta pemilik menjalankan `jalankan-antislop` (bila diminta) dan `jalankan-check` sebagai gerbang akhir fase sebelum lanjut ke fase berikutnya.
4. Uji aktif keamanan (simulasi brute-force, sentuhan Canary, repackaging APK, proxy Burp Suite, pemutusan jaringan offline→online) **HANYA** dilakukan pada `localhost`, kontainer lokal, atau emulator dengan data seed.
