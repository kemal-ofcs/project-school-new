# Memasang Manajemen Sekolah di server sendiri (Docker)

Panduan ini untuk teknisi yang memasang aplikasi admin, situs publik sekolah,
dan server sinkronisasi 3-tier di **Linux** maupun **Windows + WSL 2** memakai
Docker.

Server tidak perlu internet untuk berjalan sehari-hari. Bila image diterima
sebagai berkas `.tar`, pemasangannya pun tidak butuh internet: berkas itu
memuat **lima image** bawaan (database, aplikasi admin, situs publik, sync
server 3-tier, dan proxy HTTPS Caddy + Coraza WAF). Profile opsional
`keamanan` (CrowdSec) dan `wa` (GOWA) hanya ditarik bila Anda mengaktifkannya.

Untuk server Windows tanpa Docker ada paket terpisah dengan panduannya sendiri
(`manajemen-sekolah-<versi>-windows.zip`).

## Yang dibutuhkan

- **Linux:** komputer/server dengan Docker dan Docker Compose.
- **Windows + WSL 2:** Windows 10/11 64-bit (virtualisasi BIOS/VT-x/AMD-V aktif).
  WSL 2, Ubuntu, dan Docker Engine bisa dipasang otomatis lewat
  `Pasang-Prasyarat-Windows.cmd` di folder ini.
- Image aplikasi dari Kemal Office Studio: satu berkas `.tar`, atau alamat
  registry beserta aksesnya.
- Alamat akses: `localhost` (uji coba lokal), alamat IP tetap LAN/VPN, atau
  dua nama domain (satu untuk aplikasi admin, satu untuk situs publik).

## Langkah pemasangan

### Tahap 1 — Pasang prasyarat

- **Windows + WSL 2:**
  1. Ekstrak folder paket ini ke lokasi tetap, misalnya
     `C:\ManajemenSekolah` (jangan dijalankan dari dalam berkas `.zip`).
  2. Klik kanan **`Pasang-Prasyarat-Windows.cmd`** → **Run as administrator**.
     Wizard akan mendeteksi perangkat lalu menawarkan pemasangan **WSL 2 +
     Ubuntu**, **Docker Engine di dalam Ubuntu WSL 2** (disarankan), serta
     opsional **Cloudflared** dan **Tailscale**.
  3. Bila wizard menampilkan status `[PERLU RESTART]`:
     - Restart Windows 1x.
     - Buka aplikasi **Ubuntu** dari Start Menu sekali untuk membuat username
       dan password Linux.
     - Jalankan ulang **`Pasang-Prasyarat-Windows.cmd`** (*Run as
       administrator*) untuk menyelesaikan pemasangan Docker Engine di WSL 2.
  4. Laporan ringkas pemasangan tersimpan di `HASIL-PRASYARAT.txt`.
- **Linux:** pastikan `docker` dan plugin `docker compose` sudah terpasang
  (`docker compose version`).

### Tahap 2 — Muat image dan jalankan wizard `siapkan-server.sh`

1. Buka terminal:
   - **Windows + WSL 2:** buka aplikasi **Ubuntu** (Start Menu), lalu **salin
     folder paket ke disk Linux native (`ext4`)** terlebih dahulu (misalnya
     `/opt/manajemen-sekolah`), baru masuk ke sana:

     ```bash
     sudo mkdir -p /opt/manajemen-sekolah
     sudo cp -r /mnt/c/ManajemenSekolah/. /opt/manajemen-sekolah/
     cd /opt/manajemen-sekolah
     ```

     > **PENTING (Performa WSL 2):** jangan menjalankan `docker compose`
     > langsung dari `/mnt/c/...`. Di WSL 2, folder `/mnt/c/...` melewati
     > jembatan filesystem `9p` ke NTFS Windows sehingga query database
     > SQLite/libSQL bisa menjadi puluhan kali lipat lebih lambat.

   - **Linux:** masuk ke folder tempat paket ini disalin, misalnya:

     ```bash
     cd /opt/manajemen-sekolah
     ```

2. Siapkan image aplikasi dengan salah satu cara:
   - **Berkas `.tar`:** `docker load -i manajemen-sekolah-<versi>.tar`
     *(tambahkan `sudo` bila muncul error izin socket Docker)*.
   - **Registry:** `docker login <alamat-registry>`.
