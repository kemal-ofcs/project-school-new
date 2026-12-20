import { z } from "zod";

export const KELOMPOK_PERSONIL_FILTER = [
  "SEMUA",
  "PESERTA_DIDIK",
  "GURU",
  "KARYAWAN",
] as const;
export type KelompokPersonilFilter = (typeof KELOMPOK_PERSONIL_FILTER)[number];
export type JenisPersonilKategori = Exclude<KelompokPersonilFilter, "SEMUA">;

export const KELOMPOK_PERSONIL_LABELS: Record<KelompokPersonilFilter, string> =
  {
    SEMUA: "Semua",
    PESERTA_DIDIK: "Peserta Didik",
    GURU: "Guru",
    KARYAWAN: "Karyawan",
  };

export const kelompokPersonilFilterSchema = z.enum(KELOMPOK_PERSONIL_FILTER);

/**
 * Validasi ketat filter kelompok personil.
 * Kosong/undefined/null -> "SEMUA". Nilai asing ditolak dengan Error.
 */
export function parseKelompokPersonilFilter(
  value: unknown,
): KelompokPersonilFilter {
  if (value === undefined || value === null) return "SEMUA";
  if (typeof value !== "string") {
    throw new Error("Kelompok personil tidak valid.");
  }
  const clean = value.trim();
  if (clean === "") return "SEMUA";
  const parsed = kelompokPersonilFilterSchema.safeParse(clean);
  if (!parsed.success) {
    throw new Error("Kelompok personil tidak valid.");
  }
  return parsed.data;
}

/**
 * Klasifikasi kanonik 3 kategori tanpa tumpang tindih (cermin fungsi Rust).
 * Urutan prioritas: Peserta Didik > Guru > Karyawan.
 */
export function klasifikasiJenisPersonil(input: {
  jenisPersonil?: string | null;
  jabatanStatus?: string | null;
  adaDiSiswaData?: boolean;
  adaDiGuruData?: boolean;
}): JenisPersonilKategori {
  const jenis = (input.jenisPersonil ?? "").trim().toLowerCase();
  const jabatan = (input.jabatanStatus ?? "").trim().toLowerCase();
  if (jenis === "siswa" || jabatan === "siswa" || input.adaDiSiswaData) {
    return "PESERTA_DIDIK";
  }
  if (jenis === "guru" || input.adaDiGuruData) {
    return "GURU";
  }
  return "KARYAWAN";
}

export function labelJenisPersonil(
  kode: JenisPersonilKategori | string | null | undefined,
): string {
  const clean = (kode ?? "").trim().toUpperCase();
  if (clean === "PESERTA_DIDIK" || clean === "SISWA") return "Peserta Didik";
  if (clean === "GURU") return "Guru";
  if (clean === "KARYAWAN" || clean === "PEGAWAI" || clean === "GURU_PTK") {
    return "Karyawan";
  }
  return "Karyawan";
}

export function kelompokKeJenisLaporan(
  kelompok: KelompokPersonilFilter,
): "" | "Peserta Didik" | "Guru" | "Karyawan" {
  if (kelompok === "PESERTA_DIDIK") return "Peserta Didik";
  if (kelompok === "GURU") return "Guru";
  if (kelompok === "KARYAWAN") return "Karyawan";
  return "";
}

/** Predikat SQL kanonik untuk alias `master_data m`. */
export const SQL_PREDIKAT_SISWA_M =
  "(LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa' OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa' OR EXISTS (SELECT 1 FROM siswa_data _sd WHERE _sd.id_siswa = m.id_unik))";

export const SQL_PREDIKAT_GURU_M = `(NOT (${SQL_PREDIKAT_SISWA_M}) AND (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru' OR EXISTS (SELECT 1 FROM guru_data _gd WHERE _gd.id_guru = m.id_unik)))`;

export const SQL_PREDIKAT_KARYAWAN_M = `(NOT (${SQL_PREDIKAT_SISWA_M}) AND NOT (${SQL_PREDIKAT_GURU_M}))`;

export const SQL_CASE_LABEL_PERSONIL_M = `CASE WHEN ${SQL_PREDIKAT_SISWA_M} THEN 'Peserta Didik' WHEN ${SQL_PREDIKAT_GURU_M} THEN 'Guru' ELSE 'Karyawan' END`;

export function sqlFilterKelompokM(kelompok: KelompokPersonilFilter): string {
  if (kelompok === "PESERTA_DIDIK") return SQL_PREDIKAT_SISWA_M;
  if (kelompok === "GURU") return SQL_PREDIKAT_GURU_M;
  if (kelompok === "KARYAWAN") return SQL_PREDIKAT_KARYAWAN_M;
  return "1=1";
}

/**
 * Predikat SQL berbasis kolom `id_karyawan` (mis. `absensi_harian`) yang
 * di-LEFT JOIN ke `master_data m`. Aman dipakai saat baris absensi belum
 * memiliki entri di `master_data`.
 */
export function sqlFilterKelompokId(
  idExpr: string,
  kelompok: KelompokPersonilFilter,
): string {
  const isSiswa = `(LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa' OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa' OR EXISTS (SELECT 1 FROM siswa_data _sd WHERE _sd.id_siswa = ${idExpr}))`;
  const isGuru = `(NOT ${isSiswa} AND (LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru' OR EXISTS (SELECT 1 FROM guru_data _gd WHERE _gd.id_guru = ${idExpr})))`;
  if (kelompok === "PESERTA_DIDIK") return isSiswa;
  if (kelompok === "GURU") return isGuru;
  if (kelompok === "KARYAWAN") return `(NOT ${isSiswa} AND NOT ${isGuru})`;
  return "1=1";
}
