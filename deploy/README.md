# Memasang Manajemen Sekolah di server sendiri

Panduan ini untuk teknisi yang memasang aplikasi admin dan situs publik
sekolah di server milik sekolah.
Server tidak perlu internet untuk berjalan sehari-hari. Bila image diterima
sebagai berkas `.tar`, pemasangannya pun tidak butuh internet: berkas itu
memuat keempat image yang dipakai, termasuk database dan proxy. Yang harus
sudah terpasang di server hanya Docker.

Untuk server Windows tanpa Docker ada paket terpisah dengan panduannya sendiri
(`manajemen-sekolah-<versi>-windows.zip`).

## Yang dibutuhkan

- Komputer atau server dengan Docker dan Docker Compose.
- Image aplikasi dari Kemal Office Studio: sebagai satu berkas `.tar`, atau
  sebagai alamat registry beserta aksesnya.
- Alamat IP tetap untuk server di jaringan sekolah, atau dua nama domain: satu
  untuk aplikasi admin, satu untuk situs publik.

## Langkah pemasangan

1. Salin folder ini ke server.
2. Siapkan image-nya dengan salah satu cara:
   - Berkas `.tar`: `docker load -i manajemen-sekolah-<versi>.tar`
   - Registry: `docker login <alamat-registry>`
