# Klaster 3 — Keuangan, Tagihan Siswa, Cicilan, Kasbon & Akuntansi/Tutup Buku

- **Induk:** [../rencana-audit-2.md](../rencana-audit-2.md) · **Register A2:** [temuan.md](temuan.md) · **Pola sesi:** Audit → Perbaikan (2 sesi)
- **Rujukan `references/` wajib:**
  - `.agents/skills/absensi-sppg-rules/references/14-keuangan-nilai-inventaris.md`
  - `.agents/skills/absensi-sppg-rules/references/20-pola-serangan.md`
- **Baseline Audit 1 ([../prd-audit-keamanan/temuan.md](../prd-audit-keamanan/temuan.md)):**
  - **Diterima (jangan ditawarkan ulang):** *(tidak ada keputusan `Diterima` khusus klaster ini)*.
  - **Diperbaiki (cek regresi saja):** `T-04` (trigger append-only cloud untuk jurnal & pembayaran), `T-33` (pemisahan tugas kasbon: pemutus ≠ peminjam/pengaju), `T-39` (pemisahan tugas pembatalan tagihan, kuitansi, titipan, cicilan).

## 1. Peta Berkas Eksplisit (Anti-Scanning)

- **Halaman `web-desktop/src/app/` (3):** `tagihan/page.tsx`, `kasbon/page.tsx`, `keuangan/page.tsx`.
- **Halaman `mobile/src/app/` (3):** `tagihan/page.tsx`, `kasbon/page.tsx`, `keuangan/page.tsx`.
- **Komponen UI:** `web-desktop/src/components/keuangan/*`, `mobile/src/components/keuangan/*`, `{web-desktop,mobile}/src/components/NolDepanAngka.tsx`.
- **Gateway (`web-desktop/src/lib/gateways/`, 4):** `billing.ts`, `cicilan.ts`, `loan.ts`, `accounting.ts`.
- **Service, Validasi & Tipe (`web-desktop/src/lib/`):**
  - Service (5): `services/{billing,cicilan,loan,accounting,tutup-buku}.ts` (+ tes `billing-otomatis.test.ts`, `billing-rekap.test.ts`).
  - Validasi & data bawaan: `validations/{billing,cicilan,loan,accounting,tutup-buku}.ts`, `validations/akun-bawaan.json`.
  - Tipe: `types/{billing,loan,accounting}.ts`.
- **Route API (`web-desktop/src/app/api/`, 57):**
  - Tagihan/Billing (25): `billing/{account,cancel,cancel-payment,delete-rate,discounts,issue,list,master,move-to-deposit,pay,payment-detail,payments,preview,recap-receipts,recap-rombel,remind,remind-auto,review,save-discount,save-portal,save-rate,save-series,save-type,series,students}/route.ts`.
  - Cicilan (5): `installment/{close,payment,payment-cancel,query,reapprove}/route.ts`.
  - Kasbon/Loan (8): `loans/{decide,defer,detail,pay-off,people,query,save,undefer}/route.ts`.
  - Akuntansi & Tutup Buku (19): `accounting/{accounts/delete,accounts/query,accounts/save,close,close-decide,close-notify,close-review,close-revise,close-status,journals/get,journals/post,journals/query,journals/reverse,ledger,reopen,report-activity,report-cashflow,report-position,trial-balance}/route.ts`.
- **Modul Rust (`web-desktop/src-tauri/src/desktop/` & salinan `mobile/`):** `billing.rs`, `cicilan.rs`, `loan.rs`, `accounting.rs`, `tutup_buku.rs`.

## 2. Modus Bug, Celah & Sambungan Antarmodul yang Diuji

