import { describe, expect, test } from "bun:test";
import {
  bersihkanNip,
  formatNamaGuruDenganGelar,
  kelompokkanPenugasanPerGuru,
  kelompokkanPenugasanPerRombel,
  ringkasanPenugasan,
  ringkasSpesialisasiMapel,
  saringPenugasan,
  susunKombinasiPenugasan,
  urutkanPenugasan,
} from "./penugasan-guru";

describe("susunKombinasiPenugasan", () => {
  const penugasanSaatIni = [
    {
      id_tahun_ajaran: "ta1",
      id_rombel: "r7a",
      id_mapel: "mtk",
      id_guru: "g1",
      nama_guru: "Andi",
    },
    {
      id_tahun_ajaran: "ta1",
      id_rombel: "r7b",
      id_mapel: "ipa",
      id_guru: "g2",
      nama_guru: "Budi",
    },
  ];

  test("memisahkan pasangan baru, sudah sama, dan bentrok guru lain", () => {
    const hasil = susunKombinasiPenugasan({
      idTahunAjaran: "ta1",
      idGuru: "g1",
      mapelIds: ["mtk", "ipa"],
      rombelIds: ["r7a", "r7b"],
      penugasanSaatIni,
    });

    expect(hasil.totalDipilih).toBe(4);
    expect(hasil.sudahSama).toBe(1);
    expect(hasil.bentrokGuruLain).toEqual([
      {
        id_rombel: "r7b",
        id_mapel: "ipa",
        id_guru_lama: "g2",
        nama_guru_lama: "Budi",
      },
    ]);
    expect(hasil.akanDibuat).toEqual([
      {
        id_tahun_ajaran: "ta1",
        id_rombel: "r7a",
        id_mapel: "ipa",
        id_guru: "g1",
      },
      {
        id_tahun_ajaran: "ta1",
        id_rombel: "r7b",
        id_mapel: "mtk",
        id_guru: "g1",
      },
    ]);
  });

  test("tidak memicu bentrok lintas tahun ajaran", () => {
    const hasil = susunKombinasiPenugasan({
      idTahunAjaran: "ta2",
      idGuru: "g1",
      mapelIds: ["ipa"],
      rombelIds: ["r7b"],
      penugasanSaatIni,
    });

    expect(hasil.bentrokGuruLain).toEqual([]);
    expect(hasil.akanDibuat).toHaveLength(1);
  });
});

describe("ringkasSpesialisasiMapel", () => {
  test("mengurutkan unik tanpa duplikat case-insensitive dan membatasi panjang", () => {
    expect(
      ringkasSpesialisasiMapel([
        " Matematika ",
        "IPA",
        "matematika",
        "Bahasa Indonesia",
        "",
      ]),
    ).toBe("Bahasa Indonesia, IPA, Matematika");

    expect(ringkasSpesialisasiMapel(["Fisika", "Kimia", "Biologi"], 15)).toBe(
      "Biologi, Fisika",
    );
    expect(ringkasSpesialisasiMapel(["Pendidikan Agama Islam"], 10)).toBe(
      "Pendidikan",
    );
    expect(ringkasSpesialisasiMapel([])).toBe("");
  });
});

describe("formatNamaGuruDenganGelar & bersihkanNip", () => {
  test("menggabungkan nama dan gelar tanpa duplikasi", () => {
    expect(formatNamaGuruDenganGelar("Guru 1", "S.Pd.")).toBe("Guru 1, S.Pd.");
    expect(formatNamaGuruDenganGelar("Guru 1, S.Pd.", "S.Pd.")).toBe(
      "Guru 1, S.Pd.",
    );
    expect(formatNamaGuruDenganGelar("Guru 2", "-")).toBe("Guru 2");
    expect(formatNamaGuruDenganGelar("Guru 2", "")).toBe("Guru 2");
    expect(formatNamaGuruDenganGelar("", "S.Pd.")).toBe("-");
  });

  test("membersihkan NIP kosong atau tanda hubung", () => {
    expect(bersihkanNip("1122334455")).toBe("1122334455");
    expect(bersihkanNip("-")).toBe("");
    expect(bersihkanNip("   ")).toBe("");
    expect(bersihkanNip(null)).toBe("");
  });
});

