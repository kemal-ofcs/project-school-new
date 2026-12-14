/**
 * Aturan Master Tujuan Pembelajaran (Fase 1C, FR-08..FR-11),
 * cermin `desktop/master_tp.rs`.
 *
 * Setiap fungsi deterministik dan pesan galat di berkas ini memiliki pasangan
 * Rust bernama snake_case dengan vektor uji kembar.
 */

import { z } from "zod";
import type { Hasil } from "./accounting";
import { FASE_ROMBEL, type FaseRombel } from "./jenjang";

export const MAKS_KODE_TP = 40;
export const BATAS_PERINGATAN_LUNAK_TP = 100;
export const BATAS_PERINGATAN_KERAS_TP = 150;
export const MAKS_RUMUSAN_TP = 250;
export const BATAS_IMPOR_TP = 300;
export const BATAS_DAFTAR_TP = 500;
export const MAKS_TP_PER_JURNAL = 50;

export const PESAN_CAKUPAN_TP_MAPEL =
  "Anda hanya dapat mengelola Master TP pada mata pelajaran yang Anda ampu.";

export type StatusPanjangTp =
  | "aman"
  | "peringatan_lunak"
  | "peringatan_keras"
  | "melebihi_batas";

export const masterTpDraftSchema = z
  .object({
    id_tp: z.string().max(160).nullish(),
    id_tahun_ajaran: z.string().max(160),
    semester: z.string().max(20),
    id_unit: z.string().max(160).nullish(),
    fase: z.string().max(20).nullish(),
    tingkat: z.number().int().nullish(),
    id_mapel: z.string().max(160),
    kode_tp: z.string().max(80),
    rumusan: z.string().max(500),
    urutan: z.number().default(0),
    is_aktif: z.union([z.boolean(), z.number().int()]).default(true),
  })
  .strict();

export type MasterTpDraftInput = z.input<typeof masterTpDraftSchema>;

export const salinMasterTpSchema = z
  .object({
    sumber_id_tahun_ajaran: z.string().max(160),
    sumber_semester: z.string().max(20),
    target_id_tahun_ajaran: z.string().max(160),
    target_semester: z.string().max(20),
    id_unit: z.string().max(160).nullish(),
    fase: z.string().max(20).nullish(),
    id_mapel: z.string().max(160).nullish(),
    hanya_aktif: z.boolean().default(true),
  })
  .strict();

export type SalinMasterTpInput = z.input<typeof salinMasterTpSchema>;

export const imporMasterTpItemSchema = z
  .object({
    kode_tp: z.string().max(80),
    rumusan: z.string().max(500),
    urutan: z.number().optional(),
    fase: z.string().max(20).nullish(),
    tingkat: z.number().int().nullish(),
    is_aktif: z.union([z.boolean(), z.number().int()]).optional(),
  })
  .strict();

export const imporMasterTpSchema = z
  .object({
    id_tahun_ajaran: z.string().max(160),
    semester: z.string().max(20),
    id_unit: z.string().max(160).nullish(),
    fase: z.string().max(20).nullish(),
    tingkat: z.number().int().nullish(),
    id_mapel: z.string().max(160),
    items: z.array(imporMasterTpItemSchema).max(BATAS_IMPOR_TP),
  })
  .strict();

export type ImporMasterTpInput = z.input<typeof imporMasterTpSchema>;

export interface MasterTpValid {
  id_tahun_ajaran: string;
  semester: "Ganjil" | "Genap";
  id_unit: string | null;
  fase: FaseRombel | null;
  tingkat: number | null;
  id_mapel: string;
  kode_tp: string;
  rumusan: string;
  urutan: number;
  is_aktif: 0 | 1;
}

export function unicodeLength(value: string): number {
  return Array.from(value).length;
}

/** Cermin `evaluasi_panjang_rumusan_tp` (FR-09). */
export function evaluasiPanjangRumusanTp(rumusan: string): {
  panjang: number;
  status: StatusPanjangTp;
  pesan: string | null;
} {
  const panjang = unicodeLength(rumusan.trim());
  if (panjang > MAKS_RUMUSAN_TP) {
    return {
      panjang,
      status: "melebihi_batas",
      pesan: "Rumusan TP maksimal 250 karakter.",
    };
  }
  if (panjang > BATAS_PERINGATAN_KERAS_TP) {
    return {
      panjang,
      status: "peringatan_keras",
      pesan:
        "Rumusan TP melebihi 150 karakter; ringkas agar muat rapi di deskripsi rapor.",
    };
  }
  if (panjang > BATAS_PERINGATAN_LUNAK_TP) {
    return {
      panjang,
      status: "peringatan_lunak",
      pesan:
        "Rumusan TP di atas 100 karakter; disarankan singkat diawali kata kerja operasional.",
    };
  }
  return { panjang, status: "aman", pesan: null };
}

