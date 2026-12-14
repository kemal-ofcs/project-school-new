import { z } from "zod";
import dimensiBawaanJson from "./dimensi-kokurikuler-bawaan.json";

/**
 * Validasi & aturan murni Kokurikuler / Projek P5 (Fase 2A, FR-15..FR-16).
 * Cermin `desktop/kokurikuler.rs` — perubahan konstanta atau aturan wajib
 * diperbarui di kedua sisi dengan vektor tes kembar.
 */

export const SKALA_KOKURIKULER = ["MB", "SB", "BSH", "SAB"] as const;
export type SkalaKokurikuler = (typeof SKALA_KOKURIKULER)[number];

export const LABEL_SKALA_KOKURIKULER: Record<SkalaKokurikuler, string> = {
  MB: "Mulai Berkembang",
  SB: "Sedang Berkembang",
  BSH: "Berkembang Sesuai Harapan",
  SAB: "Sangat Berkembang",
};

export const MAKS_JUDUL_PROJEK = 160;
export const MAKS_DESKRIPSI_PROJEK = 500;
export const MAKS_CATATAN_PROSES = 400;
export const MAKS_SUB_ELEMEN_PROJEK = 12;

export const TEMPLATE_CATATAN_KOKURIKULER: readonly string[] = [
  "Ananda menunjukkan perkembangan yang baik dalam bekerja sama dan menyelesaikan projek sesuai target.",
  "Ananda aktif berdiskusi dan mulai konsisten menerapkan sikap mandiri serta bernalar kritis selama projek.",
  "Ananda perlu bimbingan lebih lanjut dalam menjaga konsistensi partisipasi kelompok dan refleksi diri.",
];

export interface SubElemenKokurikuler {
  kode: string;
  rumusan: string;
}

export interface ElemenKokurikuler {
  kode_elemen: string;
  nama_elemen: string;
  sub_elemen: SubElemenKokurikuler[];
}

export interface DimensiKokurikuler {
  kode_dimensi: string;
  nama_dimensi: string;
  elemen: ElemenKokurikuler[];
}

export function dimensiKokurikulerBawaan(): DimensiKokurikuler[] {
  return dimensiBawaanJson as DimensiKokurikuler[];
}

export function semuaKodeSubElemenSah(): Set<string> {
  const hasil = new Set<string>();
  for (const dimensi of dimensiKokurikulerBawaan()) {
    for (const elemen of dimensi.elemen) {
      for (const sub of elemen.sub_elemen) {
        hasil.add(sub.kode);
      }
    }
  }
  return hasil;
}

export function unicodeLengthKokurikuler(value: string): number {
  return Array.from(value).length;
}

export function idKokurikulerNilai(idProjek: string, idSiswa: string): string {
  return `kkn-${idProjek.trim()}-${idSiswa.trim()}`;
}

export function validasiSubElemenProjek(
  kodeList: string[],
): { ok: true; value: string[] } | { ok: false; error: string } {
  const bersih: string[] = [];
  const unik = new Set<string>();
  const sah = semuaKodeSubElemenSah();

  for (const raw of kodeList) {
    const kode = raw.trim();
    if (!kode) continue;
    if (!sah.has(kode)) {
      return {
        ok: false,
        error: `Kode sub-elemen kokurikuler tidak dikenali: ${kode}.`,
      };
    }
    if (!unik.has(kode)) {
      unik.add(kode);
      bersih.push(kode);
    }
  }

  if (bersih.length === 0) {
    return { ok: false, error: "Pilih minimal 1 sub-elemen target projek." };
  }
  if (bersih.length > MAKS_SUB_ELEMEN_PROJEK) {
    return {
      ok: false,
      error: `Maksimal ${MAKS_SUB_ELEMEN_PROJEK} sub-elemen per projek.`,
    };
  }
  return { ok: true, value: bersih };
}

export function validasiCapaianJson(
  capaian: Record<string, string>,
  subElemenTarget: string[],
):
  | { ok: true; value: Record<string, SkalaKokurikuler> }
  | { ok: false; error: string } {
  const targetSet = new Set(subElemenTarget);
  const skalaSet = new Set<string>(SKALA_KOKURIKULER);
  const hasil: Record<string, SkalaKokurikuler> = {};

  for (const [rawKode, rawNilai] of Object.entries(capaian)) {
    const kode = rawKode.trim();
    const nilai = rawNilai.trim();
    if (!kode || !nilai) continue;
    if (!targetSet.has(kode)) {
      return {
        ok: false,
        error: `Sub-elemen '${kode}' bukan target projek ini.`,
      };
    }
    if (!skalaSet.has(nilai)) {
      return {
        ok: false,
        error: `Skala capaian kokurikuler harus MB, SB, BSH, atau SAB (diterima: ${nilai}).`,
      };
    }
    hasil[kode] = nilai as SkalaKokurikuler;
  }

  return { ok: true, value: hasil };
}

export const projekFilterSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().optional(),
    id_unit: z.string().trim().optional(),
  })
  .strict();

export const simpanProjekSchema = z
  .object({
    id_projek: z.string().trim().nullish(),
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_unit: z.string().trim().nullish(),
    id_rombel: z.string().trim().min(1),
    fase: z.enum(["Fondasi", "A", "B", "C", "D", "E", "F"]).nullish(),
    tema: z.string().trim().min(1).max(120),
    judul: z.string().trim().min(1),
    deskripsi: z.string().trim().nullish(),
    id_koordinator: z.string().trim().nullish(),
    sub_elemen: z.array(z.string().trim()).min(1).max(MAKS_SUB_ELEMEN_PROJEK),
    urutan: z.number().int().min(0).max(999).default(0),
    is_aktif: z.boolean().default(true),
  })
  .strict();

export const hapusProjekSchema = z
  .object({
    id_projek: z.string().trim().min(1),
  })
  .strict();

export const skorProjekQuerySchema = z
  .object({
    id_projek: z.string().trim().min(1),
  })
  .strict();

export const simpanNilaiProjekBatchSchema = z
  .object({
    id_projek: z.string().trim().min(1),
    items: z
      .array(
        z
          .object({
            id_siswa: z.string().trim().min(1),
            capaian: z.record(z.string(), z.string()),
            catatan_proses: z.string().nullish(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();
