import { describe, expect, it } from "bun:test";
import type { OrgKepegawaian, PegawaiKepegawaian } from "@/lib/gateways/hris";
import {
  bangunPohonStruktur,
  hitungDistribusi,
  NILAI_TANPA,
} from "./strukturHelper";

function pegawai(
  id: string,
  nama: string,
  opsi: Partial<PegawaiKepegawaian> = {},
): PegawaiKepegawaian {
  return {
    id_unik: id,
    kode_karyawan: id,
    nama,
    unit: "SD",
    divisi: "Tenaga Pengajar",
    id_bagian: "b1",
    id_jabatan: "j1",
    jabatan_status: "Guru",
    id_atasan: "",
    status_aktif: "Aktif",
    tmt: "2020-01-01",
    kelompok: "Guru",
    status_kepegawaian: "GTY",
    ...opsi,
  };
}

function buatOrg(
  daftar: PegawaiKepegawaian[],
  siklus: string[] = [],
): OrgKepegawaian {
  return {
    pegawai: daftar,
    bagian: [
      {
        id_bagian: "b1",
        nama: "Tenaga Pengajar",
        is_aktif: 1,
        anggota: daftar.filter((p) => p.divisi === "Tenaga Pengajar").length,
        nama_lama: [],
        nama_ganda: false,
      },
      {
        id_bagian: "b2",
        nama: "Tata Usaha",
        is_aktif: 1,
        anggota: daftar.filter((p) => p.divisi === "Tata Usaha").length,
        nama_lama: [],
        nama_ganda: false,
      },
    ],
    jabatan: [],
    tanpa_master: [],
    atasan_siklus: siklus,
    jenis_tugas: [],
    jenis_pengajuan: [],
    pengaturan: {
      percobaan_maks_bulan: "",
      pkwt_maks_bulan: "",
      beban_min_jp: "",
      beban_maks_jp: "",
      sp_masa_bulan: "",
      kgb_tahun: "",
      pensiun_usia: "",
      berlaku: {
        percobaan_maks_bulan: 3,
        pkwt_maks_bulan: 60,
        beban_min_jp: 24,
        beban_maks_jp: 40,
        sp_masa_bulan: 6,
        kgb_tahun: 2,
        pensiun_usia: 60,
      },
    },
  };
}

describe("strukturHelper", () => {
  it("memisahkan pimpinan beratasan kosong ke akarPohon dan pegawai terpisah ke belumDiaturAtasan dengan urutan natural", () => {
    const org = buatOrg([
      pegawai("kepsek", "Kepala Sekolah", {
        jabatan_status: "Kepala Sekolah",
        divisi: "Pimpinan",
      }),
      pegawai("g10", "Guru 10", { id_atasan: "kepsek" }),
      pegawai("g2", "Guru 2", { id_atasan: "kepsek" }),
      pegawai("g1", "Guru 1", { id_atasan: "kepsek" }),
      pegawai("solo10", "Staf 10", { divisi: "Tata Usaha", unit: "SMP" }),
      pegawai("solo2", "Staf 2", { divisi: "Tata Usaha", unit: "SMP" }),
      pegawai("nonaktif", "Guru Nonaktif", { status_aktif: "Nonaktif" }),
    ]);

    const hasil = bangunPohonStruktur(org, null);

    expect(hasil.totalAktif).toBe(6);
    expect(hasil.akarPohon.map((s) => s.pegawai.id_unik)).toEqual(["kepsek"]);
    expect(hasil.akarPohon[0]?.totalBawahan).toBe(3);
    expect(hasil.akarPohon[0]?.bawahan.map((s) => s.pegawai.nama)).toEqual([
      "Guru 1",
      "Guru 2",
      "Guru 10",
    ]);
    expect(hasil.belumDiaturAtasan.map((p) => p.nama)).toEqual([
      "Staf 2",
      "Staf 10",
    ]);
  });

  it("menangani siklus atasan tanpa infinite loop dan tetap tampil di akarPohon", () => {
    const org = buatOrg(
      [
        pegawai("a", "Pegawai A", { id_atasan: "b" }),
        pegawai("b", "Pegawai B", { id_atasan: "a" }),
      ],
      ["a", "b"],
    );

    const hasil = bangunPohonStruktur(org, null);
    expect(hasil.akarPohon.map((s) => s.pegawai.id_unik)).toEqual(["a", "b"]);
    expect(hasil.akarPohon.every((s) => s.dalamSiklus)).toBe(true);
    expect(hasil.belumDiaturAtasan).toEqual([]);
  });

  it("menghitung distribusi bagian dan unit beserta persentase dan filter tetap menampilkan bawahan", () => {
    const org = buatOrg([
      pegawai("kepsek", "Kepala Sekolah", { divisi: "Pimpinan", unit: "SD" }),
      pegawai("g1", "Guru 1", {
        divisi: "Tenaga Pengajar",
        unit: "SD",
        id_atasan: "kepsek",
      }),
      pegawai("g2", "Guru 2", {
        divisi: "Tenaga Pengajar",
        unit: "SMP",
        id_atasan: "kepsek",
      }),
      pegawai("kosong", "Guru Kosong", { divisi: "", unit: "" }),
    ]);

    const distBagian = hitungDistribusi(org, "bagian");
    expect(distBagian[0]).toEqual({
      nilai: "Tenaga Pengajar",
      label: "Tenaga Pengajar",
      jumlah: 2,
      persentase: 50,
    });
    expect(distBagian.some((d) => d.nilai === NILAI_TANPA)).toBe(true);

    const distUnit = hitungDistribusi(org, "unit");
    expect(distUnit.map((d) => d.label)).toEqual(["SD", "SMP", "Tanpa unit"]);

    const terfilter = bangunPohonStruktur(org, {
      jenis: "bagian",
      nilai: "Tenaga Pengajar",
    });
    expect(terfilter.totalTampil).toBe(2);
    expect(terfilter.akarPohon.map((s) => s.pegawai.id_unik)).toEqual([
      "g1",
      "g2",
    ]);
    expect(terfilter.belumDiaturAtasan).toEqual([]);
  });
});