function parseStatusAktif(value: boolean | number | undefined): Hasil<0 | 1> {
  if (value === undefined) return { ok: true, value: 1 };
  if (value === true || value === 1) return { ok: true, value: 1 };
  if (value === false || value === 0) return { ok: true, value: 0 };
  return { ok: false, error: "Status aktif TP tidak valid." };
}

/** Cermin `validate_master_tp_draft`. */
export function validateMasterTpDraft(
  draft: MasterTpDraftInput,
): Hasil<MasterTpValid> {
  const idTahunAjaran = draft.id_tahun_ajaran.trim();
  if (!idTahunAjaran || unicodeLength(idTahunAjaran) > 120) {
    return { ok: false, error: "Tahun ajaran wajib dipilih." };
  }
  const semester = draft.semester.trim();
  if (semester !== "Ganjil" && semester !== "Genap") {
    return { ok: false, error: "Semester harus Ganjil atau Genap." };
  }
  const idUnitRaw = draft.id_unit?.trim() ?? "";
  if (unicodeLength(idUnitRaw) > 120) {
    return { ok: false, error: "Unit tidak valid." };
  }
  const idUnit = idUnitRaw || null;

  const faseRaw = draft.fase?.trim() ?? "";
  let fase: FaseRombel | null = null;
  if (faseRaw) {
    if (!FASE_ROMBEL.includes(faseRaw as FaseRombel)) {
      return { ok: false, error: "Fase tidak valid." };
    }
    fase = faseRaw as FaseRombel;
  }

  let tingkat: number | null = null;
  if (draft.tingkat !== undefined && draft.tingkat !== null) {
    if (
      !Number.isInteger(draft.tingkat) ||
      draft.tingkat < 0 ||
      draft.tingkat > 13
    ) {
      return {
        ok: false,
        error: "Tingkat kelas harus bilangan bulat 0 sampai 13.",
      };
    }
    tingkat = draft.tingkat;
  }

  const idMapel = draft.id_mapel.trim();
  if (!idMapel || unicodeLength(idMapel) > 120) {
    return { ok: false, error: "Mata pelajaran wajib dipilih." };
  }

  const kodeTp = draft.kode_tp.trim();
  if (!kodeTp || unicodeLength(kodeTp) > MAKS_KODE_TP) {
    return {
      ok: false,
      error: "Kode TP wajib diisi (maksimal 40 karakter).",
    };
  }

  const rumusan = draft.rumusan.trim();
  if (!rumusan) {
    return { ok: false, error: "Rumusan TP wajib diisi." };
  }
  if (unicodeLength(rumusan) > MAKS_RUMUSAN_TP) {
    return { ok: false, error: "Rumusan TP maksimal 250 karakter." };
  }

  const urutan = draft.urutan ?? 0;
  if (!Number.isInteger(urutan) || urutan < 0 || urutan > 999) {
    return {
      ok: false,
      error: "Urutan TP harus bilangan bulat 0 sampai 999.",
    };
  }

  const isAktif = parseStatusAktif(draft.is_aktif);
  if (!isAktif.ok) return isAktif;

  return {
    ok: true,
    value: {
      id_tahun_ajaran: idTahunAjaran,
      semester,
      id_unit: idUnit,
      fase,
      tingkat,
      id_mapel: idMapel,
      kode_tp: kodeTp,
      rumusan,
      urutan,
      is_aktif: isAktif.value,
    },
  };
}

/** Cermin `validate_tp_ids` untuk kolom `jurnal_mengajar.tp_ids`. */
export function validateTpIds(raw: unknown): Hasil<string[]> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(raw) || raw.length > MAKS_TP_PER_JURNAL) {
    return {
      ok: false,
      error: "Daftar TP jurnal tidak valid (maksimal 50 TP).",
    };
  }
  const seen = new Set<string>();
  const hasil: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      return { ok: false, error: "ID TP pada jurnal tidak valid." };
    }
    const clean = item.trim();
    if (!clean || unicodeLength(clean) > 120) {
      return { ok: false, error: "ID TP pada jurnal tidak valid." };
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      hasil.push(clean);
    }
  }
  return { ok: true, value: hasil };
}

