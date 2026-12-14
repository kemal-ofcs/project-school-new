import type {
  ButirUjianItem,
  DetailPaketUjian,
  PaketUjianRingkas,
} from "@/lib/services/ujian-bank-soal";
import type {
  KunciIsianAngka,
  KunciIsianSingkat,
  KunciPg,
  KunciUraian,
} from "@/lib/validations/ujian-bank-soal";
import { parseTeksSoal } from "./parse-teks-soal";

/**
 * Penulis berkas Microsoft Word (`.docx` / OOXML) murni tanpa dependensi
 * eksternal untuk ekspor paket Bank Soal.
 *
 * Hasil dokumen dapat dibuka di Microsoft Word, LibreOffice Writer, Google
 * Docs, maupun WPS Office, serta kompatibel penuh untuk diimpor kembali lewat
 * `uraiDokumenDocx`.
 */

export interface GambarEksporDocx {
  bytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
}

export interface OpsiEksporDocx {
  sertakanKunci: boolean;
  sertakanPembahasan: boolean;
  gambarMap?: ReadonlyMap<string, GambarEksporDocx>;
  namaSekolah?: string;
}

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c;
}

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ (buf[i] ?? 0)) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function createZipArchive(files: ZipEntry[]): Uint8Array {
  const textEncoder = new TextEncoder();
  const records: Array<{
    nameBytes: Uint8Array;
    data: Uint8Array;
    crc: number;
    offset: number;
  }> = [];
  const parts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = textEncoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename
    lv.setUint16(8, 0, true); // Store
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    records.push({ nameBytes, data: file.data, crc, offset });
    parts.push(lfh, file.data);
    offset += lfh.length + size;
  }

  const cdStart = offset;
  let cdSize = 0;

  for (const rec of records) {
    const cdh = new Uint8Array(46 + rec.nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, rec.crc, true);
    cv.setUint32(20, rec.data.length, true);
    cv.setUint32(24, rec.data.length, true);
    cv.setUint16(28, rec.nameBytes.length, true);
    cv.setUint32(42, rec.offset, true);
    cdh.set(rec.nameBytes, 46);

    parts.push(cdh);
    cdSize += cdh.length;
  }

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, records.length, true);
  ev.setUint16(10, records.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  parts.push(eocd);

  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const p of parts) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}

function escapeXml(str: string): string {
  return (
    str
      .replace(
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
        "",
      )
      // biome-ignore lint/suspicious/noControlCharactersInRegex: hapus karakter kontrol ilegal XML 1.0
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;")
  );
}

function bacaDimensiGambar(
  bytes: Uint8Array,
  mimeType: GambarEksporDocx["mimeType"],
): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (mimeType === "image/png" && bytes.length >= 24) {
    const w = view.getUint32(16, false);
    const h = view.getUint32(20, false);
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  if (mimeType === "image/jpeg" && bytes.length >= 4) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) break;
      const marker = bytes[i + 1] ?? 0;
      i += 2;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue;
      if (i + 2 > bytes.length) break;
      const segLen = view.getUint16(i, false);
      if (segLen < 2) break;
      const adalahSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (adalahSof && i + 7 < bytes.length) {
        const h = view.getUint16(i + 3, false);
        const w = view.getUint16(i + 5, false);
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      i += segLen;
    }
  }

  if (mimeType === "image/webp" && bytes.length >= 30) {
    const chunk = String.fromCharCode(
      bytes[12] ?? 0,
      bytes[13] ?? 0,
      bytes[14] ?? 0,
      bytes[15] ?? 0,
    );
    if (chunk === "VP8 " && bytes.length >= 30) {
      const w = view.getUint16(26, true) & 0x3fff;
      const h = view.getUint16(28, true) & 0x3fff;
      if (w > 0 && h > 0) return { width: w, height: h };
    }
    if (chunk === "VP8L" && bytes.length >= 25) {
      const b0 = bytes[21] ?? 0;
      const b1 = bytes[22] ?? 0;
      const b2 = bytes[23] ?? 0;
      const b3 = bytes[24] ?? 0;
      const w = 1 + (((b1 & 0x3f) << 8) | b0);
      const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      if (w > 0 && h > 0) return { width: w, height: h };
    }
    if (chunk === "VP8X" && bytes.length >= 30) {
      const w =
        1 +
        ((bytes[24] ?? 0) | ((bytes[25] ?? 0) << 8) | ((bytes[26] ?? 0) << 16));
      const h =
        1 +
        ((bytes[27] ?? 0) | ((bytes[28] ?? 0) << 8) | ((bytes[29] ?? 0) << 16));
      if (w > 0 && h > 0) return { width: w, height: h };
    }
  }

  return { width: 640, height: 360 };
}

