/**
 * Daftar perangkat dan sakelar cabut (audit keamanan Fase 1b, temuan T-18).
 *
 * Kembar `src-tauri/src/desktop/perangkat.rs`: batas alasan, pesan, dan ketiga
 * SQL di bawah dieja sama persis dan diperiksa harfiah oleh
 * `perangkat.test.ts`. Pelaporan perangkat (`SQL_LAPOR`) hanya ada di Rust:
 * Web bukan perangkat.
 */
import { z } from "zod";

export const ALASAN_CABUT_MIN = 3;
export const ALASAN_CABUT_MAKS = 200;
export const PESAN_ALASAN_CABUT =
  "Alasan pencabutan wajib diisi, 3–200 karakter.";
export const ALASAN_TOLAK_BAWAAN = "Ditolak oleh Superadmin";

export const PAIRING_PIN_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PAIRING_PIN_LENGTH = 8;
export const PAIRING_DURATIONS_MINUTES = [15, 60, 1440] as const;
export type PairingDurationMinutes = (typeof PAIRING_DURATIONS_MINUTES)[number];
export const PAIRING_MAX_CODE_BYTES = 4096;

export const SQL_DAFTAR_PERANGKAT =
  "SELECT kode_perangkat, nama, platform, operator_terakhir, terakhir_terlihat, status_persetujuan, disetujui_pada, disetujui_oleh, dicabut_pada, dicabut_oleh, alasan_cabut FROM perangkat_terdaftar ORDER BY CASE WHEN dicabut_pada IS NOT NULL THEN 3 WHEN status_persetujuan = 'menunggu' THEN 0 WHEN status_persetujuan = 'disetujui' THEN 1 ELSE 2 END, terakhir_terlihat DESC LIMIT 500;";
export const SQL_SETUJUI_PERANGKAT =
  "UPDATE perangkat_terdaftar SET status_persetujuan = 'disetujui', disetujui_pada = datetime('now', '+7 hours'), disetujui_oleh = ?, dicabut_pada = NULL, dicabut_oleh = NULL, alasan_cabut = NULL WHERE kode_perangkat = ?;";
export const SQL_TOLAK_PERANGKAT =
  "UPDATE perangkat_terdaftar SET status_persetujuan = 'ditolak', dicabut_pada = datetime('now', '+7 hours'), dicabut_oleh = ?, alasan_cabut = ? WHERE kode_perangkat = ?;";
export const SQL_CABUT_PERANGKAT =
  "UPDATE perangkat_terdaftar SET dicabut_pada = datetime('now', '+7 hours'), dicabut_oleh = ?, alasan_cabut = ? WHERE kode_perangkat = ? AND dicabut_pada IS NULL;";
export const SQL_PULIHKAN_PERANGKAT =
  "UPDATE perangkat_terdaftar SET status_persetujuan = 'disetujui', dicabut_pada = NULL, dicabut_oleh = NULL, alasan_cabut = NULL WHERE kode_perangkat = ?;";

export function normalisasiPinPairing(raw: string): string | null {
  const cleaned = raw.replace(/[\s-]/g, "").toUpperCase();
  if (cleaned.length !== PAIRING_PIN_LENGTH) return null;
  for (const ch of cleaned) {
    if (!PAIRING_PIN_ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

export function formatPinPairing(normalized: string): string {
  return normalized.length === PAIRING_PIN_LENGTH
    ? `${normalized.slice(0, 4)}-${normalized.slice(4)}`
    : normalized;
}

export const durasiPairingSchema = z.union([
  z.literal(15),
  z.literal(60),
  z.literal(1440),
]);

const kodePerangkat = z
  .string()
  .trim()
  .min(1, "Kode perangkat tidak valid.")
  .max(128, "Kode perangkat tidak valid.");

export const alasanCabutSchema = z
  .string()
  .trim()
  .min(ALASAN_CABUT_MIN, PESAN_ALASAN_CABUT)
  .max(ALASAN_CABUT_MAKS, PESAN_ALASAN_CABUT);

export const alasanTolakSchema = z
  .string()
  .trim()
  .max(ALASAN_CABUT_MAKS, "Alasan penolakan maksimal 200 karakter.")
  .optional()
  .transform((v) => (v && v.length > 0 ? v : ALASAN_TOLAK_BAWAAN));

export const aksiPerangkatSchema = z.discriminatedUnion("aksi", [
  z
    .object({
      aksi: z.literal("cabut"),
      kodePerangkat,
      alasan: alasanCabutSchema,
    })
    .strict(),
  z.object({ aksi: z.literal("pulihkan"), kodePerangkat }).strict(),
  z.object({ aksi: z.literal("setujui"), kodePerangkat }).strict(),
  z
    .object({
      aksi: z.literal("tolak"),
      kodePerangkat,
      alasan: alasanTolakSchema,
    })
    .strict(),
]);

export type StatusPersetujuanPerangkatDb = "menunggu" | "disetujui" | "ditolak";

export interface PerangkatTerdaftar {
  kode_perangkat: string;
  nama: string;
  platform: string;
  operator_terakhir: string | null;
  /** WIB, `YYYY-MM-DD HH:MM:SS`. */
  terakhir_terlihat: string;
  status_persetujuan: StatusPersetujuanPerangkatDb;
  disetujui_pada: string | null;
  disetujui_oleh: string | null;
  dicabut_pada: string | null;
  dicabut_oleh: string | null;
  alasan_cabut: string | null;
  /** Hanya Desktop/Mobile: baris ini perangkat yang sedang dipakai. */
  perangkat_ini: boolean;
}
