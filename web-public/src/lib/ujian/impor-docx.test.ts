import { describe, expect, test } from "bun:test";
import {
  ekstrakZipDocx,
  MAKS_BYTE_DOCX,
  MAKS_ENTRY_ZIP_DOCX,
  uraiDokumenDocx,
} from "./impor-docx";

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] ?? 0;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function kompresDeflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const salinan = new Uint8Array(data.byteLength);
  salinan.set(data);
  const cs = new CompressionStream("deflate-raw");
  const resp = new Response(new Blob([salinan]).stream().pipeThrough(cs));
  return new Uint8Array(await resp.arrayBuffer());
}

interface EntryZipMasuk {
  nama: string;
  data: Uint8Array;
  deflate?: boolean;
}

async function bangunZip(entries: EntryZipMasuk[]): Promise<ArrayBuffer> {
  const encoder = new TextEncoder();
  const bagianLokal: Uint8Array[] = [];
  const bagianCd: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const namaBytes = encoder.encode(entry.nama);
    const metode = entry.deflate ? 8 : 0;
    const payload = entry.deflate
      ? await kompresDeflateRaw(entry.data)
      : entry.data;
    const crc = crc32(entry.data);

    const lfh = new Uint8Array(30 + namaBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, metode, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, namaBytes.length, true);
    lfh.set(namaBytes, 30);

    const cdh = new Uint8Array(46 + namaBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, metode, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, namaBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(namaBytes, 46);

    bagianLokal.push(lfh, payload);
    bagianCd.push(cdh);
    offset += lfh.length + payload.length;
  }

  const ukuranCd = bagianCd.reduce((acc, b) => acc + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, ukuranCd, true);
  ev.setUint32(16, offset, true);

  const total = offset + ukuranCd + eocd.length;
  const hasil = new Uint8Array(total);
  let pos = 0;
  for (const b of bagianLokal) {
    hasil.set(b, pos);
    pos += b.length;
  }
  for (const b of bagianCd) {
    hasil.set(b, pos);
    pos += b.length;
  }
  hasil.set(eocd, pos);
  return hasil.buffer;
}

