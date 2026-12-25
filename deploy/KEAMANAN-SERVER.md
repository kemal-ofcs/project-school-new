# Panduan Hardening Server Manajemen Sekolah

Panduan ini melengkapi perlindungan aplikasi (WAF bawaan Caddy pada paket Windows, atau Coraza WAF + OWASP CRS penuh & CrowdSec `--profile keamanan` pada paket Docker) dengan pengamanan sistem operasi dan jaringan server.

---

## Ringkasan & Urutan Langkah Setelah Mengisi `.env`

> **Cara cepat (Wizard Otomatis):**
> - **Pasang prasyarat Windows (WSL 2, Docker, Cloudflared, Tailscale):** klik kanan **`Pasang-Prasyarat-Windows.cmd`** → *Run as administrator* (otomatis menyesuaikan paket Windows Standalone maupun paket Docker, dengan pratinjau + konfirmasi `[1/2/3]` dan laporan ke `HASIL-PRASYARAT.txt`).
> - **Konfigurasi server & hardening:** jalankan **`Siapkan.cmd`** (klik kanan → *Run as administrator* di Windows) atau **`sudo bash siapkan-server.sh`** (di Linux / WSL 2). Wizard akan mendeteksi perangkat/OS/CGNAT/port kosong, menampilkan pratinjau rencana perubahan untuk dikonfirmasi sebelum dijalankan, lalu mencetak laporan hasil (`BERHASIL`/`GAGAL`/`DILEWATI`) + cara ubah manual dan menyimpannya ke `HASIL-SIAPKAN.txt`.

Pilih jalur yang sesuai dengan sistem tempat Anda menjalankan server:

| Pengamanan | Windows Standalone (`Mulai.cmd`) | Windows + WSL 2 (Docker) | Linux Native (Docker) |
| :--- | :--- | :--- | :--- |
| **WAF** | WAF ringan Caddy (`site-waf-windows.caddy`) | Coraza WAF + OWASP CRS penuh | Coraza WAF + OWASP CRS penuh |
| **CrowdSec auto-ban** | Tidak tersedia | Tersedia (`--profile keamanan`) | Tersedia (`--profile keamanan`) |
| **Firewall utama** | Windows Defender Firewall | Windows Defender Firewall (bukan `ufw` WSL 2) | `ufw` + `iptables` (`DOCKER-USER`) |
| **Akses remote OS** | Matikan / batasi **RDP** | Matikan / batasi **RDP** (tidak perlu SSH WSL 2) | **SSH Hardening** (`ed25519`) |
| **VPN Privat** | Tailscale / WireGuard (Windows) | Tailscale / WireGuard (Windows) | Tailscale / WireGuard (Linux) |
| **Enkripsi Disk** | BitLocker / Device Encryption | BitLocker / Device Encryption | LUKS |
| **Backup** | `Cadangkan.cmd` + 3-2-1 | `cadangkan.sh` + 3-2-1 | `cadangkan.sh` + 3-2-1 |

### Urutan untuk Windows Standalone (`Mulai.cmd`)
1. Jalankan `Mulai.cmd` → buka halaman `/setup` dan buat akun Superadmin.
2. Kosongkan `KOS_SETUP_TOKEN=` di `.env` → jalankan `Hentikan.cmd` lalu `Mulai.cmd`.
3. Atur **Windows Defender Firewall** (hanya izinkan port Caddy di jaringan *Private*).
4. Matikan **RDP** jika tidak dipakai.
5. *(Opsional untuk akses dari luar sekolah)* Pasang **Tailscale / WireGuard**.
6. Aktifkan **BitLocker** dan jadwalkan backup **`Cadangkan.cmd`** (plus salinan luar 3-2-1).

### Urutan untuk Windows + WSL 2 (Docker)
1. Pastikan port database `8080` di `docker-compose.yml` tetap dikomentari/tertutup.
2. Jalankan `docker compose --profile keamanan up -d` → buat Superadmin di `/setup` → kosongkan `KOS_SETUP_TOKEN=` → jalankan ulang `docker compose --profile keamanan up -d`.
3. Lewati bagian `ufw`, `iptables`, dan `SSH` Linux; atur **Windows Defender Firewall** dan matikan **RDP** di Windows host (Bagian 1).
4. *(Opsional)* Pasang **Tailscale** di Windows.
5. Aktifkan **BitLocker** di drive Windows dan jadwalkan backup `cadangkan.sh` (3-2-1).