function ekstensiMime(mimeType: GambarEksporDocx["mimeType"]): string {
  if (mimeType === "image/jpeg") return "jpeg";
  if (mimeType === "image/webp") return "webp";
  return "png";
}

interface GayaRun {
  bold?: boolean;
  italic?: boolean;
  sizeHalfPt?: number;
  color?: string;
}

function xmlRunTeks(teks: string, gaya?: GayaRun): string {
  const rPrBagian: string[] = [];
  if (gaya?.bold) rPrBagian.push("<w:b/>");
  if (gaya?.italic) rPrBagian.push("<w:i/>");
  if (gaya?.color) rPrBagian.push(`<w:color w:val="${gaya.color}"/>`);
  if (gaya?.sizeHalfPt) {
    rPrBagian.push(
      `<w:sz w:val="${gaya.sizeHalfPt}"/><w:szCs w:val="${gaya.sizeHalfPt}"/>`,
    );
  }
  const rPr =
    rPrBagian.length > 0 ? `<w:rPr>${rPrBagian.join("")}</w:rPr>` : "";

  const baris = teks.replace(/\r\n/g, "\n").split("\n");
  const bagian: string[] = [];
  for (let i = 0; i < baris.length; i++) {
    if (i > 0) bagian.push("<w:br/>");
    const segmenTab = (baris[i] ?? "").split("\t");
    for (let t = 0; t < segmenTab.length; t++) {
      if (t > 0) bagian.push("<w:tab/>");
      const potongan = segmenTab[t] ?? "";
      if (potongan.length > 0) {
        bagian.push(`<w:t xml:space="preserve">${escapeXml(potongan)}</w:t>`);
      }
    }
  }
  if (bagian.length === 0) return "";
  return `<w:r>${rPr}${bagian.join("")}</w:r>`;
}

interface GayaParagraf {
  align?: "left" | "center" | "right" | "both";
  spaceBefore?: number;
  spaceAfter?: number;
  indentLeft?: number;
  hanging?: number;
  bottomBorder?: boolean;
  topBorder?: boolean;
  keepNext?: boolean;
}

function xmlParagraf(isiRuns: string, gaya?: GayaParagraf): string {
  const pPrBagian: string[] = [];
  if (gaya?.keepNext) pPrBagian.push("<w:keepNext/>");
  if (gaya?.topBorder || gaya?.bottomBorder) {
    const bdr: string[] = [];
    if (gaya.topBorder) {
      bdr.push('<w:top w:val="single" w:sz="6" w:space="6" w:color="CBD5E1"/>');
    }
    if (gaya.bottomBorder) {
      bdr.push(
        '<w:bottom w:val="single" w:sz="12" w:space="6" w:color="334155"/>',
      );
    }
    pPrBagian.push(`<w:pBdr>${bdr.join("")}</w:pBdr>`);
  }
  if (gaya?.spaceBefore !== undefined || gaya?.spaceAfter !== undefined) {
    const before = gaya.spaceBefore ?? 0;
    const after = gaya.spaceAfter ?? 80;
    pPrBagian.push(
      `<w:spacing w:before="${before}" w:after="${after}" w:line="276" w:lineRule="auto"/>`,
    );
  }
  if (gaya?.indentLeft !== undefined || gaya?.hanging !== undefined) {
    const left = gaya.indentLeft ?? 0;
    const hanging = gaya.hanging ? ` w:hanging="${gaya.hanging}"` : "";
    pPrBagian.push(`<w:ind w:left="${left}"${hanging}/>`);
  }
  if (gaya?.align) {
    pPrBagian.push(`<w:jc w:val="${gaya.align}"/>`);
  }
  const pPr =
    pPrBagian.length > 0 ? `<w:pPr>${pPrBagian.join("")}</w:pPr>` : "";
  return `<w:p>${pPr}${isiRuns}</w:p>`;
}

