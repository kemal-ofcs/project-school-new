import type { IconName } from "@/components/ui/Icon";
import type { PermissionKey } from "@/lib/rbac/catalog";
import type { StatTone } from "@/lib/utils/stat-card";
import {
  type ItemPengingat,
  KEJADIAN_PENGINGAT,
  type KejadianPengingat,
} from "@/lib/validations/hr-pengingat";
import { IZIN_LIHAT_REIMBURSE } from "@/lib/validations/hr-reimburse";
import type { PegawaiKepegawaian } from "@/lib/validations/hris";

export type TabKepegawaian =
  | "daftar"
  | "struktur"
  | "organisasi"
  | "kontrak"
  | "surat"
  | "reimburse"
  | "keluar"
  | "beban"
  | "tugas"
  | "ptk"
  | "rekrutmen"
  | "pelatihan"
  | "kinerja";

export type DomainKepegawaian =
  | "direktori"
  | "administrasi"
  | "akademik"
  | "pengembangan";

export type FilterStatusKpi = "" | "tetap" | "kontrak";

export interface DefinisiTab {
  kunci: TabKepegawaian;
  label: string;
  ringkas: string;
  syaratIzin?: readonly PermissionKey[];
  modeIzin?: "semua" | "salah_satu";
}

export interface DefinisiDomain {
  kunci: DomainKepegawaian;
  label: string;
  ikon: IconName;
  tabs: readonly DefinisiTab[];
}

export interface RingkasanKpiPegawai {
  totalAktif: number;
  guruAktif: number;
  tendikAktif: number;
  nonaktif: number;
  tetapAktif: number;
  kontrakAktif: number;
}

export interface KelompokPengingatPrioritas {
  kejadian: KejadianPengingat;
  label: string;
  tujuan: { tab: TabKepegawaian } | { href: string };
  ikon: IconName;
  nada: Exclude<StatTone, "clean">;
  daftar: ItemPengingat[];
}

export const DOMAIN_KEPEGAWAIAN: readonly DefinisiDomain[] = [
  {
    kunci: "direktori",
    label: "Direktori & Organisasi",
    ikon: "users",
    tabs: [
      {
        kunci: "daftar",
        label: "Daftar",
        ringkas: "Direktori pegawai",
      },
      {
        kunci: "struktur",
        label: "Struktur",
        ringkas: "Bagan atasan & bagian",
      },
      {
        kunci: "organisasi",
        label: "Organisasi",
        ringkas: "Master bagian, jabatan & aturan",
      },
    ],
  },
  {
    kunci: "administrasi",
    label: "Kontrak & Administrasi",
    ikon: "document",
    tabs: [
      {
        kunci: "kontrak",
        label: "Kontrak",
        ringkas: "Status & riwayat kontrak",
      },
      {
        kunci: "surat",
        label: "Surat",
        ringkas: "Cetak SK & surat tugas",
        syaratIzin: ["hr.duty.manage"],
        modeIzin: "salah_satu",
      },
      {
        kunci: "reimburse",
        label: "Reimbursement",
        ringkas: "Klaim biaya pegawai",
        syaratIzin: [...IZIN_LIHAT_REIMBURSE, "hr.reimburse.submit"],
        modeIzin: "salah_satu",
      },
      {
        kunci: "keluar",
        label: "Keluar",
        ringkas: "Proses offboarding",
        syaratIzin: ["hr.offboard.view", "hr.offboard.manage"],
        modeIzin: "salah_satu",
      },
    ],
  },
  {
    kunci: "akademik",
    label: "Akademik & PTK",
    ikon: "calendar",
    tabs: [
      {
        kunci: "beban",
        label: "Beban Mengajar",
        ringkas: "Jam mengajar guru",
        syaratIzin: ["teachers.view"],
        modeIzin: "salah_satu",
      },
      {
        kunci: "tugas",
        label: "Tugas Tambahan",
        ringkas: "Penugasan struktural & sekolah",
      },
      {
        kunci: "ptk",
        label: "Laporan PTK",
        ringkas: "Rekap pendidik & tenaga kependidikan",
        syaratIzin: ["teachers.view"],
        modeIzin: "salah_satu",
      },
    ],
  },
  {
    kunci: "pengembangan",
    label: "Pengembangan SDM",
    ikon: "dashboard",
    tabs: [
      {
        kunci: "rekrutmen",
        label: "Rekrutmen",
        ringkas: "Lowongan & pelamar",
        syaratIzin: ["hr.recruit.view", "hr.recruit.manage"],
        modeIzin: "salah_satu",
      },
      {
        kunci: "pelatihan",
        label: "Pelatihan",
        ringkas: "Diklat & sertifikat",
        syaratIzin: ["hr.training.view", "hr.training.manage"],
        modeIzin: "salah_satu",
      },
      {
        kunci: "kinerja",
        label: "Kinerja",
        ringkas: "Penilaian kinerja",
        syaratIzin: [
          "hr.performance.view",
          "hr.performance.assess",
          "hr.performance.finalize",
          "hr.performance.config",
        ],
        modeIzin: "salah_satu",
      },
    ],
  },
];

