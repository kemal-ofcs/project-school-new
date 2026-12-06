import { hitungSisaBobotJenis, MAKS_KUOTA_BOBOT_JENIS } from "./nilai-akhir";

/**
 * Helper pemilihan rombel tambahan & ringkasan kuota bobot saat membuat atau
 * menyunting penilaian (Web/Desktop & Mobile).
 */

export interface KuotaBobotJenis {
  terpakaiLain: number;
  sisa: number;
  penuh: boolean;
}

/** Hitung pemakaian bobot penilaian lain dan sisa kuota (dari 100%) untuk satu jenis. */
export function hitungKuotaBobotJenis(
  assessments: ReadonlyArray<{
    id_penilaian: string;
    id_rombel: string;
    id_jenis?: string | null;
    jenis?: string;
    bobot: number;
  }>,
  filter: {
    idRombel: string;
    idJenis: string;
    kecualiIdPenilaian?: string | null;
  },
): KuotaBobotJenis {
  const rombel = filter.idRombel.trim();
  const jenisTarget = filter.idJenis.trim();
  const kecuali = (filter.kecualiIdPenilaian ?? "").trim();
  let terpakaiLain = 0;

  if (rombel && jenisTarget) {
    for (const item of assessments) {
      if (item.id_rombel !== rombel) continue;
      if (kecuali && item.id_penilaian === kecuali) continue;
      const jenisItem = (item.id_jenis ?? item.jenis ?? "").trim();
      if (jenisItem !== jenisTarget) continue;
      terpakaiLain += Math.max(0, Number(item.bobot) || 0);
    }
  }

  const sisa = hitungSisaBobotJenis(terpakaiLain);
  return {
    terpakaiLain,
    sisa,
    penuh: sisa === 0 && terpakaiLain >= MAKS_KUOTA_BOBOT_JENIS,
  };
}

/** Saran bobot awal di modal: 100% bila belum terpakai, 0% bila penuh, selebihnya maks 20%. */
export function saranBobotAwal(sisa: number): number {
  if (sisa <= 0) return 0;
  if (sisa >= MAKS_KUOTA_BOBOT_JENIS) return MAKS_KUOTA_BOBOT_JENIS;
  return Math.min(20, sisa);
}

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

/** Pilih tahun ajaran bawaan: utamakan yang `is_aktif === 1`, fallback baris pertama. */
export function pilihTahunAjaranAwal(
  tahunAjaranRows: ReadonlyArray<Record<string, unknown>>,
): string {
  const aktif = tahunAjaranRows.find((row) => Number(row.is_aktif) === 1);
  const target = aktif ?? tahunAjaranRows[0];
  return String(target?.id_tahun_ajaran ?? "").trim();
}

/** Saring daftar rombel agar hanya menampilkan milik tahun ajaran terpilih. */
export function filterRombelUntukTahunAjaran(
  rombelList: ReadonlyArray<Record<string, unknown>>,
  idTahunAjaran: string,
): Record<string, unknown>[] {
  const ta = idTahunAjaran.trim();
  if (!ta) return [...rombelList];
  return rombelList.filter(
    (rom) => String(rom.id_tahun_ajaran ?? "").trim() === ta,
  );
}

/**
 * Saring seluruh rombel yang boleh menjadi sasaran penilaian pada tahun ajaran
 * tertentu (tidak mengecualikan rombel utama). Untuk `semuaGuru`, semua unit/tingkat
 * ditampilkan; untuk guru biasa, hanya rombel penugasan mapel tersebut.
 */
export function filterRombelSasaranPenilaian(
  input: Omit<FilterRombelPenilaianInput, "idRombelUtama"> & {
    idRombelUtama?: string;
  },
): Record<string, unknown>[] {
  return filterRombelTambahanPenilaian({
    ...input,
    idRombelUtama: "",
  });
}

/**
 * Saring daftar mata pelajaran yang tampil di dropdown halaman Penilaian.
 * Pemegang izin semua guru (atau pemantau read-only) melihat seluruh mapel;
 * guru biasa hanya melihat mapel yang ditugaskan kepadanya pada tahun ajaran
 * terpilih (opsional disaring pula oleh rombel terpilih).
 */
export function filterMapelUntukPenilaian<
  T extends { id_mapel: string },
