/**
 * Pembatalan oleh orang yang sama dengan pencatatnya ditolak, kecuali
 * Superadmin (audit keamanan Fase 5, temuan T-39). Modus yang ditutup:
 * menerima uang tunai, mencatat kuitansi, lalu membatalkannya sendiri.
 *
 * Kembar `pembatal_ditolak` dan konstanta `PENCATAT_*_SQL` di `billing.rs`;
 * vektor dan SQL diperiksa `pemisahan-tugas.test.ts`.
 */

export const PESAN_BATAL_SENDIRI =
  "Catatan yang Anda buat sendiri harus dibatalkan orang lain yang berwenang.";

/** Pencatat tiap jenis catatan yang bisa dibatalkan. Argumen: id catatan. */
export const PENCATAT_PEMBAYARAN_SQL =
  "SELECT dibuat_oleh AS pencatat FROM keu_pembayaran WHERE id_pembayaran = ? LIMIT 1;";
export const PENCATAT_TAGIHAN_SQL =
  "SELECT dibuat_oleh AS pencatat FROM keu_tagihan WHERE id_tagihan = ? LIMIT 1;";
export const PENCATAT_BAYAR_CICILAN_SQL =
  "SELECT dicatat_oleh AS pencatat FROM keu_cicilan_bayar WHERE id_bayar = ? LIMIT 1;";
export const PENCATAT_MUTASI_INVENTARIS_SQL =
  "SELECT dicatat_oleh AS pencatat FROM inventory_mutasi WHERE id_mutasi = ? LIMIT 1;";
export const PENCATAT_JURNAL_SQL =
  "SELECT dibuat_oleh AS pencatat FROM keu_jurnal WHERE id_jurnal = ? LIMIT 1;";
/** Cloud-only: dibaca dari cloud, tidak dari SQLite lokal. */
export const PENCATAT_BAYAR_PMB_SQL =
  "SELECT dibayar_dicatat_oleh AS pencatat FROM pmb_pendaftar WHERE id_pendaftar = ? LIMIT 1;";

/** Banding nama pengguna tanpa huruf besar dan spasi tepi. */
export function pembatalDitolak(input: {
  pembatal: string;
  pencatat: string;
  superadmin: boolean;
}): string | null {
  if (input.superadmin) return null;
  const pencatat = input.pencatat.trim().toLowerCase();
  if (!pencatat) return null;
  return input.pembatal.trim().toLowerCase() === pencatat
    ? PESAN_BATAL_SENDIRI
    : null;
}
