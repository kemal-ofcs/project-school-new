import { describe, expect, test } from "bun:test";
import {
  filterRombelTambahanPenilaian,
  hitungKuotaBobotJenis,
  ringkasHasilPenilaianBanyak,
  saranBobotAwal,
  susunSasaranRombelPenilaian,
} from "./penilaian-rombel";

describe("filterRombelTambahanPenilaian", () => {
  const rombelList = [
    {
      id_rombel: "r1",
      nama_rombel: "X RPL 1",
      tingkat: 10,
      id_tahun_ajaran: "ta1",
    },
    {
      id_rombel: "r2",
      nama_rombel: "X RPL 2",
      tingkat: 10,
      id_tahun_ajaran: "ta1",
    },
    {
      id_rombel: "r3",
      nama_rombel: "X TKJ 1",
      tingkat: 10,
      id_tahun_ajaran: "ta1",
    },
    {
      id_rombel: "r4",
      nama_rombel: "X RPL 1 Lama",
      tingkat: 10,
      id_tahun_ajaran: "ta0",
    },
  ];
  const assignments = [
    {
      id_guru: "g1",
      id_mapel: "m-mtk",
      id_rombel: "r1",
      id_tahun_ajaran: "ta1",
    },
    {
      id_guru: "g1",
      id_mapel: "m-mtk",
      id_rombel: "r2",
      id_tahun_ajaran: "ta1",
    },
    {
      id_guru: "g1",
      id_mapel: "m-ipa",
      id_rombel: "r3",
      id_tahun_ajaran: "ta1",
    },
    {
      id_guru: "g2",
      id_mapel: "m-mtk",
      id_rombel: "r3",
      id_tahun_ajaran: "ta1",
    },
  ];

  test("guru biasa hanya melihat rombel lain yang ia ampu untuk mapel sama", () => {
    const hasil = filterRombelTambahanPenilaian({
      rombelList,
      assignments,
      idTahunAjaran: "ta1",
      idRombelUtama: "r1",
      idMapel: "m-mtk",
      idGuruAkun: "g1",
      semuaGuru: false,
    });
    expect(hasil.map((r) => r.id_rombel)).toEqual(["r2"]);
  });

  test("pemegang izin semua guru melihat semua rombel tahun ajaran aktif kecuali utama", () => {
    const hasil = filterRombelTambahanPenilaian({
      rombelList,
      assignments,
      idTahunAjaran: "ta1",
      idRombelUtama: "r1",
      idMapel: "m-mtk",
      idGuruAkun: "",
      semuaGuru: true,
    });
    expect(hasil.map((r) => r.id_rombel)).toEqual(["r2", "r3"]);
  });
});

describe("susunSasaranRombelPenilaian & ringkasHasilPenilaianBanyak", () => {
  test("menempatkan rombel utama di depan dan membuang duplikat", () => {
    expect(susunSasaranRombelPenilaian("r1", ["r2", "r1", "r3", "r2"])).toEqual(
      ["r1", "r2", "r3"],
    );
  });

  test("ringkasan semua berhasil, sebagian berhasil, dan semua gagal", () => {
    expect(ringkasHasilPenilaianBanyak({ total: 1, gagal: [] })).toEqual({
      status: "semua_berhasil",
      pesan: "Penilaian dibuat.",
    });
    expect(ringkasHasilPenilaianBanyak({ total: 3, gagal: [] })).toEqual({
      status: "semua_berhasil",
      pesan: "Penilaian dibuat untuk 3 rombel.",
    });
    expect(
      ringkasHasilPenilaianBanyak({
        total: 3,
        gagal: [{ namaRombel: "X RPL 2", alasan: "sudah ada" }],
      }),
    ).toEqual({
      status: "sebagian_berhasil",
      pesan:
        "Tersimpan di 2 dari 3 rombel. Dilewati/gagal: X RPL 2 (sudah ada).",
    });
    expect(
      ringkasHasilPenilaianBanyak({
        total: 1,
        gagal: [{ namaRombel: "X RPL 1", alasan: "Semester terkunci." }],
      }),
    ).toEqual({
      status: "semua_gagal",
      pesan: "Semester terkunci.",
    });
  });

  test("hitungKuotaBobotJenis dan saranBobotAwal menghitung sisa dan mengecualikan penilaian yang disunting", () => {
    const daftar = [
      { id_penilaian: "p1", id_rombel: "r1", id_jenis: "jns-tugas", bobot: 20 },
      { id_penilaian: "p2", id_rombel: "r1", id_jenis: "jns-tugas", bobot: 15 },
      {
        id_penilaian: "p3",
        id_rombel: "r2",
        id_jenis: "jns-tugas",
        bobot: 100,
      },
      { id_penilaian: "p4", id_rombel: "r1", id_jenis: "jns-uts", bobot: 100 },
    ];
    expect(
      hitungKuotaBobotJenis(daftar, { idRombel: "r1", idJenis: "jns-tugas" }),
    ).toEqual({ terpakaiLain: 35, sisa: 65, penuh: false });
    expect(
      hitungKuotaBobotJenis(daftar, {
        idRombel: "r1",
        idJenis: "jns-tugas",
        kecualiIdPenilaian: "p1",
      }),
    ).toEqual({ terpakaiLain: 15, sisa: 85, penuh: false });
    expect(
      hitungKuotaBobotJenis(daftar, { idRombel: "r1", idJenis: "jns-uts" }),
    ).toEqual({ terpakaiLain: 100, sisa: 0, penuh: true });
    expect(
      hitungKuotaBobotJenis(daftar, { idRombel: "r1", idJenis: "jns-uas" }),
    ).toEqual({ terpakaiLain: 0, sisa: 100, penuh: false });

    expect(saranBobotAwal(100)).toBe(100);
    expect(saranBobotAwal(80)).toBe(20);
    expect(saranBobotAwal(15)).toBe(15);
    expect(saranBobotAwal(0)).toBe(0);
  });
});
