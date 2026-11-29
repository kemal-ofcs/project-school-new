# Fase 4 — Anti-kecurangan absensi

Induk: `../prd-audit-keamanan.md` (T-02, T-03, T-08; Q-2). Rujukan: `references/05`, `11`, `19`,
memori `scan-security-superadmin-only`, `multi-sesi-shift`.

## Modus yang diuji

| Modus | Pelaku | Kontrol yang ada | Celah awal |
|---|---|---|---|
| Mundurkan jam perangkat sebelum scan | operator/pegawai di perangkat scanner | — | T-02 |
| Fake GPS untuk scan dari rumah | pegawai dengan HP sendiri | geofence radius | T-03 |
| Titip absen pakai foto/kartu teman | rekan kerja | token QR, foto bukti, wajah (tidak menahan) | T-08 |
| Scan dari jaringan luar sekolah | pegawai | allowlist IP (IP lokal perangkat, bukan IP publik) | dicek |
| Koreksi admin untuk diri sendiri/teman | admin absensi | `Koreksi Admin` + izin | dicek |
| Impor offline berisi jam karangan | operator | `Import Offline` | dicek |
| Edit riwayat setelah gaji dihitung | admin | run gaji membekukan | dicek |
| Hindari alfa otomatis (matikan `auto_alfa_aktif`) | admin | izin `settings.manage` | dicek |
| Presensi kelas / honor JP fiktif | guru | jurnal, kelas gabungan | dicek |
| Hari libur/whitelist dipakai untuk lembur | admin | whitelist kosong = tolak | dicek |
| Push outbox yang disunting tangan | pemegang perangkat | — | rantai T-01 |

## Wajib diperiksa

1. Sumber waktu di setiap jalur (scanner, koreksi, impor, edit riwayat, sync-push, generate alfa,
   presensi kelas): jam database atau jam perangkat; apa yang cloud percaya saat push.
2. Geofence: koordinat dari mana, akurasi, mock location Android (`Location.isMock()` API 31+,
   `isFromMockProvider()` lebih lama), Developer Options, waktu fix GPS (cache lama `references/04`).
3. Allowlist IP: `detect_device_ip_addresses` membaca IP lokal yang bisa diatur pengguna; di Web
   memakai alamat klien. Seberapa kuat sebagai bukti lokasi.
4. QR: token bisa dirotasi? kartu hilang → cara mencabut; QR dari layar HP diterima?
5. Foto bukti & wajah: foto bisa diganti sebelum push; `wajah_vonis` dari klien dipercaya cloud.
6. Setiap jalur ubah absensi meninggalkan siapa/kapan/alasan dan nilai sebelumnya.
7. Laporan kecurigaan untuk admin: scan dengan selisih jam, GPS dari mock, wajah tidak cocok,
   koreksi beruntun oleh orang yang sama.

## Wajib ada (setelah Q-2)

- Pengukur selisih jam perangkat vs. database per siklus sync, disimpan per perangkat; scan diberi
  status verifikasi jam. Aturan dieja kembar TS ↔ Rust dengan vektor yang sama.
- Deteksi lokasi palsu di Android (plugin Mobile-only `mobile_*`, `references/12`) dengan kebijakan
  tolak/tandai keputusan pemilik.
- Laporan "Absensi perlu ditinjau" di dasbor kehadiran.

## Kriteria penerimaan

- Uji lokal: jam VM dimundurkan 30 menit saat online → scan ditolak/ditandai sesuai Q-2.
- Emulator Android dengan lokasi mock → scan ditolak/ditandai.
- Absensi yang diubah lewat jalur mana pun punya jejak yang tidak bisa dihapus pengubahnya (Fase 1).
- Semua jalur tetap memakai `recalculate_from_clock` / `hitungUlangAbsensiDariJam`.

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 4.1 | Audit modus × butir → laporan | keputusan pemilik |
| 4.2 | Pengukur selisih jam (Rust + TS + vektor) | `cargo test time_policy`, `bun test` vektor |
| 4.3 | Deteksi mock location Android | `cargo check --target aarch64-linux-android`, uji emulator |
| 4.4 | Laporan tinjau | uji browser |
