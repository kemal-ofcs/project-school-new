import type { IconName } from "@/components/ui/Icon";

export type TabNilai =
  | "penilaian"
  | "master-tp"
  | "kokurikuler"
  | "non-intra"
  | "rekap"
  | "rekap-wali"
  | "jembatan-erapor"
  | "pengaturan";

export type SubTabPenilaian = "sumatif" | "formatif" | "deskripsi";
export type ModeSumatif = "daftar" | "grid";

export type DomainNilaiKunci =
  | "penilaian-tp"
  | "non-intra"
  | "rapor-rekap"
  | "pengaturan";

export interface DefinisiTabNilai {
  kunci: TabNilai;
  label: string;
  ringkas: string;
}

export interface DefinisiDomainNilai {
  kunci: DomainNilaiKunci;
  label: string;
  ikon: IconName;
  tabs: readonly DefinisiTabNilai[];
}

export const DOMAIN_NILAI: readonly DefinisiDomainNilai[] = [
  {
    kunci: "penilaian-tp",
    label: "Penilaian & TP",
    ikon: "edit",
    tabs: [
      {
        kunci: "penilaian",
        label: "Penilaian",
        ringkas: "Input sumatif, formatif TP, dan nilai akhir per mapel",
      },
      {
        kunci: "master-tp",
        label: "Master TP",
        ringkas: "Daftar tujuan pembelajaran per mapel & semester",
      },
    ],
  },
  {
    kunci: "non-intra",
    label: "Non-Intrakurikuler",
    ikon: "users",
    tabs: [
      {
        kunci: "kokurikuler",
        label: "Kokurikuler / P5",
        ringkas: "Projek kokurikuler dan capaian dimensi profil",
      },
      {
        kunci: "non-intra",
        label: "Ekskul & Khusus Jenjang",
        ringkas: "Ekstrakurikuler, prestasi, PKL SMK, dan fisik SD",
      },
    ],
  },
  {
    kunci: "rapor-rekap",
    label: "Rapor & Rekap",
    ikon: "document",
    tabs: [
      {
        kunci: "rekap",
        label: "Rekap Nilai Akhir",
        ringkas: "Rekap bobot nilai akhir per rombel & mata pelajaran",
      },
      {
        kunci: "rekap-wali",
        label: "Rekap Wali & Rapor Beku",
        ringkas: "Catatan wali kelas, keputusan, dan pembekuan rapor",
      },
      {
        kunci: "jembatan-erapor",
        label: "e-Rapor & Cetak",
        ringkas: "Ekspor Excel Dapodik/e-Rapor dan cetak PDF resmi",
      },
    ],
  },
  {
    kunci: "pengaturan",
    label: "Pengaturan",
    ikon: "settings",
    tabs: [
      {
        kunci: "pengaturan",
        label: "Pengaturan Nilai",
        ringkas: "Jenis penilaian, bobot kehadiran, dan identitas rapor",
      },
    ],
  },
];

export interface FilterKontekstualNilai {
  tahunAjaran: boolean;
  semester: boolean;
  rombel: boolean;
  mapel: boolean;
  jenisPenilaian: boolean;
}

/**
 * Menentukan filter mana yang relevan untuk tab/sub-tab/mode aktif
 * agar baris filter tetap ringkas dan kontekstual.
 */
export function filterKontekstualUntukTab(
  tab: TabNilai,
  subTab: SubTabPenilaian = "sumatif",
  modeSumatif: ModeSumatif = "daftar",
): FilterKontekstualNilai {
  if (tab === "pengaturan") {
    return {
      tahunAjaran: false,
      semester: false,
      rombel: false,
      mapel: false,
      jenisPenilaian: false,
    };
  }
  if (tab === "master-tp") {
    return {
      tahunAjaran: true,
      semester: true,
      rombel: false,
      mapel: true,
      jenisPenilaian: false,
    };
  }
  if (
    tab === "kokurikuler" ||
    tab === "non-intra" ||
    tab === "rekap-wali" ||
    tab === "jembatan-erapor"
  ) {
    return {
      tahunAjaran: true,
      semester: true,
      rombel: true,
      mapel: false,
      jenisPenilaian: false,
    };
  }
  if (tab === "rekap") {
    return {
      tahunAjaran: true,
      semester: true,
      rombel: true,
      mapel: true,
      jenisPenilaian: false,
    };
  }
  // tab === "penilaian"
  return {
    tahunAjaran: true,
    semester: true,
    rombel: true,
    mapel: true,
    jenisPenilaian: subTab === "sumatif" && modeSumatif === "daftar",
  };
}

export function jumlahFilterAktif(filter: FilterKontekstualNilai): number {
  return (
    Number(filter.tahunAjaran) +
    Number(filter.semester) +
    Number(filter.rombel) +
    Number(filter.mapel) +
    Number(filter.jenisPenilaian)
  );
}
