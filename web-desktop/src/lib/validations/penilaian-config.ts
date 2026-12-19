/**
 * Aturan konfigurasi penilaian per unit (Fase 1B, FR-04..FR-07),
 * cermin `desktop/nilai_akhir.rs`.
 *
 * Setiap fungsi deterministik dan pesan galat di berkas ini memiliki pasangan
 * Rust bernama snake_case dengan vektor uji kembar.
 */

import { z } from "zod";
import type { Hasil } from "./accounting";
import { isTanggalKalenderValid } from "./cakupan-guru";
import { bulatAkhir, hitungNilaiAkhir } from "./nilai-akhir";

export const MODE_HITUNG_NILAI = [
  "kurikulum_nasional",
  "bobot_internal",
] as const;
export type ModeHitungNilai = (typeof MODE_HITUNG_NILAI)[number];

export const KURIKULUM_MODE_AGREGASI = ["rata_murni", "bobot_rasio"] as const;
export type KurikulumModeAgregasi = (typeof KURIKULUM_MODE_AGREGASI)[number];

export interface KktpInterval {
  min: number;
  max: number;
  label: string;
}

export const DEFAULT_KKTP_INTERVALS: readonly KktpInterval[] = [
  { min: 0, max: 60, label: "Perlu Bimbingan" },
  { min: 61, max: 75, label: "Cukup" },
  { min: 76, max: 88, label: "Baik" },
  { min: 89, max: 100, label: "Sangat Baik" },
];

export const DEFAULT_KKTP_INTERVALS_JSON = JSON.stringify(
  DEFAULT_KKTP_INTERVALS,
);

export const kktpIntervalSchema = z
  .object({
    min: z.number().int(),
    max: z.number().int(),
    label: z.string().max(80),
  })
  .strict();

export const penilaianConfigDraftSchema = z
  .object({
    id_unit: z.string().max(160),
    mode_hitung: z.string().max(40),
    kurikulum_mode_agregasi: z.string().max(40),
    bobot_lm: z.number(),
    bobot_sts: z.number(),
    bobot_sas: z.number(),
    bobot_kehadiran: z.number(),
    sertakan_sts: z.union([z.boolean(), z.number().int()]),
    kktp_ambang: z.number(),
    kktp_intervals: z.array(kktpIntervalSchema).max(10),
    maks_karakter_deskripsi: z.number(),
    tampil_fisik_sd: z.union([z.boolean(), z.number().int()]).optional(),
    izinkan_siswa_lihat_rapor: z
      .union([z.boolean(), z.number().int()])
      .optional(),
    tempat_terbit: z.string().max(120).optional().nullable(),
    tanggal_rapor_sts: z.string().max(32).optional().nullable(),
    tanggal_rapor_akhir: z.string().max(32).optional().nullable(),
    nama_kepsek: z.string().max(160).optional().nullable(),
    nip_kepsek: z.string().max(80).optional().nullable(),
    tampil_qr_verifikasi: z.union([z.boolean(), z.number().int()]).optional(),
    rapor_npsn: z.string().max(40).optional().nullable(),
  })
  .strict();

export type PenilaianConfigDraftInput = z.input<
  typeof penilaianConfigDraftSchema
>;

export interface PenilaianConfigValid {
  id_unit: string;
  mode_hitung: ModeHitungNilai;
  kurikulum_mode_agregasi: KurikulumModeAgregasi;
  bobot_lm: number;
  bobot_sts: number;
  bobot_sas: number;
  bobot_kehadiran: number;
  sertakan_sts: 0 | 1;
  kktp_ambang: number;
  kktp_interval_json: string;
  kktp_intervals: KktpInterval[];
  maks_karakter_deskripsi: number;
  tampil_fisik_sd: 0 | 1;
  izinkan_siswa_lihat_rapor: 0 | 1;
  tempat_terbit: string;
  tanggal_rapor_sts: string;
  tanggal_rapor_akhir: string;
  nama_kepsek: string;
  nip_kepsek: string;
  tampil_qr_verifikasi: 0 | 1;
  rapor_npsn?: string;
}

export interface PenilaianConfigRow extends PenilaianConfigValid {
  id_config: string;
  created_at: string;
  updated_at: string;
}

export function idConfigUnit(idUnit: string): string {
  return `cfg-${idUnit.trim()}`;
}