const PETA_KEJADIAN: Record<
  KejadianPengingat,
  {
    label: string;
    tujuan: { tab: TabKepegawaian } | { href: string };
    ikon: IconName;
    nadaDasar: Exclude<StatTone, "clean">;
  }
> = {
  kontrak_berakhir: {
    label: "Kontrak GTT/PTT berakhir",
    tujuan: { tab: "kontrak" },
    ikon: "document",
    nadaDasar: "amber",
  },
  percobaan_berakhir: {
    label: "Masa percobaan berakhir",
    tujuan: { tab: "kontrak" },
    ikon: "clock",
    nadaDasar: "amber",
  },
  kgb: {
    label: "Kenaikan gaji berkala",
    tujuan: { tab: "kontrak" },
    ikon: "calendar",
    nadaDasar: "sky",
  },
  pensiun: {
    label: "Memasuki usia pensiun",
    tujuan: { tab: "daftar" },
    ikon: "users",
    nadaDasar: "amber",
  },
  dokumen_kedaluwarsa: {
    label: "Dokumen kedaluwarsa",
    tujuan: { tab: "daftar" },
    ikon: "document",
    nadaDasar: "amber",
  },
  sp_berakhir: {
    label: "Masa SP berakhir",
    tujuan: { tab: "daftar" },
    ikon: "alert",
    nadaDasar: "amber",
  },
  pengajuan_menunggu: {
    label: "Pengajuan menunggu > 2 hari",
    tujuan: { href: "/pengajuan" },
    ikon: "clock",
    nadaDasar: "amber",
  },
  jp_tanpa_penanganan: {
    label: "Jam pelajaran tanpa penanganan",
    tujuan: { href: "/jam-kosong" },
    ikon: "alert",
    nadaDasar: "rose",
  },
  sk_pembagian_tugas: {
    label: "SK pembagian tugas semester baru",
    tujuan: { tab: "surat" },
    ikon: "document",
    nadaDasar: "sky",
  },
};

const POLA_ID_INTERNAL = /^ptk_[0-9a-f]{12,}$/i;
const STATUS_TETAP = new Set(["GTY", "PTY", "PNS", "PPPK"]);
const STATUS_KONTRAK = new Set(["GTT", "PTT", "HONORER"]);
const BOBOT_NADA: Record<Exclude<StatTone, "clean">, number> = {
  rose: 0,
  amber: 1,
  sky: 2,
  emerald: 3,
  cyan: 4,
  violet: 5,
};

function tabDiizinkan(
  tab: DefinisiTab,
  bolehIzin: (izin: PermissionKey) => boolean,
): boolean {
  if (!tab.syaratIzin || tab.syaratIzin.length === 0) return true;
  if (tab.modeIzin === "semua") return tab.syaratIzin.every(bolehIzin);
  return tab.syaratIzin.some(bolehIzin);
}

