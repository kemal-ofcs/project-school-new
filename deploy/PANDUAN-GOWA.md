# Panduan Setup WhatsApp Gateway (GOWA)

Panduan praktis menghubungkan **GOWA (`go-whatsapp-web-multidevice`)** ke Manajemen Sekolah untuk Web Admin (termasuk Vercel), Desktop, Mobile Android, dan OTP Situs Publik.

> **Kenapa GOWA harus menyala terus?**
> GOWA bekerja seperti WhatsApp Web yang menjaga koneksi aktif ke server WhatsApp. Selama Anda ingin pesan WhatsApp terkirim, mesin tempat GOWA berjalan harus menyala. Jika GOWA mati sementara, pesan di aplikasi tetap aman berstatus **Menunggu** dan akan dilanjutkan saat GOWA hidup kembali.

---

## Ringkasan Cepat (Pilih Jalur Sesuai Kebutuhan)

| Jalur | Cocok Untuk | Biaya | Catatan Penting |
| :--- | :--- | :--- | :--- |
| **Jalur 1: Laptop + Cloudflare Quick Tunnel** | Uji coba cepat (Web di Vercel) | Gratis | URL berubah tiap restart; hanya untuk tes |
| **Jalur 2: PC Sekolah + Cloudflare Named Tunnel** | Pakai harian tanpa sewa VPS | Gratis (butuh domain) | URL tetap (`wa.sekolah.sch.id`); mati jika PC/listrik mati |
| **Jalur 3: VPS / Server Docker (`deploy/`)** | Produksi 24/7 yang stabil | Sewa VPS | Hidup terus 24 jam, sesi tersimpan di `data/gowa/` |

---

## Jalur 1 — Uji Coba Cepat di Vercel (Laptop Windows + Cloudflare Quick Tunnel)

Cocok kalau Web Admin Anda sudah di-deploy di **Vercel** + **Turso Cloud** dan ingin langsung mengetes pengiriman WhatsApp dari laptop.

### 1. Jalankan GOWA di Laptop
1. Unduh rilis Windows terbaru dari GitHub `aldinokemal/go-whatsapp-web-multidevice` (berkas `whatsapp.exe`), atau jalankan via Docker:
   - **Pakai `whatsapp.exe` (PowerShell):**
     ```powershell
     $env:APP_BASIC_AUTH="admin:SandiUji123"
     .\whatsapp.exe rest --port=3000
     ```
   - **Pakai Docker di laptop:**
     ```powershell
     docker run -d --name gowa-uji -p 127.0.0.1:3000:3000 `
       -e APP_BASIC_AUTH=admin:SandiUji123 `
       -e APP_OS=Chrome `
       -e WHATSAPP_ACCOUNT_VALIDATION=false `
       ghcr.io/aldinokemal/go-whatsapp-web-multidevice:v10.8.0
     ```
2. Buka `http://127.0.0.1:3000` di browser laptop.
3. Login memakai username `admin` dan password `SandiUji123`.
4. Klik **Login / Scan QR**, lalu scan QR dari aplikasi WhatsApp di HP (**Perangkat Tertaut / Linked Devices**).

### 2. Buka Cloudflare Quick Tunnel
1. Pasang `cloudflared` di Windows (bisa lewat `winget install Cloudflare.cloudflared` atau unduh dari GitHub `cloudflare/cloudflared`).
2. Jalankan perintah berikut di terminal baru (biarkan tetap terbuka selama pengujian):
   ```powershell
   cloudflared tunnel --url http://127.0.0.1:3000
   ```
3. Salin alamat HTTPS yang muncul di terminal, misalnya:
   ```text
   https://contoh-acak-tunnel.trycloudflare.com
   ```
