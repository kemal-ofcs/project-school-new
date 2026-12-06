import { describe, expect, test } from "bun:test";
import {
  ringkasSpesialisasiMapel,
  susunKombinasiPenugasan,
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
