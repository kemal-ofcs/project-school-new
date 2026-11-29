# Fase 3 — Otorisasi, IDOR, pemisahan tugas

Induk: `../prd-audit-keamanan.md` (T-05, T-06). Rujukan: `references/01` §4 (scope-aware RBAC),
`18` (cakupan unit, "diri sendiri" dari sesi), `src/lib/rbac/catalog.ts`, `DEFAULT_ROLE_PERMISSIONS`.

## Wajib diperiksa

1. **Paritas izin**: untuk setiap operasi, izin route Web = izin command Rust (pakai pemetaan
   Fase 0). Beda = temuan.
2. **IDOR**: setiap command/route yang menerima `id_*` dari payload memeriksa bahwa baris itu
   dalam cakupan pemanggil (unit, rombel yang diajar, diri sendiri). Fokus: presensi kelas, jurnal,
   nilai, pengajuan/cuti, reimburse, slip gaji, data pribadi HRIS, foto siswa, kuitansi.
3. **Nilai dari sesi, bukan payload**: `id_karyawan` pemohon, unit aktif, role, sakelar keamanan
   absensi (`references/11`), operator pencatat. Cari kunci payload yang menimpa nilai sesi.
4. **Eskalasi hak**: ubah role sendiri, beri izin yang tidak dimiliki pemberi, buat Superadmin
   kedua, ubah `require_totp` role sendiri, akun massal guru/staf (role dibuat user).
5. **Pemisahan tugas**: penyetuju ≠ pemohon (cuti, reimburse, kasbon, pengajuan inventaris,
   reset password, koreksi absensi); pembuat ≠ penyetuju pembayaran gaji.
6. **Halaman**: `canAccessArea` + `redirect("/forbidden")` (Web/Desktop), Mobile `router.replace`.
   UI tersembunyi tanpa penjaga server = temuan (`audit:page-guard` hanya mengecek pola).
7. **Command tanpa sesi** yang tersisa setelah Fase 0 (mis. `desktop_debug_template_sync`, T-06:
   hapus dari rilis atau jaga).
8. **`SENSITIVE_MUTATION_PERMISSIONS`**: lengkap untuk hapus/batal di semua modul baru
   (HRIS, inventaris, cicilan, PMB).

## Kriteria penerimaan

- Matriks operasi × izin TS × izin Rust di register, tanpa sel beda yang belum diputuskan.
- Untuk tiap IDOR yang diperbaiki: tes dengan dua pengguna (A tidak bisa membaca/mengubah milik B).
- Role bawaan yang ada tidak terkunci setelah perbaikan (cek `DEFAULT_ROLE_PERMISSIONS`).

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 3.1 | Skrip matriks izin dari inventaris Fase 0 | — |
| 3.2 | Audit butir 1–8 per modul (absensi → keuangan → HRIS → akademik → inventaris) | keputusan pemilik per modul |
| 3.3 | Perbaikan + tes dua-pengguna | `bun test`/`cargo test` modul |
