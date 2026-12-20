# Fase 2 — Hardening Deploy Open Source (Caddy + Coraza WAF + CrowdSec + VPN)

Induk: [../prd-penguatan-keamanan.md](../prd-penguatan-keamanan.md) (Keputusan K-1, K-5).
Bergantung pada: [fase-1.md](fase-1.md) (format log JSON `SECURITY_CANARY`, `SECURITY_BRUTEFORCE`, `SECURITY_2FA_FAIL`).
Rujukan wajib sebelum menyunting: `references/10-deploy-web-dan-lisensi.md`, `deploy/docker-compose.yml`, `deploy/Caddyfile`, `deploy/README.md`, `scripts/build-images.ts`, `scripts/build-paket.ts`.

## 1. Tujuan

1. Menjadikan **Coraza WAF + OWASP Core Rule Set (CRS)** (Apache 2.0, 100% open source) aktif bawaan di lapisan proxy Caddy yang tetap berjalan **100% offline** tanpa koneksi internet.
2. Menyediakan **CrowdSec** (MIT, 100% open source) sebagai profile Docker opsional (`--profile keamanan`) untuk mendeteksi & memblokir otomatis IP penyerang berdasarkan log Caddy, URL umpan, dan log Canary dari Fase 1.
3. Melengkapi dokumentasi & skrip hardening host server (firewall `ufw` + Docker, SSH key-only, enkripsi disk, dan panduan VPN privat Tailscale/WireGuard).

## 2. Arsitektur Perimeter `deploy/`

```text
Internet / LAN Sekolah
        │ (hanya port 80, 443, dan 8443 untuk LAN situs publik)
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│  sekolah-proxy (Custom Caddy via xcaddy — 100% Open Source)          │
│  1. URL Umpan (/.env, /phpmyadmin, /.git, /backup.sql, /wp-login)    │
│  2. Coraza WAF + OWASP CRS (aktif bawaan, jalan 100% offline)        │
│  3. CrowdSec Caddy Bouncer (aktif saat KOS_CROWDSEC_ENABLED=1)       │
│  4. JSON Access Log → ./data/caddy/logs/access.log                   │
└──────────────┬───────────────────────────────────────┬───────────────┘
               │                                       │
     (opsional --profile keamanan)                     ▼
┌─────────────────────────────────┐      ┌─────────────────────────────┐
│  sekolah-crowdsec (CrowdSec)    │      │  sekolah-web / sekolah-situs│
│  - Parse Caddy JSON access log  │      │  (log SECURITY_CANARY dll.) │
│  - Parse log keamanan aplikasi  │      └──────────────┬──────────────┘
│  - Ban IP lokal (offline)       │                     │ (jaringan internal)
│  - Community Blocklist (online) │                     ▼
└─────────────────────────────────┘      ┌─────────────────────────────┐
                                         │  sekolah-database (sqld)    │
                                         │  Port 8080 TERTUTUP TOTAL   │
                                         └─────────────────────────────┘
```

## 3. Komponen yang Dibangun

### 3.1 Image Caddy Custom (`deploy/proxy/Dockerfile`)
- Dibangun memakai multi-stage `caddy:2.x-builder-alpine` (versi dikunci, bukan `latest` — invarian `references/20`):
  - `github.com/corazawaf/coraza-caddy/v2` (versi dikunci)
  - `github.com/hslatman/caddy-crowdsec-bouncer/http` (versi dikunci)
- Menyertakan berkas **OWASP Core Rule Set (CRS)** versi terkunci di `/etc/caddy/coraza/crs/` di dalam image, sehingga paket `.tar` offline tidak perlu mengunduh aturan dari internet saat dipasang di sekolah.
- Dimasukkan ke `scripts/build-images.ts` agar ikut terpaket otomatis ke `rilis/manajemen-sekolah-<versi>.tar`.

### 3.2 Konfigurasi Coraza WAF & Pengecualian Sah (`deploy/proxy/coraza/`)
- `coraza.conf`:
  - `SecRuleEngine On` (dapat diganti `DetectionOnly` lewat env `KOS_WAF_MODE=DetectionOnly` saat teknisi perlu diagnostik, bawaan `On`).
  - `SecRequestBodyLimit 12582912` (12 MB — cukup untuk impor Excel/foto absensi/PMB/restore kecil namun tetap membatasi DoS).
  - `SecResponseBodyAccess Off` (menjaga performa dan menghindari interferensi stream PDF/XLSX).
