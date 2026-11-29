# Fase 1 — Batas kepercayaan perangkat

Induk: `../prd-audit-keamanan.md` (T-01, T-04, T-07; Q-1). Rujukan: `references/01`, `08`, `10`,
`12`, `.agents/penting.md`.

## Masalah

Arsitektur 2-tier: Desktop/Mobile bicara langsung ke database cloud dengan token penuh dari vault
`secrets.rs` (AES-256-GCM, kunci di keychain OS). Kontrol izin (`require_permission`) berjalan di
proses yang sama dengan pemegang token. Bagi pemegang perangkat yang mau membongkar vault, RBAC,
`PESAN_LURING` (data khusus cloud), dan aturan append-only hanyalah saran.

## Wajib diperiksa

1. **Vault & keychain**: siapa yang bisa membuka vault (pengguna OS mana pun di PC yang sama?
   akun Windows bersama di lab sekolah?). Linux tetap v2: apa artinya. Android: Keystore, `allowBackup`,
   `debuggable` di build rilis (`patch-android-release.ts`).
2. **Token di memori/log**: token tidak pernah keluar ke JS (`DatabaseConfigView`), log Rust,
   pesan galat, berkas ekspor, atau `.sppgbak`.
3. **Cakupan token**: apakah dokumen deploy menyuruh token full-access; adakah opsi token per
   perangkat yang bisa dicabut tanpa mengganti semua perangkat.
4. **Integritas di tingkat database** (T-04): trigger `BEFORE UPDATE`/`BEFORE DELETE … RAISE(ABORT)`
   untuk setiap tabel di `APPEND_ONLY_TABLES` di cloud DAN SQLite lokal. Dampak ke mesin sync,
   `ensure_schema` ↔ `db-schema.ts` (paritas), dan alur koreksi yang sah (baris pembalik).
5. **Jejak audit cloud**: tabel log mutasi sensitif (siapa, perangkat, kapan, sebelum/sesudah)
   yang hanya bisa INSERT lewat trigger; apa yang sudah ada (`storage::audit` lokal,
   `role_permission_audit`, `sync_change_log`).
6. **Tauri hardening**: `capabilities/default.json` (izin plugin seluas apa: fs, shell, opener,
   http), CSP `tauri.conf.json:24`, devtools di rilis, `withGlobalTauri`, navigasi ke origin asing.
7. **Command berbahaya tanpa sesi**: `desktop_save_file` (T-07): batasi ke sesi aktif, ekstensi
   ekspor yang dikenal (`.xlsx/.pdf/.csv/.png/.jpg/.zip/.sppgbak`), dan ukuran.
8. **Mode `local_file`**: `sppg-hub.db` di PC yang sama; siapa pun bisa membuka SQLite-nya.
9. **Perangkat hilang**: cara mencabut satu perangkat (sesi, token, cache login offline).

## Wajib ada (setelah keputusan Q-1)

- Trigger penolak di tabel append-only (cloud + lokal), dieja satu sumber per sisi, diuji.
- Tabel jejak audit cloud-only untuk mutasi sensitif (daftarnya = `SENSITIVE_MUTATION_PERMISSIONS`
  + absensi + keuangan + nilai), diisi trigger, tidak punya command DELETE.
- Prosedur rotasi/pencabutan token tertulis di `references/10` dan dapat dijalankan dari Pengaturan.
- `desktop_save_file` dijaga.

## Di luar cakupan

Mengganti arsitektur ke 3-tier (kecuali Q-1 dijawab (b)).

## Kriteria penerimaan

- UPDATE/DELETE langsung ke `keu_pembayaran` lewat klien SQL dengan token ditolak database
  (Desktop, Web, mode `local_file`).
- Koreksi sah (baris pembalik) tetap berhasil; `audit:contract` + `audit:schema` hijau.
- Setiap mutasi sensitif menghasilkan satu baris jejak, juga bila ditulis lewat SQL mentah.
- Token tidak muncul di output `grep` atas log, ekspor, dan bundle `out/`.
- `desktop_save_file` menolak `.exe` dan pemanggilan tanpa sesi.

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 1.1 | Audit butir 1–3, 6, 8–9 (baca + uji lokal) → laporan | keputusan pemilik |
| 1.2 | Trigger append-only (`ensure_schema`, `db-schema.ts`, `db-migrations.ts`, `storage.rs`) | `cargo test sync`, `audit:schema`, `audit:contract` |
| 1.3 | Tabel + trigger jejak audit | tes INSERT lewat SQL mentah tercatat |
| 1.4 | `desktop_save_file` | `cargo test operational` |
| 1.5 | Hardening Tauri yang disetujui | build `tauri:preview` dibuka manual |

## Keputusan dan status (2026-11-29)

Pemilik menyetujui A–I. **1a ditulis** (belum di-commit): A trigger append-only (cloud saja, lihat
revisi Q-1.1 di `temuan.md`), B `jejak_mutasi`, D hash wali tidak ditarik, F frasa sandi ekspor
wajib, G CSP Mobile, H `save_file` dibatasi ekstensi dan 50 MB, I diterima. C pindah ke Fase 4.

**1b ditulis 2026-11-29 (v76, belum di-commit)**, rinciannya di `references/10`.
**1b: E daftar perangkat.** Tabel cloud `perangkat_terdaftar` (ditulis aplikasi, jadi
dibuat di KEDUA jalur provisioning dan menaikkan versi skema): `device_id`, nama, platform, operator
terakhir, terakhir terlihat, `dicabut_pada`/`dicabut_oleh`/`alasan_cabut`. Perangkat memperbarui
barisnya setiap siklus sync; bila dicabut, sesi dibuang dan vault token dihapus
(`secrets::clear_turso_config`). Halaman Superadmin untuk melihat dan mencabut (Web/Desktop dan
Mobile), plus prosedur ganti kunci di `deploy/README.md`. Batas: tidak menghentikan orang yang sudah
sempat menyalin token; sqld/Turso tidak bisa mencabut satu token.

## Pertanyaan

**Q-1.1.** Trigger di SQLite lokal juga, atau cloud saja? *Rekomendasi: keduanya; pull snapshot
tidak pernah UPDATE baris append-only, jadi trigger lokal tidak mematahkan sync, dan lokal
adalah tempat pemegang perangkat paling mudah mengubah data sebelum di-push.*
