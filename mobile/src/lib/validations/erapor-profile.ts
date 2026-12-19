import { z } from "zod";
import type { Hasil } from "./accounting";
import bawaanJson from "./erapor-profiles-bawaan.json";

/**
 * Validasi & konstanta Profil Mapper Ekspor e-Rapor 4 Jenjang (Fase 3B, FR-26).
 * Cermin `desktop/erapor_profile.rs`.
 */

export const JENJANG_PROFILE_ERAPOR = [
  "SD",
  "SMP",
  "SMA",
  "SMK",
  "UMUM",
] as const;
export type JenjangProfileErapor = (typeof JENJANG_PROFILE_ERAPOR)[number];

export const SUMBER_KOLOM_ERAPOR = [
  "no",
  "id_nilai",
  "tahun_ajaran",
  "semester",
  "semester_id",
  "tingkat",
  "fase",
  "rombel",
  "nisn",
  "nis",
  "nama_siswa",
  "kelompok_mapel",
  "kode_mapel",
  "kode_mapel_dapodik",
  "nama_mapel",
  "nama_mapel_dapodik",
  "guru",
  "rata_lm",
  "sts",
  "sas",
  "nilai_akhir",
  "kode_tp_max",
  "kode_tp_min",
  "deskripsi_tertinggi",
  "deskripsi_terendah",
] as const;
export type SumberKolomErapor = (typeof SUMBER_KOLOM_ERAPOR)[number];

export interface KolomProfileErapor {
  judul: string;
  sumber: SumberKolomErapor;
  tipe: "teks" | "angka";
  lebar: number;
}

export interface EraporProfileConfig {
  nama_sheet: string;
  baris_header: number;
  baris_mulai_data: number;
  maks_karakter_deskripsi: number;
  prefix_rows: string[][];
  kolom: KolomProfileErapor[];
}

export interface EraporExportProfileItem extends EraporProfileConfig {
  id_profile: string;
  kode_profile: string;
  nama_profile: string;
  jenjang: JenjangProfileErapor;
  versi_template: string;
  is_bawaan: number;
  is_aktif: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

interface RawSeedProfile extends EraporProfileConfig {
  kode_profile: string;
  nama_profile: string;
  jenjang: JenjangProfileErapor;
  versi_template: string;
}

export function idProfileErapor(kodeProfile: string): string {
  return `erp-${kodeProfile.trim()}`;
}

export function defaultEraporProfiles(): EraporExportProfileItem[] {
  return (bawaanJson as RawSeedProfile[]).map((item) => ({
    id_profile: idProfileErapor(item.kode_profile),
    kode_profile: item.kode_profile,
    nama_profile: item.nama_profile,
    jenjang: item.jenjang,
    versi_template: item.versi_template,
    nama_sheet: item.nama_sheet,
    baris_header: item.baris_header,
    baris_mulai_data: item.baris_mulai_data,
    maks_karakter_deskripsi: item.maks_karakter_deskripsi,
    prefix_rows: item.prefix_rows,
    kolom: item.kolom,
    is_bawaan: 1,
    is_aktif: 1,
    updated_by: null,
    created_at: "",
    updated_at: "",
  }));
}

/** Cermin `pilih_profil_untuk_jenjang`. */
export function pilihProfilUntukJenjang(
  profiles: readonly EraporExportProfileItem[],
  jenjang: string | null | undefined,
): EraporExportProfileItem | undefined {
  const aktif = profiles.filter((p) => p.is_aktif === 1);
  const j = (jenjang ?? "").trim().toUpperCase();
  if (j === "SD" || j === "SMP" || j === "SMA" || j === "SMK") {
    const cocok = aktif.find((p) => p.jenjang === j);
    if (cocok) return cocok;
  }
  return (
    aktif.find((p) => p.kode_profile === "erapor_generik_v1") ??
    aktif.find((p) => p.jenjang === "UMUM") ??
    aktif[0]
  );
}

export const kolomProfileSchema = z
  .object({
    judul: z.string().trim().min(1).max(80),
    sumber: z.enum(SUMBER_KOLOM_ERAPOR),
    tipe: z.enum(["teks", "angka"]),
    lebar: z.number().int().min(4).max(100),
  })
  .strict();

export const eraporProfileConfigSchema = z
  .object({
    nama_sheet: z.string().trim().min(1).max(31),
    baris_header: z.number().int().min(1).max(20),
    baris_mulai_data: z.number().int().min(1).max(25),
    maks_karakter_deskripsi: z.number().int().min(100).max(600),
    prefix_rows: z.array(z.array(z.string().max(200)).max(30)).max(15),
    kolom: z.array(kolomProfileSchema).min(1).max(40),
  })
  .strict();

export const saveEraporProfileSchema = z
  .object({
    id_profile: z.string().trim().max(120).nullish(),
    kode_profile: z.string().trim().min(2).max(64),
    nama_profile: z.string().trim().min(2).max(120),
    jenjang: z.enum(JENJANG_PROFILE_ERAPOR),
    versi_template: z.string().trim().min(1).max(24).default("2026"),
    is_aktif: z.union([z.boolean(), z.number().int()]).optional(),
    config: eraporProfileConfigSchema,
  })
  .strict();

export const deleteEraporProfileSchema = z
  .object({
    id_profile: z.string().trim().min(1).max(120),
  })
  .strict();

export function validateEraporProfileDraft(raw: unknown): Hasil<
  z.infer<typeof saveEraporProfileSchema> & {
    id_profile: string;
    config_json: string;
    is_aktif_int: 0 | 1;
  }
> {
  const parsed = saveEraporProfileSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Data profil mapper e-Rapor tidak valid." };
  }
  const d = parsed.data;
  if (!/^[a-z0-9_]+$/i.test(d.kode_profile)) {
    return {
      ok: false,
      error: "Kode profil hanya boleh berisi huruf, angka, dan garis bawah.",
    };
  }
  if (d.config.baris_mulai_data <= d.config.baris_header) {
    return {
      ok: false,
      error: "Baris mulai data harus lebih besar dari baris header.",
    };
  }
  if (d.config.prefix_rows.length >= d.config.baris_header) {
    return {
      ok: false,
      error:
        "Jumlah baris pengantar harus lebih sedikit dari nomor baris header.",
    };
  }
  const idProfile = d.id_profile?.trim() || idProfileErapor(d.kode_profile);
  const isAktifInt: 0 | 1 = d.is_aktif === false || d.is_aktif === 0 ? 0 : 1;
  return {
    ok: true,
    value: {
      ...d,
      id_profile: idProfile,
      config_json: JSON.stringify(d.config),
      is_aktif_int: isAktifInt,
    },
  };
}