- `crs-exclusions.conf` (tuning ketat untuk mencegah *false positive*):
  - Mengecualikan inspeksi false-positive umum pada upload multipart foto/berkas `.xlsx`/`.pdf` (yang sudah divalidasi MIME + magic bytes + ukuran oleh aplikasi).
  - Memastikan endpoint sah aplikasi (`/api/*`, `/_sync/*` untuk Fase 3, upload foto absensi, cetak rapor, ekspor `.xlsx`/`.sppgbak`, dan konten berita Bahasa Indonesia) lulus penuh di `Paranoia Level 1`.
- **URL Umpan (*Decoy Endpoints*)** di `deploy/Caddyfile`:
  - Matcher khusus untuk jalur pemindai otomatis hacker yang **tidak pernah ada** di Manajemen Sekolah:
    `/.env*`, `/.git*`, `/phpmyadmin*`, `/pma*`, `/wp-login.php`, `/wp-admin*`, `/xmlrpc.php`, `/backup.sql*`, `/dump.sql*`, `/database.sql*`, `/actuator*`, `/vendor/phpunit*`, `/cgi-bin/*`.
  - Langsung dibalas `404` polos (tanpa mengungkap keberadaan WAF/honeypot) + header internal/log tag agar CrowdSec langsung memicu ban!

### 3.3 Integrasi CrowdSec (`--profile keamanan`) di `deploy/docker-compose.yml`
- Layanan baru `crowdsec` di `deploy/docker-compose.yml` dengan `profiles: ["keamanan"]`, image `crowdsecurity/crowdsec:<versi-terkunci>`.
- Volume & akuisisi log (`deploy/crowdsec/acquis.yaml`):
  - Membaca `./data/caddy/logs/access.log` (log JSON terstruktur dari Caddy).
  - Membaca `./data/logs/security.jsonl` (atau stdout ter-rotate dari `sekolah-web` yang berisi event `SECURITY_CANARY`, `SECURITY_BRUTEFORCE`, `SECURITY_2FA_FAIL` dari Fase 1).
- **Skenario Custom YAML** di `deploy/crowdsec/scenarios/`:
  1. `kos-canary-trap.yaml`: **1 kali** kejadian `SECURITY_CANARY` → langsung ban IP **24 jam**.
  2. `kos-decoy-path.yaml`: **2 kali** menyentuh URL umpan (`/.env`, `/phpmyadmin`, `/backup.sql`, dll.) dalam 5 menit → ban IP **12 jam**.
  3. `kos-login-bruteforce.yaml`: lonjakan `SECURITY_BRUTEFORCE` / `429` dari IP sama → ban IP **4 jam**.
- **Operasi Offline vs Online:**
  - Semua parser & skenario custom dibundel di folder `deploy/crowdsec/` (tidak wajib mengunduh dari Hub saat offline).
  - Pada server yang terhubung ke internet, pengelola dapat menyalakan `KOS_CROWDSEC_ONLINE=1` untuk ikut menarik *Community Blocklist* gratis.
- **Kemandirian Profile:**
  - Menjalankan `docker compose up -d` biasa (tanpa `--profile keamanan`) tetap menjalankan **Caddy + Coraza WAF** tanpa memerlukan container `crowdsec` (Caddy bouncer hanya dimuat bila `KOS_CROWDSEC_API_KEY` diisi).
  - Menjalankan `docker compose --profile keamanan up -d` mengaktifkan CrowdSec + bouncer secara penuh.
- **Notifikasi Ban Opsional ke Telegram:** menyediakan contoh konfigurasi `deploy/crowdsec/notifications/http.yaml` (opsional) bagi admin yang ingin juga menerima notifikasi IP terblokir di grup Telegram `keamanan`.

### 3.4 Paket Windows (`deploy/windows/`)
- Di `scripts/build-paket.ts`, bundel `caddy.exe` Windows dapat memakai biner `xcaddy` dengan `coraza-caddy` + aturan CRS yang sama sehingga pemasangan Windows tanpa Docker tetap terlindungi WAF 100% offline.
- CrowdSec di Windows dicatat sebagai panduan opsional (prioritas utama CrowdSec adalah server Linux VPS yang terbuka ke internet).

