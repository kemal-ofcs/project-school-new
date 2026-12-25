#!/usr/bin/env bash
# Wizard persiapan otomatis server Linux / WSL 2 (Docker) untuk Manajemen Sekolah.
# Jalankan di folder rilis/deploy:
#   sudo bash siapkan-server.sh
#
# Alur kerja:
#   1. Deteksi perangkat, OS (Linux Native vs WSL 2), hak root, IP LAN, & antarmuka
#   2. Kumpulkan pilihan konfigurasi (semua ada bawaan, tinggal tekan Enter)
#   3. Tampilkan RENCANA PERUBAHAN bernomor dan minta konfirmasi:
#      [1] Jalankan semua | [2] Ulangi pengaturan | [3] Keluar tanpa mengubah apa pun
#   4. Jalankan tiap langkah, lalu cetak laporan lengkap (BERHASIL / GAGAL /
#      DILEWATI, daftar perubahan, serta lokasi & cara ubah manual) dan simpan
#      ke `HASIL-SIAPKAN.txt` (tanpa menuliskan nilai rahasia token ke berkas).

set -u

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="$ROOT_DIR/.env"
EXAMPLE_FILE="$ROOT_DIR/.env.example"
REPORT_FILE="$ROOT_DIR/HASIL-SIAPKAN.txt"

IS_ROOT=0
[ "$(id -u)" -eq 0 ] && IS_ROOT=1

IS_WSL=0
if grep -qiE "microsoft|wsl" /proc/version 2>/dev/null; then
  IS_WSL=1
fi

HOST_NAME="$(hostname 2>/dev/null || echo unknown)"
OS_LABEL="Linux"
if [ -f /etc/os-release ]; then
  OS_PRETTY="$(grep -E '^PRETTY_NAME=' /etc/os-release | cut -d= -f2- | tr -d '"')"
  [ -n "$OS_PRETTY" ] && OS_LABEL="$OS_PRETTY"
fi
ARCH_LABEL="$(uname -m 2>/dev/null || echo unknown)"
ENV_MODE="Linux Native (Docker)"
[ "$IS_WSL" -eq 1 ] && ENV_MODE="Windows + WSL 2 (Docker)"

LAPORAN_LANGKAH=""
catat_langkah() {
  local status="$1"
  local nama="$2"
  local detail="$3"
  local label="[DILEWATI]"
  if [ "$status" = "berhasil" ]; then
    label="[BERHASIL]"
  elif [ "$status" = "gagal" ]; then
    label="[GAGAL]   "
  fi
  LAPORAN_LANGKAH="${LAPORAN_LANGKAH}${label} ${nama}\n"
  if [ -n "$detail" ]; then
    LAPORAN_LANGKAH="${LAPORAN_LANGKAH}           ${detail}\n"
  fi
}

ambil_env_lama() {
  local kunci="$1"
  if [ -f "$ENV_FILE" ]; then
    grep -E "^${kunci}=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d '\r'
  fi
}

buat_acak_b64() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
  else
    head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n'
  fi
}

buat_acak_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  else
    od -An -tx1 -N24 /dev/urandom | tr -d ' \n'
  fi
}

# Tunggu dengan aman bila Ubuntu sedang menjalankan unattended-upgrade / apt
# agar pemasangan Tailscale/Cloudflared tidak gagal "Could not get lock".
# Jangan pernah menghapus berkas lock secara paksa.
tunggu_kunci_apt() {
  local maks="${1:-180}"
  local tunggu=0
  while [ "$tunggu" -lt "$maks" ]; do
    local sibuk=0
    if command -v fuser >/dev/null 2>&1; then
      if fuser /var/lib/dpkg/lock-frontend >/dev/null 2>&1 \
        || fuser /var/lib/dpkg/lock >/dev/null 2>&1 \
        || fuser /var/lib/apt/lists/lock >/dev/null 2>&1; then
        sibuk=1
      fi
    elif pgrep -f 'unattended-upgrade|apt-get|dpkg' >/dev/null 2>&1; then
      sibuk=1
    fi
    if [ "$sibuk" -eq 0 ]; then
      return 0
    fi
    if [ "$tunggu" -eq 0 ]; then
      echo "  [INFO] Ubuntu sedang menjalankan update otomatis (unattended-upgrade/apt)."
      echo "         Menunggu kunci dpkg bebas dengan aman (maks ${maks} detik)..."
    fi
    sleep 5
    tunggu=$((tunggu + 5))
  done
  echo "  [PERINGATAN] Kunci dpkg masih dipakai setelah ${maks} detik; tetap mencoba lanjut."
  return 1
}

perbarui_env_kunci() {
  local berkas="$1"
  local kunci="$2"
  local nilai="$3"
  local tmp="${berkas}.tmp"
  if grep -qE "^${kunci}=" "$berkas"; then
    awk -v k="$kunci" -v v="$nilai" '
      BEGIN { FS="="; OFS="=" }
      $1 == k { print k "=" v; next }
      { print }
    ' "$berkas" > "$tmp" && mv "$tmp" "$berkas"
  else
    printf '%s=%s\n' "$kunci" "$nilai" >> "$berkas"
  fi
}

echo "======================================================================"
echo "WIZARD PERSIAPAN OTOMATIS - MANAJEMEN SEKOLAH (LINUX / WSL 2 DOCKER)"
echo "======================================================================"

IP_LAN="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -z "$IP_LAN" ] && IP_LAN="127.0.0.1"
IFACE_PUBLIK="$(ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev") {print $(i+1); exit}}')"

CGNAT_STATUS="tidak_terdeteksi"
CGNAT_RINGKASAN="Tidak dapat dipastikan (offline atau traceroute/tracepath tidak tersedia)"
TRACE_OUT=""
if command -v traceroute >/dev/null 2>&1; then
  TRACE_OUT="$(traceroute -n -m 3 -w 1 8.8.8.8 2>/dev/null || true)"
elif command -v tracepath >/dev/null 2>&1; then
  TRACE_OUT="$(tracepath -n -m 3 8.8.8.8 2>/dev/null || true)"
fi
if [ -n "$TRACE_OUT" ]; then
  HOP2_IP="$(printf '%s\n' "$TRACE_OUT" | awk '$1 ~ /^[23]:?$/ {for(i=2;i<=NF;i++) if($i ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) {print $i; exit}}')"
  if [ -n "$HOP2_IP" ]; then
    if printf '%s\n' "$HOP2_IP" | grep -qE '^(10\.|100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\.|172\.(1[6-9]|2[0-9]|3[0-1])\.|192\.168\.)'; then
      CGNAT_STATUS="cgnat"
      CGNAT_RINGKASAN="TERDETEKSI CGNAT / Double-NAT (hop luar: $HOP2_IP)"
    else
      CGNAT_STATUS="publik"
      CGNAT_RINGKASAN="Bukan CGNAT (hop luar sudah IP publik: $HOP2_IP)"
    fi
  fi
