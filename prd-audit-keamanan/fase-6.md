# Fase 6 — Integritas akademik, HRIS, PMB

Induk: `../prd-audit-keamanan.md`. Rujukan: `references/14` (nilai, e-Rapor), `15` (PMB),
`18` + `prd-hris/` (HRIS), `19` (leger).

## Modus yang diuji

- Guru mengubah nilai setelah rapor dibekukan atau untuk rombel yang tidak diajarnya.
- Wali kelas mengubah leger kehadiran yang sudah dibekukan.
- Pegawai menyetujui cuti/Jam Kosong/pengajuan sendiri; atasan palsu lewat struktur organisasi.
- Staf HR membaca data pribadi, SP, atau kinerja di luar unitnya.
- SP/pemutusan dihapus tanpa jejak; pesangon dihitung dari data yang diubah.
- Pelamar/wali mengubah status bayar PMB atau melihat pendaftar lain.
- Data DAPODIK tersalin ke `siswa_data` (invarian `references/15`).

## Wajib diperiksa

1. Status selalu diturunkan (HRIS, PMB, rapel) dan tidak ada kolom status yang bisa diset langsung.
2. Pembekuan nilai/leger: setelah beku, jalur ubah yang mana masih terbuka (impor nilai, e-Rapor,
   sync push dari perangkat lama).
3. Cakupan unit & "diri sendiri" dari sesi (silang dengan Fase 3).
4. Data khusus cloud HRIS (`PESAN_LURING`) tidak pernah tertulis ke SQLite lokal atau cache.
5. PMB: id pendaftar tidak bisa ditebak; berkas unggahan hanya dibaca pemilik/panitia.
6. Rekrutmen: berkas pelamar (CV, KTP) dihapus sesuai masa simpan; akses dibatasi.

## Kriteria penerimaan

- Tes: nilai beku tidak berubah lewat jalur mana pun (UI, impor, push outbox).
- Tes dua-pengguna untuk persetujuan HRIS (pemohon tidak bisa menyetujui).
- Grep: tidak ada tabel HRIS khusus cloud di DDL `storage.rs`.

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 6.1 | Audit → laporan | keputusan pemilik |
| 6.2 | Perbaikan akademik → HRIS → PMB | `cargo test` modul, `bun test` vektor |