>(input: {
  mapelList: ReadonlyArray<T>;
  assignments: ReadonlyArray<Record<string, unknown>>;
  idTahunAjaran: string;
  idRombel?: string;
  idGuruAkun: string;
  semuaGuru: boolean;
}): T[] {
  if (input.semuaGuru) return [...input.mapelList];
  const guru = input.idGuruAkun.trim();
  const ta = input.idTahunAjaran.trim();
  const rombel = (input.idRombel ?? "").trim();
  if (!guru) return [];

  const sah = new Set<string>();
  for (const row of input.assignments) {
    if (String(row.id_guru ?? "").trim() !== guru) continue;
    const tugasTa = String(row.id_tahun_ajaran ?? "").trim();
    if (ta && tugasTa && tugasTa !== ta) continue;
    const tugasRombel = String(row.id_rombel ?? "").trim();
    if (rombel && tugasRombel !== rombel) continue;
    const idMapel = String(row.id_mapel ?? "").trim();
    if (idMapel) sah.add(idMapel);
  }
  return input.mapelList.filter((m) =>
    sah.has(String(m.id_mapel ?? "").trim()),
  );
}

/**
 * Saring daftar rombel pada bar filter atas halaman Penilaian.
 * Bila `semuaGuru` true, seluruh rombel tahun ajaran aktif ditampilkan;
 * bila false, hanya rombel yang ditugaskan kepada guru (dan mapel terpilih jika ada).
 */
export function filterRombelFilterPenilaian<
  T extends Record<string, unknown>,
>(input: {
  rombelAktifRows: ReadonlyArray<T>;
  assignments: ReadonlyArray<Record<string, unknown>>;
  idTahunAjaran: string;
  idMapel?: string;
  idGuruAkun: string;
  semuaGuru: boolean;
}): T[] {
  if (input.semuaGuru) return [...input.rombelAktifRows];
  const guru = input.idGuruAkun.trim();
  const ta = input.idTahunAjaran.trim();
  const mapel = (input.idMapel ?? "").trim();
  if (!guru) return [];

  const sah = new Set<string>();
  for (const row of input.assignments) {
    if (String(row.id_guru ?? "").trim() !== guru) continue;
    const tugasTa = String(row.id_tahun_ajaran ?? "").trim();
    if (ta && tugasTa && tugasTa !== ta) continue;
    const tugasMapel = String(row.id_mapel ?? "").trim();
    if (mapel && tugasMapel !== mapel) continue;
    const idRombel = String(row.id_rombel ?? "").trim();
    if (idRombel) sah.add(idRombel);
  }
  return input.rombelAktifRows.filter((r) =>
    sah.has(String(r.id_rombel ?? "").trim()),
  );
}

/** Cek apakah pasangan (mapel, rombel) termasuk cakupan guru yang login. */
export function apakahPenilaianDalamCakupan(input: {
  idMapel: string;
  idRombel: string;
  idTahunAjaran?: string;
  assignments: ReadonlyArray<Record<string, unknown>>;
  idGuruAkun: string;
  semuaGuru: boolean;
}): boolean {
  if (input.semuaGuru) return true;
  const guru = input.idGuruAkun.trim();
  const mapel = input.idMapel.trim();
  const rombel = input.idRombel.trim();
  const ta = (input.idTahunAjaran ?? "").trim();
  if (!guru || !mapel || !rombel) return false;
  return input.assignments.some((row) => {
    if (String(row.id_guru ?? "").trim() !== guru) return false;
    if (String(row.id_mapel ?? "").trim() !== mapel) return false;
    if (String(row.id_rombel ?? "").trim() !== rombel) return false;
    const tugasTa = String(row.id_tahun_ajaran ?? "").trim();
    if (ta && tugasTa && tugasTa !== ta) return false;
    return true;
  });
}

/**
 * Penjelasan diagnostik spesifik ketika daftar rombel / mapel penilaian kosong,
 * agar guru/admin langsung tahu bagian mana yang belum dilengkapi.
 */
export function diagnostikKosongPenilaian(input: {
  semuaGuru: boolean;
  idGuruAkun: string;
  jumlahPenugasanTahunIni: number;
  jumlahRombelTahunIni: number;
  namaMapelTerpilih?: string;
}): string {
  if (!input.semuaGuru && !input.idGuruAkun.trim()) {
    return "Akun login ini belum ditautkan ke data personil Guru di menu Operator (kolom personil/karyawan), sehingga sistem belum bisa membaca penugasan mapel Anda.";
  }
  if (input.jumlahRombelTahunIni === 0) {
    return "Belum ada data Rombel/Kelas pada tahun ajaran terpilih. Tambahkan rombel terlebih dahulu di menu Akademik -> Rombel / Kelas.";
  }
  if (!input.semuaGuru && input.jumlahPenugasanTahunIni === 0) {
    return "Anda belum memiliki Penugasan Guru di tahun ajaran terpilih. Minta Admin Kurikulum menambahkannya di menu Akademik -> Penugasan Guru.";
  }
  if (input.namaMapelTerpilih?.trim()) {
    return `Anda belum ditugaskan mengajar mata pelajaran ${input.namaMapelTerpilih.trim()} di rombel mana pun pada tahun ajaran ini.`;
  }
  return "Tidak ada rombel yang tersedia untuk mapel & tahun ajaran ini.";
}

