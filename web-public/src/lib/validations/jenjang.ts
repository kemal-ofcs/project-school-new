import type { Hasil } from "./accounting";

/**
 * Konstanta dan aturan murni multi-jenjang & fase Kurikulum Nasional.
 *
 * Cerminan Rust berada di `web-desktop/src-tauri/src/desktop/academic.rs`
 * (`JENJANG_UNIT`, `FASE_ROMBEL`, `MAKS_KODE_DAPODIK`,
 * `MAKS_URUTAN_CETAK_RAPOR`, `validate_jenjang_unit`, `validate_fase_rombel`,
 * `turunkan_fase_dari_tingkat`, `validate_kode_mapel_dapodik`,
 * `validate_urutan_cetak_rapor`). Vektor pengujian keduanya wajib identik.
 */

export const JENJANG_UNIT = [
  "PAUD",
  "SD",
  "SMP",
  "SMA",
  "SMK",
  "UMUM",
] as const;
export type JenjangUnit = (typeof JENJANG_UNIT)[number];

export const FASE_ROMBEL = ["Fondasi", "A", "B", "C", "D", "E", "F"] as const;
export type FaseRombel = (typeof FASE_ROMBEL)[number];

export const MAKS_KODE_DAPODIK = 40;
export const MAKS_URUTAN_CETAK_RAPOR = 999;

/** Cermin `validate_jenjang_unit` di `academic.rs`. */
export function validateJenjangUnit(raw: unknown): Hasil<JenjangUnit | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return {
      ok: false,
      error: `Jenjang unit tidak valid. Pilih salah satu dari: ${JENJANG_UNIT.join(", ")}.`,
    };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  const matched = JENJANG_UNIT.find((item) => item === trimmed);
  if (!matched) {
    return {
      ok: false,
      error: `Jenjang unit tidak valid. Pilih salah satu dari: ${JENJANG_UNIT.join(", ")}.`,
    };
  }
  return { ok: true, value: matched };
}

/** Cermin `validate_fase_rombel` di `academic.rs`. */
export function validateFaseRombel(raw: unknown): Hasil<FaseRombel | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return {
      ok: false,
      error: `Fase rombel tidak valid. Pilih salah satu dari: ${FASE_ROMBEL.join(", ")}.`,
    };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  const matched = FASE_ROMBEL.find((item) => item === trimmed);
  if (!matched) {
    return {
      ok: false,
      error: `Fase rombel tidak valid. Pilih salah satu dari: ${FASE_ROMBEL.join(", ")}.`,
    };
  }
  return { ok: true, value: matched };
}

/**
 * Turunkan fase Kurikulum Nasional dari pasangan `(jenjang, tingkat)`.
 * Cermin `turunkan_fase_dari_tingkat` di `academic.rs`.
 */
export function turunkanFaseDariTingkat(
  jenjang: JenjangUnit | string | null | undefined,
  tingkat: number | null | undefined,
): FaseRombel | null {
  if (typeof jenjang !== "string") return null;
  const cleanJenjang = jenjang.trim();
  if (!cleanJenjang) return null;

  if (cleanJenjang === "PAUD") {
    return "Fondasi";
  }
  if (typeof tingkat !== "number" || !Number.isInteger(tingkat)) {
    return null;
  }

  switch (cleanJenjang) {
    case "SD":
      if (tingkat >= 1 && tingkat <= 2) return "A";
      if (tingkat >= 3 && tingkat <= 4) return "B";
      if (tingkat >= 5 && tingkat <= 6) return "C";
      return null;
    case "SMP":
      if (tingkat >= 7 && tingkat <= 9) return "D";
      return null;
    case "SMA":
      if (tingkat === 10) return "E";
      if (tingkat >= 11 && tingkat <= 12) return "F";
      return null;
    case "SMK":
      if (tingkat === 10) return "E";
      if (tingkat >= 11 && tingkat <= 13) return "F";
      return null;
    default:
      return null;
  }
}

/** Cermin `validate_kode_mapel_dapodik` di `academic.rs`. */
export function validateKodeMapelDapodik(raw: unknown): Hasil<string | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return {
      ok: false,
      error: `Kode mapel Dapodik maksimal ${MAKS_KODE_DAPODIK} karakter.`,
    };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (Array.from(trimmed).length > MAKS_KODE_DAPODIK) {
    return {
      ok: false,
      error: `Kode mapel Dapodik maksimal ${MAKS_KODE_DAPODIK} karakter.`,
    };
  }
  return { ok: true, value: trimmed };
}

/** Cermin `validate_urutan_cetak_rapor` di `academic.rs`. */
export function validateUrutanCetakRapor(raw: unknown): Hasil<number> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: 0 };
  }
  if (
    typeof raw !== "number" ||
    !Number.isInteger(raw) ||
    raw < 0 ||
    raw > MAKS_URUTAN_CETAK_RAPOR
  ) {
    return {
      ok: false,
      error: `Urutan cetak rapor harus bilangan bulat 0 sampai ${MAKS_URUTAN_CETAK_RAPOR}.`,
    };
  }
  return { ok: true, value: raw };
}

/**
 * Label ramah jenjang untuk kolom `akademik_mapel.kelompok` pada UI & cetakan rapor.
 */
export function labelKelompokMapel(
  kelompok: string,
  jenjang?: JenjangUnit | string | null,
): string {
  const cleanJenjang = typeof jenjang === "string" ? jenjang.trim() : "";
  if (cleanJenjang === "SMA") {
    if (kelompok === "Wajib") return "Kelompok Umum";
    if (kelompok === "Peminatan") return "Mata Pelajaran Pilihan";
    if (kelompok === "Muatan Lokal") return "Muatan Lokal";
    if (kelompok === "Kejuruan") return "Kejuruan";
  }
  if (cleanJenjang === "SMK") {
    if (kelompok === "Wajib") return "Kelompok Umum";
    if (kelompok === "Kejuruan")
      return "Kelompok Kejuruan / Konsentrasi Keahlian";
    if (kelompok === "Peminatan") return "Mata Pelajaran Pilihan";
    if (kelompok === "Muatan Lokal") return "Muatan Lokal";
  }
  return kelompok;
}

export const MAKS_NAMA_MAPEL_DAPODIK = 120;

/** Cermin `validate_nama_mapel_dapodik` di `desktop/academic.rs`. */
export function validateNamaMapelDapodik(
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (Array.from(trimmed).length > MAKS_NAMA_MAPEL_DAPODIK) {
    return {
      ok: false,
      error: `Nama mapel Dapodik maksimal ${MAKS_NAMA_MAPEL_DAPODIK} karakter.`,
    };
  }
  return { ok: true, value: trimmed };
}

/**
 * Menghitung `Semester ID` resmi Dapodik (5 digit), mis. `"2026/2027"` + `"Ganjil"` -> `"20261"`,
 * `"Genap"` -> `"20262"`. Cermin `hitung_semester_id_dapodik` di `desktop/academic.rs`.
 */
export function hitungSemesterIdDapodik(
  namaTahun: string | null | undefined,
  semester: string | null | undefined,
): string | null {
  const tahunStr = (namaTahun ?? "").trim();
  const match = /(\d{4})/.exec(tahunStr);
  if (!match) return null;
  const sem = (semester ?? "").trim().toLowerCase();
  if (sem === "ganjil" || sem === "1") return `${match[1]}1`;
  if (sem === "genap" || sem === "2") return `${match[1]}2`;
  return null;
}
