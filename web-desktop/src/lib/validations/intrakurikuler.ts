/**
 * Aturan penilaian intrakurikuler (Fase 1D, FR-12..FR-14),
 * cermin `desktop/intrakurikuler.rs`.
 *
 * Meliputi:
 * - Peran kurikulum (`sumatif_lm`, `sts`, `sas`, `lainnya`) & penurunan otomatis
 * - Ceklis formatif per TP (`nilai_formatif_tp`)
 * - Generator deskripsi capaian otomatis berbasis Master TP & interval KKTP
 * - Parser tempel (copy-paste) grid spreadsheet untuk UI Web/Desktop
 */

import { z } from "zod";
import type { Hasil } from "./accounting";
import { validateTpIds } from "./master-tp";
import {
  DEFAULT_KKTP_INTERVALS,
  type KktpInterval,
  unicodeLength,
} from "./penilaian-config";

export const PERAN_KURIKULUM = ["sumatif_lm", "sts", "sas", "lainnya"] as const;
export type PeranKurikulum = (typeof PERAN_KURIKULUM)[number];

export const STATUS_FORMATIF = ["tercapai", "perlu_bimbingan"] as const;
export type StatusFormatif = (typeof STATUS_FORMATIF)[number];

export const STATUS_VERIFIKASI_DESKRIPSI = [
  "draft",
  "siap_verifikasi",
] as const;
export type StatusVerifikasiDeskripsi =
  (typeof STATUS_VERIFIKASI_DESKRIPSI)[number];

export const BATAS_SIMPAN_FORMATIF = 500;
export const BATAS_SIMPAN_DESKRIPSI = 200;

export function idTautanPenilaianTp(idPenilaian: string, idTp: string): string {
  return `ptp-${idPenilaian.trim()}__${idTp.trim()}`;
}

export function idFormatifTp(
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idMapel: string,
  idTp: string,
  idSiswa: string,
): string {
  return `fmt-${idTahunAjaran.trim()}|${semester.trim()}|${idRombel.trim()}|${idMapel.trim()}|${idTp.trim()}|${idSiswa.trim()}`;
}

export function idDeskripsiMapel(
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idMapel: string,
  idSiswa: string,
): string {
  return `dsk-${idTahunAjaran.trim()}|${semester.trim()}|${idRombel.trim()}|${idMapel.trim()}|${idSiswa.trim()}`;
}

/** Cermin `turunkan_peran_kurikulum`. */
export function turunkanPeranKurikulum(
  peran: string | null | undefined,
  idJenis: string | null | undefined,
): PeranKurikulum {
  const bersih = peran?.trim() ?? "";
  if ((PERAN_KURIKULUM as readonly string[]).includes(bersih)) {
    return bersih as PeranKurikulum;
  }
  switch (idJenis?.trim()) {
    case "jns-uh":
      return "sumatif_lm";
    case "jns-uts":
      return "sts";
    case "jns-uas":
      return "sas";
    default:
      return "lainnya";
  }
}

/** Cermin `validate_peran_kurikulum`. */
export function validatePeranKurikulum(
  raw: string | null | undefined,
): Hasil<PeranKurikulum | null> {
  const bersih = raw?.trim() ?? "";
  if (!bersih) return { ok: true, value: null };
  if (!(PERAN_KURIKULUM as readonly string[]).includes(bersih)) {
    return { ok: false, error: "Peran kurikulum penilaian tidak valid." };
  }
  return { ok: true, value: bersih as PeranKurikulum };
}

/** Cermin `validate_status_formatif`. */
export function validateStatusFormatif(
  raw: string | null | undefined,
): Hasil<StatusFormatif | null> {
  const bersih = raw?.trim() ?? "";
  if (!bersih) return { ok: true, value: null };
  if (!(STATUS_FORMATIF as readonly string[]).includes(bersih)) {
    return {
      ok: false,
      error: "Status formatif harus tercapai, perlu_bimbingan, atau kosong.",
    };
  }
  return { ok: true, value: bersih as StatusFormatif };
}

/** Cermin `validate_status_verifikasi`. */
export function validateStatusVerifikasi(
  raw: string | null | undefined,
): Hasil<StatusVerifikasiDeskripsi> {
  const bersih = raw?.trim() ?? "";
  if (!bersih) return { ok: true, value: "draft" };
  if (!(STATUS_VERIFIKASI_DESKRIPSI as readonly string[]).includes(bersih)) {
    return { ok: false, error: "Status verifikasi deskripsi tidak valid." };
  }
  return { ok: true, value: bersih as StatusVerifikasiDeskripsi };
}