### Urutan untuk Linux Native (Docker)
1. *(Saat install OS)* Aktifkan enkripsi disk **LUKS**.
2. Kerjakan **SSH Hardening** dulu sebelum mengaktifkan firewall agar tidak terkunci keluar.
3. Aktifkan **Firewall `ufw` + `iptables DOCKER-USER`**.
4. Jalankan `docker compose --profile keamanan up -d` → buat Superadmin di `/setup` → kosongkan `KOS_SETUP_TOKEN=` → jalankan ulang `docker compose --profile keamanan up -d`.
5. *(Opsional)* Pasang **Tailscale / WireGuard** agar panel admin tidak terbuka ke internet publik.
6. Jadwalkan backup `cadangkan.sh` + strategi 3-2-1 dan uji restore berkala.

---

## 1. Pengamanan Host Windows (Standalone & WSL 2)

Istilah penting:
- **Inbound:** koneksi jaringan yang **masuk dari luar** menuju komputer server (misalnya browser guru/admin membuka alamat aplikasi).
- **RDP (Remote Desktop Protocol):** fitur kendali layar jarak jauh Windows di port `3389` yang sering menjadi target serangan tebak password bila dibiarkan terbuka.

### 1.1 Windows Defender Firewall (Inbound Hanya Port Caddy)

1. Ubah profil jaringan sekolah menjadi **Private**:
   - Buka **Settings → Network & internet → Wi-Fi / Ethernet** → pilih jaringan sekolah → pilih **Private network**.
2. Buka **Windows Defender Firewall with Advanced Security** (tekan `Win`, ketik `wf.msc`, tekan `Enter`):
   - Klik **Inbound Rules** di panel kiri → klik **New Rule...** di panel kanan.
   - Pilih **Port** → **Next**.
   - Pilih **TCP**, lalu pada **Specific local ports** isi port Caddy yang dipakai di `.env` (contoh: `9443, 8443` atau `443`) → **Next**.
   - Pilih **Allow the connection** → **Next**.
   - Centang **Private** saja (hapus centang *Public*) → **Next**.
   - Beri nama `Manajemen Sekolah (Caddy HTTPS)` → **Finish**.

Versi cepat lewat PowerShell (**Run as administrator**), sesuaikan angka port dengan `.env`:

```powershell
New-NetFirewallRule -DisplayName "Manajemen Sekolah (Caddy HTTPS)" -Direction Inbound -Protocol TCP -LocalPort 9443,8443 -Action Allow -Profile Private
```

**Jangan** membuka port internal `3000`, `3001`, `8090`, atau `8080` di Firewall. Bawaan Windows Firewall otomatis memblokir koneksi masuk pada port yang tidak dibuatkan aturan *Allow*.

### 1.2 Matikan Remote Desktop (RDP)

- Buka **Settings → System → Remote Desktop** → ubah tombol **Remote Desktop** ke posisi **Off**.
- Jika suatu saat remote desktop benar-benar dibutuhkan, akseslah hanya melalui VPN privat (Tailscale/WireGuard), bukan terbuka langsung di LAN/router.

### 1.3 Aktifkan BitLocker (Enkripsi Disk Windows)

1. Buka Start Menu, cari **Manage BitLocker** (pada sebagian Windows Home, buka **Settings → Privacy & security → Device encryption**).
2. Pilih drive sistem dan drive tempat folder `ManajemenSekolah\data` berada → klik **Turn on BitLocker**.
3. Simpan **Recovery Key** di tempat terpisah dari komputer server (cetak di kertas, simpan di flashdisk admin, atau akun Microsoft khusus admin).
4. Pilih **Encrypt entire drive** (disarankan untuk PC yang sudah dipakai lama) atau **Encrypt used disk space only** (untuk PC baru) → **Start encrypting**.

### 1.4 Jadwalkan Backup Otomatis (`Cadangkan.cmd`)

- **Cara otomatis (aplikasi menyala saat boot + backup harian jam 02.00):**
  - Klik kanan `Pasang-otomatis.cmd` → pilih **Run as administrator**.
  - Skrip ini otomatis mendaftarkan `Cadangkan.cmd` di Windows Task Scheduler setiap hari pukul `02.00`. Hasil backup tersimpan di folder `cadangan\data-YYYYMMDD-HHMM.zip` (menyimpan 14 salinan terbaru).
- **Cara menjadwalkan backup saja (tanpa auto-start aplikasi saat boot):**
  - Buka Command Prompt (**Run as administrator**), ganti path sesuai lokasi folder aplikasi Anda:

```cmd
schtasks /Create /TN "Manajemen Sekolah - Cadangan" /TR "\"C:\ManajemenSekolah\Cadangkan.cmd\"" /SC DAILY /ST 02:00 /RU SYSTEM /RL HIGHEST /F
```

---

