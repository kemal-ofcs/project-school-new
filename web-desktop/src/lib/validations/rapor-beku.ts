import { z } from "zod";

/**
 * Validasi & aturan murni Konsolidasi Wali Kelas & Rapor Beku
 * (Fase 2C–2D, FR-21..FR-24). Cermin `desktop/rapor_beku.rs`.
 */

export const STATUS_SIKLUS_RAPOR = [
  "Draft",
  "Siap Verifikasi",
  "Terverifikasi Wali",
  "Dibekukan",
  "Dipublikasikan",
] as const;
export type StatusSiklusRapor = (typeof STATUS_SIKLUS_RAPOR)[number];

export const KEPUTUSAN_SEMESTER_GENAP = [
  "Naik Kelas",
  "Tinggal Kelas",
  "Lulus",
  "Tidak Lulus",
] as const;
export type KeputusanSemesterGenap = (typeof KEPUTUSAN_SEMESTER_GENAP)[number];

export const AKSI_AUDIT_RAPOR = [
  "freeze",
  "unfreeze",
  "publish",
  "unpublish",
  "update_erapor_mapper",
] as const;
export type AksiAuditRapor = (typeof AKSI_AUDIT_RAPOR)[number];

export const MIN_ALASAN_UNFREEZE = 10;
export const MAKS_ALASAN_UNFREEZE = 400;
export const MAKS_CATATAN_WALI = 600;

export const PESAN_RAPOR_BEKU =
  "Rapor rombel ini sudah dibekukan (Rapor Beku). Perubahan tidak diizinkan; hubungi Superadmin jika perlu membuka kunci (Unfreeze).";

export function unicodeLengthRapor(value: string): number {
  return Array.from(value).length;
}

export function idCatatanWali(
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idSiswa: string,
): string {
  return `cwk-${idTahunAjaran.trim()}-${semester.trim()}-${idRombel.trim()}-${idSiswa.trim()}`;
}

export function validasiKeputusanSemester(
  semester: string,
  keputusan: string | null | undefined,
):
  | { ok: true; value: KeputusanSemesterGenap | null }
  | { ok: false; error: string } {
  const bersih = keputusan?.trim() || null;
  if (!bersih) return { ok: true, value: null };
  if (semester !== "Genap") {
    return {
      ok: false,
      error:
        "Keputusan kenaikan kelas atau kelulusan hanya diisi pada semester Genap.",
    };
  }
  if (!(KEPUTUSAN_SEMESTER_GENAP as readonly string[]).includes(bersih)) {
    return {
      ok: false,
      error: `Keputusan tidak valid: ${bersih}.`,
    };
  }
  return { ok: true, value: bersih as KeputusanSemesterGenap };
}

export function validasiAlasanUnfreeze(
  alasan: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const bersih = alasan.trim();
  const panjang = unicodeLengthRapor(bersih);
  if (panjang < MIN_ALASAN_UNFREEZE) {
    return {
      ok: false,
      error: `Alasan membuka kunci Rapor Beku minimal ${MIN_ALASAN_UNFREEZE} karakter.`,
    };
  }
  if (panjang > MAKS_ALASAN_UNFREEZE) {
    return {
      ok: false,
      error: `Alasan membuka kunci Rapor Beku maksimal ${MAKS_ALASAN_UNFREEZE} karakter.`,
    };
  }
  return { ok: true, value: bersih };
}

export function tentukanStatusSiklusRombel(input: {
  snapshotStatus: "Dibekukan" | "Dipublikasikan" | "Dibatalkan" | null;
  semuaMapelSiap: boolean;
  adaCatatanTerverifikasiWali: boolean;
}): StatusSiklusRapor {
  if (input.snapshotStatus === "Dipublikasikan") return "Dipublikasikan";
  if (input.snapshotStatus === "Dibekukan") return "Dibekukan";
  if (input.adaCatatanTerverifikasiWali) return "Terverifikasi Wali";
  if (input.semuaMapelSiap) return "Siap Verifikasi";
  return "Draft";
}

// ── Zod Schemas (.strict()) ─────────────────────────────────────────────────

export const homeroomWorkspaceQuerySchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
  })
  .strict();

export const simpanCatatanWaliBatchSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
    tandai_terverifikasi: z.boolean().default(false),
    items: z
      .array(
        z
          .object({
            id_siswa: z.string().trim().min(1),
            catatan_wali: z.string().nullish(),
            tanggapan_ortu: z.string().nullish(),
            keputusan: z.string().nullish(),
            tujuan_kelas: z.string().trim().max(80).nullish(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();

export const bkSummaryQuerySchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    id_rombel: z.string().trim().min(1),
  })
  .strict();

export const freezeRaporSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
  })
  .strict();

export const publishRaporSchema = freezeRaporSchema;
export const unpublishRaporSchema = freezeRaporSchema;

export const unfreezeRaporSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
    alasan: z.string().trim().min(1),
  })
  .strict();

export const snapshotListQuerySchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
  })
  .strict();