fi

echo ""
echo "HASIL DETEKSI PERANGKAT:"
echo "  - Nama server   : $HOST_NAME"
echo "  - Sistem OS     : $OS_LABEL ($ARCH_LABEL)"
echo "  - Mode lingkungan: $ENV_MODE"
if [ "$IS_ROOT" -eq 1 ]; then
  echo "  - Hak akses     : root/sudo (penuh)"
else
  echo "  - Hak akses     : user biasa (jalankan 'sudo bash siapkan-server.sh' untuk ufw/cron)"
fi
echo "  - IP LAN        : $IP_LAN"
echo "  - Antarmuka     : ${IFACE_PUBLIK:-tidak terdeteksi}"
echo "  - Cek CGNAT     : $CGNAT_RINGKASAN"

ADA_TAILSCALE=0
TAILSCALE_IP=""
if command -v tailscale >/dev/null 2>&1; then
  ADA_TAILSCALE=1
  TAILSCALE_IP="$(tailscale ip -4 2>/dev/null | head -n 1 || true)"
fi
ADA_CLOUDFLARED=0
if command -v cloudflared >/dev/null 2>&1; then
  ADA_CLOUDFLARED=1
fi
if [ "$ADA_TAILSCALE" -eq 1 ]; then
  echo "  - Tailscale     : [TERPASANG]${TAILSCALE_IP:+ (IP: $TAILSCALE_IP)}"
else
  echo "  - Tailscale     : [BELUM]"
fi
if [ "$ADA_CLOUDFLARED" -eq 1 ]; then
  echo "  - Cloudflared   : [TERPASANG]"
else
  echo "  - Cloudflared   : [BELUM]"
fi

if [ "$CGNAT_STATUS" = "cgnat" ]; then
  echo "    [INFO] LAN lokal tetap normal. Untuk akses dari luar sekolah, port forwarding"
  echo "           tidak bekerja -> pakai Tailscale atau Cloudflare Tunnel (lihat laporan akhir)."
