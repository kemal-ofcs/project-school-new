/**
 * Engine Pra-Validasi (Pre-flight Check) Rapor & Ekspor e-Rapor (Fase 3A, FR-25),
 * cermin `desktop/rapor_preflight.rs`.
 *
 * Setiap aturan dan kode pesan di berkas ini wajib identik dengan pasangan
 * Rust-nya dan diuji memakai vektor kembar.
 */

export type PreflightMode = "pembekuan" | "ekspor";

export type KodeErrorPreflight =
  | "JENJANG_BELUM_DIATUR"
  | "NISN_TIDAK_VALID"
  | "NILAI_DI_LUAR_RENTANG"
  | "NILAI_MAPEL_WAJIB_KOSONG"
  | "DESKRIPSI_MELEBIHI_BATAS"
  | "LEGER_KEHADIRAN_BELUM_BEKU"
  | "KEPUTUSAN_GENAP_KOSONG";

export type KodePeringatanPreflight =
  | "EKSKUL_KOSONG"
  | "CATATAN_WALI_KOSONG"
  | "FORMATIF_TP_BELUM_DINILAI"
  | "MAPEL_TANPA_STS_SAS"
  | "MAPEL_BELUM_MAPPING_DAPODIK"
  | "SEMESTER_ID_TIDAK_TERDETEKSI";

export interface PreflightItem<K extends string = string> {
  kode: K;
  pesan: string;
  jumlah: number;
  detail: string[];
}

export interface PreflightRaporInput {
  mode: PreflightMode;
  jenjang: string | null | undefined;
  semester: string;
  maks_karakter_deskripsi: number;
  siswa: ReadonlyArray<{
    id_siswa: string;
    nama_lengkap: string;
    nisn: string | null | undefined;
  }>;
  mapel_wajib_ids: readonly string[];
  nilai_siswa: ReadonlyArray<{
    id_mapel: string;
    id_siswa: string;
    nilai_akhir: number | null | undefined;
  }>;
  deskripsi: ReadonlyArray<{
    id_mapel: string;
    id_siswa: string;
    deskripsi_tertinggi: string | null | undefined;
    deskripsi_terendah: string | null | undefined;
  }>;
  leger_kehadiran_tersedia: boolean;
  keputusan_siswa_ids: readonly string[];
  ekskul_siswa_ids: readonly string[];
  catatan_wali_terisi_ids: readonly string[];
  total_tp_aktif: number;
  total_tp_formatif_terisi: number;
  mapel_tanpa_sts_sas: readonly string[];
  nama_tahun?: string | null;
  mapel_belum_mapping_dapodik?: readonly string[];
}

export interface HasilPreflightRapor {
  lolos: boolean;
  errors: PreflightItem<KodeErrorPreflight>[];
  warnings: PreflightItem<KodePeringatanPreflight>[];
}

function isNisnValid(raw: string | null | undefined): boolean {
  const bersih = (raw ?? "").trim();
  return /^\d{10}$/.test(bersih);
}

