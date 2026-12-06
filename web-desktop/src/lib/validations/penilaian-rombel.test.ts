import { describe, expect, test } from "bun:test";
import {
  apakahPenilaianDalamCakupan,
  diagnostikKosongPenilaian,
  filterMapelUntukPenilaian,
  filterRombelFilterPenilaian,
  filterRombelSasaranPenilaian,
  filterRombelTambahanPenilaian,
  filterRombelUntukTahunAjaran,
  hitungKuotaBobotJenis,
  kelompokkanRombelPerUnitDanKelas,
  pilihTahunAjaranAwal,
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

describe("pilihTahunAjaranAwal & filterRombelUntukTahunAjaran", () => {
  test("mengutamakan tahun ajaran aktif dan menyaring rombel lintas tahun ajaran", () => {
    const taRows = [
      { id_tahun_ajaran: "ta-lama", nama_tahun: "2025/2026", is_aktif: 0 },
      { id_tahun_ajaran: "ta-aktif", nama_tahun: "2026/2027", is_aktif: 1 },
    ];
    expect(pilihTahunAjaranAwal(taRows)).toBe("ta-aktif");
    expect(
      pilihTahunAjaranAwal([{ id_tahun_ajaran: "ta-1", is_aktif: 0 }]),
    ).toBe("ta-1");
    expect(pilihTahunAjaranAwal([])).toBe("");

    const rombel = [
      { id_rombel: "r-lama", nama_rombel: "7.1", id_tahun_ajaran: "ta-lama" },
      { id_rombel: "r-aktif", nama_rombel: "7.1", id_tahun_ajaran: "ta-aktif" },
    ];
    expect(
      filterRombelUntukTahunAjaran(rombel, "ta-aktif").map((r) => r.id_rombel),
    ).toEqual(["r-aktif"]);
    expect(filterRombelUntukTahunAjaran(rombel, "")).toHaveLength(2);
  });
});

describe("filterRombelSasaranPenilaian & kelompokkanRombelPerUnitDanKelas", () => {
  const lintasUnit = [
    {
      id_rombel: "tk-a",
      nama_rombel: "TK A",
      tingkat: 0,
      id_tahun_ajaran: "ta1",
      id_unit: "u-tk",
      nama_unit: "TK",
    },
    {
      id_rombel: "sd-1a",
      nama_rombel: "1 A",
      tingkat: 1,
      id_tahun_ajaran: "ta1",
      id_unit: "u-sd",
      nama_unit: "SD",
    },
    {
      id_rombel: "smp-7a",
      nama_rombel: "7 A",
      tingkat: 7,
      id_tahun_ajaran: "ta1",
      id_unit: "u-smp",
      nama_unit: "SMP",
    },
    {
      id_rombel: "smp-7b",
      nama_rombel: "7 B",
      tingkat: 7,
      id_tahun_ajaran: "ta1",
      id_unit: "u-smp",
      nama_unit: "SMP",
    },
  ];
  const assignments = [
    {
      id_guru: "g1",
      id_mapel: "m1",
      id_rombel: "smp-7a",
      id_tahun_ajaran: "ta1",
    },
  ];

  test("Admin (semuaGuru) melihat semua unit TK/SD/SMP tanpa mengecualikan rombel utama", () => {
    const hasil = filterRombelSasaranPenilaian({
      rombelList: lintasUnit,
      assignments,
      idTahunAjaran: "ta1",
      idMapel: "m1",
      idGuruAkun: "g1",
      semuaGuru: true,
    });
    expect(hasil.map((r) => r.id_rombel)).toEqual([
      "tk-a",
      "sd-1a",
      "smp-7a",
      "smp-7b",
    ]);
  });

  test("guru biasa hanya melihat rombel penugasannya sendiri", () => {
    const hasil = filterRombelSasaranPenilaian({
      rombelList: lintasUnit,
      assignments,
      idTahunAjaran: "ta1",
      idMapel: "m1",
      idGuruAkun: "g1",
      semuaGuru: false,
    });
    expect(hasil.map((r) => r.id_rombel)).toEqual(["smp-7a"]);
  });

  test("kelompokkanRombelPerUnitDanKelas mengelompokkan Unit -> Kelas -> Rombel dan mendukung pencarian", () => {
    const semua = kelompokkanRombelPerUnitDanKelas(lintasUnit);
    expect(semua.map((u) => u.namaUnit)).toEqual(["SD", "SMP", "TK"]);
    expect(semua[1]?.kelas[0]?.labelKelas).toBe("Kelas 7");
    expect(semua[1]?.kelas[0]?.rombel.map((r) => r.nama_rombel)).toEqual([
      "7 A",
      "7 B",
    ]);

    const cariSd = kelompokkanRombelPerUnitDanKelas(lintasUnit, "sd");
    expect(cariSd).toHaveLength(1);
    expect(cariSd[0]?.semuaIds).toEqual(["sd-1a"]);

    const tanpaUnit = kelompokkanRombelPerUnitDanKelas([
      { id_rombel: "r7", nama_rombel: "7.2", tingkat: 7 },
      { id_rombel: "r7a", nama_rombel: "7.1", tingkat: 7 },
    ]);
    expect(tanpaUnit).toHaveLength(1);
    expect(tanpaUnit[0]?.namaUnit).toBe("");
    expect(tanpaUnit[0]?.kelas[0]?.rombel.map((r) => r.nama_rombel)).toEqual([
      "7.1",
      "7.2",
    ]);
  });

  test("filterMapelUntukPenilaian dan filterRombelFilterPenilaian membatasi guru biasa sesuai penugasan", () => {
    const mapelList = [
      { id_mapel: "m1", nama_mapel: "Matematika" },
      { id_mapel: "m2", nama_mapel: "IPA" },
      { id_mapel: "m3", nama_mapel: "PPKn" },
    ];
    expect(
      filterMapelUntukPenilaian({
        mapelList,
        assignments,
        idTahunAjaran: "ta1",
        idGuruAkun: "g1",
        semuaGuru: false,
      }).map((m) => m.id_mapel),
    ).toEqual(["m1"]);

    expect(
      filterMapelUntukPenilaian({
        mapelList,
        assignments,
        idTahunAjaran: "ta1",
        idGuruAkun: "",
        semuaGuru: true,
      }).map((m) => m.id_mapel),
    ).toEqual(["m1", "m2", "m3"]);

    expect(
      filterRombelFilterPenilaian({
        rombelAktifRows: lintasUnit,
        assignments,
        idTahunAjaran: "ta1",
        idMapel: "m1",
        idGuruAkun: "g1",
        semuaGuru: false,
      }).map((r) => r.id_rombel),
    ).toEqual(["smp-7a"]);

    expect(
      apakahPenilaianDalamCakupan({
        idMapel: "m1",
        idRombel: "smp-7a",
        idTahunAjaran: "ta1",
        assignments,
        idGuruAkun: "g1",
        semuaGuru: false,
      }),
    ).toBe(true);
    expect(
      apakahPenilaianDalamCakupan({
        idMapel: "m3",
        idRombel: "smp-7a",
        idTahunAjaran: "ta1",
        assignments,
        idGuruAkun: "g1",
        semuaGuru: false,
      }),
    ).toBe(false);
  });

  test("diagnostikKosongPenilaian menjelaskan penyebab spesifik", () => {
    expect(
      diagnostikKosongPenilaian({
        semuaGuru: false,
        idGuruAkun: "",
        jumlahPenugasanTahunIni: 0,
        jumlahRombelTahunIni: 5,
      }),
    ).toContain("belum ditautkan ke data personil Guru");

    expect(
      diagnostikKosongPenilaian({
        semuaGuru: false,
        idGuruAkun: "g1",
        jumlahPenugasanTahunIni: 0,
        jumlahRombelTahunIni: 5,
      }),
    ).toContain("belum memiliki Penugasan Guru");

    expect(
      diagnostikKosongPenilaian({
        semuaGuru: false,
        idGuruAkun: "g1",
        jumlahPenugasanTahunIni: 2,
        jumlahRombelTahunIni: 0,
      }),
    ).toContain("Belum ada data Rombel");
  });
});