/** Cermin `potong_unicode`: memotong string aman pada batas karakter Unicode. */
export function potongUnicode(teks: string, maks: number): string {
  const bersih = teks.trim();
  if (maks <= 0) return "";
  const chars = Array.from(bersih);
  if (chars.length <= maks) return bersih;
  if (maks === 1) return "…";
  return `${chars
    .slice(0, maks - 1)
    .join("")
    .trimEnd()}…`;
}

export interface SkorTpCapaian {
  kode_tp: string;
  rumusan: string;
  urutan: number;
  skor: number;
}

export interface FormatifTpCapaian {
  kode_tp: string;
  rumusan: string;
  urutan: number;
  status: StatusFormatif;
}

function bersihRumusan(s: string): string {
  return s.trim().replace(/\.+$/u, "").trim();
}

function gabungRumusan(list: readonly { rumusan: string }[]): string {
  if (list.length === 0) return "";
  const pertama = bersihRumusan(list[0]?.rumusan ?? "");
  if (list.length === 1) return pertama;
  const kedua = bersihRumusan(list[1]?.rumusan ?? "");
  return `${pertama} dan ${kedua}`;
}

/**
 * Cermin `rakit_deskripsi_capaian` (FR-14): merakit 2 blok deskripsi capaian
 * dari skor sumatif tertaut TP, atau fallback dari ceklis formatif bila belum
 * ada skor sumatif tertaut TP.
 */
export function rakitDeskripsiCapaian(input: {
  tpScores: readonly SkorTpCapaian[];
  formatif: readonly FormatifTpCapaian[];
  kktpAmbang: number;
  kktpIntervals: readonly KktpInterval[];
  maksKarakter: number;
}): { deskripsi_tertinggi: string; deskripsi_terendah: string } {
  const intervals =
    input.kktpIntervals.length === 4
      ? input.kktpIntervals
      : DEFAULT_KKTP_INTERVALS;
  const batasSangatBaik = intervals[3]?.min ?? 89;
  const batasBaik = intervals[2]?.min ?? 76;
  const batasCukup = intervals[1]?.min ?? 61;

  if (input.tpScores.length > 0) {
    const desc = [...input.tpScores].sort(
      (a, b) =>
        b.skor - a.skor ||
        a.urutan - b.urutan ||
        a.kode_tp.localeCompare(b.kode_tp),
    );
    const diAtasAmbang = desc.filter((item) => item.skor >= input.kktpAmbang);
    const kandidatAtas = (
      diAtasAmbang.length > 0 ? diAtasAmbang : desc.slice(0, 1)
    ).slice(0, 2);
    const topSkor = kandidatAtas[0]?.skor ?? 0;
    const awalan =
      topSkor >= batasSangatBaik
        ? "Menunjukkan penguasaan sangat baik dalam "
        : topSkor >= batasBaik
          ? "Menunjukkan penguasaan baik dalam "
          : topSkor >= batasCukup
            ? "Menunjukkan penguasaan cukup baik dalam "
            : "Mulai memahami ";
    const deskripsiTertinggi = potongUnicode(
      `${awalan}${gabungRumusan(kandidatAtas)}.`,
      input.maksKarakter,
    );

    const asc = [...input.tpScores].sort(
      (a, b) =>
        a.skor - b.skor ||
        a.urutan - b.urutan ||
        a.kode_tp.localeCompare(b.kode_tp),
    );
    const kodeAtas = new Set(kandidatAtas.map((item) => item.kode_tp));
    const diBawahAmbang = asc.filter(
      (item) =>
        item.skor < input.kktpAmbang &&
        (input.tpScores.length <= 1 || !kodeAtas.has(item.kode_tp)),
    );
    let deskripsiTerendah = "";
    if (diBawahAmbang.length > 0) {
      deskripsiTerendah = potongUnicode(
        `Perlu bimbingan dalam ${gabungRumusan(diBawahAmbang.slice(0, 2))}.`,
        input.maksKarakter,
      );
    } else if (asc[0]) {
      const palingRendah = asc[0];
      if (palingRendah.skor >= batasSangatBaik) {
        deskripsiTerendah = potongUnicode(
          `Dapat terus mengembangkan dan memperkaya penguasaan dalam ${bersihRumusan(palingRendah.rumusan)}.`,
          input.maksKarakter,
        );
      } else {
        deskripsiTerendah = potongUnicode(
          `Perlu penguatan dalam ${bersihRumusan(palingRendah.rumusan)}.`,
          input.maksKarakter,
        );
      }
    }

    return {
      deskripsi_tertinggi: deskripsiTertinggi,
      deskripsi_terendah: deskripsiTerendah,
    };
  }

  if (input.formatif.length > 0) {
    const urut = [...input.formatif].sort(
      (a, b) => a.urutan - b.urutan || a.kode_tp.localeCompare(b.kode_tp),
    );
    const tercapai = urut
      .filter((item) => item.status === "tercapai")
      .slice(0, 2);
    const perlu = urut
      .filter((item) => item.status === "perlu_bimbingan")
      .slice(0, 2);
    const deskripsiTertinggi =
      tercapai.length > 0
        ? potongUnicode(
            `Menunjukkan penguasaan baik dalam ${gabungRumusan(tercapai)}.`,
            input.maksKarakter,
          )
        : "";
    const deskripsiTerendah =
      perlu.length > 0
        ? potongUnicode(
            `Perlu bimbingan dalam ${gabungRumusan(perlu)}.`,
            input.maksKarakter,
          )
        : tercapai[0]
          ? potongUnicode(
              `Dapat terus mengembangkan penguasaan dalam ${bersihRumusan(tercapai[0].rumusan)}.`,
              input.maksKarakter,
            )
          : "";
    return {
      deskripsi_tertinggi: deskripsiTertinggi,
      deskripsi_terendah: deskripsiTerendah,
    };
  }

  return { deskripsi_tertinggi: "", deskripsi_terendah: "" };
}