/** Saring sub-menu menurut izin sesi dan buang domain yang menjadi kosong. */
export function saringDomain(
  bolehIzin: (izin: PermissionKey) => boolean,
): DefinisiDomain[] {
  return DOMAIN_KEPEGAWAIAN.map((domain) => ({
    ...domain,
    tabs: domain.tabs.filter((tab) => tabDiizinkan(tab, bolehIzin)),
  })).filter((domain) => domain.tabs.length > 0);
}

/** Daftar datar seluruh kunci tab yang sah bagi sesi. */
export function semuaTabSah(
  domains: readonly DefinisiDomain[],
): TabKepegawaian[] {
  return domains.flatMap((domain) => domain.tabs.map((tab) => tab.kunci));
}

/** Validasi kandidat `?section=` terhadap izin sesi; jatuh ke tab sah pertama. */
export function resolusiTab(
  kandidat: string | null | undefined,
  tabSah: readonly TabKepegawaian[],
): TabKepegawaian {
  if (kandidat && tabSah.includes(kandidat as TabKepegawaian)) {
    return kandidat as TabKepegawaian;
  }
  return tabSah[0] ?? "daftar";
}

/** Domain induk dari suatu tab kepegawaian. */
export function domainDariTab(tab: TabKepegawaian): DomainKepegawaian {
  const ketemu = DOMAIN_KEPEGAWAIAN.find((domain) =>
    domain.tabs.some((t) => t.kunci === tab),
  );
  return ketemu?.kunci ?? "direktori";
}

/** Hitung badge pengingat per sub-tab dan agregasikan ke domain induknya. */
export function hitungBadgePengingat(items: readonly ItemPengingat[]): {
  perTab: Partial<Record<TabKepegawaian, number>>;
  perDomain: Partial<Record<DomainKepegawaian, number>>;
} {
  const perTab: Partial<Record<TabKepegawaian, number>> = {};
  const perDomain: Partial<Record<DomainKepegawaian, number>> = {};

  for (const item of items) {
    const tujuan = PETA_KEJADIAN[item.kejadian]?.tujuan;
    if (!tujuan || !("tab" in tujuan)) continue;
    const tab = tujuan.tab;
    const domain = domainDariTab(tab);
    perTab[tab] = (perTab[tab] ?? 0) + 1;
    perDomain[domain] = (perDomain[domain] ?? 0) + 1;
  }

  return { perTab, perDomain };
}

/** Sembunyikan ID internal (`ptk_...` atau sama dengan `id_unik`) dari UI. */
export function kodeTerbaca(
  pegawai: Pick<PegawaiKepegawaian, "id_unik" | "kode_karyawan">,
): string {
  const kode = pegawai.kode_karyawan.trim();
  if (!kode) return "";
  if (kode === pegawai.id_unik.trim()) return "";
  if (POLA_ID_INTERNAL.test(kode)) return "";
  return kode;
}

/** Kelompokkan status kepegawaian untuk KPI dan quick-filter. */
export function kelompokStatusKepegawaian(
  status: string,
): "tetap" | "kontrak" | "lainnya" {
  const normal = status.trim().toUpperCase();
  if (STATUS_TETAP.has(normal)) return "tetap";
  if (STATUS_KONTRAK.has(normal)) return "kontrak";
  return "lainnya";
}

/** Hitung metrik KPI ringkas pegawai aktif & nonaktif. */
export function ringkasKpiPegawai(
  pegawai: readonly PegawaiKepegawaian[],
): RingkasanKpiPegawai {
  let totalAktif = 0;
  let guruAktif = 0;
  let tendikAktif = 0;
  let nonaktif = 0;
  let tetapAktif = 0;
  let kontrakAktif = 0;

  for (const p of pegawai) {
    if (p.status_aktif !== "Aktif") {
      nonaktif += 1;
      continue;
    }
    totalAktif += 1;
    if (p.kelompok === "Guru") guruAktif += 1;
    else tendikAktif += 1;

    const kelompok = kelompokStatusKepegawaian(p.status_kepegawaian);
    if (kelompok === "tetap") tetapAktif += 1;
    else if (kelompok === "kontrak") kontrakAktif += 1;
  }

  return {
    totalAktif,
    guruAktif,
    tendikAktif,
    nonaktif,
    tetapAktif,
    kontrakAktif,
  };
}

