# Fase 8 — Sync, cadangan, deploy, lisensi, dependensi

Induk: `../prd-audit-keamanan.md`. Rujukan: `references/02`, `03`, `08`, `10`, `12`, memori
`dependency-upgrade-blockers`.

## Wajib diperiksa

1. **Outbox**: payload yang disunting di SQLite lokal sebelum push (rantai T-01): cloud memvalidasi
   ulang apa (format, MIME foto, ukuran, enum `sumber`, status WA) atau menyalin apa adanya.
   Kunci payload asing ditolak, bukan diabaikan diam-diam.
2. **Pull**: snapshot dari cloud yang dimanipulasi tidak bisa menulis kunci perangkat
   (`DEVICE_LOCAL_SETTING_KEYS`) atau tarif bawaan (`payroll_seed::default_rate_ids()`).
3. **Cadangan `.sppgbak`**: enkripsi (AES, KDF, passphrase), integritas (MAC) sebelum restore,
   restore tidak bisa menimpa akun/izin di cloud, cadangan lama tidak bisa dipakai menghidupkan
   akun yang sudah dinonaktifkan.
4. **Deploy Web self-host** (`deploy/`, `image:build`, `paket:build`): port database tertutup,
   aplikasi hanya `127.0.0.1` di belakang Caddy, `.env` tidak masuk image, user non-root, TLS,
   header ganda Caddy vs Next.
5. **Lisensi**: dinilai di satu gerbang (`require_any_permission`/`requireWebPermission`); sakelar
   ditanam saat build; tidak bisa dimatikan lewat env runtime atau sunting tabel lokal.
6. **Rilis Android/Desktop**: penandatanganan, R8/ProGuard, `usesCleartextTraffic` hanya untuk LAN
   bila self-hosted, updater (bila ada) memeriksa tanda tangan.
7. **Dependensi**: tindak lanjut baseline Fase 0; upgrade hanya yang punya jalur pemanggilan nyata.
8. **Log**: tidak ada password, token, OTP, kode pemulihan, foto base64, NIK di log Rust/Next/Caddy.

## Kriteria penerimaan

- Tes: outbox dengan `sumber = 'Hacker'` atau MIME `image/svg+xml` ditolak cloud dengan galat
  yang jelas (tidak macet diam-diam).
- Restore `.sppgbak` yang satu byte-nya diubah ditolak sebelum menulis apa pun.
- `docker image inspect`/`history` tidak memuat isi `.env`.
- `bun audit`/`cargo audit`: tidak ada Kritis/Tinggi dengan jalur pemanggilan yang belum diputuskan.

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 8.1 | Audit butir 1–8 → laporan | keputusan pemilik |
| 8.2 | Perbaikan sync (validasi ulang di sisi penerapan cloud) | `cargo test sync`, `audit:contract` |
| 8.3 | Cadangan & deploy | `cargo test portability`, build image lokal |
| 8.4 | Ringkasan akhir program audit di induk §8, port ke perusahaan (Q-4) | register tanpa `Terbuka` Kritis/Tinggi |
