# Klaster 7 — Inventaris Aset, Pengajuan Inventaris, Servis, Mutasi & Jurnal Stok

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** 1–2 sesi
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/14-keuangan-nilai-inventaris.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima (jangan ditawarkan ulang):** `T-49` (zip bomb impor `.xlsx` di peramban operator).
  - **Diperbaiki (cek regresi saja):** `T-04` (append-only trigger cloud), `T-39` (pemisahan tugas pembatalan mutasi inventaris: pembatal ≠ pencatat), `T-51` (keutuhan view `inventory_saldo` pasca-restore cadangan).

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Halaman `web-desktop/src/app/` (1):** `inventaris/page.tsx`.
- **Halaman `mobile/src/app/` (1):** `inventaris/page.tsx`.
- **Komponen UI:** `web-desktop/src/components/inventory/*`, `mobile/src/components/inventory/*`.
- **Gateway (`web-desktop/src/lib/gateways/`, 2):** `inventory.ts`, `inventory-pengajuan.ts`.
- **Service & Validasi (`web-desktop/src/lib/`):**
  - Service (2): `services/{inventory,inventory-pengajuan}.ts` (+ tes `inventory.test.ts`, `inventory-jurnal.test.ts`, `inventory-servis.test.ts`, `inventory-pengajuan.test.ts`).
  - Validasi (3): `validations/{inventory,inventory-import,inventory-pengajuan}.ts`.
- **Route API (`web-desktop/src/app/api/inventory/`, 30):**
  - Master, Unit & Dokumen (10): `query`, `item`, `item/delete`, `column`, `column/delete`, `code-prefixes`, `units/register`, `units/save`, `document`, `recipients` (masing-masing `/route.ts`).
  - Mutasi, Peminjaman, Pengadaan, Penerimaan, Opname & Jurnal (11): `mutation`, `mutation/cancel`, `loans`, `procurement`, `receipt`, `receipt/photo`, `stock-card`, `opname`, `opname-history`, `journal`, `journal/query` (masing-masing `/route.ts`).
  - Pengajuan Inventaris (5): `request`, `request/query`, `request/decide`, `request/close`, `request/cancel` (masing-masing `/route.ts`).
  - Servis Aset (4): `service`, `service/query`, `service/close`, `service/cancel` (masing-masing `/route.ts`).
- **Modul Rust (`web-desktop/src-tauri/src/desktop/` & salinan `mobile/`):** `inventory.rs`, `inventory_pengajuan.rs`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Manipulasi stok & pemisahan tugas:** mutasi keluar melebihi saldo tersedia (stok negatif); pembatalan mutasi oleh pembuatnya sendiri (`T-39`); pengajuan inventaris (`request/decide`, `request/close`, `request/cancel`) atau servis (`service/close`, `service/cancel`) disetujui/ditutup/dibatalkan oleh pengajunya sendiri tanpa pemisahan tugas; *opname* menimpa stok tanpa jejak selisih.
2. **Sambungan ke Akuntansi (Klaster 3):** posting jurnal pengadaan, penyusutan/biaya servis, atau pembatalan mutasi (`inventory/journal`) menghasilkan jurnal tidak seimbang, menunjuk akun COA tidak valid/terhapus, menembus periode tutup buku (`tutup_buku`), atau membuat jurnal ganda saat klik ulang/sinkronisasi.
3. **Integritas unit aset & peminjaman:** `units/register` menghasilkan kode aset duplikat saat offline (tidak boleh mengandalkan `UNIQUE` DB); unit yang sedang dipinjam (`loans`) atau diservis (`service`) masih bisa dimutasi keluar/dihapus (`item/delete`); penghapusan kolom kustom (`column/delete`) meninggalkan JSON atribut rusak.
4. **Berkas bukti & impor Excel:** `receipt/photo` & `document` tidak memvalidasi batas ukuran/MIME identik di Rust ↔ TS (risiko *outbox jam* atau *half-sync* bila disimpan di luar snapshot); `inventory-import.ts` gagal menangani angka nol depan, harga float, atau baris duplikat.
5. **Paritas view `inventory_saldo` & sync:** perhitungan saldo di `inventory_saldo` (view SQLite/LibSQL) vs `stock-card` vs `opname` menyimpang saat ada mutasi dibatalkan atau ditarik ulang pasca-restore (`T-51`).

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Audit guard izin pada seluruh 30 route API dan command Rust pasangannya (`inventory.*`, `inventory_request.*`, `accounting.*` saat posting jurnal).
  - Verifikasi pemisahan tugas pada `mutation/cancel` (`T-39`), `request/decide`, `request/cancel`, `service/cancel`, serta proteksi `item/delete` & `column/delete` terhadap barang bertransaksi.
  - Cek validasi ukuran/MIME pada `receipt/photo` & `document`, serta pencegahan injeksi SQL pada pencarian/filter/kolom dinamis inventaris.
- **Bug Logika & Edge Case:**
  - Pastikan semua harga/nilai aset/biaya servis bertipe `INTEGER`, menolak qty ≤ 0 atau harga negatif, dan menghitung saldo kartu stok konsisten dengan `inventory_saldo`.
  - Uji alur lengkap: pengajuan → setuju → pengadaan/penerimaan + foto → registrasi unit → pinjam/servis → opname → mutasi & batal → jurnal akuntansi + periode tutup buku.
  - Cek impor inventaris (`inventory-import.ts`) untuk validasi kolom wajib, duplikasi kode, dan penolakan data cacat.
- **Integritas Sync & Lintas Platform:**
  - Cek tabel inventaris (master, unit, mutasi, peminjaman, opname, servis, pengajuan, foto/dokumen) pada 4 lapis skema, transaksi atomik + outbox, `CANONICAL_SYNC_ROUTES`, serta tidak ada *UNIQUE* bisnis di DDL.
  - Cek parameter `camelCase` IPC Tauri dan paritas validasi Rust ↔ TS agar tidak terjadi *outbox jam*.
- **Kelengkapan & Konsistensi Fitur:**
  - Bandingkan perilaku, cetak/ekspor kartu stok & opname, serta pesan galat `inventaris/page.tsx` di Web, Desktop, dan Mobile (termasuk `saveFileWithPicker` Android).

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Laporan keuangan inti & manajemen COA/tutup buku (Klaster 3, kecuali kontrak posting jurnal otomatis dari inventaris) dan ekspor/restore `.sppgbak` (Klaster 8).
- **Kriteria selesai:**
  1. Seluruh berkas Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md) tanpa mengulang `T-49`.
  2. Keputusan pemilik diterima, perbaikan disetujui selesai dengan paritas TS + Rust + tes kembar + `sync:mobile` + `bun run check`, dan status Klaster 7 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md).