fi
if [ "$IS_WSL" -eq 1 ]; then
  echo "  - Catatan WSL 2 : Firewall utama ada di Windows Defender Firewall, bukan ufw di WSL 2."
  echo "                    IP virtual WSL ($IP_LAN) bisa berubah setelah restart; bawaan memakai localhost."
  case "$ROOT_DIR" in
    /mnt/*)
      echo ""
      echo "  [PERINGATAN PERFORMA WSL 2]"
      echo "  Folder ini berada di $ROOT_DIR (filesystem 9p Windows)."
      echo "  Menjalankan database/Docker langsung di /mnt/... membuat query sangat lambat"
      echo "  (bisa puluhan kali lipat lebih lambat). Salin folder paket ke disk Linux native"
      echo "  (ext4) terlebih dahulu sebelum menyalakan server:"
      echo "    sudo mkdir -p /opt/manajemen-sekolah"
      echo "    sudo cp -r \"$ROOT_DIR/.\" /opt/manajemen-sekolah/"
      echo "    cd /opt/manajemen-sekolah && sudo bash siapkan-server.sh"
      echo ""
      ;;
  esac
fi

LAMA_ADMIN="$(ambil_env_lama KOS_SITE_ADDRESS)"
LAMA_PUBLIK="$(ambil_env_lama KOS_PUBLIC_ADDRESS)"
LAMA_TLS="$(ambil_env_lama KOS_TLS)"

if [ "$IS_WSL" -eq 1 ]; then
  DEF_ADMIN="${LAMA_ADMIN:-localhost}"
  DEF_PUBLIK="${LAMA_PUBLIK:-localhost:8443}"
else
  DEF_ADMIN="${LAMA_ADMIN:-$IP_LAN}"
  DEF_PUBLIK="${LAMA_PUBLIK:-${IP_LAN}:8443}"
fi
DEF_TLS="${LAMA_TLS:-internal}"

DISETUJUI=0
while [ "$DISETUJUI" -ne 1 ]; do
  echo ""
  echo "Tekan Enter langsung untuk menerima nilai bawaan di dalam [ ]."
  echo ""

  read -r -p "1. Alamat aplikasi admin tanpa https:// [$DEF_ADMIN]: " INPUT_ADMIN
  KOS_SITE_ADDRESS="${INPUT_ADMIN:-$DEF_ADMIN}"

  read -r -p "2. Alamat situs publik tanpa https:// [$DEF_PUBLIK]: " INPUT_PUBLIK
  KOS_PUBLIC_ADDRESS="${INPUT_PUBLIK:-$DEF_PUBLIK}"

  read -r -p "3. Sertifikat HTTPS ('internal' untuk LAN, atau email untuk domain publik) [$DEF_TLS]: " INPUT_TLS
  KOS_TLS="${INPUT_TLS:-$DEF_TLS}"

  KOS_HSTS=""
  case "$KOS_TLS" in
    *@*) KOS_HSTS="header Strict-Transport-Security max-age=31536000" ;;
  esac

  read -r -p "4. Aktifkan CrowdSec auto-ban (--profile keamanan)? [Y/t]: " JAWAB_CS
  CROWDSEC_AKTIF=1
  case "${JAWAB_CS:-y}" in
    [tTnN]*) CROWDSEC_AKTIF=0 ;;
  esac

  MAU_UFW=0
  MAU_WIN_FW=0
  MAU_WIN_RDP=0
  MAU_CRON=0
  MAU_UP=0
  MAU_TAILSCALE=0
  MAU_CLOUDFLARED=0
  TOKEN_CLOUDFLARE=""
  if [ "$IS_ROOT" -eq 1 ]; then
    if [ "$ADA_TAILSCALE" -ne 1 ]; then
      read -r -p "   (Opsional) Pasang Tailscale (VPN privat staf tanpa domain / tembus CGNAT)? [y/T]: " JAWAB_TS
      case "${JAWAB_TS:-t}" in
        [yY]*) MAU_TAILSCALE=1 ;;
      esac
    fi
    if [ "$ADA_CLOUDFLARED" -ne 1 ]; then
      read -r -p "   (Opsional) Pasang Cloudflare Tunnel (cloudflared) untuk tembus CGNAT pakai domain? [y/T]: " JAWAB_CF
      case "${JAWAB_CF:-t}" in
        [yY]*) MAU_CLOUDFLARED=1 ;;
      esac
    fi
    if [ "$MAU_CLOUDFLARED" -eq 1 ] || [ "$ADA_CLOUDFLARED" -eq 1 ]; then
      read -r -p "   (Opsional) Tempel token Cloudflare Tunnel dari dash.cloudflare.com (Enter untuk lewati): " TOKEN_CLOUDFLARE
    fi
  fi
  if [ "$IS_WSL" -eq 1 ]; then
    read -r -p "5. Atur Windows Firewall di host Windows (inbound hanya port Caddy, profil Private)? [Y/t]: " JAWAB_WFW
    case "${JAWAB_WFW:-y}" in
      [tTnN]*) MAU_WIN_FW=0 ;;
      *) MAU_WIN_FW=1 ;;
    esac

    read -r -p "6. Matikan Remote Desktop (RDP) di host Windows? [Y/t]: " JAWAB_WRDP
    case "${JAWAB_WRDP:-y}" in
      [tTnN]*) MAU_WIN_RDP=0 ;;
      *) MAU_WIN_RDP=1 ;;
    esac

    if [ "$IS_ROOT" -eq 1 ]; then
      read -r -p "7. Pasang jadwal backup harian cadangkan.sh pukul 02.00 (cron)? [Y/t]: " JAWAB_CRON
      case "${JAWAB_CRON:-y}" in
        [tTnN]*) MAU_CRON=0 ;;
        *) MAU_CRON=1 ;;
      esac
    fi

    read -r -p "8. Jalankan docker compose up -d sekarang? [Y/t]: " JAWAB_UP
    case "${JAWAB_UP:-y}" in
      [tTnN]*) MAU_UP=0 ;;
      *) MAU_UP=1 ;;
    esac
  else
    if [ "$IS_ROOT" -eq 1 ]; then
      read -r -p "5. Atur Firewall ufw + blokir port 8080/3000 di DOCKER-USER? [Y/t]: " JAWAB_FW
      case "${JAWAB_FW:-y}" in
        [tTnN]*) MAU_UFW=0 ;;
        *) MAU_UFW=1 ;;
      esac

      read -r -p "6. Pasang jadwal backup harian cadangkan.sh pukul 02.00 (cron)? [Y/t]: " JAWAB_CRON
      case "${JAWAB_CRON:-y}" in
        [tTnN]*) MAU_CRON=0 ;;
        *) MAU_CRON=1 ;;
      esac
    fi

    read -r -p "7. Jalankan docker compose up -d sekarang? [Y/t]: " JAWAB_UP
    case "${JAWAB_UP:-y}" in
      [tTnN]*) MAU_UP=0 ;;
      *) MAU_UP=1 ;;
    esac
  fi

  PORT_ADMIN_CADDY="443"
  PORT_PUBLIK_CADDY="443"
  case "$KOS_SITE_ADDRESS" in *:*) PORT_ADMIN_CADDY="${KOS_SITE_ADDRESS##*:}" ;; esac
  case "$KOS_PUBLIC_ADDRESS" in *:*) PORT_PUBLIK_CADDY="${KOS_PUBLIC_ADDRESS##*:}" ;; esac
  if [ "$PORT_ADMIN_CADDY" = "$PORT_PUBLIK_CADDY" ]; then
    PORT_CADDY_LIST="$PORT_ADMIN_CADDY"
  else
    PORT_CADDY_LIST="${PORT_ADMIN_CADDY},${PORT_PUBLIK_CADDY}"
  fi

  echo ""
  echo "======================================================================"
  echo "RENCANA PERUBAHAN YANG AKAN DIJALANKAN"
  echo "======================================================================"
  echo "Perangkat : $HOST_NAME ($OS_LABEL / $ARCH_LABEL | $ENV_MODE)"
  echo "Jaringan  : $CGNAT_RINGKASAN"
  echo ""
  echo "1. Buat/perbarui berkas .env:"
  echo "   - Aplikasi admin : https://${KOS_SITE_ADDRESS}"
  echo "   - Situs publik   : https://${KOS_PUBLIC_ADDRESS}"
  echo "   - Mode TLS       : ${KOS_TLS}"
  echo "   - Coraza WAF     : On"
  echo "   - CrowdSec       : $([ "$CROWDSEC_AKTIF" -eq 1 ] && echo 'AKTIF (--profile keamanan)' || echo 'NONAKTIF')"
  if [ "$IS_ROOT" -eq 1 ]; then
    echo "   - Tailscale VPN  : $([ "$ADA_TAILSCALE" -eq 1 ] && echo 'SUDAH TERPASANG' || ([ "$MAU_TAILSCALE" -eq 1 ] && echo 'PASANG (tailscale.com/install.sh)' || echo 'DILEWATI'))"
    echo "   - Cloudflared    : $([ "$ADA_CLOUDFLARED" -eq 1 ] && echo 'SUDAH TERPASANG' || ([ "$MAU_CLOUDFLARED" -eq 1 ] && echo 'PASANG (paket resmi Cloudflare)' || echo 'DILEWATI'))"
    echo "   - Tunnel Token   : $([ -n "$TOKEN_CLOUDFLARE" ] && echo 'Diisi -> pasang service (dirahasiakan dari log)' || echo 'Tidak diisi (pasang nanti manual)')"
  fi
  if [ "$IS_WSL" -eq 1 ]; then
    echo "2. Windows Firewall (host)    : $([ "$MAU_WIN_FW" -eq 1 ] && echo "BUKA inbound TCP ${PORT_CADDY_LIST} (profil Private saja)" || echo 'DILEWATI (pilihan pengguna)')"
    echo "3. Remote Desktop / RDP (host): $([ "$MAU_WIN_RDP" -eq 1 ] && echo 'MATIKAN (port 3389 ditutup)' || echo 'DILEWATI (pilihan pengguna)')"
    echo "4. Jadwal backup cron 02.00   : $([ "$IS_ROOT" -ne 1 ] && echo 'DILEWATI (butuh sudo)' || ([ "$MAU_CRON" -eq 1 ] && echo 'PASANG cadangkan.sh harian' || echo 'DILEWATI'))"
    echo "5. Jalankan Docker Compose    : $([ "$MAU_UP" -eq 1 ] && echo 'YA' || echo 'TIDAK (manual nanti)')"
  else
    echo "2. Firewall ufw + DOCKER-USER : $([ "$IS_ROOT" -ne 1 ] && echo 'DILEWATI (butuh sudo)' || ([ "$MAU_UFW" -eq 1 ] && echo 'AKTIFKAN (OpenSSH, 80, 443 + blokir 8080/3000)' || echo 'DILEWATI'))"
    echo "3. Jadwal backup cron 02.00   : $([ "$IS_ROOT" -ne 1 ] && echo 'DILEWATI (butuh sudo)' || ([ "$MAU_CRON" -eq 1 ] && echo 'PASANG cadangkan.sh harian' || echo 'DILEWATI'))"
    echo "4. Jalankan Docker Compose    : $([ "$MAU_UP" -eq 1 ] && echo 'YA' || echo 'TIDAK (manual nanti)')"
  fi
  echo "======================================================================"
  echo ""
  echo "Apakah semua pengaturan di atas sudah ingin dijalankan?"
  echo "  [1] Ya, jalankan semua sekarang"
  echo "  [2] Ulangi pengaturan dari awal"
  echo "  [3] Keluar (batal, tidak ada yang diubah)"
  read -r -p "Pilihan [1/2/3] [1]: " PILIHAN_KONFIRM
  PILIHAN_KONFIRM="${PILIHAN_KONFIRM:-1}"

  if [ "$PILIHAN_KONFIRM" = "1" ]; then
    DISETUJUI=1
  elif [ "$PILIHAN_KONFIRM" = "3" ]; then
    echo ""
    echo "Dibatalkan. Tidak ada berkas atau pengaturan sistem yang diubah."
    exit 0
  else
    echo ""
    echo "Mengulang pengaturan dari awal..."
  fi
done

SETUP_TOKEN="$(ambil_env_lama KOS_SETUP_TOKEN)"
[ -z "$SETUP_TOKEN" ] && SETUP_TOKEN="$(buat_acak_b64)"

SYNC_SECRET="$(ambil_env_lama KOS_SYNC_INTERNAL_SECRET)"
[ -z "$SYNC_SECRET" ] && SYNC_SECRET="$(buat_acak_hex)"

CS_API_KEY="$(ambil_env_lama KOS_CROWDSEC_API_KEY)"
if [ "$CROWDSEC_AKTIF" -eq 1 ] && [ -z "$CS_API_KEY" ]; then
  CS_API_KEY="$(buat_acak_hex)"
fi

CADANGAN_ENV=""
STATUS_FW="Belum diubah"
STATUS_WIN_RDP="Belum diubah"
STATUS_CRON="Belum diubah"
STATUS_DOCKER="Belum dijalankan"
STATUS_TAILSCALE="$(if [ "$ADA_TAILSCALE" -eq 1 ]; then echo "Sudah terpasang${TAILSCALE_IP:+ (IP: $TAILSCALE_IP)}"; else echo "Belum terpasang"; fi)"
STATUS_CLOUDFLARED="$(if [ "$ADA_CLOUDFLARED" -eq 1 ]; then echo "Sudah terpasang"; else echo "Belum terpasang"; fi)"
STATUS_CF_SERVICE="Tidak dipasang"
WIN_FW_RULE="Manajemen Sekolah (Caddy HTTPS)"
PS_CMD_FW="New-NetFirewallRule -DisplayName \"${WIN_FW_RULE}\" -Direction Inbound -Protocol TCP -LocalPort ${PORT_CADDY_LIST} -Action Allow -Profile Private"
PS_CMD_RDP="Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name 'fDenyTSConnections' -Value 1"

# 1. Buat / perbarui .env
if [ -f "$ENV_FILE" ]; then
  CADANGAN_ENV="${ROOT_DIR}/.env.bak-$(date +%Y%m%d-%H%M%S)"
  cp "$ENV_FILE" "$CADANGAN_ENV"
elif [ -f "$EXAMPLE_FILE" ]; then
  cp "$EXAMPLE_FILE" "$ENV_FILE"
else
  touch "$ENV_FILE"
fi

if perbarui_env_kunci "$ENV_FILE" "KOS_SITE_ADDRESS" "$KOS_SITE_ADDRESS" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_PUBLIC_ADDRESS" "$KOS_PUBLIC_ADDRESS" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_TLS" "$KOS_TLS" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_HSTS" "$KOS_HSTS" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_SETUP_TOKEN" "$SETUP_TOKEN" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_SYNC_INTERNAL_SECRET" "$SYNC_SECRET" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_WAF_MODE" "On" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_CROWDSEC_ENABLED" "$CROWDSEC_AKTIF" \
  && perbarui_env_kunci "$ENV_FILE" "KOS_CROWDSEC_API_KEY" "$CS_API_KEY"; then
  chmod 600 "$ENV_FILE" 2>/dev/null || true
  catat_langkah "berhasil" "Membuat & memperbarui berkas .env" "Izin berkas diset 600; KOS_WAF_MODE=On, CrowdSec=$CROWDSEC_AKTIF."
else
  catat_langkah "gagal" "Membuat & memperbarui berkas .env" "Gagal menulis ke $ENV_FILE."
fi

# 1b. Siapkan folder database SQLite WAL & log keamanan (UID 1000:1000 seragam
# untuk container web, public, dan sync)
mkdir -p "$ROOT_DIR/data/db" "$ROOT_DIR/data/logs" 2>/dev/null || true
if [ "$IS_ROOT" -eq 1 ]; then
  chown -R 1000:1000 "$ROOT_DIR/data/db" "$ROOT_DIR/data/logs" 2>/dev/null || true
fi

# 1c. Pasang Tailscale (opsional)
if [ "$IS_ROOT" -ne 1 ]; then
  if [ "$MAU_TAILSCALE" -eq 1 ]; then
    catat_langkah "dilewati" "Memasang Tailscale VPN" "Butuh root/sudo."
  fi
elif [ "$ADA_TAILSCALE" -eq 1 ]; then
  catat_langkah "berhasil" "Memasang Tailscale VPN" "Sudah terpasang sebelumnya${TAILSCALE_IP:+ (IP: $TAILSCALE_IP)}."
elif [ "$MAU_TAILSCALE" -eq 1 ]; then
  tunggu_kunci_apt 180 || true
  if ! command -v curl >/dev/null 2>&1 && command -v apt-get >/dev/null 2>&1; then
    apt-get -o DPkg::Lock::Timeout=180 update -qq >/dev/null 2>&1 && apt-get -o DPkg::Lock::Timeout=180 install -y -qq ca-certificates curl >/dev/null 2>&1 || true
  fi
  if curl -fsSL https://tailscale.com/install.sh | sh; then
    systemctl enable --now tailscaled 2>/dev/null || service tailscaled start 2>/dev/null || true
    ADA_TAILSCALE=1
    STATUS_TAILSCALE="Terpasang (jalankan: sudo tailscale up && tailscale ip -4)"
    catat_langkah "berhasil" "Memasang Tailscale VPN" "Terpasang. Lanjutkan login dengan: sudo tailscale up && tailscale ip -4"
  else
    STATUS_TAILSCALE="Gagal dipasang"
    catat_langkah "gagal" "Memasang Tailscale VPN" "Gagal memasang (sering karena unattended-upgrade sedang berjalan atau jaringan putus). Tunggu 1-2 menit lalu jalankan: sudo apt-get -o DPkg::Lock::Timeout=300 install -y tailscale tailscale-archive-keyring && sudo systemctl enable --now tailscaled && sudo tailscale up"
  fi
else
  catat_langkah "dilewati" "Memasang Tailscale VPN" "Dipilih untuk dilewati."
fi

# 1d. Pasang Cloudflare Tunnel / cloudflared (opsional)
if [ "$IS_ROOT" -ne 1 ]; then
  if [ "$MAU_CLOUDFLARED" -eq 1 ]; then
    catat_langkah "dilewati" "Memasang Cloudflare Tunnel (cloudflared)" "Butuh root/sudo."
  fi
elif [ "$ADA_CLOUDFLARED" -eq 1 ]; then
  catat_langkah "berhasil" "Memasang Cloudflare Tunnel (cloudflared)" "Sudah terpasang sebelumnya."
elif [ "$MAU_CLOUDFLARED" -eq 1 ]; then
  CF_ARCH="amd64"
  case "$ARCH_LABEL" in
    aarch64|arm64) CF_ARCH="arm64" ;;
  esac
  if ! command -v curl >/dev/null 2>&1 && command -v apt-get >/dev/null 2>&1; then
    tunggu_kunci_apt 180 || true
    apt-get -o DPkg::Lock::Timeout=180 update -qq >/dev/null 2>&1 && apt-get -o DPkg::Lock::Timeout=180 install -y -qq ca-certificates curl >/dev/null 2>&1 || true
  fi
  CF_OK=0
  if command -v dpkg >/dev/null 2>&1; then
    tunggu_kunci_apt 60 || true
    CF_DEB="/tmp/kos-cloudflared.deb"
    if curl -fsSL -o "$CF_DEB" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}.deb"; then
      if dpkg -i "$CF_DEB" >/dev/null 2>&1; then
        CF_OK=1
      fi
    fi
    rm -f "$CF_DEB"
  fi
  if [ "$CF_OK" -ne 1 ]; then
    CF_BIN_TMP="/tmp/kos-cloudflared-bin"
    if curl -fsSL -o "$CF_BIN_TMP" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}"; then
      install -m 755 "$CF_BIN_TMP" /usr/local/bin/cloudflared && CF_OK=1
    fi
    rm -f "$CF_BIN_TMP"
  fi
  if [ "$CF_OK" -eq 1 ] && command -v cloudflared >/dev/null 2>&1; then
    ADA_CLOUDFLARED=1
    STATUS_CLOUDFLARED="Terpasang"
    catat_langkah "berhasil" "Memasang Cloudflare Tunnel (cloudflared)" "cloudflared berhasil dipasang."
  else
    STATUS_CLOUDFLARED="Gagal dipasang"
    catat_langkah "gagal" "Memasang Cloudflare Tunnel (cloudflared)" "Gagal mengunduh/memasang cloudflared. Pastikan koneksi internet tersedia atau lihat README.md bagian Cloudflare Tunnel."
  fi
else
  catat_langkah "dilewati" "Memasang Cloudflare Tunnel (cloudflared)" "Dipilih untuk dilewati."
fi

# 1e. Daftarkan service Cloudflare Tunnel bila token diisi (token tidak pernah dicetak/disimpan)
if [ -n "$TOKEN_CLOUDFLARE" ]; then
  if [ "$IS_ROOT" -ne 1 ]; then
    STATUS_CF_SERVICE="Dilewati (butuh sudo)"
    catat_langkah "dilewati" "Memasang service Cloudflare Tunnel" "Butuh root/sudo."
  elif ! command -v cloudflared >/dev/null 2>&1; then
    STATUS_CF_SERVICE="Gagal (cloudflared belum terpasang)"
    catat_langkah "gagal" "Memasang service Cloudflare Tunnel" "cloudflared belum terpasang sehingga service tidak bisa didaftarkan."
  elif [ -f /etc/systemd/system/cloudflared.service ] || systemctl is-active --quiet cloudflared 2>/dev/null; then
    STATUS_CF_SERVICE="Sudah ada service lama (perlu uninstall dulu untuk ganti token)"
    catat_langkah "dilewati" "Memasang service Cloudflare Tunnel" "Service cloudflared sudah terdaftar sebelumnya. Untuk mengganti token jalankan: sudo cloudflared service uninstall && sudo cloudflared service install <TOKEN>"
  elif cloudflared service install "$TOKEN_CLOUDFLARE"; then
    STATUS_CF_SERVICE="Aktif (token dirahasiakan)"
    catat_langkah "berhasil" "Memasang service Cloudflare Tunnel" "Service cloudflared aktif (token tidak disimpan ke HASIL-SIAPKAN.txt)."
  else
    STATUS_CF_SERVICE="Gagal didaftarkan"
    catat_langkah "gagal" "Memasang service Cloudflare Tunnel" "cloudflared service install gagal. Periksa keabsahan token atau jalankan manual: sudo cloudflared service uninstall && sudo cloudflared service install <TOKEN>"
  fi
fi

# 2. Firewall (WSL 2 -> Windows Firewall & RDP host; Linux Native -> ufw & DOCKER-USER)
if [ "$IS_WSL" -eq 1 ]; then
  WIN_PS=""
  if command -v powershell.exe >/dev/null 2>&1; then
    WIN_PS="$(command -v powershell.exe)"
  elif [ -x "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe" ]; then
    WIN_PS="/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
  fi

  WIN_ADMIN=0
  if [ -n "$WIN_PS" ]; then
    WIN_ADMIN_OUT="$("$WIN_PS" -NoProfile -Command '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)' 2>/dev/null | tr -d '\r\n ')"
    [ "$WIN_ADMIN_OUT" = "True" ] && WIN_ADMIN=1
  fi

  # 2a. Windows Firewall di host Windows
  if [ "$MAU_WIN_FW" -ne 1 ]; then
    catat_langkah "dilewati" "Mengatur Windows Firewall (host Windows)" "Dipilih untuk tidak diubah oleh pengguna."
    STATUS_FW="Dilewati oleh pengguna"
  elif [ -z "$WIN_PS" ]; then
    catat_langkah "gagal" "Mengatur Windows Firewall (host Windows)" "powershell.exe tidak dapat diakses dari WSL 2. Jalankan perintah PowerShell di Bagian 3 laporan."
    STATUS_FW="Gagal (jalankan perintah PowerShell di Bagian 3)"
  elif [ "$WIN_ADMIN" -ne 1 ]; then
    catat_langkah "dilewati" "Mengatur Windows Firewall (host Windows)" "Terminal WSL belum dijalankan sebagai Administrator Windows. Buka PowerShell (Run as administrator) lalu tempel perintah di Bagian 3."
    STATUS_FW="Perlu PowerShell Admin (lihat Bagian 3)"
  else
    if "$WIN_PS" -NoProfile -ExecutionPolicy Bypass -Command "\$ErrorActionPreference='Stop'; \$n='${WIN_FW_RULE}'; if (Get-NetFirewallRule -DisplayName \$n -ErrorAction SilentlyContinue) { Remove-NetFirewallRule -DisplayName \$n | Out-Null }; New-NetFirewallRule -DisplayName \$n -Direction Inbound -Protocol TCP -LocalPort ${PORT_CADDY_LIST} -Action Allow -Profile Private | Out-Null" >/dev/null 2>&1; then
      catat_langkah "berhasil" "Mengatur Windows Firewall (host Windows)" "Aturan \"${WIN_FW_RULE}\" dibuka untuk TCP ${PORT_CADDY_LIST} (profil Private)."
      STATUS_FW="Aktif di Windows host: \"${WIN_FW_RULE}\" (TCP ${PORT_CADDY_LIST}, Private)"
    else
      catat_langkah "gagal" "Mengatur Windows Firewall (host Windows)" "Gagal menerapkan aturan lewat powershell.exe. Jalankan perintah di Bagian 3 lewat PowerShell Admin."
      STATUS_FW="Gagal (lihat perintah PowerShell di Bagian 3)"
    fi
  fi

  # 2b. Matikan RDP di host Windows
  if [ "$MAU_WIN_RDP" -ne 1 ]; then
    catat_langkah "dilewati" "Mematikan Remote Desktop / RDP (host Windows)" "Dipilih untuk tidak diubah oleh pengguna."
    STATUS_WIN_RDP="Dilewati oleh pengguna"
  elif [ -z "$WIN_PS" ]; then
    catat_langkah "gagal" "Mematikan Remote Desktop / RDP (host Windows)" "powershell.exe tidak dapat diakses dari WSL 2. Matikan manual di Settings -> System -> Remote Desktop."
    STATUS_WIN_RDP="Gagal (matikan manual di Settings Windows)"
  elif [ "$WIN_ADMIN" -ne 1 ]; then
    catat_langkah "dilewati" "Mematikan Remote Desktop / RDP (host Windows)" "Terminal WSL belum dijalankan sebagai Administrator Windows. Matikan di Settings -> System -> Remote Desktop atau pakai perintah Bagian 3."
    STATUS_WIN_RDP="Perlu PowerShell Admin / Settings Windows (lihat Bagian 3)"
  else
    if "$WIN_PS" -NoProfile -ExecutionPolicy Bypass -Command "\$ErrorActionPreference='Stop'; Set-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -Name 'fDenyTSConnections' -Value 1; Disable-NetFirewallRule -DisplayGroup 'Remote Desktop' -ErrorAction SilentlyContinue | Out-Null" >/dev/null 2>&1; then
      catat_langkah "berhasil" "Mematikan Remote Desktop / RDP (host Windows)" "Koneksi Remote Desktop (port 3389) di host Windows dimatikan."
      STATUS_WIN_RDP="Dimatikan di Windows host (fDenyTSConnections=1)"
    else
      catat_langkah "gagal" "Mematikan Remote Desktop / RDP (host Windows)" "Gagal mengubah status RDP. Matikan manual di Settings -> System -> Remote Desktop."
      STATUS_WIN_RDP="Gagal (cek Settings -> Remote Desktop)"
    fi
  fi
elif [ "$IS_ROOT" -ne 1 ]; then
  catat_langkah "dilewati" "Mengatur Firewall ufw & iptables DOCKER-USER" "Butuh root/sudo. Jalankan ulang: sudo bash siapkan-server.sh"
  STATUS_FW="Dilewati (bukan root)"
elif [ "$MAU_UFW" -ne 1 ]; then
  catat_langkah "dilewati" "Mengatur Firewall ufw & iptables DOCKER-USER" "Dipilih untuk tidak diubah oleh pengguna."
  STATUS_FW="Dilewati oleh pengguna"
elif ! command -v ufw >/dev/null 2>&1; then
  catat_langkah "gagal" "Mengatur Firewall ufw & iptables DOCKER-USER" "Perintah 'ufw' belum terpasang. Pasang dengan: sudo apt install -y ufw"
  STATUS_FW="Gagal (ufw tidak terpasang)"
else
  PORT_ADMIN_EXTRA=""
  PORT_PUBLIK_EXTRA=""
  case "$KOS_SITE_ADDRESS" in *:*) PORT_ADMIN_EXTRA="${KOS_SITE_ADDRESS##*:}" ;; esac
  case "$KOS_PUBLIC_ADDRESS" in *:*) PORT_PUBLIK_EXTRA="${KOS_PUBLIC_ADDRESS##*:}" ;; esac

  UFW_OK=1
  ufw default deny incoming >/dev/null 2>&1 || UFW_OK=0
  ufw default allow outgoing >/dev/null 2>&1 || UFW_OK=0
  ufw allow OpenSSH >/dev/null 2>&1 || UFW_OK=0
  ufw allow 80/tcp >/dev/null 2>&1 || UFW_OK=0
  ufw allow 443/tcp >/dev/null 2>&1 || UFW_OK=0
  [ -n "$PORT_ADMIN_EXTRA" ] && [ "$PORT_ADMIN_EXTRA" != "443" ] && ufw allow "${PORT_ADMIN_EXTRA}/tcp" >/dev/null 2>&1
  [ -n "$PORT_PUBLIK_EXTRA" ] && [ "$PORT_PUBLIK_EXTRA" != "443" ] && ufw allow "${PORT_PUBLIK_EXTRA}/tcp" >/dev/null 2>&1
  ufw --force enable >/dev/null 2>&1 || UFW_OK=0

  DOCKER_USER_NOTE=""
  if [ -n "$IFACE_PUBLIK" ] && command -v iptables >/dev/null 2>&1; then
    if iptables -L DOCKER-USER >/dev/null 2>&1; then
      iptables -C DOCKER-USER -i "$IFACE_PUBLIK" -p tcp --dport 8080 -j DROP 2>/dev/null \
        || iptables -I DOCKER-USER -i "$IFACE_PUBLIK" -p tcp --dport 8080 -j DROP 2>/dev/null
      iptables -C DOCKER-USER -i "$IFACE_PUBLIK" -p tcp --dport 3000 -j DROP 2>/dev/null \
        || iptables -I DOCKER-USER -i "$IFACE_PUBLIK" -p tcp --dport 3000 -j DROP 2>/dev/null
      if command -v netfilter-persistent >/dev/null 2>&1; then
        netfilter-persistent save >/dev/null 2>&1 || true
        DOCKER_USER_NOTE=" + DOCKER-USER (${IFACE_PUBLIK}) tersimpan permanen"
      else
        DOCKER_USER_NOTE=" + DOCKER-USER (${IFACE_PUBLIK}) aktif (pasang iptables-persistent agar permanen setelah reboot)"
      fi
    fi
  fi

  if [ "$UFW_OK" -eq 1 ]; then
    catat_langkah "berhasil" "Mengatur Firewall ufw & iptables DOCKER-USER" "OpenSSH, 80, 443${PORT_ADMIN_EXTRA:+, $PORT_ADMIN_EXTRA}${PORT_PUBLIK_EXTRA:+, $PORT_PUBLIK_EXTRA} dibuka${DOCKER_USER_NOTE}."
    STATUS_FW="Aktif (ufw enabled${DOCKER_USER_NOTE})"
  else
    catat_langkah "gagal" "Mengatur Firewall ufw & iptables DOCKER-USER" "Sebagian aturan ufw gagal diterapkan. Periksa: sudo ufw status verbose"
    STATUS_FW="Gagal sebagian (cek sudo ufw status verbose)"
  fi
fi

# 3. Jadwal backup cron
if [ "$IS_ROOT" -ne 1 ]; then
  catat_langkah "dilewati" "Menjadwalkan backup harian cadangkan.sh (02.00)" "Butuh root/sudo."
  STATUS_CRON="Dilewati (bukan root)"
elif [ "$MAU_CRON" -ne 1 ]; then
  catat_langkah "dilewati" "Menjadwalkan backup harian cadangkan.sh (02.00)" "Dipilih untuk tidak dipasang."
  STATUS_CRON="Dilewati oleh pengguna"
elif ! command -v crontab >/dev/null 2>&1; then
  catat_langkah "gagal" "Menjadwalkan backup harian cadangkan.sh (02.00)" "Perintah 'crontab' tidak ditemukan. Pasang paket cron terlebih dulu."
  STATUS_CRON="Gagal (crontab tidak tersedia)"
else
  CRON_LINE="0 2 * * * cd ${ROOT_DIR} && sh cadangkan.sh >> cadangan.log 2>&1"
  CURRENT_CRON="$(crontab -l 2>/dev/null || true)"
  if printf '%s\n' "$CURRENT_CRON" | grep -Fq "cadangkan.sh"; then
    catat_langkah "berhasil" "Menjadwalkan backup harian cadangkan.sh (02.00)" "Jadwal cadangkan.sh sudah ada di crontab."
    STATUS_CRON="Sudah terdaftar di crontab"
  elif (printf '%s\n%s\n' "$CURRENT_CRON" "$CRON_LINE" | sed '/^$/d' | crontab -); then
    catat_langkah "berhasil" "Menjadwalkan backup harian cadangkan.sh (02.00)" "Ditambahkan ke crontab root: $CRON_LINE"
    STATUS_CRON="Aktif setiap hari pukul 02.00"
  else
    catat_langkah "gagal" "Menjadwalkan backup harian cadangkan.sh (02.00)" "Gagal menulis crontab."
    STATUS_CRON="Gagal ditulis"
  fi
fi

# 4. Jalankan Docker Compose
if [ "$MAU_UP" -ne 1 ]; then
  catat_langkah "dilewati" "Menjalankan layanan Docker Compose" "Dipilih untuk dijalankan manual nanti."
  STATUS_DOCKER="Dilewati oleh pengguna"
elif ! command -v docker >/dev/null 2>&1; then
  catat_langkah "gagal" "Menjalankan layanan Docker Compose" "Docker belum terpasang di server ini. Pasang Docker terlebih dulu (di Windows: jalankan Pasang-Prasyarat-Windows.cmd)."
  STATUS_DOCKER="Gagal (docker tidak ditemukan)"
else
  # Pastikan daemon Docker aktif sebelum memuat image atau menjalankan compose.
  if ! docker info >/dev/null 2>&1; then
    systemctl start docker 2>/dev/null || service docker start 2>/dev/null || true
    sleep 2
  fi
  if ! docker info >/dev/null 2>&1; then
    catat_langkah "gagal" "Menjalankan layanan Docker Compose" "Layanan Docker belum menyala. Jalankan: sudo systemctl start docker (atau sudo service docker start), lalu ulangi."
    STATUS_DOCKER="Gagal (daemon Docker mati)"
  else
    # Bila ada image yang belum dimuat dan berkas .tar tersedia di folder ini,
    # muat otomatis agar teknisi tidak gagal karena lupa `docker load`.
    IMAGE_KURANG=0
    for IMG_KEY in KOS_WEB_IMAGE KOS_PUBLIC_IMAGE KOS_PROXY_IMAGE KOS_SYNC_IMAGE; do
      IMG_VAL="$(ambil_env_lama "$IMG_KEY")"
      if [ -n "$IMG_VAL" ] && ! docker image inspect "$IMG_VAL" >/dev/null 2>&1; then
        IMAGE_KURANG=1
      fi
    done
    if [ "$IMAGE_KURANG" -eq 1 ]; then
      TAR_ARSIP="$(ls -1 "$ROOT_DIR"/manajemen-sekolah-*.tar 2>/dev/null | head -n 1 || true)"
      if [ -n "$TAR_ARSIP" ] && [ -f "$TAR_ARSIP" ]; then
        echo "  [INFO] Memuat image Docker otomatis dari $(basename "$TAR_ARSIP")..."
        if docker load -i "$TAR_ARSIP"; then
          catat_langkah "berhasil" "Memuat image Docker dari berkas .tar" "Dimuat otomatis dari $(basename "$TAR_ARSIP")."
        else
          catat_langkah "gagal" "Memuat image Docker dari berkas .tar" "Gagal menjalankan docker load -i $(basename "$TAR_ARSIP"). Cek ruang disk (df -h)."
        fi
      fi
    fi

    if [ "$CROWDSEC_AKTIF" -eq 1 ]; then
      COMPOSE_CMD="docker compose --profile keamanan up -d"
    else
      COMPOSE_CMD="docker compose up -d"
    fi
    if (cd "$ROOT_DIR" && $COMPOSE_CMD); then
      catat_langkah "berhasil" "Menjalankan layanan Docker Compose" "Dijalankan dengan: $COMPOSE_CMD"
      STATUS_DOCKER="Berjalan ($COMPOSE_CMD)"
    else
      catat_langkah "gagal" "Menjalankan layanan Docker Compose" "Perintah '$COMPOSE_CMD' gagal. Periksa status & log: docker compose ps -a && docker compose logs --tail=30 (atau lihat README.md bagian Bila ada yang tidak jalan)."
      STATUS_DOCKER="Gagal dijalankan"
    fi
  fi
fi

cetak_laporan() {
  local sertakan_rahasia="$1"
  local token_tampil="(tersimpan di berkas .env - jangan dibagikan)"
  if [ "$sertakan_rahasia" = "1" ]; then
    token_tampil="$SETUP_TOKEN"
  fi
  echo "======================================================================"
  echo "LAPORAN PERSIAPAN OTOMATIS - MANAJEMEN SEKOLAH (LINUX / WSL 2 DOCKER)"
  echo "======================================================================"
  echo "Perangkat : $HOST_NAME ($OS_LABEL / $ARCH_LABEL | $ENV_MODE)"
  echo "Jaringan  : $CGNAT_RINGKASAN"
  echo ""
  echo "1. RINGKASAN STATUS"
  echo "----------------------------------------------------------------------"
  printf '%b' "$LAPORAN_LANGKAH"
  echo ""
  echo "2. PERUBAHAN YANG SUDAH DILAKUKAN"
  echo "----------------------------------------------------------------------"
  echo "- Berkas konfigurasi : $ENV_FILE"
  [ -n "$CADANGAN_ENV" ] && echo "- Cadangan .env lama : $CADANGAN_ENV"
  echo "- Aplikasi admin     : https://${KOS_SITE_ADDRESS}"
  echo "- Situs publik       : https://${KOS_PUBLIC_ADDRESS}"
  echo "- Mode TLS           : ${KOS_TLS}"
  echo "- Coraza WAF         : On"
  echo "- CrowdSec auto-ban  : ${CROWDSEC_AKTIF}"
  echo "- KOS_SETUP_TOKEN    : ${token_tampil}"
  echo "- Firewall           : ${STATUS_FW}"
  [ "$IS_WSL" -eq 1 ] && echo "- Status RDP (host)  : ${STATUS_WIN_RDP}"
  echo "- Jadwal backup cron : ${STATUS_CRON}"
  echo "- Tailscale VPN      : ${STATUS_TAILSCALE}"
  echo "- Cloudflared        : ${STATUS_CLOUDFLARED}"
  echo "- Service Tunnel     : ${STATUS_CF_SERVICE}"
  echo "- Status Docker      : ${STATUS_DOCKER}"
  echo ""
  echo "3. CARA & LOKASI UBAH MANUAL (BILA DIPERLUKAN NANTI)"
  echo "----------------------------------------------------------------------"
  echo "- Ubah alamat/domain, WAF, atau CrowdSec:"
  echo "  Edit: $ENV_FILE lalu jalankan: docker compose --profile keamanan up -d"
  echo "- Tutup halaman /setup setelah akun Superadmin dibuat (WAJIB):"
  echo "  Kosongkan KOS_SETUP_TOKEN= di $ENV_FILE lalu jalankan ulang docker compose up -d."
  if [ "$IS_WSL" -eq 1 ]; then
    echo "- Atur atau hapus Windows Firewall di host Windows (PowerShell Run as administrator):"
    echo "  Pasang : ${PS_CMD_FW}"
    echo "  Hapus  : Remove-NetFirewallRule -DisplayName \"${WIN_FW_RULE}\""
    echo "  Atau buka Win+R -> wf.msc -> Inbound Rules -> cari \"${WIN_FW_RULE}\"."
    echo "- Matikan atau nyalakan Remote Desktop (RDP) di host Windows:"
    echo "  Settings -> System -> Remote Desktop -> On/Off"
    echo "  Atau via PowerShell Admin: ${PS_CMD_RDP}"
  else
    echo "- Cek atau ubah Firewall:"
    echo "  sudo ufw status numbered   (hapus aturan: sudo ufw delete <nomor>)"
    echo "  sudo iptables -L DOCKER-USER -n --line-numbers"
  fi
  echo "- Cek atau ubah jadwal backup cron:"
  echo "  sudo crontab -e   (ubah atau hapus baris yang memuat cadangkan.sh)"
  echo "- Login, cek IP, atau copot Tailscale:"
  echo "  Login & IP : sudo tailscale up && tailscale ip -4"
  echo "  Copot      : sudo apt purge -y tailscale"
  echo "- Pasang token nanti atau copot Cloudflare Tunnel (cloudflared):"
  echo "  Pasang     : sudo cloudflared service install <TOKEN_DARI_DASH_CLOUDFLARE>"
  echo "  Copot      : sudo cloudflared service uninstall && sudo apt purge -y cloudflared"
  echo ""
  echo "4. LANGKAH MANUAL YANG MASIH PERLU ANDA KERJAKAN"
  echo "----------------------------------------------------------------------"
  echo "1. Buka https://${KOS_SITE_ADDRESS}/setup untuk membuat akun Superadmin,"
  echo "   lalu kosongkan KOS_SETUP_TOKEN= di .env dan restart container."
  if [ "$IS_WSL" -eq 1 ]; then
    echo "2. Aktifkan BitLocker di host Windows (simpan Recovery Key di tempat terpisah)."
    echo "3. Untuk akses VPN privat dari luar sekolah (Windows 10 NAT), jalankan Tailscale"
    echo "   di dalam Ubuntu WSL 2 (sudo tailscale up && tailscale ip -4) dan siapkan"
    echo "   salinan backup luar server (strategi 3-2-1) sesuai KEAMANAN-SERVER.md."
    case "$ROOT_DIR" in
      /mnt/*)
        echo "   [PERINGATAN PERFORMA] Anda menjalankan paket dari $ROOT_DIR (filesystem 9p)."
        echo "   Pindahkan ke /opt/manajemen-sekolah (ext4 native WSL 2) agar aplikasi tidak lambat."
        ;;
    esac
  else
    echo "2. Kerjakan SSH Hardening (kunci ed25519 + matikan login password) secara"
    echo "   manual sesuai KEAMANAN-SERVER.md Bagian 2.2 agar tidak terkunci keluar."
    echo "3. Pastikan enkripsi disk (LUKS), VPN privat (Tailscale/WireGuard),"
    echo "   dan salinan backup luar server (strategi 3-2-1) di KEAMANAN-SERVER.md."
  fi
  if [ "$CGNAT_STATUS" != "publik" ]; then
    echo "4. KONEKSI CGNAT / TANPA IP PUBLIK:"
    echo "   - Akses LAN lokal tetap normal. Untuk akses dari luar sekolah, port forwarding"
    echo "     router tidak bekerja; gunakan Tailscale (staf internal, tanpa domain) atau"
    echo "     Cloudflare Tunnel / cloudflared (domain publik, gratis). Lihat KEAMANAN-SERVER.md Bag. 3.3."
  fi
  echo "======================================================================"
}

echo ""
cetak_laporan "1"
cetak_laporan "0" > "$REPORT_FILE"
echo "Ringkasan laporan disimpan ke: $REPORT_FILE"