3. Jalankan wizard konfigurasi otomatis:

   ```bash
   sudo bash siapkan-server.sh
   ```

   Wizard akan mendeteksi perangkat, mode lingkungan (Linux Native vs WSL 2),
   IP LAN, serta CGNAT, menawarkan pemasangan opsional **Tailscale** dan
   **Cloudflare Tunnel (`cloudflared` + service token)**, membuat berkas `.env`
   (termasuk `KOS_SETUP_TOKEN` dan `KOS_SYNC_INTERNAL_SECRET` acak),
   menampilkan pratinjau rencana perubahan untuk dikonfirmasi, lalu menjalankan
   `docker compose`.

   > **Tips uji coba lokal di Windows + WSL 2:** pada mode WSL 2, nilai bawaan
   > wizard otomatis menggunakan **`localhost`** dan **`localhost:8443`** (cukup
   > tekan Enter), karena IP virtual WSL (`172.x.x.x`) bisa berubah setiap kali
   > PC direstart atau setelah `wsl --shutdown`.

   Laporan akhir wizard tersimpan di `HASIL-SIAPKAN.txt` (nilai rahasia
   `KOS_SETUP_TOKEN` tidak ditulis ke berkas laporan — lihat langsung di layar
   terminal atau di berkas `.env`).

   *(Jika ingin mengisi `.env` secara manual tanpa wizard, lihat bagian
   [Mengisi .env](#mengisi-env) di bawah.)*

### Tahap 3 — Aktivasi awal (`/setup`) dan penguncian

1. Buka `https://<KOS_SITE_ADDRESS>/setup` di browser (misalnya
   `https://localhost/setup`).
   - Pada mode `KOS_TLS=internal`, browser menampilkan peringatan sertifikat
     pada kunjungan pertama → klik **Advanced** → **Proceed**.
2. Halaman `/setup` menampilkan **kode server**, berawalan `S-`. Kirim kode
   itu kepada Kemal Office Studio untuk mendapatkan lisensi.
3. Setelah lisensi diterima, kembali ke `/setup`: isi **token** (nilai
   `KOS_SETUP_TOKEN` dari layar wizard atau berkas `.env`), data akun
   **Superadmin**, dan tempel **teks lisensinya**.
4. Cetak atau salin **delapan kode pemulihan** yang tampil. Kode itu hanya
   tampil sekali dan menjadi satu-satunya jalan masuk bila password Superadmin
   terlupa.
5. **Tutup halaman `/setup`:** kosongkan baris `KOS_SETUP_TOKEN=` di `.env`,
   lalu jalankan ulang layanan:
   - Dengan CrowdSec aktif: `docker compose --profile keamanan up -d`
   - Tanpa CrowdSec: `docker compose up -d`

Setelah selesai, aplikasi admin dibuka di `https://<KOS_SITE_ADDRESS>` dan
situs publik di `https://<KOS_PUBLIC_ADDRESS>`.

## Menyalakan, mematikan, dan memantau server

Semua perintah dijalankan dari dalam folder paket (di WSL 2: terminal Ubuntu).
Bila Anda mengaktifkan CrowdSec, sertakan `--profile keamanan` agar kontainer
`sekolah-crowdsec` ikut dikelola.

- **Mematikan sementara (data di folder `data/` tetap aman):**

  ```bash
  docker compose --profile keamanan down
  ```

  *(Gunakan `docker compose down` bila CrowdSec tidak diaktifkan.)*

- **Menyalakan kembali:**

  ```bash
  docker compose --profile keamanan up -d
  ```

- **Khusus Windows + WSL 2 — hemat RAM setelah mematikan server:** jalankan
  perintah ini di Command Prompt atau PowerShell Windows setelah `down` agar
  VM WSL 2 benar-benar berhenti:

  ```cmd
  wsl --shutdown
  ```

- **Memeriksa status kontainer dan log:**

  ```bash
  docker compose --profile keamanan ps
  docker compose logs --tail=50 proxy
  docker compose logs --tail=50 web
  docker compose logs --tail=50 sync
  ```

## Mengisi .env

Bila Anda tidak memakai `siapkan-server.sh`, salin `.env.example` menjadi
`.env`, lalu isi minimal tiga nilai berikut: `KOS_SITE_ADDRESS`,
`KOS_PUBLIC_ADDRESS`, dan `KOS_SETUP_TOKEN`. Pada paket berkas `.tar`,
`KOS_WEB_IMAGE`, `KOS_PUBLIC_IMAGE`, `KOS_PROXY_IMAGE`, dan `KOS_SYNC_IMAGE`
sudah terisi. Pada jalur registry, isi keempatnya dengan alamat yang Anda
terima.

### KOS_SITE_ADDRESS dan KOS_PUBLIC_ADDRESS

Kedua isian ini adalah alamat yang nanti diketik di browser, tanpa `https://`.
Isinya tergantung siapa yang membuka aplikasi.

**Uji coba lokal di PC yang sama (Windows + WSL 2):**

```env
KOS_SITE_ADDRESS=localhost
KOS_PUBLIC_ADDRESS=localhost:8443
KOS_TLS=internal
```

**Hanya di jaringan sekolah (WiFi atau LAN yang sama).** Pakai alamat IP
server:

1. Di terminal Linux, jalankan `hostname -I` (angka pertama, misalnya
   `192.168.1.10`). Di Windows, cek baris `IPv4 Address` dari `ipconfig`.
2. Isi:

   ```env
   KOS_SITE_ADDRESS=192.168.1.10
   KOS_PUBLIC_ADDRESS=192.168.1.10:8443
   KOS_TLS=internal
   ```

   Situs publik memakai port `8443` karena kedua alamat harus berbeda, dan
   `docker-compose.yml` sudah membuka port itu.

Alamat IP ini bisa berubah setelah router atau server dinyalakan ulang, dan
aplikasi tidak lagi terbuka di alamat lama. Supaya tetap, atur "DHCP
reservation" untuk server ini di halaman router, atau beri alamat IP tetap di
pengaturan jaringan servernya.

**Dibuka dari internet dengan IP publik.** Pakai nama domain milik sekolah:

1. Di panel penyedia domain, buat dua A record yang mengarah ke IP publik
   server, misalnya `admin` untuk aplikasi admin dan `@` atau `www` untuk situs
   publik.
2. Buka port 80 dan 443 (TCP) di firewall server (misalnya
   `sudo ufw allow 80,443/tcp`) dan, bila server ada di jaringan sekolah,
   teruskan kedua port itu dari router ke IP lokal server.
3. Isi:

   ```env
   KOS_SITE_ADDRESS=admin.sekolah.sch.id
   KOS_PUBLIC_ADDRESS=www.sekolah.sch.id
   KOS_TLS=email-pengelola@sekolah.sch.id
   ```

   Dengan alamat email di `KOS_TLS`, sertifikat HTTPS resmi diterbitkan
   otomatis dan peringatan sertifikat tidak muncul.

Server di jaringan sekolah butuh IP publik untuk cara ini. Bandingkan IP WAN
di halaman router dengan hasil `curl ifconfig.me` di server. Bila berbeda,
koneksi internetnya memakai CGNAT dan server tidak bisa dijangkau langsung dari
internet: gunakan **Cloudflare Tunnel** atau **Tailscale** di bawah, minta IP
publik ke penyedia internet, atau pasang di VPS.

### KOS_SETUP_TOKEN

Kata sandi sekali pakai untuk membuka halaman `/setup`. Token ini **bukan
lisensi** dan **bukan password Superadmin**: Anda membuatnya sendiri, dan
gunanya hanya supaya tidak ada orang lain yang mendahului Anda membuat akun
Superadmin pertama. Isinya minimal 32 karakter acak.

Cara membuatnya secara manual:

```bash
openssl rand -base64 32
```

Salin seluruh baris yang muncul (termasuk tanda `=` bila ada), lalu tempel di
`.env` tanpa spasi dan tanpa tanda petik:

```env
KOS_SETUP_TOKEN=q8Zr2mVx...=
```

Simpan juga token itu di catatan untuk diketik ulang di halaman `/setup`.
Setelah Superadmin dibuat, kosongkan lagi isian ini lalu jalankan ulang
`docker compose`.

## Dibuka dari internet tanpa IP publik (Cloudflare Tunnel)

Banyak koneksi internet rumah dan sekolah memakai CGNAT sehingga *port
forwarding* di router tidak menerima koneksi dari internet. Cloudflare Tunnel
membalik arahnya: server ini yang menyambung ke Cloudflare, lalu pengunjung
masuk lewat Cloudflare. Paket **Free** sudah cukup.

Yang dibutuhkan: domain milik sendiri dan akun Cloudflare.

### 1. Pastikan koneksinya memang CGNAT

Jalankan `tracert -d -h 3 8.8.8.8` (Windows) atau `traceroute -n -m 3 8.8.8.8`
(Linux). Bila hop ke-2/3 berisi alamat berawalan `10.`, `100.64`–`100.127`,
atau `172.16`–`172.31`, koneksinya memakai CGNAT.

### 2. Hubungkan domain ke Cloudflare

1. Daftar di `https://dash.cloudflare.com`, pilih **Add a site** → **Connect
   a domain**, ketik nama domain tanpa `www` dan tanpa `https://`, lalu pilih
   paket **Free**.
2. Pada daftar DNS hasil impor, hapus record A lama yang mengarah ke IP lokal
   atau IP lama (misalnya `admin` dan `www`).
3. Ganti nameserver di panel penyedia domain dengan dua nameserver yang
   diberikan Cloudflare, lalu tunggu sampai status domain aktif.

### 3. Buat tunnel dan pasang `cloudflared`

1. Di Cloudflare, buka **Networking** → **Tunnels** → **Create a tunnel**,
   pilih **Cloudflared**, beri nama (misalnya `server-sekolah`).
2. Pasang `cloudflared` dengan salah satu cara:
   - **Otomatis (Linux & Ubuntu WSL 2):** jalankan `sudo bash siapkan-server.sh`,
     pilih **Ya (`y`)** saat ditanya pemasangan **Cloudflare Tunnel
     (`cloudflared`)**, lalu tempel token tunnel bila sudah tersedia.
   - **Manual — Linux:** pilih tab Debian/Ubuntu di halaman Cloudflare, lalu
     jalankan perintah instalasi dan `sudo cloudflared service install <TOKEN>`
     yang ditampilkan.
   - **Manual — Docker (Linux & Ubuntu WSL 2, mode background):** jalankan
     dengan `--network host` (jangan mode `bridge` default dan jangan tanpa
     `-d`):

     ```bash
     docker run -d --name sekolah-cloudflared --restart unless-stopped --network host \
       cloudflare/cloudflared:latest tunnel --no-autoupdate run --token <TOKEN_DARI_DASH_CLOUDFLARE>
     ```

   - **Manual — Windows host:** bisa dipasang lewat
     **`Pasang-Prasyarat-Windows.cmd`** (tempel token tunnel saat diminta),
     atau unduh `.msi` 64-bit dari halaman Cloudflare lalu jalankan di Command
     Prompt (**Run as administrator**):

     ```cmd
     cloudflared.exe service install <TOKEN_DARI_DASH_CLOUDFLARE>
     ```
3. Tunggu sampai status connector menjadi **Connected** / **Healthy**.

> Token `service install eyJ...` bersifat rahasia — jangan dikirim ke siapa
> pun.

### 4. Arahkan alamat ke proxy Docker (port 443)

Pada **Paket Docker**, port internal aplikasi (`3000`, `3001`, `8090`) sengaja
tidak dibuka ke host. Semua lalu lintas masuk lewat **Caddy** di port `443`
agar tetap dilindungi **Coraza WAF + CrowdSec** dan path `/_sync/*` untuk
aplikasi Desktop/Mobile 3-tier ikut terlayani otomatis.

Di tab **Routes** → **Add route** → **Published application**, buat dua route
(**pastikan Type = `HTTPS`**, bukan `HTTP`, dan **URL = `127.0.0.1:443`**,
bukan port `3000`/`3001`):

| Subdomain | Domain | Path | Type | URL (Service) |
| --- | --- | --- | --- | --- |
| `admin` | domain Anda | kosong | `HTTPS` | `127.0.0.1:443` |
| `www` | domain Anda | kosong | `HTTPS` | `127.0.0.1:443` |

Pada **kedua route**, buka **Additional application settings** → **TLS**:
- Aktifkan **No TLS Verify** (karena Caddy memakai sertifikat internal).
- Isi **Origin Server Name** sesuai hostname route-nya:
  - Route `admin` → `admin.domain-anda`
  - Route `www` → `www.domain-anda`

*(Route `admin` otomatis melayani aplikasi admin sekaligus `/_sync/*` untuk
koneksi Desktop/Mobile 3-tier KOSP2.)*

### 5. Alihkan domain utama ke `www`

1. Di **DNS** → **Records**, klik **Add record**:
   - Type: `A`, Name: `@`, IPv4 address: `192.0.2.1`, Proxy status: **Proxied**
     (awan oranye).
2. Buka **Rules** → **Redirect Rules** → pilih template **Redirect from root
   to WWW**:
   - Request URL: `https://domain-anda/*`
   - Target URL: `https://www.domain-anda/${1}`
   - Status code: `301`, centang **Preserve query string**, lalu **Deploy**.

### 6. Isi `.env` dan mulai ulang

```env
KOS_SITE_ADDRESS=admin.domain-anda
KOS_PUBLIC_ADDRESS=www.domain-anda
KOS_TLS=internal
```

`KOS_TLS` tetap `internal`: sertifikat HTTPS untuk pengunjung diurus oleh
Cloudflare. Jalankan ulang layanan:

```bash
docker compose --profile keamanan up -d
```

Bila lisensi dikunci ke alamat, cantumkan `admin.domain-anda` dan
`www.domain-anda`.

### 7. Uji dari luar & bila ada kendala

Matikan WiFi di HP lalu buka lewat data seluler:
- `https://admin.domain-anda/setup` (atau halaman login).
- `https://domain-anda` → dialihkan ke `https://www.domain-anda`.

Jika ada masalah:
- **502 Bad Gateway:** kontainer `sekolah-proxy` mati, Service URL belum
  `https://127.0.0.1:443`, atau **No TLS Verify** belum diaktifkan.
- **Situs tidak dapat dijangkau setelah DNS berubah:** jalankan
  `ipconfig /flushdns` di Windows; di HP nyalakan lalu matikan mode pesawat.
- **524 A timeout occurred:** batas tunggu Cloudflare adalah 100 detik; proses
  berat (misalnya impor Excel sangat besar) mungkin tetap selesai di server.
- **Tunnel Down/Inactive:** di Windows buka `services.msc` lalu start
  **Cloudflared agent**; di Linux jalankan `sudo systemctl restart cloudflared`.

## Akses privat staf tanpa domain (Tailscale)

Bila sekolah tidak butuh domain publik dan hanya ingin guru/staf (termasuk
aplikasi Desktop/Mobile) mengakses server dari luar jaringan sekolah secara
aman, gunakan **Tailscale** (gratis untuk tim kecil, menembus CGNAT otomatis
tanpa setting router).

### 1. Pasang dan login Tailscale di server

- **Otomatis (Linux & Ubuntu WSL 2):** jalankan `sudo bash siapkan-server.sh`
  lalu pilih **Ya (`y`)** saat ditanya pemasangan **Tailscale**. Setelah wizard
  selesai, cukup jalankan login di bawah:

  ```bash
  sudo tailscale up
  tailscale ip -4
  ```

- **Manual (Linux & Windows + WSL 2):**

  ```bash
  curl -fsSL https://tailscale.com/install.sh | sh
  sudo tailscale up
  tailscale ip -4
  ```

  Buka tautan login yang tampil di browser, masuk dengan akun admin sekolah,
  lalu catat alamat IP tetap Tailscale (`100.x.y.z`).

  > **Catatan Windows + WSL 2:** pada Windows 10 (mode jaringan NAT), memasang
  > Tailscale **di dalam Ubuntu WSL 2** membuat perangkat staf bisa langsung
  > menjangkau port `443`/`8443` kontainer Docker tanpa perlu aturan tambahan
  > `netsh interface portproxy`. *(Bila memilih memasang Tailscale di host
  > Windows lewat `Pasang-Prasyarat-Windows.cmd`, pastikan trafik port `443`
  > dan `8443` diteruskan ke WSL 2.)*

### 2. Perbarui `.env` dan mulai ulang

```env
KOS_SITE_ADDRESS=100.x.y.z
KOS_PUBLIC_ADDRESS=100.x.y.z:8443
KOS_TLS=internal
```

Jalankan ulang layanan:

```bash
docker compose --profile keamanan up -d
```

### 3. Pasang Tailscale di perangkat staf

Pasang Tailscale di laptop/HP staf resmi lalu login ke jaringan Tailscale yang
sama (atau bagikan akses perangkat dari dashboard
`https://login.tailscale.com/admin`). Staf cukup membuka
`https://100.x.y.z` (admin) atau menghubungkan Desktop/Mobile lewat kode
koneksi **KOSP2**.

Batasi akses lewat menu **Access Controls (ACL)** di dashboard Tailscale agar
hanya perangkat staf yang bisa mengakses port aplikasi (`443` dan `8443`).

## Situs publik

Situs publik dibuka di `https://<KOS_PUBLIC_ADDRESS>`. Isinya diatur dari
aplikasi admin, dan situs baru bisa tampil setelah Superadmin dibuat dan
lisensi terpasang.

Sebelum itu, dan setiap kali lisensinya tidak berlaku untuk server ini,
pengunjung melihat pemberitahuan "Situs ini sedang tidak tersedia" (HTTP `503`).
Penyebab sebenarnya tampil di halaman masuk aplikasi admin.

Bila lisensi dikunci ke alamat, alamat situs publik harus ikut tercantum di
lisensi, bersama alamat aplikasi admin.

## Lisensi

Kode server terikat pada database, bukan pada komputernya. Memindahkan folder
`data/db` (berkas `sekolah.db`) ke server lain tidak mengubah kodenya, dan
lisensinya tetap berlaku. Database yang dibuat baru mendapat kode baru dan
butuh lisensi baru.

Bila lisensi dikunci ke sebuah alamat, aplikasi hanya bisa dibuka lewat alamat
itu. Membukanya lewat alamat lain menampilkan layar aktivasi.

Saat masa sewa berakhir, aplikasi tetap bisa dibuka dalam mode baca-saja: data
bisa dilihat dan diekspor, tetapi tidak bisa diubah. Situs publik tetap tampil,
tetapi pendaftaran online ditutup sementara. Superadmin memasang lisensi
perpanjangan dari Pengaturan, bagian Lisensi.

## Peringatan sertifikat di jaringan lokal

Dengan `KOS_TLS=internal`, server membuat sertifikatnya sendiri, sehingga
browser menampilkan peringatan pada kunjungan pertama. Ada dua cara
menanganinya:

- Lanjutkan lewat peringatan itu di setiap perangkat.
- Pasang sertifikat akar server di setiap perangkat supaya peringatannya
  hilang. Berkasnya ada di
  `data/caddy/caddy/pki/authorities/local/root.crt`.

HTTPS tidak bisa dilewati. Browser hanya mengizinkan kamera, yang dipakai
pemindai QR dan foto bukti, pada alamat HTTPS.

## Cadangan

Seluruh data bawaan ada di folder `data/db` (`sekolah.db`, mode SQLite WAL
berkecepatan tinggi). `cadangkan.sh` menghentikan aplikasi sebentar selama
beberapa detik agar WAL tersimpan utuh, mengemas folder itu ke
`cadangan/database-<tanggal>.tar.gz`, lalu menyalakannya lagi (dan otomatis
mendukung `data/database` bila Anda memakai mode legacy `--profile libsql`).
Hanya 14 salinan terbaru yang disimpan; ubah lewat `KOS_SIMPAN_CADANGAN`.

*(Untuk pemasangan manual tanpa `siapkan-server.sh`, pastikan folder database
dan log dimiliki UID `1000:1000` sebelum `docker compose up -d`:
`mkdir -p data/db data/logs && sudo chown -R 1000:1000 data/db data/logs`.)*

`siapkan-server.sh` dapat memasang jadwal ini otomatis. Bila ingin memasang
manual, jalankan `crontab -e`, lalu tambahkan satu baris (sesuaikan
foldernya):

```cron
0 2 * * * cd /opt/manajemen-sekolah && sh cadangkan.sh >> cadangan.log 2>&1
```

Cadangan di server yang sama ikut hilang bila server rusak atau terkena
ransomware. Karena itu:

- **Simpan salinan kedua di luar server**, setidaknya seminggu sekali: hard
  disk eksternal yang dicabut setelah disalin, atau penyimpanan cloud milik
  sekolah. Server tidak boleh bisa menghapus salinan itu.
- **Berkas cadangan berisi seluruh data sekolah**, termasuk hash password.
  Simpan seperti dokumen rahasia.
- **Uji pemulihan sekali per semester**, di komputer lain:
  1. Salin folder pemasangan (tanpa `data/`) dan satu berkas cadangan.
  2. Jalankan `mkdir -p data/logs && tar -xzf <berkas cadangan> -C data && sudo chown -R 1000:1000 data/db data/logs`.
  3. Jalankan `docker compose up -d`, lalu periksa data terbaru bisa dibuka.

Pemasangan yang memakai Turso Cloud punya pemulihan titik waktu dari Turso
sendiri, sesuai paket langganannya.

## Memperbarui aplikasi

Ganti versi pada `KOS_WEB_IMAGE`, `KOS_PUBLIC_IMAGE`, `KOS_PROXY_IMAGE`, dan
`KOS_SYNC_IMAGE` di `.env`, lalu:

- Berkas `.tar`: muat berkas versi baru dengan `docker load -i <berkas>`, lalu
  jalankan `docker compose --profile keamanan up -d`.
- Registry: jalankan `docker compose pull`, lalu
  `docker compose --profile keamanan up -d`.

Data tidak tersentuh: ia ada di folder `data/`, di luar image.

## Aplikasi Desktop dan Mobile

### Jalur utama (disarankan): 3-tier aman (`KOSP2`)

Paket Docker sudah menyertakan `sekolah-sync` yang otomatis dilayani di path
`/_sync/*` pada alamat aplikasi admin (`https://<KOS_SITE_ADDRESS>`).

- **Port database `8080` tetap tertutup** dan tidak pernah dibuka ke jaringan.
- Desktop dan Mobile tidak menyimpan token database apa pun.
- Cukup hubungkan perangkat lewat kode koneksi **KOSP2** yang dibuat dari
  Pengaturan di Web Admin.

### Jalur legacy (opsional): koneksi libSQL langsung (`--profile libsql`)

Secara bawaan, layanan `database` (`sqld`) tidak dijalankan karena SQLite WAL
lokal jauh lebih cepat dan hemat RAM. Jalur ini hanya dipakai bila Anda
benar-benar membutuhkan klien lama yang menyambung langsung ke `sqld`:

1. Di `.env`, arahkan database ke `sqld`:

   ```env
   KOS_DATABASE_URL=http://database.internal:8080
   KOS_DATABASE_PROVIDER=self_hosted
   KOS_SYNC_DATABASE_PROVIDER=self_hosted
   ```

2. Buat kunci dan token database:

   ```bash
   docker compose run --rm --no-deps --entrypoint node \
     -v "$PWD/buat-token-database.mjs:/buat-token-database.mjs:ro" \
     web /buat-token-database.mjs
   ```

   Salin kedua baris keluarannya (`KOS_DATABASE_JWT_KEY=...` dan
   `KOS_DATABASE_AUTH_TOKEN=...`) ke `.env`.
3. Di `docker-compose.yml`, pada layanan `database`, hapus tanda `#` di depan
   `environment:` dan baris di bawahnya, lalu buka akses sesuai jalur (A: HTTPS
   proxy via `KOS_DATABASE_ADDRESS` + `Caddyfile`; B: VPN + `ports:`; C: LAN
   kabel staf + `ports:`).
4. Jalankan `docker compose --profile libsql --profile keamanan up -d`.
5. Bila perangkat hilang atau staf keluar, cabut perangkat di Pengaturan →
   Perangkat terdaftar (Superadmin) lalu ulangi langkah 2 dan 4 agar token lama
   langsung tidak berlaku.

## Keamanan Perimeter (Coraza WAF & CrowdSec)

Image proxy bawaan (`KOS_PROXY_IMAGE`) sudah menyertakan **Coraza WAF + OWASP
Core Rule Set (CRS)** yang aktif bawaan (`KOS_WAF_MODE=On`) dan bekerja 100%
offline. URL pemindai otomatis (`/.env`, `/.git`, `/phpmyadmin`, `/backup.sql`,
`/wp-login.php`, dll.) dibalas `404` polos dan dicatat ke
`data/caddy/logs/access.log` (format JSON).

- **Diagnostik WAF sementara:** bila ada alur sah yang dicurigai terkena blokir
  `403`, ubah `KOS_WAF_MODE=DetectionOnly` di `.env`, jalankan
  `docker compose up -d proxy`, periksa log, lalu kembalikan ke
  `KOS_WAF_MODE=On`.
- **Auto-ban IP dengan CrowdSec (opsional, `--profile keamanan`):**
  1. Buat kunci bouncer di `.env`: `KOS_CROWDSEC_API_KEY=<hasil openssl rand -hex 24>`.
  2. Set `KOS_CROWDSEC_ENABLED=1`.
  3. Bila server memiliki internet dan ingin menarik *Community Blocklist*, set
     `KOS_CROWDSEC_ONLINE=1` (bawaan `0` untuk mode offline penuh).
  4. Jalankan `docker compose --profile keamanan up -d`.
  5. Pastikan folder `./data/logs` dapat ditulis oleh UID `1000` (`node`) di
     server Linux agar `security.jsonl` tercatat (`mkdir -p data/logs && chown 1000:1000 data/logs`).
  6. Skenario bawaan: sentuhan akun jebakan Canary (`1x` → ban `24h`), URL
     umpan (`2x/5m` → ban `12h`), dan brute-force/gagal 2FA/HTTP `429`
     (`5x/2m` → ban `4h`).
  7. Pantau blokir dengan `docker exec sekolah-crowdsec cscli decisions list`.

Panduan lengkap hardening host (firewall Windows/`ufw` + Docker `DOCKER-USER`,
SSH key-only, VPN Tailscale/WireGuard, enkripsi disk, dan backup 3-2-1):
[KEAMANAN-SERVER.md](./KEAMANAN-SERVER.md).

## Notifikasi WhatsApp (GOWA)

Untuk menghubungkan gateway WhatsApp mandiri (`go-whatsapp-web-multidevice`)
baik lewat Docker di server ini, Cloudflare Tunnel, maupun uji coba di Vercel,
ikuti langkah lengkap di [PANDUAN-GOWA.md](./PANDUAN-GOWA.md).

## Bila ada yang tidak jalan (Cara mengatasi)

- **Browser menampilkan `refused to connect` / `/setup` tidak bisa dibuka:**
  1. Periksa status semua kontainer di folder pemasangan (`/opt/manajemen-sekolah`):
     ```bash
     docker compose --profile keamanan ps -a
     ```
     Pastikan `sekolah-sync` (`healthy`), `sekolah-web`, `sekolah-situs`, dan
     `sekolah-proxy` semuanya `Up` (bukan `Restarting` / `Exited`).
  2. Bila `sekolah-proxy` atau kontainer lain `Restarting`, baca log terakhirnya:
     ```bash
     docker compose logs --tail=30 proxy
     docker compose logs --tail=30 sync
     ```
  3. Bila muncul error `port is already allocated` pada port `80`/`443`: ada
     program lain di host memakai port tersebut (misalnya Apache/IIS/Dapodik).
     Hentikan program tersebut atau ganti port di `.env` dan `docker-compose.yml`.
  4. Bila muncul error image tidak ditemukan (`pull access denied`), muat dulu
     berkas `.tar`-nya: `docker load -i manajemen-sekolah-<versi>.tar`.

- **Error `Could not get lock /var/lib/dpkg/lock-frontend (unattended-upgrade)` saat memasang Tailscale / Docker / Cloudflared:**
  - Itu berarti Ubuntu sedang menjalankan update sistem otomatis di latar
    belakang (**jangan** menghapus berkas lock secara paksa karena bisa merusak
    sistem).
  - `siapkan-server.sh` otomatis menunggu hingga 3 menit. Bila tetap timeout,
    tunggu 1–2 menit lalu jalankan perintah yang otomatis menunggu kunci bebas:
    ```bash
    sudo apt-get -o DPkg::Lock::Timeout=300 install -y tailscale tailscale-archive-keyring \
      && sudo systemctl enable --now tailscaled && sudo tailscale up
    ```

- **Aplikasi terasa sangat lambat di Windows + WSL 2 (loading halaman/dashboard berdetik-detik):**
  - Jalankan `df -T data/db` di Ubuntu WSL 2.
  - Bila kolom `Type` bertuliskan **`9p`**, artinya folder berjalan di drive
    Windows (`/mnt/c/...`). Pindahkan ke disk Linux native (`ext4`), misalnya
    `/opt/manajemen-sekolah`:
    ```bash
    docker compose --profile keamanan down
    sudo mkdir -p /opt/manajemen-sekolah
    sudo cp -a /mnt/c/ManajemenSekolah/. /opt/manajemen-sekolah/
    sudo chown -R 1000:1000 /opt/manajemen-sekolah/data/db /opt/manajemen-sekolah/data/logs
    cd /opt/manajemen-sekolah && docker compose --profile keamanan up -d
    ```

- **Cloudflare Tunnel menampilkan `Host Error` / `502 Bad Gateway` (`dial tcp 127.0.0.1:3000: connect: connection refused`):**
  - Pada Paket Docker, port `3000`/`3001` tertutup. Di `dash.cloudflare.com` →
    Tunnel → tab **Routes**, pastikan kedua route (`admin` dan `www`) memakai
    **Type = `HTTPS`** dan **URL = `127.0.0.1:443`** (bukan `HTTP` / port
    `3000`/`3001`), dengan **No TLS Verify: ON** dan **Origin Server Name**
    diisi sesuai hostname-nya.
  - Bila menjalankan `cloudflared` via Docker, **wajib** memakai `-d --restart
    unless-stopped --network host` (bukan mode `bridge` default dan bukan
    *foreground* tanpa `-d` yang membuat terminal tampak "macet" dan mati saat
    jendela ditutup).

- **Error saat `cloudflared service install <TOKEN>` ("service already exists") atau bentrok Windows vs WSL 2:**
  - Copot dulu service lama lalu pasang ulang dengan token baru:
    - Di Windows (CMD Administrator): `cloudflared.exe service uninstall` lalu
      `cloudflared.exe service install <TOKEN>`
    - Di Linux / Ubuntu WSL 2: `sudo cloudflared service uninstall` lalu
      `sudo cloudflared service install <TOKEN>`
  - Jangan menjalankan token tunnel yang sama secara bersamaan di Windows host
    dan di dalam WSL 2/Docker — pilih salah satu saja.

- **HP tidak bisa membuka IP Tailscale di Windows + WSL 2:**
  - Pastikan IP di `.env` adalah hasil `tailscale ip -4` **di dalam Ubuntu
    WSL 2**, bukan IP Tailscale milik aplikasi Windows host (keduanya memiliki
    IP `100.x.y.z` yang berbeda).
  - Pastikan Tailscale di HP sudah aktif (status *Connected*) dan masuk ke
    jaringan Tailscale yang sama.

- **Setelah PC restart atau `wsl --shutdown`, alamat IP lama tidak bisa dibuka:**
  - IP virtual WSL (`172.x.x.x`) berubah setiap restart. Gunakan `localhost`
    (uji lokal di PC sendiri), IP tetap Tailscale (`100.x.y.z`), atau domain
    Cloudflare Tunnel.

- **Error `SQLITE_READONLY` / gagal menulis log keamanan di Linux / WSL 2:**
  - Pastikan folder `data/db` dan `data/logs` dimiliki UID `1000:1000`:
    ```bash
    sudo chown -R 1000:1000 data/db data/logs
    docker compose --profile keamanan restart sync web public
    ```

- **Situs publik menampilkan "Situs ini sedang tidak tersedia" (`HTTP 503`):**
  - Kondisi ini **normal** sebelum akun Superadmin dibuat dan lisensi aktif
    dipasang di `https://<KOS_SITE_ADDRESS>/setup`.

- **Lupa mematikan atau ingin membebaskan RAM di Windows:**
  - Jalankan `docker compose --profile keamanan down` di Ubuntu WSL 2, lalu
    `wsl --shutdown` di Command Prompt Windows (data di `data/` tetap aman).
