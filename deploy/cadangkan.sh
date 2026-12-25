#!/bin/sh
# Cadangan database harian untuk paket Docker.
#
# Mendukung mode bawaan SQLite WAL (`data/db/sekolah.db`) maupun mode legacy
# libSQL (`data/database`). Layanan terkait dihentikan sebentar (beberapa detik)
# agar berkas WAL tertutup utuh, dikemas ke cadangan/, lalu dinyalakan lagi.
# Hanya KOS_SIMPAN_CADANGAN salinan terbaru yang disimpan (bawaan 14).
#
# Jadwalkan lewat cron, misalnya setiap pukul 02.00:
#   0 2 * * * cd /opt/manajemen-sekolah && sh cadangkan.sh >> cadangan.log 2>&1
#
# Folder cadangan/ masih di server yang sama. Salin isinya ke tempat lain
# (README.md, bagian "Cadangan").
set -eu
cd "$(dirname "$0")"

SIMPAN="${KOS_SIMPAN_CADANGAN:-14}"
NAMA="cadangan/database-$(date +%Y%m%d-%H%M).tar.gz"
mkdir -p cadangan

if [ -d data/db ]; then
  docker compose stop web public sync
  trap 'docker compose start sync web public' EXIT
  tar -czf "$NAMA" -C data db
elif [ -d data/database ]; then
  docker compose --profile libsql stop database
  trap 'docker compose --profile libsql start database' EXIT
  tar -czf "$NAMA" -C data database
else
  echo "Folder database (data/db atau data/database) tidak ditemukan." >&2
  exit 1
fi
echo "Tersimpan: $NAMA"

ls -1t cadangan/database-*.tar.gz | tail -n +"$((SIMPAN + 1))" | while read -r lama; do
  rm -f "$lama"
done
