import { z } from "zod";
import { isValidDate } from "./inventory";

/**
 * Validasi & aturan murni Ekstrakurikuler, Prestasi, PKL SMK, dan Fisik/Kesehatan SD
 * (Fase 2B, FR-17..FR-20). Cermin `desktop/non_intrakurikuler.rs`.
 */

export const PREDIKAT_NON_INTRA = [
  "Sangat Baik",
  "Baik",
  "Cukup",
  "Kurang",
] as const;
export type PredikatNonIntra = (typeof PREDIKAT_NON_INTRA)[number];

export const KATEGORI_PRESTASI = ["Akademik", "Non-Akademik"] as const;
export type KategoriPrestasi = (typeof KATEGORI_PRESTASI)[number];

export const TINGKAT_PRESTASI = [
  "Sekolah",
  "Kecamatan",
  "Kabupaten/Kota",
  "Provinsi",
  "Nasional",
  "Internasional",
] as const;
export type TingkatPrestasi = (typeof TINGKAT_PRESTASI)[number];

export const MAKS_NAMA_EKSKUL = 100;
export const MAKS_KETERANGAN_NON_INTRA = 400;
export const MAKS_JUDUL_PRESTASI = 200;
export const MAKS_MITRA_DUDI = 160;
export const MAKS_LOKASI_PKL = 160;

export const MIN_TINGGI_CM = 30;
export const MAX_TINGGI_CM = 250;
export const MIN_BERAT_KG = 5;
export const MAX_BERAT_KG = 250;

/**
 * Hitung durasi PKL dalam bulan (pembulatan 1 angka desimal half-up, minimal 0.1).
 * Cermin persis `hitung_durasi_pkl_bulan` di `non_intrakurikuler.rs`.
 */
export function hitungDurasiPklBulan(
  tanggalMulai: string,
  tanggalSelesai: string,
): number {
  const mulai = tanggalMulai.trim();
  const selesai = tanggalSelesai.trim();
  if (!isValidDate(mulai) || !isValidDate(selesai)) {
    throw new Error("Format tanggal PKL harus YYYY-MM-DD yang valid.");
  }
  if (selesai < mulai) {
    throw new Error(
      "Tanggal selesai PKL tidak boleh lebih awal dari tanggal mulai.",
    );
  }
  const [y1, m1, d1] = mulai.split("-").map(Number);
  const [y2, m2, d2] = selesai.split("-").map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  const hari = Math.round((ms2 - ms1) / 86_400_000) + 1;
  const bulan = Math.floor((hari / 30) * 10 + 0.5 + 1e-9) / 10;
  return bulan < 0.1 ? 0.1 : bulan;
}

export function idEkskulAnggota(
  idTahunAjaran: string,
  semester: string,
  idEkskul: string,
  idSiswa: string,
): string {
  return `eka-${idTahunAjaran.trim()}-${semester.trim()}-${idEkskul.trim()}-${idSiswa.trim()}`;
}

export function idFisikSd(
  idTahunAjaran: string,
  semester: string,
  idSiswa: string,
): string {
  return `fsd-${idTahunAjaran.trim()}-${semester.trim()}-${idSiswa.trim()}`;
}

export function unicodeLengthNonIntra(value: string): number {
  return Array.from(value).length;
}

// ── Zod Schemas (.strict()) ─────────────────────────────────────────────────

export const ekskulMasterFilterSchema = z
  .object({
    id_unit: z.string().trim().optional(),
    hanya_aktif: z.boolean().optional(),
  })
  .strict();

export const simpanEkskulMasterSchema = z
  .object({
    id_ekskul: z.string().trim().nullish(),
    id_unit: z.string().trim().nullish(),
    nama_ekskul: z.string().trim().min(1),
    id_pembina: z.string().trim().nullish(),
    is_aktif: z.boolean().default(true),
  })
  .strict();

export const hapusEkskulMasterSchema = z
  .object({
    id_ekskul: z.string().trim().min(1),
  })
  .strict();

export const ekskulScoresFilterSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_ekskul: z.string().trim().optional(),
    id_rombel: z.string().trim().optional(),
  })
  .strict();

export const simpanEkskulScoresBatchSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_ekskul: z.string().trim().min(1),
    id_rombel: z.string().trim().min(1),
    items: z
      .array(
        z
          .object({
            id_siswa: z.string().trim().min(1),
            predikat: z.enum(PREDIKAT_NON_INTRA).nullish(),
            keterangan: z.string().nullish(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

export const hapusEkskulScoreSchema = z
  .object({
    id_anggota: z.string().trim().min(1),
  })
  .strict();

export const prestasiFilterSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
  })
  .strict();

export const simpanPrestasiSchema = z
  .object({
    id_prestasi: z.string().trim().nullish(),
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
    id_siswa: z.string().trim().min(1),
    kategori: z.enum(KATEGORI_PRESTASI),
    tingkat: z.enum(TINGKAT_PRESTASI),
    nama_prestasi: z.string().trim().min(1),
    penyelenggara: z.string().trim().nullish(),
    tanggal: z.string().trim().nullish(),
    keterangan: z.string().trim().nullish(),
  })
  .strict();

export const hapusPrestasiSchema = z
  .object({
    id_prestasi: z.string().trim().min(1),
  })
  .strict();

export const pklFilterSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
  })
  .strict();

export const simpanPklSchema = z
  .object({
    id_pkl: z.string().trim().nullish(),
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
    id_siswa: z.string().trim().min(1),
    id_pembimbing: z.string().trim().nullish(),
    mitra_dudi: z.string().trim().min(1),
    lokasi: z.string().trim().nullish(),
    tanggal_mulai: z.string().trim().min(1),
    tanggal_selesai: z.string().trim().min(1),
    nilai_angka: z.number().min(0).max(100).nullish(),
    predikat: z.enum(PREDIKAT_NON_INTRA).nullish(),
    keterangan: z.string().trim().nullish(),
  })
  .strict();

export const hapusPklSchema = z
  .object({
    id_pkl: z.string().trim().min(1),
  })
  .strict();

export const fisikFilterSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
  })
  .strict();

export const simpanFisikBatchSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
    items: z
      .array(
        z
          .object({
            id_siswa: z.string().trim().min(1),
            tinggi_cm: z
              .number()
              .min(MIN_TINGGI_CM)
              .max(MAX_TINGGI_CM)
              .nullish(),
            berat_kg: z.number().min(MIN_BERAT_KG).max(MAX_BERAT_KG).nullish(),
            pendengaran: z.string().trim().max(120).nullish(),
            penglihatan: z.string().trim().max(120).nullish(),
            gigi: z.string().trim().max(120).nullish(),
            catatan: z.string().trim().nullish(),
          })
          .strict(),
      )
      .max(200),
  })
  .strict();

export const tarikUksSchema = z
  .object({
    id_tahun_ajaran: z.string().trim().min(1),
    semester: z.enum(["Ganjil", "Genap"]),
    id_rombel: z.string().trim().min(1),
  })
  .strict();