export const simpanFormatifBatchSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1).max(160),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1).max(160),
    id_mapel: z.string().trim().min(1).max(160),
    items: z
      .array(
        z
          .object({
            id_tp: z.string().trim().min(1).max(160),
            id_siswa: z.string().trim().min(1).max(160),
            status: z.string().max(40).nullish(),
            catatan: z.string().max(500).nullish(),
          })
          .strict(),
      )
      .max(BATAS_SIMPAN_FORMATIF),
  })
  .strict();

export const simpanDeskripsiBatchSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1).max(160),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1).max(160),
    id_mapel: z.string().trim().min(1).max(160),
    items: z
      .array(
        z
          .object({
            id_siswa: z.string().trim().min(1).max(160),
            deskripsi_tertinggi: z.string().max(600).nullish(),
            deskripsi_terendah: z.string().max(600).nullish(),
            is_manual_tertinggi: z
              .union([z.boolean(), z.number().int()])
              .optional(),
            is_manual_terendah: z
              .union([z.boolean(), z.number().int()])
              .optional(),
            status_verifikasi: z.string().max(40).optional(),
          })
          .strict(),
      )
      .max(BATAS_SIMPAN_DESKRIPSI),
  })
  .strict();

/**
 * Mem-parse teks tempel (TSV dari Excel/Google Sheets) ke sel grid sumatif.
 */
export function parseGridPaste(
  rawText: string,
  startRow: number,
  startCol: number,
  maxRows: number,
  maxCols: number,
  colNilaiMaks: readonly number[],
): {
  sel: Array<{ row: number; col: number; skor: number | null }>;
  galat: string[];
} {
  const lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  const sel: Array<{ row: number; col: number; skor: number | null }> = [];
  const galat: string[] = [];

  for (let rOffset = 0; rOffset < lines.length; rOffset += 1) {
    const row = startRow + rOffset;
    if (row >= maxRows) break;
    const cols = (lines[rOffset] ?? "").split("\t");
    for (let cOffset = 0; cOffset < cols.length; cOffset += 1) {
      const col = startCol + cOffset;
      if (col >= maxCols) break;
      const raw = (cols[cOffset] ?? "").trim();
      if (raw === "" || raw === "-") {
        sel.push({ row, col, skor: null });
        continue;
      }
      const normalized = raw.replace(",", ".");
      const angka = Number(normalized);
      const maks = colNilaiMaks[col] ?? 100;
      if (!Number.isFinite(angka) || angka < 0 || angka > maks) {
        galat.push(
          `Baris ${row + 1}, Kolom ${col + 1}: nilai "${raw}" harus 0 sampai ${maks}.`,
        );
        continue;
      }
      sel.push({ row, col, skor: angka });
    }
  }

  return { sel, galat };
}

export { validateTpIds, unicodeLength };