3. Salin `.env.example` menjadi `.env`, lalu isi `KOS_SITE_ADDRESS`,
   `KOS_PUBLIC_ADDRESS`, dan `KOS_SETUP_TOKEN`. Pada paket berkas `.tar`,
   `KOS_WEB_IMAGE` dan `KOS_PUBLIC_IMAGE` sudah terisi. Pada jalur registry,
   isi keduanya dengan alamat yang Anda terima. Cara mendapatkan isinya ada di
   bagian [Mengisi .env](#mengisi-env) di bawah.
4. Jalankan `docker compose up -d`.
5. Buka `https://<KOS_SITE_ADDRESS>/setup` di browser. Halaman itu menampilkan
   kode server, berawalan `S-`. Kirim kode itu kepada Kemal Office Studio untuk
   mendapatkan lisensi.
6. Setelah lisensi diterima, kembali ke `/setup`: isi token, data akun
   Superadmin, dan tempel teks lisensinya.
7. Cetak atau salin delapan kode pemulihan yang tampil. Kode itu hanya tampil
   sekali, dan menjadi satu-satunya jalan masuk bila password Superadmin
   terlupa.
8. Kosongkan `KOS_SETUP_TOKEN` di `.env`, lalu jalankan `docker compose up -d`
   sekali lagi.

## Mengisi .env

### KOS_SITE_ADDRESS dan KOS_PUBLIC_ADDRESS

Kedua isian ini adalah alamat yang nanti diketik di browser, tanpa `https://`.
Isinya tergantung siapa yang membuka aplikasi.

**Hanya di jaringan sekolah (WiFi atau LAN yang sama).** Pakai alamat IP
server:

1. Di terminal server, jalankan `hostname -I`. Angka pertama yang tampil,
   misalnya `192.168.1.10`, adalah alamat IP server di jaringan.
2. Isi:

   ```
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

**Dibuka dari internet.** Pakai nama domain milik sekolah:

1. Di panel penyedia domain, buka pengaturan DNS dan buat dua A record yang
   mengarah ke IP publik server, misalnya `admin` untuk aplikasi admin dan `@`
   atau `www` untuk situs publik.
2. Buka port 80 dan 443 (TCP) di firewall server (misalnya
   `sudo ufw allow 80,443/tcp`) dan, bila server ada di jaringan sekolah,
   teruskan kedua port itu dari router ke IP lokal server.
3. Isi:

   ```
   KOS_SITE_ADDRESS=admin.sekolah.sch.id
   KOS_PUBLIC_ADDRESS=www.sekolah.sch.id
   KOS_TLS=email-pengelola@sekolah.sch.id
   ```

   Dengan alamat email di `KOS_TLS`, sertifikat HTTPS resmi diterbitkan
   otomatis dan peringatan sertifikat tidak muncul.

Server di jaringan sekolah butuh IP publik untuk cara ini. Bandingkan IP WAN
di halaman router dengan hasil `curl ifconfig.me` di server. Bila berbeda,
koneksi internetnya memakai CGNAT dan server tidak bisa dijangkau dari
internet: minta IP publik ke penyedia internet, atau pasang di VPS.

### KOS_SETUP_TOKEN

Kata sandi sekali pakai untuk membuka halaman `/setup`. Token ini **bukan
lisensi** dan **bukan password Superadmin**: Anda membuatnya sendiri, dan
gunanya hanya supaya tidak ada orang lain yang mendahului Anda membuat akun
Superadmin pertama. Isinya minimal 32 karakter acak.

Cara membuatnya:

1. Di terminal server, jalankan:

   ```
   openssl rand -base64 32
   ```

2. Muncul satu baris berisi 44 karakter acak, misalnya `q8Zr2mVx...=`.
   Salin seluruh baris itu, termasuk tanda `=` di ujungnya bila ada.
3. Tempel di `.env` setelah tanda `=`, tanpa spasi dan tanpa tanda petik:

   ```
   KOS_SETUP_TOKEN=q8Zr2mVx...=
   ```

4. Simpan juga token itu di catatan. Nanti token ini diketik ulang di halaman
   `/setup`.

Di halaman `/setup` ada tiga isian yang berbeda: **token** (isi dengan
`KOS_SETUP_TOKEN` ini), **data Superadmin** (username dan password baru untuk
login sehari-hari), dan **teks lisensi** (dari Kemal Office Studio). Setelah
Superadmin dibuat, kosongkan lagi isian ini (langkah 8). Sejak itu, login cukup
memakai username dan password Superadmin.

## Situs publik

Situs publik dibuka di `https://<KOS_PUBLIC_ADDRESS>`. Isinya diatur dari
aplikasi admin, dan situs baru bisa tampil setelah Superadmin dibuat dan
lisensi terpasang.

Sebelum itu, dan setiap kali lisensinya tidak berlaku untuk server ini,
pengunjung melihat pemberitahuan "Situs ini sedang tidak tersedia". Halaman itu
sengaja tidak menyebut alasannya. Penyebab sebenarnya tampil di halaman masuk
aplikasi admin.

Bila lisensi dikunci ke alamat, alamat situs publik harus ikut tercantum di
lisensi, bersama alamat aplikasi admin.

## Lisensi

Kode server terikat pada database, bukan pada komputernya. Memindahkan folder
`data/database` ke server lain tidak mengubah kodenya, dan lisensinya tetap
berlaku. Database yang dibuat baru mendapat kode baru dan butuh lisensi baru.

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

Seluruh data ada di folder `data/database`. `cadangkan.sh` menghentikan
database selama beberapa detik, mengemas folder itu ke
`cadangan/database-<tanggal>.tar.gz`, lalu menyalakannya lagi. Hanya 14 salinan
terbaru yang disimpan; ubah lewat `KOS_SIMPAN_CADANGAN`.

Jadwalkan setiap hari. Jalankan `crontab -e`, lalu tambahkan satu baris
(sesuaikan foldernya):

```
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
  2. Jalankan `mkdir -p data && tar -xzf <berkas cadangan> -C data`.
  3. Jalankan `docker compose up -d`, lalu periksa data terbaru bisa dibuka.

Pemasangan yang memakai Turso Cloud punya pemulihan titik waktu dari Turso
sendiri, sesuai paket langganannya.

## Memperbarui aplikasi

Ganti versi pada `KOS_WEB_IMAGE` dan `KOS_PUBLIC_IMAGE` di `.env`, lalu:

- Berkas `.tar`: muat berkas versi baru dengan `docker load -i <berkas>`, lalu
  jalankan `docker compose up -d`.
- Registry: jalankan `docker compose pull`, lalu `docker compose up -d`.

Data tidak tersentuh: ia ada di folder `data/`, di luar image.

## Aplikasi Desktop dan Mobile

Port database tidak dibuka secara bawaan. Bila hanya versi Web yang dipakai,
biarkan tertutup. Bila Desktop atau Mobile perlu menyambung ke database ini,
pasang autentikasinya lebih dulu (langkah 1), lalu pilih SATU jalur:

| Jalur | Untuk | Token terenkripsi di jaringan |
|---|---|---|
| A. HTTPS lewat proxy | Server dengan nama domain (`KOS_TLS` berisi email) | Ya |
| B. VPN (Tailscale, WireGuard) | Perangkat di luar sekolah, atau server tanpa domain | Ya, oleh VPN |
| C. HTTP polos di port 8080 | Hanya jaringan kabel staf yang terpisah dari WiFi siswa | **Tidak** |

Jalur C adalah satu-satunya yang mengirim token tanpa enkripsi: siapa pun yang
tersambung ke jaringan itu bisa menyadapnya dan mendapat akses penuh ke
database. Pakai A atau B bila memungkinkan.

1. Buat kunci dan token database. Jalankan di folder ini, setelah
   `KOS_WEB_IMAGE` di `.env` terisi:

   ```
   docker compose run --rm --no-deps --entrypoint node \
     -v "$PWD/buat-token-database.mjs:/buat-token-database.mjs:ro" \
     web /buat-token-database.mjs
   ```

   Keluarannya dua baris, `KOS_DATABASE_JWT_KEY=...` dan
   `KOS_DATABASE_AUTH_TOKEN=...`. Ganti dua baris yang masih kosong di `.env`
   dengan keduanya.
2. Di `docker-compose.yml`, pada layanan `database`, hapus tanda `#` di depan
   `environment:` dan baris di bawahnya.
3. Sesuai jalur:
   - **A.** Arahkan satu nama domain (misalnya `db.sekolah.sch.id`) ke server
     ini, isi `KOS_DATABASE_ADDRESS` di `.env` dengan nama itu, lalu di
     `Caddyfile` hapus tanda `#` pada blok database di bagian bawah. Port 8080
     tetap tertutup.
   - **B.** Pasang VPN di server dan setiap perangkat, lalu hapus tanda `#` di
     depan `ports:` dan baris di bawahnya. Ganti `192.168.1.10` dengan alamat
     VPN server.
   - **C.** Hapus tanda `#` di depan `ports:` dan baris di bawahnya. Ganti
     `192.168.1.10` dengan alamat IP server di jaringan kabel staf.
4. Jalankan `docker compose up -d`.
5. Di Desktop atau Mobile, pilih server libSQL sendiri, isi tokennya dengan
   nilai `KOS_DATABASE_AUTH_TOKEN`, dan alamatnya:
   - **A.** `https://db.sekolah.sch.id`
   - **B.** `http://<alamat VPN server>:8080`
   - **C.** `http://<IP server>:8080`

Perhatikan juga hal berikut:

- **Token memberi akses penuh ke seluruh data**, melewati login dan hak akses
  aplikasi. Simpan seperti password Superadmin dan pasang hanya di perangkat
  milik sekolah.
- **Jangan buka port 8080 ke internet.** Perangkat yang dipakai di luar sekolah
  menyambung lewat jalur A atau B, atau pakai Turso Cloud.
- **Bila perangkat hilang**, cabut dulu di Pengaturan → Perangkat terdaftar
  (Superadmin). Begitu perangkat itu tersambung lagi, ia keluar dan menghapus
  token databasenya sendiri. Itu tidak menolong bila tokennya sudah sempat
  disalin, jadi lanjutkan dengan langkah di bawah.
- **Bila perangkat hilang atau staf keluar**, ulangi langkah 1 dan 3, lalu isi
  token baru di setiap perangkat yang masih dipakai. Kunci baru langsung
  mematikan semua token lama.

## Keamanan Perimeter (Coraza WAF & CrowdSec)

Image proxy bawaan (`KOS_PROXY_IMAGE`) sudah menyertakan **Coraza WAF + OWASP Core Rule Set (CRS)** yang aktif bawaan (`KOS_WAF_MODE=On`) dan bekerja 100% offline. URL pemindai otomatis (`/.env`, `/.git`, `/phpmyadmin`, `/backup.sql`, `/wp-login.php`, dll.) dibalas `404` polos dan dicatat ke `data/caddy/logs/access.log` (format JSON).

- **Diagnostik WAF sementara:** bila ada alur sah yang dicurigai terkena blokir `403`, ubah `KOS_WAF_MODE=DetectionOnly` di `.env`, jalankan `docker compose up -d proxy`, periksa log, lalu kembalikan ke `KOS_WAF_MODE=On`.
- **Auto-ban IP dengan CrowdSec (opsional, `--profile keamanan`):**
  1. Buat kunci bouncer di `.env`: `KOS_CROWDSEC_API_KEY=<hasil openssl rand -hex 24>`.
  2. Set `KOS_CROWDSEC_ENABLED=1`.
  3. Bila server memiliki internet dan ingin menarik *Community Blocklist*, set `KOS_CROWDSEC_ONLINE=1` (bawaan `0` untuk mode offline penuh).
  4. Jalankan `docker compose --profile keamanan up -d`.
  5. Pastikan folder `./data/logs` dapat ditulis oleh UID `1000` (`node`) di server Linux agar `security.jsonl` tercatat (`mkdir -p data/logs && chown 1000:1000 data/logs`).
  6. Skenario bawaan: sentuhan akun jebakan Canary (`1x` → ban `24h`), URL umpan (`2x/5m` → ban `12h`), dan brute-force/gagal 2FA/HTTP `429` (`5x/2m` → ban `4h`).
  7. Pantau blokir dengan `docker exec sekolah-crowdsec cscli decisions list`.

Panduan lengkap hardening host (`ufw` + Docker `DOCKER-USER`, SSH key-only, VPN Tailscale/WireGuard, enkripsi disk, dan backup 3-2-1): [KEAMANAN-SERVER.md](./KEAMANAN-SERVER.md).

## Notifikasi WhatsApp (GOWA)

Untuk menghubungkan gateway WhatsApp mandiri (`go-whatsapp-web-multidevice`) baik lewat Docker di server ini, Cloudflare Tunnel, maupun uji coba di Vercel, ikuti langkah lengkap di [PANDUAN-GOWA.md](./PANDUAN-GOWA.md).