/** Cermin `validasi_preflight_rapor` di `desktop/rapor_preflight.rs`. */
export function validasiPreflightRapor(
  input: PreflightRaporInput,
): HasilPreflightRapor {
  const errors: PreflightItem<KodeErrorPreflight>[] = [];
  const warnings: PreflightItem<KodePeringatanPreflight>[] = [];

  const jenjangBersih = (input.jenjang ?? "").trim();
  if (!jenjangBersih) {
    errors.push({
      kode: "JENJANG_BELUM_DIATUR",
      pesan:
        "Jenjang unit pendidikan belum diatur. Lengkapi jenjang unit di menu Akademik.",
      jumlah: 1,
      detail: [],
    });
  }

  const nisnInvalid = input.siswa.filter((s) => !isNisnValid(s.nisn));
  if (nisnInvalid.length > 0) {
    errors.push({
      kode: "NISN_TIDAK_VALID",
      pesan: `${nisnInvalid.length} siswa memiliki NISN kosong atau bukan 10 digit angka.`,
      jumlah: nisnInvalid.length,
      detail: nisnInvalid.slice(0, 10).map((s) => s.nama_lengkap),
    });
  }

  const nilaiLuarRentang = input.nilai_siswa.filter(
    (n) =>
      n.nilai_akhir !== null &&
      n.nilai_akhir !== undefined &&
      (!Number.isFinite(n.nilai_akhir) ||
        n.nilai_akhir < 0 ||
        n.nilai_akhir > 100),
  );
  if (nilaiLuarRentang.length > 0) {
    errors.push({
      kode: "NILAI_DI_LUAR_RENTANG",
      pesan: `${nilaiLuarRentang.length} nilai akhir berada di luar rentang 0-100.`,
      jumlah: nilaiLuarRentang.length,
      detail: nilaiLuarRentang
        .slice(0, 10)
        .map((n) => `${n.id_mapel}:${n.id_siswa}`),
    });
  }

  const nilaiTerisiSet = new Set<string>();
  for (const n of input.nilai_siswa) {
    if (n.nilai_akhir !== null && n.nilai_akhir !== undefined) {
      nilaiTerisiSet.add(`${n.id_mapel}|${n.id_siswa}`);
    }
  }
  const mapelWajibKosong: string[] = [];
  for (const idMapel of input.mapel_wajib_ids) {
    for (const s of input.siswa) {
      if (!nilaiTerisiSet.has(`${idMapel}|${s.id_siswa}`)) {
        mapelWajibKosong.push(`${idMapel}:${s.nama_lengkap}`);
      }
    }
  }
  if (mapelWajibKosong.length > 0) {
    errors.push({
      kode: "NILAI_MAPEL_WAJIB_KOSONG",
      pesan: `${mapelWajibKosong.length} pasangan siswa dan mapel wajib belum memiliki nilai akhir.`,
      jumlah: mapelWajibKosong.length,
      detail: mapelWajibKosong.slice(0, 10),
    });
  }

  const batasKarakter = Math.max(1, input.maks_karakter_deskripsi);
  const deskripsiPanjang: string[] = [];
  for (const d of input.deskripsi) {
    const p1 = Array.from(d.deskripsi_tertinggi ?? "").length;
    const p2 = Array.from(d.deskripsi_terendah ?? "").length;
    if (p1 > batasKarakter || p2 > batasKarakter) {
      deskripsiPanjang.push(`${d.id_mapel}:${d.id_siswa}`);
    }
  }
  if (deskripsiPanjang.length > 0) {
    errors.push({
      kode: "DESKRIPSI_MELEBIHI_BATAS",
      pesan: `${deskripsiPanjang.length} deskripsi capaian melebihi batas ${batasKarakter} karakter.`,
      jumlah: deskripsiPanjang.length,
      detail: deskripsiPanjang.slice(0, 10),
    });
  }

  if (input.mode === "pembekuan" && !input.leger_kehadiran_tersedia) {
    errors.push({
      kode: "LEGER_KEHADIRAN_BELUM_BEKU",
      pesan:
        "Leger Kehadiran beku belum tersedia. Bekukan kehadiran di /leger-kehadiran terlebih dahulu.",
      jumlah: 1,
      detail: [],
    });
  }

  if (input.mode === "pembekuan" && input.semester === "Genap") {
    const kepSet = new Set(input.keputusan_siswa_ids);
    const belumKeputusan = input.siswa.filter((s) => !kepSet.has(s.id_siswa));
    if (belumKeputusan.length > 0) {
      errors.push({
        kode: "KEPUTUSAN_GENAP_KOSONG",
        pesan: `${belumKeputusan.length} siswa belum memiliki keputusan kenaikan kelas/kelulusan semester Genap.`,
        jumlah: belumKeputusan.length,
        detail: belumKeputusan.slice(0, 10).map((s) => s.nama_lengkap),
      });
    }
  }

  // Peringatan (tidak memblokir)
  const ekskulSet = new Set(input.ekskul_siswa_ids);
  const tanpaEkskul = input.siswa.filter((s) => !ekskulSet.has(s.id_siswa));
  if (tanpaEkskul.length > 0) {
    warnings.push({
      kode: "EKSKUL_KOSONG",
      pesan: `${tanpaEkskul.length} siswa belum memiliki nilai ekstrakurikuler.`,
      jumlah: tanpaEkskul.length,
      detail: tanpaEkskul.slice(0, 10).map((s) => s.nama_lengkap),
    });
  }

  const catatanSet = new Set(input.catatan_wali_terisi_ids);
  const tanpaCatatan = input.siswa.filter((s) => !catatanSet.has(s.id_siswa));
  if (tanpaCatatan.length > 0) {
    warnings.push({
      kode: "CATATAN_WALI_KOSONG",
      pesan: `${tanpaCatatan.length} siswa belum memiliki catatan wali kelas.`,
      jumlah: tanpaCatatan.length,
      detail: tanpaCatatan.slice(0, 10).map((s) => s.nama_lengkap),
    });
  }

  if (
    input.total_tp_aktif > 0 &&
    input.total_tp_formatif_terisi < input.total_tp_aktif
  ) {
    const kurang = input.total_tp_aktif - input.total_tp_formatif_terisi;
    warnings.push({
      kode: "FORMATIF_TP_BELUM_DINILAI",
      pesan: `${kurang} TP aktif belum memiliki ceklis penilaian formatif.`,
      jumlah: kurang,
      detail: [],
    });
  }

  if (input.mapel_tanpa_sts_sas.length > 0) {
    warnings.push({
      kode: "MAPEL_TANPA_STS_SAS",
      pesan: `${input.mapel_tanpa_sts_sas.length} mata pelajaran belum memiliki komponen STS atau SAS.`,
      jumlah: input.mapel_tanpa_sts_sas.length,
      detail: input.mapel_tanpa_sts_sas.slice(0, 10),
    });
  }

  const belumDapodik = input.mapel_belum_mapping_dapodik ?? [];
  if (belumDapodik.length > 0) {
    warnings.push({
      kode: "MAPEL_BELUM_MAPPING_DAPODIK",
      pesan: `${belumDapodik.length} mata pelajaran belum memiliki kode atau nama baku Dapodik.`,
      jumlah: belumDapodik.length,
      detail: belumDapodik.slice(0, 10),
    });
  }

  if (input.nama_tahun !== undefined && input.nama_tahun !== null) {
    const match = /(\d{4})/.exec(input.nama_tahun.trim());
    if (!match) {
      warnings.push({
        kode: "SEMESTER_ID_TIDAK_TERDETEKSI",
        pesan:
          "Format tahun ajaran belum memuat 4 digit tahun awal sehingga Semester ID Dapodik tidak dapat diturunkan.",
        jumlah: 1,
        detail: [input.nama_tahun],
      });
    }
  }

  return {
    lolos: errors.length === 0,
    errors,
    warnings,
  };
}