export interface KelompokKelasRombel {
  kunci: string;
  tingkat: string;
  labelKelas: string;
  rombel: Record<string, unknown>[];
}

export interface KelompokUnitRombel {
  kunci: string;
  namaUnit: string;
  kelas: KelompokKelasRombel[];
  semuaIds: string[];
}

/**
 * Kelompokkan rombel secara bertingkat (Unit/Jenjang -> Kelas/Tingkat -> Rombel)
 * dan saring opsional berdasarkan kata kunci pencarian (nama unit, tingkat, atau nama rombel).
 */
export function kelompokkanRombelPerUnitDanKelas(
  rombelList: ReadonlyArray<Record<string, unknown>>,
  kataCari = "",
): KelompokUnitRombel[] {
  const cari = kataCari.trim().toLowerCase();
  const tersaring = rombelList.filter((rom) => {
    const idRombel = String(rom.id_rombel ?? "").trim();
    if (!idRombel) return false;
    if (!cari) return true;
    const namaRombel = String(rom.nama_rombel ?? "").toLowerCase();
    const tingkat = String(rom.tingkat ?? "")
      .trim()
      .toLowerCase();
    const namaUnit = String(rom.nama_unit ?? "")
      .trim()
      .toLowerCase();
    return (
      namaRombel.includes(cari) ||
      tingkat.includes(cari) ||
      (tingkat ? `kelas ${tingkat}`.includes(cari) : false) ||
      namaUnit.includes(cari)
    );
  });

  if (tersaring.length === 0) return [];

  const adaUnitBernama = tersaring.some(
    (rom) => String(rom.nama_unit ?? "").trim() !== "",
  );

  const perUnit = new Map<
    string,
    {
      namaUnit: string;
      punyaNama: boolean;
      perKelas: Map<string, Record<string, unknown>[]>;
    }
  >();

  for (const rom of tersaring) {
    const namaUnitAsli = String(rom.nama_unit ?? "").trim();
    const idUnitAsli = String(rom.id_unit ?? "").trim();
    const unitKey = adaUnitBernama
      ? namaUnitAsli
        ? `unit:${idUnitAsli || namaUnitAsli.toLowerCase()}`
        : "unit:__tanpa__"
      : "unit:__semua__";
    const namaUnit = adaUnitBernama ? namaUnitAsli || "Umum / Tanpa Unit" : "";

    let grupUnit = perUnit.get(unitKey);
    if (!grupUnit) {
      grupUnit = {
        namaUnit,
        punyaNama: Boolean(namaUnitAsli),
        perKelas: new Map(),
      };
      perUnit.set(unitKey, grupUnit);
    }

    const tingkat = String(rom.tingkat ?? "").trim();
    const daftarKelas = grupUnit.perKelas.get(tingkat) ?? [];
    daftarKelas.push(rom);
    grupUnit.perKelas.set(tingkat, daftarKelas);
  }

  return [...perUnit.entries()]
    .sort(([, a], [, b]) => {
      if (a.punyaNama !== b.punyaNama) return a.punyaNama ? -1 : 1;
      return a.namaUnit.localeCompare(b.namaUnit, "id", { numeric: true });
    })
    .map(([unitKey, grupUnit]) => {
      const kelas: KelompokKelasRombel[] = [...grupUnit.perKelas.entries()]
        .sort(([a], [b]) => a.localeCompare(b, "id", { numeric: true }))
        .map(([tingkat, daftar]) => {
          const terurut = [...daftar].sort((a, b) =>
            String(a.nama_rombel ?? "").localeCompare(
              String(b.nama_rombel ?? ""),
              "id",
              { numeric: true },
            ),
          );
          return {
            kunci: `${unitKey}::${tingkat}`,
            tingkat,
            labelKelas: tingkat ? `Kelas ${tingkat}` : "Tanpa tingkat",
            rombel: terurut,
          };
        });

      const semuaIds = kelas.flatMap((k) =>
        k.rombel.map((r) => String(r.id_rombel ?? "").trim()).filter(Boolean),
      );

      return {
        kunci: unitKey,
        namaUnit: grupUnit.namaUnit,
        kelas,
        semuaIds,
      };
    });
}