export function unicodeLength(value: string): number {
  return Array.from(value).length;
}

export function cloneDefaultKktpIntervals(): KktpInterval[] {
  return DEFAULT_KKTP_INTERVALS.map((item) => ({ ...item }));
}

/** Cermin `validate_kktp_intervals`. */
export function validateKktpIntervals(
  intervals: readonly KktpInterval[],
): Hasil<KktpInterval[]> {
  if (intervals.length !== 4) {
    return {
      ok: false,
      error: "Interval KKTP harus terdiri dari tepat 4 rentang.",
    };
  }
  const normalized: KktpInterval[] = [];
  for (const item of intervals) {
    if (
      !Number.isInteger(item.min) ||
      !Number.isInteger(item.max) ||
      item.min < 0 ||
      item.max > 100 ||
      item.min > item.max
    ) {
      return {
        ok: false,
        error:
          "Rentang nilai interval KKTP harus bilangan bulat 0 sampai 100 dengan batas bawah <= batas atas.",
      };
    }
    const label = item.label.trim();
    if (!label || unicodeLength(label) > 40) {
      return {
        ok: false,
        error: "Label interval KKTP wajib diisi (maksimal 40 karakter).",
      };
    }
    normalized.push({ min: item.min, max: item.max, label });
  }
  if (normalized[0]?.min !== 0 || normalized[3]?.max !== 100) {
    return {
      ok: false,
      error:
        "Interval KKTP harus berurutan tanpa celah atau tumpang tindih dari 0 sampai 100.",
    };
  }
  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i]?.min !== (normalized[i - 1]?.max ?? -1) + 1) {
      return {
        ok: false,
        error:
          "Interval KKTP harus berurutan tanpa celah atau tumpang tindih dari 0 sampai 100.",
      };
    }
  }
  return { ok: true, value: normalized };
}

/** Cermin `parse_kktp_intervals`: fallback ke default bila JSON rusak/tidak sah. */
export function parseKktpIntervals(
  raw: string | null | undefined,
): KktpInterval[] {
  if (!raw || !raw.trim()) return cloneDefaultKktpIntervals();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return cloneDefaultKktpIntervals();
    const kandidat: KktpInterval[] = [];
    for (const item of parsed) {
      if (
        typeof item !== "object" ||
        item === null ||
        typeof item.min !== "number" ||
        typeof item.max !== "number" ||
        typeof item.label !== "string"
      ) {
        return cloneDefaultKktpIntervals();
      }
      kandidat.push({ min: item.min, max: item.max, label: item.label });
    }
    const hasil = validateKktpIntervals(kandidat);
    return hasil.ok ? hasil.value : cloneDefaultKktpIntervals();
  } catch {
    return cloneDefaultKktpIntervals();
  }
}

/** Cermin `predikat_kktp`. */
export function predikatKktp(
  nilai: number,
  intervals: readonly KktpInterval[] = DEFAULT_KKTP_INTERVALS,
): string {
  const list = intervals.length > 0 ? intervals : DEFAULT_KKTP_INTERVALS;
  const first = list[0];
  const last = list[list.length - 1];
  if (!first || !last) return "";
  if (nilai < first.min) return first.label;
  if (nilai > last.max) return last.label;
  return (
    list.find((item) => nilai >= item.min && nilai <= item.max)?.label ??
    last.label
  );
}

export function defaultPenilaianConfig(idUnit: string): PenilaianConfigRow {
  const intervals = cloneDefaultKktpIntervals();
  return {
    id_config: idConfigUnit(idUnit),
    id_unit: idUnit.trim(),
    mode_hitung: "bobot_internal",
    kurikulum_mode_agregasi: "rata_murni",
    bobot_lm: 60,
    bobot_sts: 15,
    bobot_sas: 25,
    bobot_kehadiran: 0,
    sertakan_sts: 1,
    kktp_ambang: 75,
    kktp_interval_json: DEFAULT_KKTP_INTERVALS_JSON,
    kktp_intervals: intervals,
    maks_karakter_deskripsi: 300,
    tampil_fisik_sd: 0,
    izinkan_siswa_lihat_rapor: 0,
    tempat_terbit: "",
    tanggal_rapor_sts: "",
    tanggal_rapor_akhir: "",
    nama_kepsek: "",
    nip_kepsek: "",
    tampil_qr_verifikasi: 1,
    created_at: "",
    updated_at: "",
  };
}