## 2. Pengamanan Host Linux (`ufw`, Docker & SSH)

### 2.1 Firewall Linux (`ufw`) & Jebakan Docker

Di Linux, Docker memodifikasi `iptables` secara langsung sehingga port yang dipetakan dengan `"8080:8080"` **melewati aturan `ufw`**. Selalu ikuti dua aturan ini:

1. **Jangan pernah** membuka port database (`8080`) di `docker-compose.yml`. Jika terpaksa untuk LAN staf terpisah, ikat ke IP spesifik (contoh `"192.168.1.10:8080:8080"`), bukan `"8080:8080"`.
2. Batasi port masuk host dengan `ufw`:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
# Aktifkan 8443 hanya bila situs publik diakses lewat IP LAN lokal.
# sudo ufw allow from 192.168.1.0/24 to any port 8443 proto tcp
sudo ufw enable
sudo ufw status verbose
```

Untuk mencegah kontainer Docker lain bocor ke antarmuka publik (misalnya `eth0`), tambahkan aturan pada chain `DOCKER-USER`:

```bash
# Ganti eth0 dengan nama antarmuka jaringan publik (`ip route get 1.1.1.1`).
sudo iptables -I DOCKER-USER -i eth0 -p tcp --dport 8080 -j DROP
sudo iptables -I DOCKER-USER -i eth0 -p tcp --dport 3000 -j DROP
```

Simpan aturan `iptables` dengan paket `iptables-persistent` (`sudo netfilter-persistent save`) agar bertahan setelah reboot.

### 2.2 SSH Hardening (Linux)

1. Buat kunci `ed25519` di komputer admin:
   ```bash
   ssh-keygen -t ed25519 -C "admin-sekolah"
   ssh-copy-id user@<ip-server>
   ```
2. Pastikan login memakai kunci SSH **berhasil** di jendela terminal baru.
3. Buat berkas `/etc/ssh/sshd_config.d/99-kos-hardening.conf`:
   ```sshconfig
   PermitRootLogin no
   PasswordAuthentication no
   KbdInteractiveAuthentication no
   PubkeyAuthentication yes
   X11Forwarding no
   AllowTcpForwarding no
   MaxAuthTries 3
   ```
4. Uji konfigurasi dan muat ulang layanan SSH (jangan tutup sesi lama sebelum sesi baru teruji):
   ```bash
   sudo sshd -t && sudo systemctl reload ssh
   ```

### 2.3 Jadwalkan Backup Otomatis (`cadangkan.sh`)

Jalankan `crontab -e` di server Linux lalu tambahkan baris berikut agar backup berjalan setiap hari pukul `02.00` (ganti `/opt/manajemen-sekolah` dengan folder pemasangan Anda):

```cron
0 2 * * * cd /opt/manajemen-sekolah && sh cadangkan.sh >> cadangan.log 2>&1
```

---

## 3. VPN Privat (Tailscale / WireGuard) untuk Windows & Linux

Untuk sekolah yang ingin akses dari luar jaringan sekolah tanpa membuka *port forwarding* di router/VPS:

1. **Tailscale (paling cepat untuk teknisi sekolah):**
   - **Di Windows:** unduh dan pasang dari `https://tailscale.com/download/windows`, lalu klik ikon Tailscale di *system tray* (pojok kanan bawah) → **Log in** memakai akun admin sekolah.
   - **Di Linux:** jalankan `curl -fsSL https://tailscale.com/install.sh | sh`, lalu `sudo tailscale up`.
   - **Di Windows + WSL 2 (Docker):** pada Windows 10 (mode jaringan NAT), disarankan memasang Tailscale **di dalam Ubuntu WSL 2** (`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`) agar IP tetap `100.x.y.z` langsung menjangkau kontainer Docker port `443`/`8443` tanpa perlu `netsh interface portproxy`.
   - Catat alamat IP tetap Tailscale server (`100.x.y.z`).
   - Pasang Tailscale di HP/laptop staf resmi dan login ke jaringan Tailscale yang sama (atau bagikan perangkat lewat dashboard `https://login.tailscale.com/admin`).
   - Akses aplikasi admin lewat alamat Tailscale (`https://100.x.y.z:<port>`) alih-alih membuka port publik di router/VPS.
   - Batasi ACL di konsol Tailscale agar hanya perangkat staf yang boleh menyentuh port aplikasi server (`443` atau port custom seperti `9443`).
2. **WireGuard (mandiri tanpa layanan pihak ketiga):**
   - Pasang `wireguard` di server, buat pasangan kunci untuk server dan tiap perangkat staf.
   - Izinkan `51820/udp` di firewall (`ufw` di Linux atau Windows Firewall), lalu tutup akses publik ke port sensitif sehingga hanya subnet VPN (`10.8.0.0/24`) yang diizinkan.

