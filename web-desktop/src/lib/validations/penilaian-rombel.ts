/**
 * Helper pemilihan rombel tambahan saat membuat "Penilaian Baru" untuk beberapa
 * kelas sekaligus (Web/Desktop & Mobile).
 */

export interface FilterRombelPenilaianInput {
  rombelList: Record<string, unknown>[];
  assignments: Record<string, unknown>[];
  idTahunAjaran: string;
  idRombelUtama: string;
  idMapel: string;
  idGuruAkun: string;
  semuaGuru: boolean;
}

/**
 * Saring daftar rombel tambahan pada tahun ajaran yang sama (kecuali rombel
 * utama). Untuk guru tanpa izin `grades.manage_all`, hanya rombel yang juga
 * ditugaskan kepadanya untuk mapel tersebut yang ditampilkan.
 */
export function filterRombelTambahanPenilaian(
  input: FilterRombelPenilaianInput,
): Record<string, unknown>[] {
  const ta = input.idTahunAjaran.trim();
  const utama = input.idRombelUtama.trim();
  const mapel = input.idMapel.trim();
  const guru = input.idGuruAkun.trim();

  const dalamTahun = input.rombelList.filter((rom) => {
    const idRombel = String(rom.id_rombel ?? "").trim();
    if (!idRombel || idRombel === utama) return false;
    const romTa = String(rom.id_tahun_ajaran ?? "").trim();
    return !ta || !romTa || romTa === ta;
  });

  if (input.semuaGuru) {
    return dalamTahun;
  }
  if (!guru || !mapel) {
    return [];
  }

  const rombelDitugaskan = new Set<string>();
  for (const tugas of input.assignments) {
    const tugasGuru = String(tugas.id_guru ?? "").trim();
    const tugasMapel = String(tugas.id_mapel ?? "").trim();
    const tugasRombel = String(tugas.id_rombel ?? "").trim();
    const tugasTa = String(tugas.id_tahun_ajaran ?? "").trim();
    if (!tugasRombel) continue;
    if (tugasGuru !== guru || tugasMapel !== mapel) continue;
    if (ta && tugasTa && tugasTa !== ta) continue;
    rombelDitugaskan.add(tugasRombel);
  }

  return dalamTahun.filter((rom) =>
    rombelDitugaskan.has(String(rom.id_rombel ?? "").trim()),
  );
}

/** Susun daftar sasaran unik dengan rombel utama di urutan pertama. */
export function susunSasaranRombelPenilaian(
  idRombelUtama: string,
  rombelTambahan: Iterable<string>,
): string[] {
  const utama = idRombelUtama.trim();
  const hasil: string[] = [];
  const seen = new Set<string>();
  if (utama) {
    hasil.push(utama);
    seen.add(utama);
  }
  for (const id of rombelTambahan) {
    const bersih = id.trim();
    if (!bersih || seen.has(bersih)) continue;
    seen.add(bersih);
    hasil.push(bersih);
  }
  return hasil;
}

export interface GagalRombelPenilaian {
  namaRombel: string;
  alasan: string;
}

export function ringkasHasilPenilaianBanyak(input: {
  total: number;
  gagal: GagalRombelPenilaian[];
}): {
  status: "semua_berhasil" | "sebagian_berhasil" | "semua_gagal";
  pesan: string;
} {
  const berhasil = input.total - input.gagal.length;
  if (input.gagal.length === 0) {
    return {
      status: "semua_berhasil",
      pesan:
        input.total <= 1
          ? "Penilaian dibuat."
          : `Penilaian dibuat untuk ${input.total} rombel.`,
    };
  }
  const rincian = input.gagal
    .map((g) => `${g.namaRombel} (${g.alasan})`)
    .join("; ");
  if (berhasil <= 0) {
    return {
      status: "semua_gagal",
      pesan:
        input.gagal.length === 1
          ? (input.gagal[0]?.alasan ?? "Penilaian gagal dibuat.")
          : `Penilaian gagal dibuat: ${rincian}.`,
    };
  }
  return {
    status: "sebagian_berhasil",
    pesan: `Tersimpan di ${berhasil} dari ${input.total} rombel. Dilewati/gagal: ${rincian}.`,
  };
}