### 3.5 Panduan Hardening Host & VPN (`deploy/KEAMANAN-SERVER.md`)
Panduan langkah-demi-langkah berbahasa Indonesia untuk teknisi sekolah:
1. **Firewall Linux (`ufw`) + Jebakan Docker:** penjelasan & aturan `DOCKER-USER` / bind `127.0.0.1` supaya Docker tidak diam-diam membuka port ke internet.
2. **SSH Hardening:** kunci SSH (`ed25519`), matikan `PasswordAuthentication` dan `PermitRootLogin`, ubah/batasi akses.
3. **VPN Privat (Tailscale / WireGuard):** cara menempatkan panel admin sekolah & akses Desktop/Mobile (sebelum/sesudah Fase 3) hanya di dalam jaringan VPN privat tanpa membuka port admin ke publik.
4. **Enkripsi Disk & Backup 3-2-1 Immutable:** checklist LUKS (Linux) / BitLocker (Windows) + penyimpanan salinan luar server anti-ransomware (Object Lock / drive terpisah) + jadwal uji restore bulanan.

## 4. Di Luar Cakupan Fase 2

- Perubahan arsitektur sync klien (Fase 3).
- Pembuatan akun/layanan SaaS pihak ketiga berbayar (Cloudflare Pro, CrowdSec Enterprise Console).

## 5. Kriteria Penerimaan & Gerbang Uji

1. **Uji Offline Deployment:** image Caddy custom berhasil di-`docker save` → `docker load` dan berjalan normal di jaringan Docker terisolasi tanpa akses internet.
2. **Uji Efektivitas Coraza WAF (pada `localhost`):**
   - Request uji serangan SQLi (`' OR 1=1--`), XSS (`<script>alert(1)</script>`), dan Path Traversal (`../../etc/passwd`) ke endpoint Web/Public ditolak `403` oleh Coraza WAF sebelum menyentuh Next.js.
   - Request menyentuh `/.env`, `/.git/config`, `/phpmyadmin`, `/backup.sql` ditolak `404` polos dan tercatat di log JSON Caddy.
3. **Uji Nol False Positive:** seluruh alur normal Web & `web-public` (login, scan QR, simpan presensi, upload foto absensi/PMB, ekspor `.xlsx`/PDF, impor Excel, cetak rapor, berita Bahasa Indonesia) berjalan mulus dengan `SecRuleEngine On`.
4. **Uji CrowdSec (`--profile keamanan` pada `localhost`):**
   - 1x percobaan login username Canary → dalam < 10 detik IP muncul di `cscli decisions list` dan request berikutnya dari IP itu langsung ditolak di lapisan Caddy (`403`).
   - Menjalankan `docker compose up -d` tanpa `--profile keamanan` tetap hijau dan melayani aplikasi normal dengan Coraza WAF aktif.
5. **Gerbang Repo:** validasi sintaks `docker compose config`, validasi `caddy validate`, pembaruan `.env.example` & `deploy/README.md`, serta `jalankan-check` pemilik.

## 6. Urutan Pengerjaan

| Langkah | Isi | Gerbang Terarah |
|---|---|---|
| 2.1 | Buat `deploy/proxy/Dockerfile` (`xcaddy` + Coraza + OWASP CRS + CrowdSec bouncer) & aturan `coraza.conf` + `crs-exclusions.conf` | `docker build` + `caddy validate` |
| 2.2 | Perbarui `deploy/Caddyfile` (WAF directive, JSON access log, URL umpan, blok bouncer opsional) & `deploy/docker-compose.yml` (`--profile keamanan`) | `docker compose config` (dengan & tanpa profile) |
| 2.3 | Buat konfigurasi CrowdSec (`acquis.yaml` + 3 skenario custom `kos-*.yaml`) + sambungkan rotasi log keamanan Web dari Fase 1 | Uji aktif lokal (Canary + URL umpan + SQLi/XSS) |
| 2.4 | Perbarui `scripts/build-images.ts`, `scripts/build-paket.ts`, `deploy/.env.example`, `deploy/README.md`, dan tulis `deploy/KEAMANAN-SERVER.md` | Uji build paket & nol false positive alur normal |