function xmlTabel(header: string[], baris: string[][]): string {
  const jumlahKolom = Math.max(header.length, ...baris.map((r) => r.length), 1);
  const lebarTotalDxa = 9360; // ~16.5 cm pada A4 margin 2 cm
  const lebarKolom = Math.floor(lebarTotalDxa / jumlahKolom);
  const grid = Array.from(
    { length: jumlahKolom },
    () => `<w:gridCol w:w="${lebarKolom}"/>`,
  ).join("");

  const buatBaris = (selList: string[], adalahHeader: boolean) => {
    const selXml = Array.from({ length: jumlahKolom }, (_, idx) => {
      const isi = selList[idx] ?? "";
      const shd = adalahHeader
        ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>'
        : "";
      return `<w:tc><w:tcPr><w:tcW w:w="${lebarKolom}" w:type="dxa"/>${shd}<w:tcMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>${xmlParagraf(xmlRunTeks(isi, { bold: adalahHeader, sizeHalfPt: 20 }), { spaceBefore: 0, spaceAfter: 0 })}</w:tc>`;
    }).join("");
    return `<w:tr>${selXml}</w:tr>`;
  };

  return `<w:tbl><w:tblPr><w:tblW w:w="${lebarTotalDxa}" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders><w:tblInd w:w="360" w:type="dxa"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${buatBaris(header, true)}${baris.map((r) => buatBaris(r, false)).join("")}</w:tbl>`;
}

