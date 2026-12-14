import { describe, expect, test } from "bun:test";
import {
  AngkaExcel,
  createXlsxBuffer,
  createXlsxWorkbook,
  readWorkbookRows,
} from "./xlsx";
import { createZipArchive } from "./xlsx-writer";

describe("readWorkbookRows CSV", () => {
  test("sel berkutip yang memuat baris baru tetap satu sel", async () => {
    const csv = 'No;"Jml. Saudara\r\nKandung";Nama\r\n;;\r\n1;2;"Ani ""A"""\n';
    expect(await readWorkbookRows(new File([csv], "daftar_pd.csv"))).toEqual([
      ["No", "Jml. Saudara\r\nKandung", "Nama"],
      ["1", "2", 'Ani "A"'],
    ]);
  });
});

// Entri zip ditulis tanpa kompresi, jadi XML sheet terbaca langsung dari
// byte-nya. Pembaca (`readWorkbookTable`) butuh DOMParser peramban.
describe("createXlsxBuffer", () => {
  test("AngkaExcel menjadi sel Angka; nilai lain tetap teks", () => {
    const xml = new TextDecoder().decode(
      createXlsxBuffer(
        ["Kode", "Saldo", "NIK"],
        [["BRG-1", new AngkaExcel(10.25), 12]],
        "Uji",
      ),
    );
    expect(xml).toContain('<c r="B2"><v>10.25</v></c>');
    expect(xml).toContain('<c r="C2" t="inlineStr"><is><t>12</t></is></c>');
  });
});

describe("createXlsxWorkbook", () => {
  test("setiap lembar punya sheet, relasi, dan pane beku sendiri", () => {
    const xml = new TextDecoder().decode(
      createXlsxWorkbook([
        {
          nama: "Rekap",
          headers: ["No", "Nama", "1"],
          rows: [],
          kolomBeku: 2,
          lebar: [5, 30, 4],
        },
        { nama: "Detail", headers: ["Tanggal"], rows: [["2026-10-05"]] },
      ]),
    );
    expect(xml).toContain('<sheet name="Rekap" sheetId="1" r:id="rId1"/>');
    expect(xml).toContain('<sheet name="Detail" sheetId="2" r:id="rId2"/>');
    expect(xml).toContain('Target="worksheets/sheet2.xml"');
    expect(xml).toContain('<pane xSplit="2" ySplit="1" topLeftCell="C2"');
    expect(xml).toContain('<col min="2" max="2" width="30" customWidth="1"/>');
  });

  test("tanpaJudul: baris pertama sudah data, tanpa pane beku", () => {
    const xml = new TextDecoder().decode(
      createXlsxWorkbook([
        {
          nama: "Transfer",
          headers: ["Rekening", "Nominal"],
          rows: [["0012", new AngkaExcel(5000)]],
          kolomBeku: 1,
          tanpaJudul: true,
        },
      ]),
    );
    expect(xml).not.toContain("<t>Rekening</t>");
    expect(xml).not.toContain("<pane");
    expect(xml).toContain(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>0012</t></is></c><c r="B1"><v>5000</v></c></row>',
    );
  });

  test("prefixRows, barisHeader, barisMulaiData, dan createZipArchive", () => {
    const xml = new TextDecoder().decode(
      createXlsxWorkbook([
        {
          nama: "eRapor",
          prefixRows: [["Unit: SD Kemal", "2026/2027"]],
          barisHeader: 3,
          barisMulaiData: 4,
          headers: ["NISN", "Nilai"],
          rows: [["0012345678", new AngkaExcel(88)]],
          kolomBeku: 1,
        },
      ]),
    );
    expect(xml).toContain(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Unit: SD Kemal</t></is></c>',
    );
    expect(xml).toContain(
      '<row r="3"><c r="A3" t="inlineStr"><is><t>NISN</t></is></c>',
    );
    expect(xml).toContain(
      '<row r="4"><c r="A4" t="inlineStr"><is><t>0012345678</t></is></c><c r="B4"><v>88</v></c></row>',
    );
    expect(xml).toContain('<pane xSplit="1" ySplit="3" topLeftCell="B4"');

    const zip = createZipArchive([
      { name: "a.txt", data: new TextEncoder().encode("halo") },
      { name: "b.txt", data: new TextEncoder().encode("dunia") },
    ]);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);
    const decodedZip = new TextDecoder().decode(zip);
    expect(decodedZip).toContain("a.txt");
    expect(decodedZip).toContain("b.txt");
  });
});
