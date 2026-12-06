import { describe, expect, test } from "bun:test";
import {
  academicClassRouteBodySchema,
  buildAkhiranList,
  buildRombelSatuanName,
  cleanRombelName,
  filterJurusanByUnit,
  formatTingkatToken,
  generateRombelMassal,
  MAX_ROMBEL_BATCH,
  parseKodeManualList,
  parseRombelToSatuanState,
  rombelNameKey,
} from "./rombel";

describe("normalisasi nama rombel (vektor kembar dengan academic.rs)", () => {
  const vectors: Array<[string, string, string]> = [
    ["  X   RPL   1  ", "X RPL 1", "x rpl 1"],
    ["1A", "1A", "1a"],
    ["  \tVII\n  A ", "VII A", "vii a"],
    ["   ", "", ""],
  ];

  for (const [input, expectedClean, expectedKey] of vectors) {
    test(`normalisasi ${JSON.stringify(input)}`, () => {
      expect(cleanRombelName(input)).toBe(expectedClean);
      expect(rombelNameKey(input)).toBe(expectedKey);
    });
  }
});

describe("formatTingkatToken & buildAkhiranList", () => {
  test("format angka dan romawi, serta fallback label untuk tingkat 0 (TK/PAUD)", () => {
    expect(formatTingkatToken(1, "Kelas 1", "angka")).toBe("1");
    expect(formatTingkatToken(10, "Kelas 10", "romawi")).toBe("X");
    expect(formatTingkatToken(12, "Kelas 12", "romawi")).toBe("XII");
    expect(formatTingkatToken(0, "TK A", "angka")).toBe("TK A");
    expect(formatTingkatToken(0, "TK B", "romawi")).toBe("TK B");
  });

  test("rentang huruf dan angka", () => {
    expect(buildAkhiranList("huruf", "a", "d")).toEqual({
      items: ["A", "B", "C", "D"],
    });
    expect(buildAkhiranList("angka", "2", "4")).toEqual({
      items: ["2", "3", "4"],
    });
    expect(buildAkhiranList("huruf", "D", "A").error).toBeDefined();
    expect(buildAkhiranList("angka", "5", "2").error).toBeDefined();
    expect(buildAkhiranList("angka", "0", "3").error).toBeDefined();
  });

  test("parseKodeManualList memecah koma, titik koma, baris baru, dan deduplikasi", () => {
    expect(parseKodeManualList(" AKR, tkr ; AP \n akr ,  ")).toEqual([
      "AKR",
      "tkr",
      "AP",
    ]);
  });
});

describe("filterJurusanByUnit", () => {
  const list = [
    { id_jurusan: "j-umum", kode_jurusan: "IPA", id_unit: null },
    { id_jurusan: "j-smk", kode_jurusan: "OTKP", id_unit: "u-smk" },
    { id_jurusan: "j-sma", kode_jurusan: "IPS", id_unit: "u-sma" },
  ];

  test("tanpa unit menampilkan semua jurusan", () => {
    expect(filterJurusanByUnit(list, null)).toHaveLength(3);
  });

  test("dengan unit menyaring jurusan unit lain tapi tetap tampilkan jurusan lintas unit", () => {
    const sd = filterJurusanByUnit(list, "u-sd");
    expect(sd.map((j) => j.id_jurusan)).toEqual(["j-umum"]);

    const smk = filterJurusanByUnit(list, "u-smk");
    expect(smk.map((j) => j.id_jurusan)).toEqual(["j-umum", "j-smk"]);
  });

  test("keepJurusanIds mempertahankan jurusan yang sedang dipilih saat edit data lama", () => {
    const sdEdit = filterJurusanByUnit(list, "u-sd", ["j-smk"]);
    expect(sdEdit.map((j) => j.id_jurusan)).toEqual(["j-umum", "j-smk"]);
  });
});

