# Panduan Hardening Server Manajemen Sekolah

Panduan ini melengkapi perlindungan aplikasi (Coraza WAF + OWASP CRS bawaan dan CrowdSec opsional `--profile keamanan`) dengan pengamanan sistem operasi dan jaringan server.

---

## 1. Firewall Linux (`ufw`) & Jebakan Docker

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

---

## 2. SSH Hardening (Linux)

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

---

## 3. VPN Privat (Tailscale / WireGuard)

Untuk sekolah yang tidak ingin membuka panel admin atau akses sinkronisasi ke internet publik:

1. **Tailscale (paling cepat untuk teknisi sekolah):**
   - Pasang Tailscale di server dan perangkat admin/Desktop/Mobile resmi sekolah.
   - Akses aplikasi admin lewat alamat Tailscale (`100.x.y.z`) alih-alih membuka port publik di router/VPS.
   - Batasi ACL di konsol Tailscale agar hanya perangkat staf yang boleh menyentuh port `443` server.
2. **WireGuard (mandiri tanpa layanan pihak ketiga):**
   - Pasang `wireguard` di server, buat pasangan kunci untuk server dan tiap perangkat staf.
   - Izinkan `51820/udp` di `ufw`, lalu tutup akses publik ke port sensitif sehingga hanya subnet VPN (`10.8.0.0/24`) yang diizinkan.

---

## 4. Enkripsi Disk & Backup 3-2-1 Immutable

- **Enkripsi Disk Penuh:**
  - **Linux:** aktifkan **LUKS** saat instalasi OS (atau pada partisi tempat `./data/database` disimpan) agar pencurian fisik disk tidak membuka database sekolah.
  - **Windows:** aktifkan **BitLocker** pada drive sistem & drive tempat folder `ManajemenSekolah\data` berada, lalu simpan kunci pemulihan di tempat terpisah dari server.
- **Strategi Backup 3-2-1 (Anti-Ransomware):**
  - **3 salinan data:** data aktif + backup lokal (`cadangkan.sh` / `Cadangkan.cmd`) + salinan luar server.
  - **2 media berbeda:** disk server + penyimpanan terpisah (HDD eksternal yang dicabut atau cloud object storage).
  - **1 salinan luar lokasi / immutable:** gunakan S3-compatible bucket dengan **Object Lock (WORM)** atau drive eksternal terenkripsi yang hanya tersambung saat jadwal salin mingguan. Server tidak boleh punya hak menghapus backup lama di penyimpanan luar.
- **Uji Restore Bulanan:** jadwalkan 1x per bulan (atau minimal per semester) untuk memulihkan berkas backup ke mesin uji terpisah, memastikan database terbuka, dan memeriksa jumlah data terbaru cocok.
