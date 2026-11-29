# Fase 5 — Integritas keuangan & gaji

Induk: `../prd-audit-keamanan.md` (T-04). Rujukan: `references/06`, `14`, `17`.

## Modus yang diuji

- Bendahara menerima uang tunai lalu membatalkan kuitansinya (uang hilang, buku seimbang).
- Mengubah nominal pembayaran/tagihan yang sudah tercatat.
- Nomor kuitansi bolong/duplikat untuk menyembunyikan transaksi.
- Kasbon/pinjaman untuk diri sendiri, dihapus sebelum dipotong gaji.
- Tagihan siswa dibatalkan tanpa alasan atau oleh orang yang sama yang menerimanya.
- Menulis transaksi bertanggal di periode yang sudah ditutup buku.
- Mengubah tarif PPh/BPJS/lembur lalu menghitung ulang run gaji lama.
- Rapel atau reimburse ganda; reimburse disetujui pemohon sendiri.
- Pengajuan/penerimaan inventaris fiktif; stok disimpan alih-alih diturunkan.
- Pembayaran PMB ditandai lunas tanpa bukti.

## Wajib diperiksa

1. Semua tabel `APPEND_ONLY_TABLES` + tabel keuangan lain: siapa bisa UPDATE/DELETE di kode
   (Rust & TS), dan setelah Fase 1, di database.
2. Pembatalan = baris pembalik berid deterministik; alasan wajib; pembatal tercatat; pembatal
   ≠ pencatat (keputusan pemilik).
3. Penomoran kuitansi: urut, unik per unit/tahun, tidak bisa dipakai ulang.
4. Tutup buku: tulisan bertanggal di periode tertutup ditolak di aplikasi; cloud "tidak pernah
   menolak karena tanggal" (`references/14`) → bagaimana tetap terlihat (laporan selisih).
5. Uang hanya `rust_decimal`/integer rupiah; tidak ada `f64`/`Number` di jalur hitung; pembulatan
   PPh TS = Rust (vektor kembar).
6. Run gaji: tarif dibekukan per `effective_date`; run lama tidak dihitung ulang; slip PAID tidak
   bisa diubah.
7. Notifikasi Telegram/WA keuangan: tidak membocorkan nominal per orang ke grup.
8. Ekspor laporan keuangan: angka sama dengan buku (rekonsiliasi otomatis?).

## Wajib ada

- Laporan "Pembatalan & koreksi" per periode untuk kepala sekolah (siapa, kapan, alasan, nilai).
- Tes vektor: satu skenario lengkap terima → batal → koreksi menghasilkan saldo yang benar di
  TS dan Rust.

## Kriteria penerimaan

- Tidak ada jalur kode yang meng-UPDATE/DELETE baris append-only (grep + tes).
- Pembatalan oleh pencatat yang sama ditolak/ditandai sesuai keputusan pemilik.
- Run gaji berstatus PAID tidak berubah setelah tarif baru disimpan (tes).

## Urutan pengerjaan

| Langkah | Isi | Gerbang |
|---|---|---|
| 5.1 | Audit modus × butir → laporan | keputusan pemilik |
| 5.2 | Perbaikan per modul (kuitansi → kasbon → tutup buku → gaji → inventaris) | `cargo test` modul, `bun test` vektor |
| 5.3 | Laporan pembatalan & koreksi | uji browser |