1. **Manipulasi uang & pemisahan tugas:** pembayaran melebihi sisa tagihan, diskon > nominal tagihan, pembatalan pembayaran/tagihan/cicilan/titipan oleh pembuatnya sendiri (cek regresi `T-39`), pembalikan jurnal (`journals/reverse`) atau tutup buku (`close-decide`/`reopen`) oleh pelaku tunggal tanpa pemisahan tugas.
2. **Ketidakseimbangan jurnal & tutup buku:** jurnal tidak seimbang (`SUM(debit) != SUM(kredit)`), posting/reversing ke periode yang sudah ditutup (`tutup_buku`), `reopen` periode tanpa jejak atau membiarkan transaksi lama diubah mundur; perbedaan saldo di `trial-balance`, `ledger`, `report-activity`, `report-position`, `report-cashflow`.
3. **Race condition & transaksi ganda:** pembayaran ganda atas tagihan/cicilan yang sama (double-click atau offline multi-perangkat), `move-to-deposit` memindahkan saldo yang sudah terpakai, penerbitan tagihan massal (`billing/issue`) menduplikasi tagihan bulan yang sama untuk satu siswa.
4. **Kasbon (`loan`) & cicilan (`cicilan`) lintas modul:** `defer`/`undefer`/`pay-off` kasbon tidak sinkron dengan potongan di Payroll (Klaster 2); pengajuan/pembatalan cicilan tidak memperbarui status tagihan induk atau saldo piutang di akuntansi; pemutus kasbon tidak dicek ulang di jalur `pay-off`/`defer`.
5. **Sambungan ke Portal Wali, WA & Inventaris/HRIS:** `billing/remind` & `billing/remind-auto` memicu spam WA; pengaturan `billing/save-portal` tidak tersaring benar di `web-public` (Klaster 8); jurnal otomatis dari pembayaran tagihan, kasbon, reimburse HRIS (Klaster 4), atau pengadaan inventaris (Klaster 7) meleset akun COA-nya jika akun bawaan diubah/dihapus.

## 3. Checklist Wajib Diperiksa (4 Dimensi)

- **Keamanan & RBAC:**
  - Cek guard izin pada seluruh 57 route API dan seluruh command Rust pasangannya (`billing.*`, `loan.*`, `accounting.*`, `accounting.close`, `reopen`).
  - Verifikasi `pemisahan-tugas` (pembatalan tagihan/kuitansi/titipan/cicilan, persetujuan kasbon, persetujuan/reopen tutup buku) ditegakkan identik di TS dan Rust (tidak bisa diakali lewat payload atau akun ganda).
  - Cek perlindungan penghapusan akun COA (`accounts/delete`) & tarif (`delete-rate`) yang masih dipakai jurnal/tagihan aktif.
- **Bug Logika & Edge Case:**
  - Pastikan semua nominal uang bertipe `INTEGER` (tanpa float), menolak angka negatif/0/overflow, dan menangani pembulatan cicilan (sisa rupiah di cicilan terakhir).
  - Cek tanggal transaksi memakai WIB (`+7 hours`) dan menolak tanggal di luar periode akuntansi terbuka; verifikasi `NolDepanAngka` tidak merusak input nominal besar/nol depan.
  - Uji alur bolak-balik: terbit tagihan → bayar sebagian → cicil → batalkan kuitansi → pindah deposit → jurnal otomatis + laporan keuangan tetap balance.
- **Integritas Sync & Lintas Platform:**
  - Cek seluruh mutasi multi-tabel (pembayaran + update status tagihan + insert jurnal + deposit) dibungkus satu transaksi SQLite + outbox atomik dengan route kanonik.
  - Pastikan aturan validasi Rust sama ketatnya dengan TS agar tidak memicu *outbox jam* saat push ke cloud; cek trigger append-only cloud (`T-04`) tidak bentrok dengan upsert/sync.
- **Kelengkapan & Konsistensi Fitur:**
  - Bandingkan perilaku dan pesan galat halaman `tagihan`, `kasbon`, `keuangan` di Web, Desktop, dan Mobile (termasuk cetak kuitansi/ekspor rekap dan `saveFileWithPicker` di Android).

## 4. Di Luar Cakupan & Kriteria Selesai Klaster

- **Di luar cakupan:** Kalkulasi gaji/PPh/BPJS (Klaster 2), tampilan portal wali di `web-public` (Klaster 8, kecuali kontrak data `billing/save-portal`), dan jurnal stok internal inventaris (Klaster 7).
- **Kriteria selesai:**
  1. Seluruh berkas Peta Berkas telah ditelusuri; semua temuan terbukti (`file:baris`) tercatat sebagai `A2-XX` di [temuan.md](temuan.md).
  2. Keputusan pemilik diterima, perbaikan disetujui selesai dengan paritas TS + Rust + tes kembar + `sync:mobile` + `bun run check`, dan status Klaster 3 diperbarui di [../rencana-audit-2.md](../rencana-audit-2.md).