describe("generateRombelMassal", () => {
  test("SD tanpa jurusan dengan spasi dan rapat", () => {
    const spasi = generateRombelMassal({
      tingkatList: [
        { tingkat: 1, label: "Kelas 1" },
        { tingkat: 2, label: "Kelas 2" },
      ],
      formatTingkat: "angka",
      jurusanList: [],
      kodeManual: "",
      tipeAkhiran: "huruf",
      akhiranDari: "A",
      akhiranSampai: "B",
      pemisah: "spasi",
      existingNames: ["1 a"],
    });
    expect(spasi.items.map((i) => i.nama_rombel)).toEqual([
      "1 A",
      "1 B",
      "2 A",
      "2 B",
    ]);
    expect(spasi.items[0]?.sudahAda).toBe(true);
    expect(spasi.totalBaru).toBe(3);
    expect(spasi.totalSudahAda).toBe(1);

    const rapat = generateRombelMassal({
      tingkatList: [{ tingkat: 1, label: "Kelas 1" }],
      formatTingkat: "angka",
      jurusanList: [],
      kodeManual: "",
      tipeAkhiran: "huruf",
      akhiranDari: "A",
      akhiranSampai: "B",
      pemisah: "rapat",
    });
    expect(rapat.items.map((i) => i.nama_rombel)).toEqual(["1A", "1B"]);
  });

  test("SMK multi-jurusan + kode manual, deduplikasi kode kembar (jurusan menang)", () => {
    const res = generateRombelMassal({
      tingkatList: [{ tingkat: 10, label: "Kelas 10" }],
      formatTingkat: "romawi",
      jurusanList: [
        { id_jurusan: "j-rpl", kode_jurusan: "RPL" },
        { id_jurusan: "j-tkr", kode_jurusan: "TKR" },
      ],
      kodeManual: "RPL, AP",
      tipeAkhiran: "angka",
      akhiranDari: "1",
      akhiranSampai: "2",
      pemisah: "spasi",
    });
    expect(res.items.map((i) => [i.nama_rombel, i.id_jurusan])).toEqual([
      ["X RPL 1", "j-rpl"],
      ["X RPL 2", "j-rpl"],
      ["X TKR 1", "j-tkr"],
      ["X TKR 2", "j-tkr"],
      ["X AP 1", null],
      ["X AP 2", null],
    ]);
  });

  test("menandai melebihiBatas ketika jumlah rombel baru > MAX_ROMBEL_BATCH", () => {
    const res = generateRombelMassal({
      tingkatList: [
        { tingkat: 1, label: "Kelas 1" },
        { tingkat: 2, label: "Kelas 2" },
        { tingkat: 3, label: "Kelas 3" },
        { tingkat: 4, label: "Kelas 4" },
      ],
      formatTingkat: "angka",
      jurusanList: [],
      kodeManual: "",
      tipeAkhiran: "huruf",
      akhiranDari: "A",
      akhiranSampai: "Z",
      pemisah: "spasi",
    });
    expect(res.totalBaru).toBe(104);
    expect(res.totalBaru).toBeGreaterThan(MAX_ROMBEL_BATCH);
    expect(res.melebihiBatas).toBe(true);
  });

  test("pemisah titik dan buildRombelSatuanName + parseRombelToSatuanState", () => {
    const resTitik = generateRombelMassal({
      tingkatList: [{ tingkat: 7, label: "Kelas 7" }],
      formatTingkat: "angka",
      jurusanList: [],
      kodeManual: "",
      tipeAkhiran: "angka",
      akhiranDari: "1",
      akhiranSampai: "2",
      pemisah: "titik",
    });
    expect(resTitik.items.map((i) => i.nama_rombel)).toEqual(["7.1", "7.2"]);

    expect(
      buildRombelSatuanName({
        tingkat: 10,
        formatTingkat: "romawi",
        kodeTengah: "RPL",
        akhiran: "1",
        pemisah: "titik",
      }),
    ).toBe("X.RPL.1");

    const tingkatOpts = [
      { tingkat: 7, label: "Kelas 7" },
      { tingkat: 10, label: "Kelas X" },
    ];
    const jurusanOpts = [{ id_jurusan: "j-rpl", kode_jurusan: "RPL" }];

    expect(
      parseRombelToSatuanState(
        { tingkat: 7, id_jurusan: null, nama_rombel: "7.1" },
        tingkatOpts,
        jurusanOpts,
      ),
    ).toMatchObject({
      tingkat: 7,
      formatTingkat: "angka",
      tipeAkhiran: "angka",
      akhiran: "1",
      pemisah: "titik",
      namaManualAktif: false,
    });

    expect(
      parseRombelToSatuanState(
        { tingkat: 10, id_jurusan: "j-rpl", nama_rombel: "X RPL 1" },
        tingkatOpts,
        jurusanOpts,
      ),
    ).toMatchObject({
      tingkat: 10,
      formatTingkat: "romawi",
      idJurusan: "j-rpl",
      tipeAkhiran: "angka",
      akhiran: "1",
      pemisah: "spasi",
      namaManualAktif: false,
    });

    expect(
      parseRombelToSatuanState(
        { tingkat: 7, id_jurusan: null, nama_rombel: "Kelas Tahfidz" },
        tingkatOpts,
        jurusanOpts,
      ),
    ).toMatchObject({
      namaManualAktif: true,
      namaManual: "Kelas Tahfidz",
    });
  });

  test("validasi skema route classes menerima single, batch, dan delete secara strict", () => {
    expect(
      academicClassRouteBodySchema.safeParse({
        draft: {
          id_tahun_ajaran: "ta_1",
          tingkat: 10,
          nama_rombel: "  X   RPL 1 ",
          kapasitas: 36,
        },
      }).success,
    ).toBe(true);

    expect(
      academicClassRouteBodySchema.safeParse({
        action: "batch",
        drafts: [
          {
            id_tahun_ajaran: "ta_1",
            tingkat: 1,
            nama_rombel: "1 A",
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      academicClassRouteBodySchema.safeParse({
        action: "batch",
        drafts: [],
      }).success,
    ).toBe(false);

    expect(
      academicClassRouteBodySchema.safeParse({
        draft: {
          id_tahun_ajaran: "ta_1",
          tingkat: 1,
          nama_rombel: "1 A",
          extra_field: true,
        },
      }).success,
    ).toBe(false);
  });
});
