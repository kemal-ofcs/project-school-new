import { describe, expect, test } from "bun:test";
import type { PermissionKey } from "@/lib/rbac/catalog";
import type { ItemPengingat } from "@/lib/validations/hr-pengingat";
import type { PegawaiKepegawaian } from "@/lib/validations/hris";
import {
  DOMAIN_KEPEGAWAIAN,
  domainDariTab,
  hitungBadgePengingat,
  kelompokStatusKepegawaian,
  kodeTerbaca,
  labelPenempatan,
  prioritasPengingat,
  resolusiTab,
  ringkasKpiPegawai,
  saringDomain,
  semuaTabSah,
  type TabKepegawaian,
} from "./navigasiKepegawaian";

const PEGAWAI_CONTOH = (
  ubah: Partial<PegawaiKepegawaian>,
): PegawaiKepegawaian => ({
  id_unik: "pg-1",
  kode_karyawan: "K001",
  nama: "Budi Santoso",
  unit: "SMP",
  divisi: "Akademik",
  id_bagian: "bag-1",
  id_jabatan: "jab-1",
  jabatan_status: "Guru Mapel",
  id_atasan: "",
  status_aktif: "Aktif",
  tmt: "2020-07-01",
  kelompok: "Guru",
  status_kepegawaian: "GTY",
  ...ubah,
});

const ITEM_PENGINGAT = (ubah: Partial<ItemPengingat>): ItemPengingat => ({
  kejadian: "kontrak_berakhir",
  id_karyawan: "pg-1",
  nama: "Budi Santoso",
  jabatan: "Guru Mapel",
  unit: "SMP",
  tanggal: "2026-12-01",
  sisa: 5,
  kunci: "ktr:1",
  keterangan: "",
  izin: "",
  ...ubah,
});

describe("DOMAIN_KEPEGAWAIAN & RBAC", () => {
  test("memuat tepat 13 tab unik dalam 4 domain", () => {
    expect(DOMAIN_KEPEGAWAIAN).toHaveLength(4);
    const semua = DOMAIN_KEPEGAWAIAN.flatMap((d) => d.tabs.map((t) => t.kunci));
    expect(semua).toHaveLength(13);
    expect(new Set(semua).size).toBe(13);
    expect([...new Set(semua)].sort()).toEqual(
      (
        [
          "beban",
          "daftar",
          "keluar",
          "kinerja",
          "kontrak",
          "organisasi",
          "pelatihan",
          "ptk",
          "reimburse",
          "rekrutmen",
          "struktur",
          "surat",
          "tugas",
        ] as TabKepegawaian[]
      ).sort(),
    );
  });

  test("saringDomain menyembunyikan tab terlarang dan domain kosong", () => {
    const izinSet = new Set<PermissionKey>(["employees.view"]);
    const hasil = saringDomain((izin) => izinSet.has(izin));
    const tabSah = semuaTabSah(hasil);

    expect(hasil.some((d) => d.kunci === "pengembangan")).toBe(false);
    expect(tabSah).toContain("daftar");
    expect(tabSah).toContain("struktur");
    expect(tabSah).toContain("organisasi");
    expect(tabSah).toContain("kontrak");
    expect(tabSah).toContain("tugas");
    expect(tabSah).not.toContain("surat");
    expect(tabSah).not.toContain("keluar");
    expect(tabSah).not.toContain("beban");
    expect(tabSah).not.toContain("ptk");
    expect(tabSah).not.toContain("rekrutmen");
    expect(tabSah).not.toContain("pelatihan");
    expect(tabSah).not.toContain("kinerja");
    expect(tabSah).not.toContain("reimburse");
  });

  test("resolusiTab menolak ?section= ilegal atau tidak dikenal", () => {
    const sah = ["daftar", "struktur", "kontrak"] as const;
    expect(resolusiTab("kontrak", sah)).toBe("kontrak");
    expect(resolusiTab("kinerja", sah)).toBe("daftar");
    expect(resolusiTab("tidak-ada", sah)).toBe("daftar");
    expect(resolusiTab(null, sah)).toBe("daftar");
  });

  test("domainDariTab mengembalikan domain induk yang benar", () => {
    expect(domainDariTab("daftar")).toBe("direktori");
    expect(domainDariTab("surat")).toBe("administrasi");
    expect(domainDariTab("ptk")).toBe("akademik");
    expect(domainDariTab("kinerja")).toBe("pengembangan");
  });
});

