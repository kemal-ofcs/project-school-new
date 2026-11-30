#!/bin/sh
# Cadangan database harian untuk paket Docker.
#
# Database dihentikan sebentar (beberapa detik) supaya berkasnya utuh, folder
# data/database dikemas ke cadangan/, lalu database dinyalakan lagi. Hanya
# KOS_SIMPAN_CADANGAN salinan terbaru yang disimpan (bawaan 14).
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

docker compose stop database
# Database dinyalakan lagi walau pengemasan gagal, supaya aplikasi tidak
# tertinggal mati karena cadangan yang gagal.
trap 'docker compose start database' EXIT
tar -czf "$NAMA" -C data database
echo "Tersimpan: $NAMA"

ls -1t cadangan/database-*.tar.gz | tail -n +"$((SIMPAN + 1))" | while read -r lama; do
  rm -f "$lama"
done