4. Lanjutkan ke bagian [Pengaturan di Aplikasi Manajemen Sekolah](#pengaturan-di-aplikasi-manajemen-sekolah-notifikasi-wa).

> **Catatan:** Alamat `trycloudflare.com` akan berubah setiap kali `cloudflared` ditutup/dinyalakan ulang. Jangan gunakan Quick Tunnel untuk pemakaian harian sekolah.

---

## Jalur 2 — Permanen dengan Domain Sendiri (Cloudflare Named Tunnel)

Jika ingin menjalankan GOWA di PC sekolah tanpa sewa VPS dan tanpa membuka port router, gunakan **Cloudflare Named Tunnel** dengan domain sekolah (misalnya `wa.sekolah.sch.id`).

1. Jalankan GOWA di PC server sekolah pada port `3000` (pakai `APP_BASIC_AUTH` yang kuat) dan scan QR di `http://127.0.0.1:3000`.
2. Buka dashboard **Cloudflare Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel**.
3. Pilih **Cloudflared**, beri nama tunnel (misal `gowa-sekolah`).
4. Salin perintah instalasi connector yang tampil (untuk Windows atau Linux) dan jalankan di PC server agar `cloudflared` berjalan otomatis sebagai *service* saat komputer menyala.
5. Pada tab **Public Hostname** di tunnel tersebut, tambahkan rute:
   - **Subdomain / Domain:** `wa.sekolah.sch.id`
   - **Service Type:** `HTTP`
   - **URL:** `127.0.0.1:3000`
6. Simpan, lalu gunakan `https://wa.sekolah.sch.id` sebagai **Endpoint URL Server GOWA** di Manajemen Sekolah.

---

## Jalur 3 — Server Sendiri / VPS 24 Jam (Docker di `deploy/`)

Disarankan untuk pemakaian produksi agar WhatsApp aktif 24 jam penuh.

1. Masuk ke folder `deploy/` di server, buka berkas `.env` (salin dari `.env.example` bila belum ada), lalu isi tiga baris berikut:
   ```env
   KOS_GOWA_IMAGE=ghcr.io/aldinokemal/go-whatsapp-web-multidevice:v10.8.0
   KOS_GOWA_BASIC_AUTH=admin:GantiDenganSandiKuat123
   # Isi IP LAN/VPS server agar bisa diakses Web, Desktop, & Mobile
   KOS_GOWA_BIND_ADDRESS=192.168.1.10
   ```
   *(Jika GOWA akan di-reverse-proxy oleh Caddy/Nginx di mesin yang sama, biarkan `KOS_GOWA_BIND_ADDRESS=127.0.0.1`.)*
2. Jalankan container GOWA:
   ```bash
   docker compose --profile wa up -d
   ```
3. Buka `http://192.168.1.10:3000` (atau domain HTTPS proxy Anda), login dengan `KOS_GOWA_BASIC_AUTH`, lalu **Scan QR WhatsApp** dari HP.
4. Sesi login tersimpan permanen di `deploy/data/gowa/storages`, sehingga tidak perlu scan ulang saat container di-restart atau diperbarui.

---

## Pengaturan di Aplikasi Manajemen Sekolah (`/notifikasi-wa`)

Setelah GOWA berjalan dan QR sudah di-scan, buka menu **Notifikasi WhatsApp** (`/notifikasi-wa`) → **Konfigurasi Gateway** (di Mobile: tombol **Gateway**).

### 1. Isian Gateway

| Kolom | Isi dengan | Keterangan |
| :--- | :--- | :--- |
| **Provider WhatsApp** | `GOWA (go-whatsapp-web-multidevice)` | Mengaktifkan protokol GOWA & mengunci interval anti-ban |
| **Batas Harian** | `250` | Saran aman agar nomor pribadi tidak dibatasi WhatsApp |
| **Basic Auth GOWA (`username:password`)** | `admin:SandiUji123` | Harus sama persis dengan `APP_BASIC_AUTH` / `KOS_GOWA_BASIC_AUTH` |
| **Endpoint URL Server GOWA** | `https://...` atau `http://192.168.1.10:3000` | Akhiran `/send/message` otomatis ditambahkan aplikasi |
| **Device ID GOWA (`X-Device-Id`, Opsional)** | *(kosongkan)* | Isi hanya jika Anda menautkan lebih dari 1 nomor di satu server GOWA |

### 2. Aturan Waktu & Interval Anti-Ban

Untuk GOWA, interval anti-ban **wajib aktif** dengan setelan bawaan yang sudah aman:
- **Jeda Min–Max:** `15` – `35` detik acak antar-pesan (terkirim 1 pesan per jeda, aman walau Web, Desktop, dan Mobile terbuka bersamaan).
- **Istirahat tiap N pesan:** istirahat `5` menit setelah mengirim `20` pesan berturut-turut (`0` = matikan istirahat berkala).
- **Jam Aktif WIB:** `06` – `21` WIB (pesan di luar jam ini tetap berstatus *Menunggu* dan dikirim besok pagi).
- **Error Backoff otomatis:** bila GOWA terputus/gagal, jeda otomatis mundur `60 detik` → `3 menit` → `5 menit`.

### 3. Uji Koneksi & Aktifkan

1. Gulir ke bagian **Kirim Pesan Uji**.
2. Masukkan nomor HP tes (misalnya `081234567890`), lalu klik **Kirim Pesan Uji** *(bisa langsung dites sebelum tombol Simpan ditekan)*.
3. Setelah pesan uji masuk ke WhatsApp, centang:
   - **Aktifkan Pengiriman Otomatis WhatsApp Gateway**
   - **Kirim otomatis tanpa menekan tombol** *(agar aplikasi yang terbuka menguras antrean otomatis setiap 15 detik)*
   - Jenis notifikasi yang ingin diaktifkan (Scan Masuk/Pulang, Bolos, Ambang Alfa, Tagihan, Rapor, dll.).
4. Klik **Simpan Konfigurasi**.

> **OTP Situs Publik (`web-public`):** Fitur OTP Portal Wali dan Cek Status PMB otomatis memakai konfigurasi GOWA yang sama dan dikirim langsung secara *real-time* (tidak menunggu jam aktif antrean).

---

## Pemecahan Masalah (Troubleshooting)

- **Error: URL menunjuk ke perangkat ini (`localhost` / `127.0.0.1` ditolak)**
  Proteksi anti-SSRF menolak `localhost` dan `127.0.0.1`. Gunakan alamat IP LAN server (`http://192.168.1.10:3000`), IP VPS, atau URL HTTPS dari Cloudflare Tunnel (`https://...`).
- **Error: Format Basic Auth harus `username:password`**
  Pastikan kolom **Basic Auth GOWA** memuat tanda titik dua (`:`) dan baik username maupun password tidak kosong.
- **Pesan tetap berstatus `Menunggu` saat klik Kirim Antrean**
  Periksa apakah jam sekarang berada di luar **Jam Aktif WIB** (bawaan 06:00–21:00 WIB) atau sedang dalam masa tunggu jeda/istirahat anti-ban (aplikasi akan menampilkan sisa detik tunggunya).
- **Error `GOWA HTTP 500` atau pesan gagal terkirim**
  Buka dashboard GOWA di browser dan pastikan status perangkat WhatsApp masih tersambung (jika terputus/logout, lakukan Scan QR ulang).