function nadaKelompok(
  kejadian: KejadianPengingat,
  daftar: readonly ItemPengingat[],
): Exclude<StatTone, "clean"> {
  if (kejadian === "jp_tanpa_penanganan") return "rose";
  if (kejadian === "pengajuan_menunggu") {
    return daftar.some((i) => -i.sisa > 5) ? "rose" : "amber";
  }
  if (
    kejadian === "kontrak_berakhir" ||
    kejadian === "percobaan_berakhir" ||
    kejadian === "dokumen_kedaluwarsa" ||
    kejadian === "sp_berakhir"
  ) {
    return daftar.some((i) => i.sisa <= 0) ? "rose" : "amber";
  }
  return PETA_KEJADIAN[kejadian].nadaDasar;
}

/** Kelompokkan pengingat dan urutkan menurut urgensi (`rose` > `amber` > `sky`). */
export function prioritasPengingat(
  items: readonly ItemPengingat[],
): KelompokPengingatPrioritas[] {
  const urutan = (k: KejadianPengingat) => KEJADIAN_PENGINGAT.indexOf(k);
  return KEJADIAN_PENGINGAT.map((kejadian) => {
    const daftar = items.filter((i) => i.kejadian === kejadian);
    if (daftar.length === 0) return null;
    const meta = PETA_KEJADIAN[kejadian];
    return {
      kejadian,
      label: meta.label,
      tujuan: meta.tujuan,
      ikon: meta.ikon,
      nada: nadaKelompok(kejadian, daftar),
      daftar,
    } satisfies KelompokPengingatPrioritas;
  })
    .filter((k): k is KelompokPengingatPrioritas => k !== null)
    .sort(
      (a, b) =>
        BOBOT_NADA[a.nada] - BOBOT_NADA[b.nada] ||
        urutan(a.kejadian) - urutan(b.kejadian),
    );
}

/** Label waktu ringkas untuk satu item pengingat. */
export function formatWaktuPengingat(item: ItemPengingat): string {
  if (item.kejadian === "pengajuan_menunggu") {
    return `menunggu ${-item.sisa} hari`;
  }
  if (item.kejadian === "jp_tanpa_penanganan") return "";
  if (item.sisa === 0) return "hari ini";
  return item.sisa > 0 ? `${item.sisa} hari lagi` : `lewat ${-item.sisa} hari`;
}

/** Ringkasan satu baris untuk kartu alert dan modal "Lihat semua". */
export function ringkasanItemPengingat(item: ItemPengingat): string {
  const nama =
    item.kejadian === "sk_pembagian_tugas"
      ? [item.keterangan, item.unit].filter(Boolean).join(" · ")
      : [item.nama, item.keterangan].filter(Boolean).join(" · ");
  const kapan = formatWaktuPengingat(item);
  return kapan ? `${nama} — ${kapan}` : nama;
}

/** Gabungkan bagian & jabatan tanpa mengulang kata bagian bila sudah termuat di jabatan. */
export function labelPenempatan(
  pegawai: Pick<PegawaiKepegawaian, "divisi" | "jabatan_status">,
): string {
  const divisi = pegawai.divisi.trim();
  const jabatan = pegawai.jabatan_status.trim();
  if (!divisi) return jabatan;
  if (!jabatan) return divisi;
  if (jabatan.toLowerCase().includes(divisi.toLowerCase())) return jabatan;
  return `${divisi} · ${jabatan}`;
}