/** Cermin `parse_tp_ids_json`. */
export function parseTpIdsJson(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    const valid = validateTpIds(parsed);
    return valid.ok ? valid.value : [];
  } catch {
    return [];
  }
}

export interface BarisImporTpParsed {
  kode_tp: string;
  rumusan: string;
  urutan?: number;
  fase?: string | null;
  tingkat?: number | null;
  is_aktif?: boolean;
}

/**
 * Mengubah hasil `readWorkbookTable` (.xlsx/.csv) menjadi daftar item impor TP.
 */
export function parseBarisImporTp(rows: string[][]): {
  items: BarisImporTpParsed[];
  galatBaris: string[];
} {
  if (rows.length < 2) {
    return {
      items: [],
      galatBaris: ["Berkas harus berisi baris judul dan minimal 1 baris TP."],
    };
  }
  const header = (rows[0] ?? []).map((cell) =>
    cell.trim().toLowerCase().replace(/\s+/g, "_"),
  );
  const idxKode = header.findIndex(
    (h) => h === "kode_tp" || h === "kode" || h === "no_tp",
  );
  const idxRumusan = header.findIndex(
    (h) =>
      h === "rumusan" ||
      h === "tujuan_pembelajaran" ||
      h === "deskripsi" ||
      h === "kompetensi",
  );
  if (idxKode === -1 || idxRumusan === -1) {
    return {
      items: [],
      galatBaris: [
        "Kolom wajib `kode_tp` (atau `kode`) dan `rumusan` (atau `tujuan_pembelajaran`) tidak ditemukan.",
      ],
    };
  }
  const idxUrutan = header.findIndex((h) => h === "urutan" || h === "no");
  const idxFase = header.findIndex((h) => h === "fase");
  const idxTingkat = header.findIndex((h) => h === "tingkat" || h === "kelas");
  const idxAktif = header.findIndex(
    (h) => h === "is_aktif" || h === "aktif" || h === "status",
  );

  const items: BarisImporTpParsed[] = [];
  const galatBaris: string[] = [];

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    if (row.every((c) => !c.trim())) continue;
    const kode = (row[idxKode] ?? "").trim();
    const rumusan = (row[idxRumusan] ?? "").trim();
    if (!kode) {
      galatBaris.push(`Baris ${i + 1}: kode_tp kosong.`);
      continue;
    }
    if (!rumusan) {
      galatBaris.push(`Baris ${i + 1}: rumusan kosong.`);
      continue;
    }
    if (unicodeLength(rumusan) > MAKS_RUMUSAN_TP) {
      galatBaris.push(
        `Baris ${i + 1}: rumusan melebihi ${MAKS_RUMUSAN_TP} karakter.`,
      );
      continue;
    }

    let urutan: number | undefined;
    if (idxUrutan >= 0 && (row[idxUrutan] ?? "").trim()) {
      const n = Number((row[idxUrutan] ?? "").trim());
      if (!Number.isInteger(n) || n < 0 || n > 999) {
        galatBaris.push(`Baris ${i + 1}: urutan tidak valid.`);
        continue;
      }
      urutan = n;
    }

    let fase: string | null | undefined;
    if (idxFase >= 0 && (row[idxFase] ?? "").trim()) {
      const f = (row[idxFase] ?? "").trim();
      if (!FASE_ROMBEL.includes(f as FaseRombel)) {
        galatBaris.push(`Baris ${i + 1}: fase "${f}" tidak valid.`);
        continue;
      }
      fase = f;
    }

    let tingkat: number | null | undefined;
    if (idxTingkat >= 0 && (row[idxTingkat] ?? "").trim()) {
      const t = Number((row[idxTingkat] ?? "").trim());
      if (!Number.isInteger(t) || t < 0 || t > 13) {
        galatBaris.push(`Baris ${i + 1}: tingkat tidak valid.`);
        continue;
      }
      tingkat = t;
    }

    let isAktif: boolean | undefined;
    if (idxAktif >= 0 && (row[idxAktif] ?? "").trim()) {
      const rawAktif = (row[idxAktif] ?? "").trim().toLowerCase();
      if (rawAktif === "0" || rawAktif === "nonaktif" || rawAktif === "false") {
        isAktif = false;
      } else {
        isAktif = true;
      }
    }

    items.push({
      kode_tp: kode,
      rumusan,
      ...(urutan !== undefined ? { urutan } : {}),
      ...(fase !== undefined ? { fase } : {}),
      ...(tingkat !== undefined ? { tingkat } : {}),
      ...(isAktif !== undefined ? { is_aktif: isAktif } : {}),
    });
  }

  return { items, galatBaris };
}