describe("hitungBadgePengingat & prioritasPengingat", () => {
  test("memetakan pengingat ke sub-tab dan menjumlah ke domain induk", () => {
    const badge = hitungBadgePengingat([
      ITEM_PENGINGAT({ kejadian: "kontrak_berakhir", sisa: -3 }),
      ITEM_PENGINGAT({ kejadian: "percobaan_berakhir", sisa: 4 }),
      ITEM_PENGINGAT({ kejadian: "kgb", sisa: 15 }),
      ITEM_PENGINGAT({ kejadian: "pensiun", sisa: 30 }),
      ITEM_PENGINGAT({ kejadian: "dokumen_kedaluwarsa", sisa: 1 }),
      ITEM_PENGINGAT({ kejadian: "sk_pembagian_tugas", sisa: 2 }),
      ITEM_PENGINGAT({ kejadian: "pengajuan_menunggu", sisa: -4 }),
    ]);

    expect(badge.perTab.kontrak).toBe(3);
    expect(badge.perTab.daftar).toBe(2);
    expect(badge.perTab.surat).toBe(1);
    expect(badge.perDomain.administrasi).toBe(4);
    expect(badge.perDomain.direktori).toBe(2);
  });

  test("mengurutkan prioritas rose > amber > sky", () => {
    const hasil = prioritasPengingat([
      ITEM_PENGINGAT({ kejadian: "kgb", sisa: 10 }),
      ITEM_PENGINGAT({ kejadian: "pensiun", sisa: 20 }),
      ITEM_PENGINGAT({ kejadian: "kontrak_berakhir", sisa: -5 }),
    ]);

    expect(hasil.map((k) => k.kejadian)).toEqual([
      "kontrak_berakhir",
      "pensiun",
      "kgb",
    ]);
    expect(hasil.map((k) => k.nada)).toEqual(["rose", "amber", "sky"]);
  });
});

describe("kebersihan identitas & KPI", () => {
  test("kodeTerbaca menyembunyikan ID internal ptk_... dan kode === id_unik", () => {
    expect(
      kodeTerbaca({
        id_unik: "ptk_0123456789abcdef",
        kode_karyawan: "ptk_0123456789abcdef",
      }),
    ).toBe("");
    expect(
      kodeTerbaca({
        id_unik: "guru-abc",
        kode_karyawan: "ptk_a1b2c3d4e5f60718",
      }),
    ).toBe("");
    expect(kodeTerbaca({ id_unik: "emp-99", kode_karyawan: "emp-99" })).toBe(
      "",
    );
    expect(kodeTerbaca({ id_unik: "emp-1", kode_karyawan: " K001 " })).toBe(
      "K001",
    );
    expect(
      kodeTerbaca({
        id_unik: "guru-1",
        kode_karyawan: "198701012015031001",
      }),
    ).toBe("198701012015031001");
  });

  test("kelompokStatusKepegawaian dan ringkasKpiPegawai menghitung aktif vs nonaktif", () => {
    expect(kelompokStatusKepegawaian("GTY")).toBe("tetap");
    expect(kelompokStatusKepegawaian("pty")).toBe("tetap");
    expect(kelompokStatusKepegawaian("PNS")).toBe("tetap");
    expect(kelompokStatusKepegawaian("PPPK")).toBe("tetap");
    expect(kelompokStatusKepegawaian("GTT")).toBe("kontrak");
    expect(kelompokStatusKepegawaian("PTT")).toBe("kontrak");
    expect(kelompokStatusKepegawaian("Honorer")).toBe("kontrak");
    expect(kelompokStatusKepegawaian("")).toBe("lainnya");

    const kpi = ringkasKpiPegawai([
      PEGAWAI_CONTOH({
        id_unik: "1",
        kelompok: "Guru",
        status_kepegawaian: "GTY",
      }),
      PEGAWAI_CONTOH({
        id_unik: "2",
        kelompok: "Guru",
        status_kepegawaian: "GTT",
      }),
      PEGAWAI_CONTOH({
        id_unik: "3",
        kelompok: "Tendik",
        status_kepegawaian: "PTY",
      }),
      PEGAWAI_CONTOH({
        id_unik: "4",
        kelompok: "Tendik",
        status_kepegawaian: "Honorer",
      }),
      PEGAWAI_CONTOH({
        id_unik: "5",
        kelompok: "Guru",
        status_kepegawaian: "",
        status_aktif: "Aktif",
      }),
      PEGAWAI_CONTOH({
        id_unik: "6",
        kelompok: "Tendik",
        status_kepegawaian: "PTY",
        status_aktif: "Nonaktif",
      }),
    ]);

    expect(kpi).toEqual({
      totalAktif: 5,
      guruAktif: 3,
      tendikAktif: 2,
      nonaktif: 1,
      tetapAktif: 2,
      kontrakAktif: 2,
    });
  });

  test("labelPenempatan menghindari pengulangan kata Guru", () => {
    expect(
      labelPenempatan({ divisi: "Guru", jabatan_status: "Guru Mapel" }),
    ).toBe("Guru Mapel");
    expect(
      labelPenempatan({
        divisi: "Tata Usaha",
        jabatan_status: "Staf Administrasi",
      }),
    ).toBe("Tata Usaha · Staf Administrasi");
    expect(labelPenempatan({ divisi: "Sarpras", jabatan_status: "" })).toBe(
      "Sarpras",
    );
    expect(
      labelPenempatan({ divisi: "", jabatan_status: "Kepala Sekolah" }),
    ).toBe("Kepala Sekolah");
  });
});