describe("Pembaca .docx murni (impor-docx)", () => {
  test("mengekstrak auto-numbering, tabel, rumus oMath, gambar PNG, dan kunci akhir", async () => {
    const enc = new TextEncoder();
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:abstractNum w:abstractNumId="10">
          <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
          <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/></w:lvl>
        </w:abstractNum>
        <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
      </w:numbering>`;

    const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/grafik.png"/>
      </Relationships>`;

    const documentXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
                  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
                  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body>
          <w:p>
            <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
            <w:r><w:t>Hitung nilai dari </w:t></w:r>
            <m:oMath>
              <m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f>
              <m:r><m:t>+</m:t></m:r>
              <m:rad><m:e><m:r><m:t>9</m:t></m:r></m:e></m:rad>
            </m:oMath>
            <w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r>
          </w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>2,5</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>3,5</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>4,5</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>5,5</w:t></w:r></w:p>
          <w:p>
            <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
            <w:r><w:t>Perhatikan tabel data berikut:</w:t></w:r>
          </w:p>
          <w:tbl>
            <w:tr><w:tc><w:p><w:r><w:t>X</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Y</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>4</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
          <w:p><w:r><w:t>KUNCI JAWABAN</w:t></w:r></w:p>
          <w:p><w:r><w:t>1. B</w:t></w:r></w:p>
        </w:body>
      </w:document>`;

    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);

    const docxBuffer = await bangunZip([
      {
        nama: "word/numbering.xml",
        data: enc.encode(numberingXml),
        deflate: true,
      },
      {
        nama: "word/_rels/document.xml.rels",
        data: enc.encode(relsXml),
        deflate: true,
      },
      {
        nama: "word/document.xml",
        data: enc.encode(documentXml),
        deflate: true,
      },
      { nama: "word/media/grafik.png", data: pngBytes, deflate: false },
    ]);

    const hasil = await uraiDokumenDocx(docxBuffer);
    expect(hasil.draf).toHaveLength(2);

    const soal1 = hasil.draf[0];
    expect(soal1?.tipe).toBe("pg");
    expect(soal1?.pertanyaanTeks).toContain("$\\frac{1}{2}+\\sqrt{9}$");
    expect(soal1?.gambarSoal?.mimeType).toBe("image/png");
    expect(soal1?.gambarSoal?.bytes).toEqual(pngBytes);
    expect(soal1?.opsi.map((o) => o.teks)).toEqual([
      "2,5",
      "3,5",
      "4,5",
      "5,5",
    ]);
    expect(soal1?.kunciPg).toBe("B");

    const soal2 = hasil.draf[1];
    expect(soal2?.tipe).toBe("uraian");
    expect(soal2?.pertanyaanTeks).toContain("| X | Y |");
    expect(soal2?.pertanyaanTeks).toContain("| 2 | 4 |");
  });

  test("menolak berkas rusak, .doc lama, ukuran >15MB, dan jumlah entry ZIP berlebih", async () => {
    // 1. Berkas rusak
    await expect(
      ekstrakZipDocx(new Uint8Array([1, 2, 3, 4]).buffer),
    ).rejects.toThrow("format Word");

    // 2. Magic bytes .doc lama (OLE)
    const docLama = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]);
    await expect(ekstrakZipDocx(docLama.buffer)).rejects.toThrow(".doc");

    // 3. Ukuran melebihi 15 MB
    const terlaluBesar = new ArrayBuffer(MAKS_BYTE_DOCX + 1);
    await expect(ekstrakZipDocx(terlaluBesar)).rejects.toThrow("15 MB");

    // 4. ZIP bomb jumlah entry > 250
    const enc = new TextEncoder();
    const banyakEntry: EntryZipMasuk[] = Array.from(
      { length: MAKS_ENTRY_ZIP_DOCX + 1 },
      (_, i) => ({
        nama: `word/extra-${i}.txt`,
        data: enc.encode("x"),
      }),
    );
    const zipBanyak = await bangunZip(banyakEntry);
    await expect(ekstrakZipDocx(zipBanyak)).rejects.toThrow("komponen");
  });

  test("mengonversi superscript/subscript Word dan penomoran romawi di dalam soal", async () => {
    const enc = new TextEncoder();
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:abstractNum w:abstractNumId="1">
          <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
          <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerRoman"/></w:lvl>
          <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/></w:lvl>
        </w:abstractNum>
        <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
      </w:numbering>`;
    const docXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Perhatikan persamaan berikut:</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>2x</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r><w:r><w:t> - 3y = 6</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Luas 16 cm</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>16 cm</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>32 cm</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>48 cm</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>64 cm</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r></w:p>
        </w:body>
      </w:document>`;

    const zip = await bangunZip([
      { nama: "word/document.xml", data: enc.encode(docXml), deflate: true },
      { nama: "word/numbering.xml", data: enc.encode(numberingXml) },
    ]);
    const hasil = await uraiDokumenDocx(zip);
    expect(hasil.draf).toHaveLength(1);
    expect(hasil.draf[0]?.pertanyaanTeks).toContain("(i) 2x² - 3y = 6");
    expect(hasil.draf[0]?.pertanyaanTeks).toContain("(ii) Luas 16 cm²");
    expect(hasil.draf[0]?.opsi.map((o) => o.teks)).toEqual([
      "16 cm²",
      "32 cm²",
      "48 cm²",
      "64 cm²",
    ]);
  });

  test("membaca numbering yang diwarisi dari word/styles.xml dan lvlOverride untuk memisahkan 5 soal uraian", async () => {
    const enc = new TextEncoder();
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:style w:type="paragraph" w:styleId="SoalUraianStyle">
          <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>
        </w:style>
      </w:styles>`;
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:abstractNum w:abstractNumId="1">
          <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
        </w:abstractNum>
        <w:num w:numId="2">
          <w:abstractNumId w:val="1"/>
          <w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>
        </w:num>
      </w:numbering>`;
    const docXml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Jawablah pertanyaan di bawah ini dengan benar!</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="SoalUraianStyle"/></w:pPr><w:r><w:t>Soal uraian satu?</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="SoalUraianStyle"/></w:pPr><w:r><w:t>Soal uraian dua?</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="SoalUraianStyle"/></w:pPr><w:r><w:t>Soal uraian tiga?</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="SoalUraianStyle"/></w:pPr><w:r><w:t>Soal uraian empat?</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="SoalUraianStyle"/></w:pPr><w:r><w:t>Soal uraian lima?</w:t></w:r></w:p>
        </w:body>
      </w:document>`;

    const zip = await bangunZip([
      { nama: "word/document.xml", data: enc.encode(docXml), deflate: true },
      { nama: "word/numbering.xml", data: enc.encode(numberingXml) },
      { nama: "word/styles.xml", data: enc.encode(stylesXml) },
    ]);
    const hasil = await uraiDokumenDocx(zip);
    expect(hasil.draf).toHaveLength(5);
    expect(hasil.draf.every((d) => d.tipe === "uraian")).toBe(true);
    expect(hasil.draf.map((d) => d.pertanyaanTeks)).toEqual([
      "Soal uraian satu?",
      "Soal uraian dua?",
      "Soal uraian tiga?",
      "Soal uraian empat?",
      "Soal uraian lima?",
    ]);
  });
});
