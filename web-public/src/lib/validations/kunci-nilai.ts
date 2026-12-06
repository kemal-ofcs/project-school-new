/**
 * Kunci nilai per tahun ajaran + semester (audit keamanan Fase 6, T-40).
 * Kembar `grades.rs` (`daftar_kunci`, `semester_terkunci`, `atur_kunci`);
 * vektor dan konstanta diperiksa `kunci-nilai.test.ts`.
 */

/** Kunci `setting_gex_system`: larik JSON berisi `"id_tahun_ajaran|semester"`. */
export const KUNCI_NILAI_TERKUNCI = "nilai_semester_terkunci";
export const PESAN_NILAI_TERKUNCI =
  "Nilai semester ini sudah dikunci. Perubahan hanya bisa dilakukan pemegang izin semua guru.";
export const PERIODE_PENILAIAN_SQL =
  "SELECT id_tahun_ajaran, semester FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;";

export function periodeKunci(idTahunAjaran: string, semester: string) {
  return `${idTahunAjaran.trim()}|${semester.trim()}`;
}

/** Isi rusak dibaca sebagai kosong, sama dengan Rust. */
export function daftarKunci(teks: string | null | undefined): string[] {
  let isi: unknown = [];
  try {
    isi = teks ? JSON.parse(teks) : [];
  } catch {
    isi = [];
  }
  if (!Array.isArray(isi)) return [];
  const daftar = isi
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  return [...new Set(daftar)].sort();
}

export function semesterTerkunci(
  teks: string | null | undefined,
  idTahunAjaran: string,
  semester: string,
) {
  return daftarKunci(teks).includes(periodeKunci(idTahunAjaran, semester));
}

export function aturKunci(
  teks: string | null | undefined,
  idTahunAjaran: string,
  semester: string,
  terkunci: boolean,
): string[] {
  const periode = periodeKunci(idTahunAjaran, semester);
  const daftar = daftarKunci(teks).filter((item) => item !== periode);
  if (terkunci) daftar.push(periode);
  return daftar.sort();
}