### 3.3 Koneksi Internet Memakai CGNAT (IndiHome / Biznet / ISP Rumahan)

Banyak internet sekolah/rumahan memakai **CGNAT** (satu IP publik dipakai bersama banyak pelanggan). Dampaknya:
- **Akses dari Wi-Fi / LAN sekolah tidak terpengaruh sama sekali**, tetap normal lewat `https://<IP-LAN>:<port>`.
- **Akses dari luar sekolah lewat *port forwarding* router TIDAK akan bekerja**, walaupun Firewall dan router sudah dibuka.

**Cara cek manual:** jalankan `tracert -d -h 3 8.8.8.8` (Windows) atau `traceroute -n -m 3 8.8.8.8` (Linux). Bila baris hop ke-2/3 memakai IP `100.64.x.x–100.127.x.x`, `10.x.x.x`, `172.16.x.x–172.31.x.x`, atau `192.168.x.x`, koneksi berada di belakang CGNAT (`Siapkan.cmd` dan `siapkan-server.sh` juga memeriksanya otomatis).

**Cara mengatasinya (pilih salah satu):**
1. **Akses internal staf/guru saja (gratis, tanpa beli domain) → Tailscale:**
   - Tailscale menembus CGNAT otomatis tanpa setting router. Pasang Tailscale di PC server dan perangkat staf (lihat Bagian 3 di atas), lalu akses lewat `https://<IP-Tailscale>:<port>`.
2. **Akses publik pakai domain sekolah (gratis, tanpa IP publik) → Cloudflare Tunnel (`cloudflared`):**
   - **Paket Windows Standalone:** arahkan *Public Hostname* Cloudflare ke port internal lokal:
     - Subdomain admin (mis. `admin.sekolah.sch.id`), path `_sync/*` → `http://127.0.0.1:<KOS_PORT_SYNC>` (bawaan `8090` / hasil wizard)
     - Subdomain admin (mis. `admin.sekolah.sch.id`), path kosong → `http://127.0.0.1:<KOS_PORT_ADMIN>` (bawaan `3000`)
     - Subdomain situs publik (mis. `www.sekolah.sch.id`) → `http://127.0.0.1:<KOS_PORT_SITUS>` (bawaan `3001`)
   - **Paket Docker (Linux & Windows + WSL 2):** karena port `3000`/`3001`/`8090` tertutup di balik Caddy, arahkan kedua subdomain (`admin` dan `www`) ke `https://127.0.0.1:443`, aktifkan **No TLS Verify**, dan isi **Origin Server Name** sesuai masing-masing hostname (rute `admin` otomatis mencakup `/_sync/*` sekaligus tetap dilindungi Coraza WAF + CrowdSec).
   - Panduan lengkap langkah demi langkah ada di `README.md`, bagian **"Dibuka dari internet tanpa IP publik (Cloudflare Tunnel)"**.
3. **Beli paket IP Publik Statis dari ISP** (opsi berbayar bila ingin *port forwarding* langsung ke router).

---

## 4. Enkripsi Disk & Strategi Backup 3-2-1 (Anti-Ransomware)

- **Enkripsi Disk Penuh:**
  - **Linux:** aktifkan **LUKS** saat instalasi OS (atau pada partisi tempat `./data/db` atau `./data/database` disimpan) agar pencurian fisik disk tidak membuka database sekolah.
  - **Windows:** aktifkan **BitLocker** (lihat Bagian 1.3) agar file `data\sekolah.db` tidak bisa dibaca bila harddisk atau PC dicuri.
- **Arti Strategi Backup 3-2-1:**
  - **3 salinan data:** (1) data aktif di folder `data/`, (2) backup lokal hasil `cadangkan.sh` atau `Cadangkan.cmd`, dan (3) salinan luar server.
  - **2 media berbeda:** disk internal PC server + media penyimpanan terpisah (HDD/flashdisk eksternal atau cloud storage).
  - **1 salinan luar lokasi / offline (immutable):** simpan di S3-compatible bucket dengan **Object Lock (WORM)**, akun cloud terpisah, atau HDD eksternal terenkripsi yang **dicabut setelah selesai menyalin** (misalnya mingguan). Komputer server tidak boleh punya hak menghapus salinan ini agar tetap selamat jika server terkena ransomware.
- **Uji Restore Bulanan:** jadwalkan 1x per bulan (atau minimal per semester) untuk memulihkan berkas backup ke mesin uji terpisah, memastikan database terbuka, dan memeriksa jumlah data terbaru cocok.