function xmlDrawingGambar(
  rId: string,
  docPrId: number,
  nama: string,
  lebarEmu: number,
  tinggiEmu: number,
): string {
  const aman = escapeXml(nama);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${lebarEmu}" cy="${tinggiEmu}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPrId}" name="${aman}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${aman}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${lebarEmu}" cy="${tinggiEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function gabungTokenInline(
  isi: Array<{ jenis: "teks" | "rumus_inline"; nilai: string }>,
): string {
  return isi
    .map((tok) => (tok.jenis === "rumus_inline" ? `$${tok.nilai}$` : tok.nilai))
    .join("");
}

function tagTipeNonPg(tipe: ButirUjianItem["tipe"]): string {
  if (tipe === "isian_angka") return "[ISIAN_ANGKA] ";
  if (tipe === "isian_singkat") return "[ISIAN_SINGKAT] ";
  if (tipe === "uraian") return "[URAIAN] ";
  return "";
}

export function namaBerkasPaketDocx(
  paket: PaketUjianRingkas,
  sertakanKunci: boolean,
): string {
  const dasar = `${paket.namaMapel}-${paket.judul}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
  const sufiks = sertakanKunci ? "-guru-kunci" : "-soal";
  return `${dasar || "paket-soal"}${sufiks}.docx`;
}

/**
 * Membangun berkas `.docx` siap unduh dari detail paket soal dan peta gambar.
 */
export function bangunDokumenPaketDocx(
  detail: DetailPaketUjian,
  opsi?: Partial<OpsiEksporDocx>,
): Uint8Array {
  const sertakanKunci = opsi?.sertakanKunci ?? false;
  const sertakanPembahasan = opsi?.sertakanPembahasan ?? sertakanKunci;
  const gambarMap = opsi?.gambarMap;
  const namaSekolah = opsi?.namaSekolah?.trim();

  const { paket, butir } = detail;
  const mediaEntries: ZipEntry[] = [];
  const relsGambar: Array<{ rId: string; target: string }> = [];
  const idGambarKeRel = new Map<
    string,
    { rId: string; width: number; height: number; nama: string }
  >();
  let rIdCounter = 2; // rId1 dipakai styles.xml
  let docPrCounter = 1;

  const daftarkanGambar = (
    idGambar: string | null | undefined,
    maksLebarCm: number,
    maksTinggiCm: number,
  ): string | null => {
    if (!idGambar || !gambarMap) return null;
    const data = gambarMap.get(idGambar);
    if (!data || data.bytes.byteLength === 0) return null;

    let info = idGambarKeRel.get(idGambar);
    if (!info) {
      const rId = `rId${rIdCounter++}`;
      const ext = ekstensiMime(data.mimeType);
      const nama = `image${relsGambar.length + 1}.${ext}`;
      const target = `media/${nama}`;
      const dim = bacaDimensiGambar(data.bytes, data.mimeType);
      mediaEntries.push({ name: `word/${target}`, data: data.bytes });
      relsGambar.push({ rId, target });
      info = { rId, width: dim.width, height: dim.height, nama };
      idGambarKeRel.set(idGambar, info);
    }

    // 1 cm = 360000 EMU, 1 px (96 dpi) = 9525 EMU
    const emuPerPx = 9525;
    let cx = info.width * emuPerPx;
    let cy = info.height * emuPerPx;
    const maksCx = Math.round(maksLebarCm * 360_000);
    const maksCy = Math.round(maksTinggiCm * 360_000);
    const skala = Math.min(
      1,
      maksCx / Math.max(1, cx),
      maksCy / Math.max(1, cy),
    );
    cx = Math.max(91_440, Math.round(cx * skala));
    cy = Math.max(91_440, Math.round(cy * skala));

    return xmlDrawingGambar(info.rId, docPrCounter++, info.nama, cx, cy);
  };

  const bodyBagian: string[] = [];

  // Kop / Informasi Paket
  if (namaSekolah) {
    bodyBagian.push(
      xmlParagraf(
        xmlRunTeks(namaSekolah.toUpperCase(), {
          bold: true,
          sizeHalfPt: 22,
          color: "334155",
        }),
        { align: "center", spaceBefore: 0, spaceAfter: 40 },
      ),
    );
  }

  bodyBagian.push(
    xmlParagraf(
      xmlRunTeks(paket.judul, { bold: true, sizeHalfPt: 28, color: "0F172A" }),
      { align: "center", spaceBefore: 0, spaceAfter: 60 },
    ),
  );

  const metaBagian = [
    `Mata Pelajaran: ${paket.namaMapel}`,
    paket.tingkat !== null ? `Kelas: ${paket.tingkat}` : null,
    `Jumlah Soal: ${butir.length}`,
    sertakanKunci ? `Total Bobot: ${paket.totalBobot}` : null,
    sertakanKunci ? "Versi: Guru (dengan Kunci)" : "Versi: Naskah Soal",
  ].filter(Boolean);

  bodyBagian.push(
    xmlParagraf(
      xmlRunTeks(metaBagian.join("   |   "), {
        sizeHalfPt: 19,
        color: "475569",
      }),
      { align: "center", spaceBefore: 0, spaceAfter: 120, bottomBorder: true },
    ),
  );

  if (paket.deskripsi?.trim()) {
    bodyBagian.push(
      xmlParagraf(
        xmlRunTeks(paket.deskripsi.trim(), {
          italic: true,
          sizeHalfPt: 20,
          color: "475569",
        }),
        { spaceBefore: 80, spaceAfter: 120 },
      ),
    );
  }

  const kunciPgDaftar: Array<{ nomor: number; jawaban: string }> = [];

  for (let idx = 0; idx < butir.length; idx++) {
    const item = butir[idx];
    if (!item) continue;
    const nomor = idx + 1;
    const blokPertanyaan = parseTeksSoal(item.pertanyaanTeks);
    const awalanTipe =
      sertakanKunci && item.tipe !== "pg" ? tagTipeNonPg(item.tipe) : "";
    const awalanNomor = `${nomor}. ${awalanTipe}`;

    if (blokPertanyaan.length === 0) {
      bodyBagian.push(
        xmlParagraf(xmlRunTeks(awalanNomor, { bold: true }), {
          spaceBefore: 140,
          spaceAfter: 60,
          indentLeft: 360,
          hanging: 360,
        }),
      );
    } else {
      let sudahTulisNomor = false;
      for (const blok of blokPertanyaan) {
        if (blok.jenis === "paragraf") {
          const teksParagraf = gabungTokenInline(blok.isi);
          const runs = sudahTulisNomor
            ? xmlRunTeks(teksParagraf)
            : `${xmlRunTeks(awalanNomor, { bold: true })}${xmlRunTeks(teksParagraf)}`;
          bodyBagian.push(
            xmlParagraf(runs, {
              spaceBefore: sudahTulisNomor ? 40 : 140,
              spaceAfter: 60,
              indentLeft: 360,
              hanging: sudahTulisNomor ? 0 : 360,
            }),
          );
          sudahTulisNomor = true;
        } else if (blok.jenis === "rumus_blok") {
          if (!sudahTulisNomor) {
            bodyBagian.push(
              xmlParagraf(
                `${xmlRunTeks(awalanNomor, { bold: true })}${xmlRunTeks(`$$${blok.nilai}$$`)}`,
                {
                  spaceBefore: 140,
                  spaceAfter: 60,
                  indentLeft: 360,
                  hanging: 360,
                },
              ),
            );
            sudahTulisNomor = true;
          } else {
            bodyBagian.push(
              xmlParagraf(xmlRunTeks(`$$${blok.nilai}$$`), {
                spaceBefore: 40,
                spaceAfter: 60,
                indentLeft: 540,
              }),
            );
          }
        } else if (blok.jenis === "tabel") {
          if (!sudahTulisNomor) {
            bodyBagian.push(
              xmlParagraf(xmlRunTeks(awalanNomor, { bold: true }), {
                spaceBefore: 140,
                spaceAfter: 40,
                indentLeft: 360,
                hanging: 360,
              }),
            );
            sudahTulisNomor = true;
          }
          bodyBagian.push(xmlTabel(blok.header, blok.baris));
        }
      }
    }

    // Gambar soal
    const drawingSoal = daftarkanGambar(item.idGambarSoal, 12, 8);
    if (drawingSoal) {
      bodyBagian.push(
        xmlParagraf(drawingSoal, {
          spaceBefore: 40,
          spaceAfter: 80,
          indentLeft: 360,
        }),
      );
    }

    if (item.idVideoSoal) {
      bodyBagian.push(
        xmlParagraf(
          xmlRunTeks(
            "[Lampiran Video Soal — hanya dapat diputar di portal ujian]",
            { italic: true, color: "64748B" },
          ),
          {
            spaceBefore: 40,
            spaceAfter: 80,
            indentLeft: 360,
          },
        ),
      );
    }

    // Opsi PG
    if (item.tipe === "pg" && item.opsi && item.opsi.length > 0) {
      const kunciPg = (item.kunci as KunciPg)?.jawaban ?? "";
      if (kunciPg) {
        kunciPgDaftar.push({ nomor, jawaban: kunciPg });
      }
      for (const op of item.opsi) {
        const adalahBenar = sertakanKunci && op.kunci === kunciPg;
        const gayaOpsi: GayaRun = adalahBenar
          ? { bold: true, color: "166534" }
          : {};
        const teksOpsi = op.teks?.trim() ?? "";
        const drawingOpsi = daftarkanGambar(op.idGambar, 6, 4.5);

        const runLabel = xmlRunTeks(`${op.kunci}. `, {
          bold: true,
          color: adalahBenar ? "166534" : undefined,
        });
        const runIsi = teksOpsi ? xmlRunTeks(teksOpsi, gayaOpsi) : "";
        bodyBagian.push(
          xmlParagraf(`${runLabel}${runIsi}`, {
            spaceBefore: 20,
            spaceAfter: drawingOpsi ? 20 : 40,
            indentLeft: 720,
            hanging: 360,
          }),
        );
        if (drawingOpsi) {
          bodyBagian.push(
            xmlParagraf(drawingOpsi, {
              spaceBefore: 20,
              spaceAfter: 60,
              indentLeft: 720,
            }),
          );
        }
      }
    } else if (!sertakanKunci) {
      // Ruang jawab cetak untuk naskah siswa non-PG
      const jumlahGaris = item.tipe === "uraian" ? 3 : 1;
      for (let g = 0; g < jumlahGaris; g++) {
        bodyBagian.push(
          xmlParagraf(
            xmlRunTeks(
              g === 0
                ? "Jawab: ____________________________________________________________"
                : "___________________________________________________________________",
              { color: "94A3B8", sizeHalfPt: 20 },
            ),
            { spaceBefore: 40, spaceAfter: 60, indentLeft: 360 },
          ),
        );
      }
    }

    // Informasi kunci non-PG & bobot (mode Guru)
    if (sertakanKunci) {
      if (item.tipe === "isian_angka") {
        const k = item.kunci as KunciIsianAngka;
        const satuan = k.satuan ? ` ${k.satuan}` : "";
        const tol = k.toleransi ? ` (toleransi ±${k.toleransi})` : "";
        bodyBagian.push(
          xmlParagraf(
            xmlRunTeks(`Kunci Angka: ${k.nilai}${satuan}${tol}`, {
              italic: true,
              sizeHalfPt: 20,
              color: "166534",
            }),
            { spaceBefore: 20, spaceAfter: 40, indentLeft: 360 },
          ),
        );
      } else if (item.tipe === "isian_singkat") {
        const k = item.kunci as KunciIsianSingkat;
        bodyBagian.push(
          xmlParagraf(
            xmlRunTeks(`Kunci Diterima: ${k.jawabanBenar.join(" | ")}`, {
              italic: true,
              sizeHalfPt: 20,
              color: "166534",
            }),
            { spaceBefore: 20, spaceAfter: 40, indentLeft: 360 },
          ),
        );
      } else if (item.tipe === "uraian") {
        const k = item.kunci as KunciUraian;
        if (k.pedomanPenskoran?.trim()) {
          bodyBagian.push(
            xmlParagraf(
              xmlRunTeks(`Pedoman Penskoran: ${k.pedomanPenskoran.trim()}`, {
                italic: true,
                sizeHalfPt: 20,
                color: "166534",
              }),
              { spaceBefore: 20, spaceAfter: 40, indentLeft: 360 },
            ),
          );
        }
      }

      if (item.bobotPoin !== 1) {
        bodyBagian.push(
          xmlParagraf(
            xmlRunTeks(`Bobot: ${item.bobotPoin}`, {
              sizeHalfPt: 19,
              color: "475569",
            }),
            { spaceBefore: 10, spaceAfter: 40, indentLeft: 360 },
          ),
        );
      }
    }

    if (sertakanPembahasan && item.pembahasanTeks?.trim()) {
      bodyBagian.push(
        xmlParagraf(
          xmlRunTeks(`Pembahasan: ${item.pembahasanTeks.trim()}`, {
            italic: true,
            sizeHalfPt: 20,
            color: "1E3A8A",
          }),
          { spaceBefore: 20, spaceAfter: 60, indentLeft: 360 },
        ),
      );
    }
  }

  // Bagian Kunci Jawaban PG di akhir dokumen (mode Guru)
  if (sertakanKunci && kunciPgDaftar.length > 0) {
    bodyBagian.push(
      xmlParagraf(
        xmlRunTeks("KUNCI JAWABAN", {
          bold: true,
          sizeHalfPt: 24,
          color: "0F172A",
        }),
        { spaceBefore: 240, spaceAfter: 100, topBorder: true, keepNext: true },
      ),
    );

    const perBaris = 5;
    for (let i = 0; i < kunciPgDaftar.length; i += perBaris) {
      const potongan = kunciPgDaftar
        .slice(i, i + perBaris)
        .map((k) => `${k.nomor}. ${k.jawaban}`)
        .join("\t\t");
      bodyBagian.push(
        xmlParagraf(xmlRunTeks(potongan, { bold: true, sizeHalfPt: 21 }), {
          spaceBefore: 20,
          spaceAfter: 40,
        }),
      );
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyBagian.join("\n    ")}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:color w:val="0F172A"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="80" w:line="276" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
</w:styles>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsItems = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    ...relsGambar.map(
      (g) =>
        `<Relationship Id="${g.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${g.target}"/>`,
    ),
  ].join("\n  ");

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${docRelsItems}
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="webp" ContentType="image/webp"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const enc = new TextEncoder();
  return createZipArchive([
    { name: "[Content_Types].xml", data: enc.encode(contentTypesXml) },
    { name: "_rels/.rels", data: enc.encode(relsXml) },
    { name: "word/document.xml", data: enc.encode(documentXml) },
    { name: "word/styles.xml", data: enc.encode(stylesXml) },
    { name: "word/_rels/document.xml.rels", data: enc.encode(docRelsXml) },
    ...mediaEntries,
  ]);
}