function parseFlag(
  value: boolean | number | undefined,
  fallback: 0 | 1,
): Hasil<0 | 1> {
  if (value === undefined) return { ok: true, value: fallback };
  if (value === true || value === 1) return { ok: true, value: 1 };
  if (value === false || value === 0) return { ok: true, value: 0 };
  return { ok: false, error: "Nilai opsi sakelar tidak valid." };
}

function isBobotBulat(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

/** Cermin `validate_penilaian_config_draft`. */
export function validatePenilaianConfigDraft(
  draft: PenilaianConfigDraftInput,
): Hasil<PenilaianConfigValid> {
  const idUnit = draft.id_unit.trim();
  if (!idUnit || unicodeLength(idUnit) > 120) {
    return { ok: false, error: "Unit wajib dipilih." };
  }
  if (!MODE_HITUNG_NILAI.includes(draft.mode_hitung as ModeHitungNilai)) {
    return { ok: false, error: "Mode perhitungan nilai tidak valid." };
  }
  if (
    !KURIKULUM_MODE_AGREGASI.includes(
      draft.kurikulum_mode_agregasi as KurikulumModeAgregasi,
    )
  ) {
    return {
      ok: false,
      error: "Mode agregasi Kurikulum Nasional tidak valid.",
    };
  }
  const sertakanSts = parseFlag(draft.sertakan_sts, 1);
  if (!sertakanSts.ok) return sertakanSts;
  const tampilFisikSd = parseFlag(draft.tampil_fisik_sd, 0);
  if (!tampilFisikSd.ok) return tampilFisikSd;
  const izinkanSiswaLihatRapor = parseFlag(draft.izinkan_siswa_lihat_rapor, 0);
  if (!izinkanSiswaLihatRapor.ok) return izinkanSiswaLihatRapor;
  const tampilQrVerifikasi = parseFlag(draft.tampil_qr_verifikasi, 1);
  if (!tampilQrVerifikasi.ok) return tampilQrVerifikasi;

  if (
    !isBobotBulat(draft.bobot_lm) ||
    !isBobotBulat(draft.bobot_sts) ||
    !isBobotBulat(draft.bobot_sas) ||
    !isBobotBulat(draft.bobot_kehadiran)
  ) {
    return {
      ok: false,
      error: "Bobot komponen harus bilangan bulat antara 0 sampai 100.",
    };
  }

  const modeHitung = draft.mode_hitung as ModeHitungNilai;
  const modeAgregasi = draft.kurikulum_mode_agregasi as KurikulumModeAgregasi;
  if (modeHitung === "kurikulum_nasional" && modeAgregasi === "bobot_rasio") {
    const bobotStsEfektif = sertakanSts.value === 1 ? draft.bobot_sts : 0;
    const total =
      draft.bobot_lm +
      bobotStsEfektif +
      draft.bobot_sas +
      draft.bobot_kehadiran;
    if (total !== 100) {
      return {
        ok: false,
        error: `Total rasio bobot Kurikulum Nasional harus 100%, sekarang ${total}%.`,
      };
    }
  }

  if (!isBobotBulat(draft.kktp_ambang)) {
    return {
      ok: false,
      error: "Ambang KKTP harus bilangan bulat antara 0 sampai 100.",
    };
  }

  const intervals = validateKktpIntervals(draft.kktp_intervals);
  if (!intervals.ok) return intervals;

  if (
    !Number.isInteger(draft.maks_karakter_deskripsi) ||
    draft.maks_karakter_deskripsi < 150 ||
    draft.maks_karakter_deskripsi > 500
  ) {
    return {
      ok: false,
      error: "Batas karakter deskripsi harus antara 150 sampai 500 karakter.",
    };
  }

  const tempatTerbit = (draft.tempat_terbit ?? "").trim();
  if (unicodeLength(tempatTerbit) > 80) {
    return {
      ok: false,
      error: "Tempat terbit rapor maksimal 80 karakter.",
    };
  }

  const tanggalSts = (draft.tanggal_rapor_sts ?? "").trim();
  if (tanggalSts && !isTanggalKalenderValid(tanggalSts)) {
    return {
      ok: false,
      error: "Format tanggal rapor harus YYYY-MM-DD yang valid.",
    };
  }

  const tanggalAkhir = (draft.tanggal_rapor_akhir ?? "").trim();
  if (tanggalAkhir && !isTanggalKalenderValid(tanggalAkhir)) {
    return {
      ok: false,
      error: "Format tanggal rapor harus YYYY-MM-DD yang valid.",
    };
  }

  const namaKepsek = (draft.nama_kepsek ?? "").trim();
  if (unicodeLength(namaKepsek) > 120) {
    return {
      ok: false,
      error: "Nama kepala sekolah maksimal 120 karakter.",
    };
  }

  const nipKepsek = (draft.nip_kepsek ?? "").trim();
  if (unicodeLength(nipKepsek) > 60) {
    return {
      ok: false,
      error: "NIP/NIY kepala sekolah maksimal 60 karakter.",
    };
  }

  let raporNpsn: string | undefined;
  if (draft.rapor_npsn !== undefined && draft.rapor_npsn !== null) {
    const trimmed = draft.rapor_npsn.trim();
    if (unicodeLength(trimmed) > 20) {
      return {
        ok: false,
        error: "NPSN sekolah maksimal 20 karakter.",
      };
    }
    raporNpsn = trimmed;
  }

  return {
    ok: true,
    value: {
      id_unit: idUnit,
      mode_hitung: modeHitung,
      kurikulum_mode_agregasi: modeAgregasi,
      bobot_lm: draft.bobot_lm,
      bobot_sts: draft.bobot_sts,
      bobot_sas: draft.bobot_sas,
      bobot_kehadiran: draft.bobot_kehadiran,
      sertakan_sts: sertakanSts.value,
      kktp_ambang: draft.kktp_ambang,
      kktp_interval_json: JSON.stringify(intervals.value),
      kktp_intervals: intervals.value,
      maks_karakter_deskripsi: draft.maks_karakter_deskripsi,
      tampil_fisik_sd: tampilFisikSd.value,
      izinkan_siswa_lihat_rapor: izinkanSiswaLihatRapor.value,
      tempat_terbit: tempatTerbit,
      tanggal_rapor_sts: tanggalSts,
      tanggal_rapor_akhir: tanggalAkhir,
      nama_kepsek: namaKepsek,
      nip_kepsek: nipKepsek,
      tampil_qr_verifikasi: tampilQrVerifikasi.value,
      ...(raporNpsn !== undefined ? { rapor_npsn: raporNpsn } : {}),
    },
  };
}

export interface KurikulumNasionalInput {
  modeAgregasi: KurikulumModeAgregasi;
  sertakanSts: boolean;
  bobot: {
    lm: number;
    sts: number;
    sas: number;
    kehadiran: number;
  };
  skorSumatifLm: readonly number[];
  skorSts: number | null;
  skorSas: number | null;
  persenKehadiran: number | null;
}

/**
 * Cermin `hitung_nilai_akhir_kurikulum_nasional`: menghitung 1 nilai akhir bulat
 * untuk mode Kurikulum Nasional (formatif tidak pernah dimasukkan).
 */
export function hitungNilaiAkhirKurikulumNasional(
  input: KurikulumNasionalInput,
): number | null {
  if (input.modeAgregasi === "rata_murni") {
    const kumpul = [...input.skorSumatifLm];
    if (input.sertakanSts && input.skorSts !== null) {
      kumpul.push(input.skorSts);
    }
    if (input.skorSas !== null) {
      kumpul.push(input.skorSas);
    }
    if (kumpul.length === 0) return null;
    const jumlah = kumpul.reduce((acc, nilai) => acc + nilai, 0);
    return bulatAkhir(jumlah / kumpul.length);
  }

  const rataLm =
    input.skorSumatifLm.length > 0
      ? input.skorSumatifLm.reduce((acc, nilai) => acc + nilai, 0) /
        input.skorSumatifLm.length
      : null;

  return hitungNilaiAkhir([
    { bobot: input.bobot.lm, nilai: rataLm },
    {
      bobot: input.sertakanSts ? input.bobot.sts : 0,
      nilai: input.sertakanSts ? input.skorSts : null,
    },
    { bobot: input.bobot.sas, nilai: input.skorSas },
    { bobot: input.bobot.kehadiran, nilai: input.persenKehadiran },
  ]).nilai_akhir;
}
