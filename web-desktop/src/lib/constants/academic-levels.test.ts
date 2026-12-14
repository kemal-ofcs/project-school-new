import { describe, expect, it } from "bun:test";
import {
  formatTingkatDisplay,
  PRESET_TINGKAT_TEMPLATES,
  parseUnitKeterangan,
  resolveTingkatOptions,
  serializeUnitKeterangan,
  unitDariTingkat,
} from "./academic-levels";

describe("academic-levels", () => {
  it("harus menangani keterangan kosong atau null secara aman", () => {
    expect(parseUnitKeterangan("")).toEqual({
      deskripsi: "",
      daftar_tingkat: [],
    });
    expect(parseUnitKeterangan(null)).toEqual({
      deskripsi: "",
      daftar_tingkat: [],
    });
    expect(parseUnitKeterangan(undefined)).toEqual({
      deskripsi: "",
      daftar_tingkat: [],
    });
  });

  it("harus mengenali keterangan legacy berupa teks biasa tanpa merusaknya", () => {
    const raw = "Satuan pendidikan kejuruan teknik";
    const parsed = parseUnitKeterangan(raw);
    expect(parsed.deskripsi).toBe(raw);
    expect(parsed.daftar_tingkat).toEqual([]);
    expect(
      serializeUnitKeterangan(parsed.deskripsi, parsed.daftar_tingkat),
    ).toBe(raw);
  });

  it("harus berhasil melakukan serialisasi dan parsing JSON daftar tingkat", () => {
    const tingkat = [
      { tingkat: 10, nama: "Kelas 10" },
      { tingkat: 11, nama: "Kelas 11" },
      { tingkat: 12, nama: "Kelas 12" },
    ];
    const serialized = serializeUnitKeterangan("SMK Pusat Keunggulan", tingkat);
    const parsed = parseUnitKeterangan(serialized);

    expect(parsed.deskripsi).toBe("SMK Pusat Keunggulan");
    expect(parsed.daftar_tingkat).toHaveLength(3);
    expect(parsed.daftar_tingkat[0]).toEqual({ tingkat: 10, nama: "Kelas 10" });
    expect(parsed.daftar_tingkat[2]).toEqual({ tingkat: 12, nama: "Kelas 12" });
  });

  it("harus memvalidasi duplikasi dan angka negatif saat serialisasi", () => {
    const duplicateList = [
      { tingkat: 10, nama: "X A" },
      { tingkat: 10, nama: "X B" },
      { tingkat: -1, nama: "Negatif" },
      { tingkat: 11, nama: "XI" },
    ];
    const serialized = serializeUnitKeterangan("Test", duplicateList);
    const parsed = parseUnitKeterangan(serialized);

    expect(parsed.daftar_tingkat).toHaveLength(2);
    expect(parsed.daftar_tingkat[0].tingkat).toBe(10);
    expect(parsed.daftar_tingkat[1].tingkat).toBe(11);
  });

  it("harus me-resolve opsi tingkat dari banyak unit dengan filter", () => {
    const unitList = [
      {
        id_unit: "u-tk",
        nama_unit: "TK",
        keterangan: serializeUnitKeterangan(
          "TK",
          PRESET_TINGKAT_TEMPLATES.tk.tingkat,
        ),
      },
      {
        id_unit: "u-smk",
        nama_unit: "SMK",
        keterangan: serializeUnitKeterangan(
          "SMK",
          PRESET_TINGKAT_TEMPLATES.smk.tingkat,
        ),
      },
    ];

    // Filter khusus TK
    const tkOptions = resolveTingkatOptions(unitList, "u-tk");
    expect(tkOptions).toHaveLength(2);
    expect(tkOptions[0].label).toBe("TK A");
    expect(tkOptions[1].label).toBe("TK B");

    // Filter khusus SMK
    const smkOptions = resolveTingkatOptions(unitList, "u-smk");
    expect(smkOptions).toHaveLength(3);
    expect(smkOptions[0].label).toBe("Kelas 10");

    // Tanpa filter (semua unit aktif)
    const allOptions = resolveTingkatOptions(unitList);
    expect(allOptions).toHaveLength(5);
  });

  it("harus mempertahankan currentTingkat jika nilainya belum ada di unit", () => {
    const unitList = [
      {
        id_unit: "u-tk",
        nama_unit: "TK",
        keterangan: serializeUnitKeterangan("TK", [
          { tingkat: 0, nama: "TK A" },
        ]),
      },
    ];
    // Rombel legacy punya tingkat 10
    const options = resolveTingkatOptions(unitList, undefined, 10);
    expect(options.some((o) => o.tingkat === 10)).toBe(true);
  });

  it("harus memformat label tampilan tingkat dengan benar", () => {
    const unitList = [
      {
        id_unit: "u-tk",
        nama_unit: "TK",
        keterangan: serializeUnitKeterangan("TK", [
          { tingkat: 0, nama: "TK A (Nol Besar)" },
        ]),
      },
    ];

    expect(formatTingkatDisplay(0, unitList)).toBe("TK A (Nol Besar)");
    // Fallback jika tidak ditemukan
    expect(formatTingkatDisplay(10, unitList)).toBe("Kelas 10");
    expect(formatTingkatDisplay(null, unitList)).toBe("-");
  });

  it("memisahkan preset SMA dan SMK beserta jenjang masing-masing", () => {
    expect(PRESET_TINGKAT_TEMPLATES.tk.jenjang).toBe("PAUD");
    expect(PRESET_TINGKAT_TEMPLATES.sd.jenjang).toBe("SD");
    expect(PRESET_TINGKAT_TEMPLATES.smp.jenjang).toBe("SMP");
    expect(PRESET_TINGKAT_TEMPLATES.sma.jenjang).toBe("SMA");
    expect(PRESET_TINGKAT_TEMPLATES.smk.jenjang).toBe("SMK");
    expect(PRESET_TINGKAT_TEMPLATES.smk_4th.jenjang).toBe("SMK");
    expect(PRESET_TINGKAT_TEMPLATES.kuliah.jenjang).toBe("UMUM");
    expect(PRESET_TINGKAT_TEMPLATES.sma.tingkat).toHaveLength(3);
    expect(PRESET_TINGKAT_TEMPLATES.smk.tingkat).toHaveLength(3);
  });
});

describe("unitDariTingkat", () => {
  const unit = (id: string, tingkat: number[]) => ({
    id_unit: id,
    keterangan: JSON.stringify({
      deskripsi: "",
      daftar_tingkat: tingkat.map((t) => ({ tingkat: t, nama: `Kelas ${t}` })),
    }),
  });
  const daftar = [
    unit("smp", [7, 8, 9]),
    unit("sma", [10, 11, 12]),
    unit("smk", [10, 11, 12, 13]),
  ];

  it("mengambil unit bila tingkat itu milik satu unit saja", () => {
    expect(unitDariTingkat(daftar, 8)).toBe("smp");
    expect(unitDariTingkat(daftar, "13")).toBe("smk");
  });

  it("tidak menebak bila tingkat dipakai dua unit atau tidak terdaftar", () => {
    expect(unitDariTingkat(daftar, 10)).toBeNull();
    expect(unitDariTingkat(daftar, 3)).toBeNull();
    expect(unitDariTingkat(daftar, null)).toBeNull();
    expect(
      unitDariTingkat([{ id_unit: "x", keterangan: "teks biasa" }], 1),
    ).toBeNull();
  });
});