describe("urutkanPenugasan, saringPenugasan, pengelompokan, dan ringkasan", () => {
  const sample = [
    {
      id_penugasan: "p5",
      id_rombel: "r-x",
      nama_rombel: "X TSM 1",
      tingkat: 10,
      id_mapel: "m1",
      nama_mapel: "Matematika",
      kode_mapel: "MTK",
      kelompok: "Wajib",
      beban_jam: 2,
      id_guru: "g2",
      nama_guru: "Budi",
      nip: "-",
      gelar: "S.Pd.",
    },
    {
      id_penugasan: "p4",
      id_rombel: "r-10a",
      nama_rombel: "10 A",
      tingkat: 10,
      id_mapel: "m2",
      nama_mapel: "Bahasa Indonesia",
      kode_mapel: "BIN",
      kelompok: "Wajib",
      beban_jam: 4,
      id_guru: "g1",
      nama_guru: "Andi",
      nip: "19870101",
      gelar: "M.Pd.",
    },
    {
      id_penugasan: "p2",
      id_rombel: "r-7a",
      nama_rombel: "7 A",
      tingkat: 7,
      id_mapel: "m1",
      nama_mapel: "Matematika",
      kode_mapel: "MTK",
      kelompok: "Wajib",
      beban_jam: 4,
      id_guru: "g1",
      nama_guru: "Andi",
      nip: "19870101",
      gelar: "M.Pd.",
    },
    {
      id_penugasan: "p3",
      id_rombel: "r-7a",
      nama_rombel: "7 A",
      tingkat: 7,
      id_mapel: "m3",
      nama_mapel: "IPA",
      kode_mapel: "IPA",
      kelompok: "Wajib",
      beban_jam: 3,
      id_guru: "g1",
      nama_guru: "Andi",
      nip: "19870101",
      gelar: "M.Pd.",
    },
    {
      id_penugasan: "p1",
      id_rombel: "r-71",
      nama_rombel: "7.1",
      tingkat: 7,
      id_mapel: "m1",
      nama_mapel: "Matematika",
      kode_mapel: "MTK",
      kelompok: "Wajib",
      beban_jam: 4,
      id_guru: "g2",
      nama_guru: "Budi",
      nip: "-",
      gelar: "S.Pd.",
    },
    {
      id_penugasan: "p0",
      id_rombel: "r-1b",
      nama_rombel: "1B",
      tingkat: 1,
      id_mapel: "m1",
      nama_mapel: "Matematika",
      kode_mapel: "MTK",
      kelompok: "Wajib",
      beban_jam: 2,
      id_guru: "g2",
      nama_guru: "Budi",
      nip: "",
      gelar: "S.Pd.",
    },
  ];

  test("mengurutkan natural berdasarkan tingkat lalu nama rombel lalu mapel", () => {
    const hasil = urutkanPenugasan(sample);
    expect(hasil.map((x) => x.nama_rombel)).toEqual([
      "1B",
      "7 A",
      "7 A",
      "7.1",
      "10 A",
      "X TSM 1",
    ]);
    expect(hasil.slice(1, 3).map((x) => x.nama_mapel)).toEqual([
      "IPA",
      "Matematika",
    ]);
  });

  test("menyaring berdasarkan idGuru dan query lintas kolom", () => {
    expect(saringPenugasan(sample, { query: "19870101" })).toHaveLength(3);
    expect(saringPenugasan(sample, { query: "tsm" })).toHaveLength(1);
    expect(saringPenugasan(sample, { query: "bin" })).toHaveLength(1);
    expect(
      saringPenugasan(sample, { idGuru: "g1", query: "ipa" }),
    ).toHaveLength(1);
    expect(
      saringPenugasan(sample, { idGuru: "g2", query: "ipa" }),
    ).toHaveLength(0);
  });

  test("mengelompokkan per rombel dengan total mapel dan total JP", () => {
    const grup = kelompokkanPenugasanPerRombel(sample);
    expect(grup.map((g) => g.nama_rombel)).toEqual([
      "1B",
      "7 A",
      "7.1",
      "10 A",
      "X TSM 1",
    ]);
    const kelas7A = grup.find((g) => g.nama_rombel === "7 A");
    expect(kelas7A?.totalMapel).toBe(2);
    expect(kelas7A?.totalJp).toBe(7);
  });

  test("mengelompokkan per guru dengan total rombel unik dan total JP", () => {
    const grup = kelompokkanPenugasanPerGuru(sample);
    expect(grup.map((g) => g.nama_guru)).toEqual(["Andi", "Budi"]);
    expect(grup[0]?.totalRombel).toBe(2);
    expect(grup[0]?.totalPenugasan).toBe(3);
    expect(grup[0]?.totalJp).toBe(11);
    expect(grup[1]?.totalRombel).toBe(3);
    expect(grup[1]?.nip).toBe("");
  });

  test("menghitung ringkasan penugasan", () => {
    expect(ringkasanPenugasan(sample)).toEqual({
      totalPenugasan: 6,
      totalRombel: 5,
      totalGuru: 2,
      totalJp: 19,
    });
  });
});
