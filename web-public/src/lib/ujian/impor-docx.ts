import {
  type GambarLokalImpor,
  type HasilParseImporSoal,
  PENANDA_KUNCI_INTERNAL,
  parseImporSoalDariTeks,
} from "./impor-soal-parser";

export const MAKS_BYTE_DOCX = 15 * 1024 * 1024; // 15 MB
export const MAKS_ENTRY_ZIP_DOCX = 250;
export const MAKS_BYTE_DEKOMPRESI_DOCX = 30 * 1024 * 1024; // 30 MB

export interface IsiZipDocx {
  teksXml: Map<string, string>;
  media: Map<string, Uint8Array>;
}

async function dekompresiDeflateRaw(
  terkompresi: Uint8Array,
): Promise<Uint8Array> {
  const salinan = new Uint8Array(terkompresi.byteLength);
  salinan.set(terkompresi);
  const blob = new Blob([salinan]);
  const ds = new DecompressionStream("deflate-raw");
  const resp = new Response(blob.stream().pipeThrough(ds));
  const buf = await resp.arrayBuffer();
  return new Uint8Array(buf);
}

function adalahFileDocLama(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  );
}

function namaPathAman(nama: string): boolean {
  if (!nama || nama.startsWith("/") || nama.startsWith("\\")) return false;
  return !nama.split(/[\\/]/).some((seg) => seg === "..");
}

/**
 * Mengekstrak XML dan media dari berkas `.docx` (ZIP) dengan proteksi ukuran,
 * proteksi path traversal, serta proteksi ZIP bomb pada byte output aktual.
 */
export async function ekstrakZipDocx(buffer: ArrayBuffer): Promise<IsiZipDocx> {
  if (buffer.byteLength === 0) {
    throw new Error("Berkas Word (.docx) kosong.");
  }
  if (buffer.byteLength > MAKS_BYTE_DOCX) {
    throw new Error("Ukuran berkas Word (.docx) maksimal 15 MB.");
  }

  const bytes = new Uint8Array(buffer);
  if (adalahFileDocLama(bytes)) {
    throw new Error(
      "Format .doc (Word 97-2003) belum didukung langsung. Simpan ulang sebagai .docx di Microsoft Word atau gunakan tab 'Tempel dari Word'.",
    );
  }

  const view = new DataView(buffer);
  const textDecoder = new TextDecoder();

  let eocdOffset = -1;
  const batasCari = Math.max(0, buffer.byteLength - 65_557);
  for (let i = buffer.byteLength - 22; i >= batasCari; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error(
      "Berkas tidak valid atau bukan format Word (.docx) yang benar.",
    );
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  if (totalEntries > MAKS_ENTRY_ZIP_DOCX) {
    throw new Error(
      `Berkas .docx mengandung terlalu banyak komponen (${totalEntries} entry, maksimal ${MAKS_ENTRY_ZIP_DOCX}).`,
    );
  }

  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const teksXml = new Map<string, string>();
  const media = new Map<string, Uint8Array>();
  let totalDekompresi = 0;
  let cdPos = cdOffset;

  for (let i = 0; i < totalEntries && cdPos + 46 <= buffer.byteLength; i++) {
    if (view.getUint32(cdPos, true) !== 0x02014b50) break;

    const metode = view.getUint16(cdPos + 10, true);
    const ukuranKompresi = view.getUint32(cdPos + 20, true);
    const panjangNama = view.getUint16(cdPos + 28, true);
    const panjangEkstra = view.getUint16(cdPos + 30, true);
    const panjangKomentar = view.getUint16(cdPos + 32, true);
    const offsetLokal = view.getUint32(cdPos + 42, true);

    const nama = textDecoder.decode(
      bytes.subarray(cdPos + 46, cdPos + 46 + panjangNama),
    );
    cdPos += 46 + panjangNama + panjangEkstra + panjangKomentar;

    if (!namaPathAman(nama)) continue;

    const adalahXmlPenting =
      nama === "word/document.xml" ||
      nama === "word/numbering.xml" ||
      nama === "word/styles.xml" ||
      nama === "word/_rels/document.xml.rels";
    const adalahMedia = nama.startsWith("word/media/") && !nama.endsWith("/");

    if (!adalahXmlPenting && !adalahMedia) continue;
    if (offsetLokal + 30 > buffer.byteLength) continue;

    const lokalNamaLen = view.getUint16(offsetLokal + 26, true);
    const lokalEkstraLen = view.getUint16(offsetLokal + 28, true);
    const mulaiData = offsetLokal + 30 + lokalNamaLen + lokalEkstraLen;
    const akhirData = mulaiData + ukuranKompresi;
    if (akhirData > buffer.byteLength) {
      throw new Error("Berkas .docx rusak (header ZIP tidak cocok).");
    }

    const mentah = bytes.subarray(mulaiData, akhirData);
    let hasilByte: Uint8Array;
    if (metode === 0) {
      hasilByte = new Uint8Array(mentah);
    } else if (metode === 8) {
      hasilByte = await dekompresiDeflateRaw(mentah);
    } else {
      throw new Error("Metode kompresi ZIP pada berkas .docx tidak didukung.");
    }

    totalDekompresi += hasilByte.byteLength;
    if (totalDekompresi > MAKS_BYTE_DEKOMPRESI_DOCX) {
      throw new Error(
        "Ukuran hasil ekstraksi .docx melebihi batas aman 30 MB.",
      );
    }

    if (adalahXmlPenting) {
      teksXml.set(nama, textDecoder.decode(hasilByte));
    } else {
      media.set(nama, hasilByte);
    }
  }

  if (!teksXml.has("word/document.xml")) {
    throw new Error(
      "Isi dokumen (word/document.xml) tidak ditemukan di berkas .docx.",
    );
  }

  return { teksXml, media };
}

function dekodeEntitasXml(teks: string): string {
  return teks
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n) || 0))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) =>
      String.fromCharCode(Number.parseInt(h, 16) || 0),
    );
}

interface LevelNumbering {
  format: string;
  start: number;
}

interface PetaNumbering {
  numKeAbstract: Map<string, string>;
  levelInfo: Map<string, Map<number, LevelNumbering>>;
  startOverride: Map<string, Map<number, number>>;
}

interface GayaNumberingStyle {
  numId?: string;
  ilvl?: number;
  basedOn?: string;
}

function parseStylesNumberingXml(
  xml: string | undefined,
): Map<string, { numId: string; ilvl: number }> {
  const mentah = new Map<string, GayaNumberingStyle>();
  if (!xml) return new Map();

  for (const m of xml.matchAll(
    /<w:style\b[^>]*w:styleId=["']([^"']+)["'][^>]*>([\s\S]*?)<\/w:style>/g,
  )) {
    const styleId = m[1] ?? "";
    const isi = m[2] ?? "";
    if (!styleId) continue;
    const basedOn = /<w:basedOn\b[^>]*w:val=["']([^"']+)["']/.exec(isi)?.[1];
    const numPr = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(isi)?.[1];
    const numId = numPr
      ? /<w:numId\b[^>]*w:val=["']([^"']+)["']/.exec(numPr)?.[1]
      : undefined;
    const ilvlStr = numPr
      ? /<w:ilvl\b[^>]*w:val=["'](\d+)["']/.exec(numPr)?.[1]
      : undefined;
    mentah.set(styleId, {
      numId,
      ilvl: ilvlStr !== undefined ? Number(ilvlStr) : undefined,
      basedOn,
    });
  }

  const hasil = new Map<string, { numId: string; ilvl: number }>();
  for (const styleId of mentah.keys()) {
    let curId: string | undefined = styleId;
    let numId: string | undefined;
    let ilvl: number | undefined;
    let kedalaman = 0;
    while (curId && kedalaman < 10) {
      const info = mentah.get(curId);
      if (!info) break;
      if (numId === undefined && info.numId !== undefined) {
        numId = info.numId;
      }
      if (ilvl === undefined && info.ilvl !== undefined) {
        ilvl = info.ilvl;
      }
      if (numId !== undefined && ilvl !== undefined) break;
      curId = info.basedOn;
      kedalaman++;
    }
    if (numId && numId !== "0") {
      hasil.set(styleId, { numId, ilvl: ilvl ?? 0 });
    }
  }
  return hasil;
}

function parseNumberingXml(xml: string | undefined): PetaNumbering {
  const numKeAbstract = new Map<string, string>();
  const levelInfo = new Map<string, Map<number, LevelNumbering>>();
  const startOverride = new Map<string, Map<number, number>>();
  if (!xml) return { numKeAbstract, levelInfo, startOverride };

  for (const abs of xml.matchAll(
    /<w:abstractNum\b[^>]*w:abstractNumId=["']([^"']+)["'][^>]*>([\s\S]*?)<\/w:abstractNum>/g,
  )) {
    const absId = abs[1] ?? "";
    const isi = abs[2] ?? "";
    const lvlMap = new Map<number, LevelNumbering>();

    for (const lvl of isi.matchAll(
      /<w:lvl\b[^>]*w:ilvl=["'](\d+)["'][^>]*>([\s\S]*?)<\/w:lvl>/g,
    )) {
      const ilvl = Number(lvl[1]);
      const lvlBody = lvl[2] ?? "";
      const fmt =
        /<w:numFmt\b[^>]*w:val=["']([^"']+)["']/.exec(lvlBody)?.[1] ??
        "decimal";
      const start = Number(
        /<w:start\b[^>]*w:val=["'](\d+)["']/.exec(lvlBody)?.[1] ?? "1",
      );
      lvlMap.set(ilvl, {
        format: fmt,
        start: Number.isFinite(start) ? start : 1,
      });
    }
    levelInfo.set(absId, lvlMap);
  }

  for (const num of xml.matchAll(
    /<w:num\b[^>]*w:numId=["']([^"']+)["'][^>]*>([\s\S]*?)<\/w:num>/g,
  )) {
    const numId = num[1] ?? "";
    const isi = num[2] ?? "";
    const absId =
      /<w:abstractNumId\b[^>]*w:val=["']([^"']+)["']/.exec(isi)?.[1] ?? "";
    if (absId) numKeAbstract.set(numId, absId);

    for (const ov of isi.matchAll(
      /<w:lvlOverride\b[^>]*w:ilvl=["'](\d+)["'][^>]*>([\s\S]*?)<\/w:lvlOverride>/g,
    )) {
      const ilvl = Number(ov[1]);
      const ovBody = ov[2] ?? "";
      const startVal = /<w:startOverride\b[^>]*w:val=["'](\d+)["']/.exec(
        ovBody,
      )?.[1];
      if (startVal !== undefined) {
        const angka = Number(startVal);
        if (Number.isFinite(angka)) {
          let petaOv = startOverride.get(numId);
          if (!petaOv) {
            petaOv = new Map<number, number>();
            startOverride.set(numId, petaOv);
          }
          petaOv.set(ilvl, angka);
        }
      }
    }
  }

  return { numKeAbstract, levelInfo, startOverride };
}

function keRomawi(nilai: number): string {
  const tabel: ReadonlyArray<[number, string]> = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let sisa = Math.max(1, Math.min(3999, Math.trunc(nilai)));
  let out = "";
  for (const [angka, simbol] of tabel) {
    while (sisa >= angka) {
      out += simbol;
      sisa -= angka;
    }
  }
  return out;
}

function formatNomorList(nilai: number, format: string): string {
  if (format === "lowerLetter") {
    return `${String.fromCharCode(97 + ((nilai - 1) % 26))}. `;
  }
  if (format === "upperLetter") {
    return `${String.fromCharCode(65 + ((nilai - 1) % 26))}. `;
  }
  if (format === "lowerRoman") {
    return `(${keRomawi(nilai).toLowerCase()}) `;
  }
  if (format === "upperRoman") {
    return `${keRomawi(nilai)}. `;
  }
  if (format === "bullet") {
    return "";
  }
  return `${nilai}. `;
}

function parseRelasiMedia(xml: string | undefined): Map<string, string> {
  const peta = new Map<string, string>();
  if (!xml) return peta;

  for (const rel of xml.matchAll(/<Relationship\b([^>]+)\/>/g)) {
    const attr = rel[1] ?? "";
    const id = /\bId=["']([^"']+)["']/.exec(attr)?.[1];
    const target = /\bTarget=["']([^"']+)["']/.exec(attr)?.[1];
    if (!id || !target) continue;
    const normal = target.replace(/^\/+/, "");
    const pathMedia = normal.startsWith("word/")
      ? normal
      : `word/${normal.replace(/^\.\//, "")}`;
    peta.set(id, pathMedia);
  }
  return peta;
}

function tebakMimeDariNama(nama: string): string | null {
  const bawah = nama.toLowerCase();
  if (bawah.endsWith(".png")) return "image/png";
  if (bawah.endsWith(".jpg") || bawah.endsWith(".jpeg")) return "image/jpeg";
  if (bawah.endsWith(".webp")) return "image/webp";
  return null;
}

function ekstrakIsiTagXml(xml: string, namaTag: string): string[] {
  const hasil: string[] = [];
  const buka = `<${namaTag}`;
  const tutup = `</${namaTag}>`;
  let pos = 0;

  while (pos < xml.length) {
    const idx = xml.indexOf(buka, pos);
    if (idx === -1) break;
    const afterName = xml[idx + buka.length];
    if (
      afterName !== ">" &&
      afterName !== " " &&
      afterName !== "\t" &&
      afterName !== "\n"
    ) {
      pos = idx + buka.length;
      continue;
    }
    const startGt = xml.indexOf(">", idx);
    if (startGt === -1) break;

    let depth = 1;
    let cursor = startGt + 1;
    while (depth > 0 && cursor < xml.length) {
      const nextOpen = xml.indexOf(buka, cursor);
      const nextClose = xml.indexOf(tutup, cursor);
      if (nextClose === -1) break;

      if (nextOpen !== -1 && nextOpen < nextClose) {
        const ch = xml[nextOpen + buka.length];
        if (ch === ">" || ch === " " || ch === "\t" || ch === "\n") {
          const selfGt = xml.indexOf(">", nextOpen);
          if (selfGt !== -1 && xml[selfGt - 1] !== "/") {
            depth++;
          }
        }
        cursor = nextOpen + buka.length;
      } else {
        depth--;
        if (depth === 0) {
          hasil.push(xml.slice(startGt + 1, nextClose));
          pos = nextClose + tutup.length;
          break;
        }
        cursor = nextClose + tutup.length;
      }
    }
    if (depth > 0) break;
  }
  return hasil;
}

function konversiOMathKeLatex(mathXml: string): string {
  // Bersihkan XML rumus menjadi LaTeX sederhana untuk m:f, m:sSup, m:sSub, m:rad, m:t
  const urai = (node: string): string => {
    let hasil = "";
    let i = 0;
    while (i < node.length) {
      if (node[i] !== "<") {
        const nextTag = node.indexOf("<", i);
        if (nextTag === -1) break;
        i = nextTag;
        continue;
      }

      if (node.startsWith("<m:t", i)) {
        const gt = node.indexOf(">", i);
        const end = node.indexOf("</m:t>", gt);
        if (gt !== -1 && end !== -1) {
          hasil += dekodeEntitasXml(node.slice(gt + 1, end));
          i = end + 6;
          continue;
        }
      }

      if (node.startsWith("<m:f>", i) || node.startsWith("<m:f ", i)) {
        const isi = ekstrakIsiTagXml(node.slice(i), "m:f")[0];
        if (isi !== undefined) {
          const num = ekstrakIsiTagXml(isi, "m:num")[0] ?? "";
          const den = ekstrakIsiTagXml(isi, "m:den")[0] ?? "";
          hasil += `\\frac{${urai(num)}}{${urai(den)}}`;
          const endIdx = node.indexOf("</m:f>", i);
          i = endIdx !== -1 ? endIdx + 6 : i + 5;
          continue;
        }
      }

      if (node.startsWith("<m:sSup", i)) {
        const isi = ekstrakIsiTagXml(node.slice(i), "m:sSup")[0];
        if (isi !== undefined) {
          const base = ekstrakIsiTagXml(isi, "m:e")[0] ?? "";
          const sup = ekstrakIsiTagXml(isi, "m:sup")[0] ?? "";
          hasil += `{${urai(base)}}^{${urai(sup)}}`;
          const endIdx = node.indexOf("</m:sSup>", i);
          i = endIdx !== -1 ? endIdx + 9 : i + 7;
          continue;
        }
      }

      if (node.startsWith("<m:sSubSup", i)) {
        const isi = ekstrakIsiTagXml(node.slice(i), "m:sSubSup")[0];
        if (isi !== undefined) {
          const base = ekstrakIsiTagXml(isi, "m:e")[0] ?? "";
          const sub = ekstrakIsiTagXml(isi, "m:sub")[0] ?? "";
          const sup = ekstrakIsiTagXml(isi, "m:sup")[0] ?? "";
          hasil += `{${urai(base)}}_{${urai(sub)}}^{${urai(sup)}}`;
          const endIdx = node.indexOf("</m:sSubSup>", i);
          i = endIdx !== -1 ? endIdx + 12 : i + 10;
          continue;
        }
      }

      if (node.startsWith("<m:sSub", i)) {
        const isi = ekstrakIsiTagXml(node.slice(i), "m:sSub")[0];
        if (isi !== undefined) {
          const base = ekstrakIsiTagXml(isi, "m:e")[0] ?? "";
          const sub = ekstrakIsiTagXml(isi, "m:sub")[0] ?? "";
          hasil += `{${urai(base)}}_{${urai(sub)}}`;
          const endIdx = node.indexOf("</m:sSub>", i);
          i = endIdx !== -1 ? endIdx + 9 : i + 7;
          continue;
        }
      }

      if (node.startsWith("<m:rad", i)) {
        const isi = ekstrakIsiTagXml(node.slice(i), "m:rad")[0];
        if (isi !== undefined) {
          const deg = urai(ekstrakIsiTagXml(isi, "m:deg")[0] ?? "").trim();
          const base = urai(ekstrakIsiTagXml(isi, "m:e")[0] ?? "");
          hasil += deg ? `\\sqrt[${deg}]{${base}}` : `\\sqrt{${base}}`;
          const endIdx = node.indexOf("</m:rad>", i);
          i = endIdx !== -1 ? endIdx + 8 : i + 6;
          continue;
        }
      }

      const closeBracket = node.indexOf(">", i);
      i = closeBracket === -1 ? node.length : closeBracket + 1;
    }
    return hasil;
  };

  const latex = urai(mathXml).trim();
  return latex ? `$${latex}$` : "";
}

const PETA_SUPERSCRIPT: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
};

const PETA_SUBSCRIPT: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
};

function terapkanVertAlign(
  teks: string,
  jenis: "superscript" | "subscript" | null,
): string {
  if (!jenis || !teks) return teks;
  const peta = jenis === "superscript" ? PETA_SUPERSCRIPT : PETA_SUBSCRIPT;
  let semuaCocok = true;
  let hasil = "";
  for (const ch of teks) {
    if (ch === " ") {
      hasil += ch;
      continue;
    }
    const ganti = peta[ch];
    if (!ganti) {
      semuaCocok = false;
      break;
    }
    hasil += ganti;
  }
  return semuaCocok ? hasil : teks;
}

function ekstrakRunDanGambarParagraf(
  pXml: string,
  rels: Map<string, string>,
  media: Map<string, Uint8Array>,
  gambarMap: Map<string, GambarLokalImpor>,
  peringatanGlobal: string[],
  counterGambar: { nilai: number },
): string {
  // Ganti blok rumus <m:oMath> terlebih dahulu
  let kerja = pXml.replace(
    /<m:oMath\b[^>]*>([\s\S]*?)<\/m:oMath>/g,
    (_, isi: string) => {
      const latex = konversiOMathKeLatex(isi);
      return latex ? `<w:r><w:t>${latex}</w:t></w:r>` : "";
    },
  );

  // Sisipkan token gambar dari <a:blip r:embed="rId..."/> dan <v:imagedata r:id="rId..."/>
  const sisipkanGambar = (rId: string): string => {
    const pathMedia = rels.get(rId);
    if (!pathMedia) return "";
    const bytes = media.get(pathMedia);
    if (!bytes) return "";
    const mime = tebakMimeDariNama(pathMedia);
    if (!mime) {
      peringatanGlobal.push(
        `Gambar '${pathMedia.split("/").pop() ?? pathMedia}' dilewati karena formatnya bukan PNG/JPG/WEBP.`,
      );
      return "";
    }
    counterGambar.nilai += 1;
    const key = `img-${counterGambar.nilai}`;
    gambarMap.set(key, {
      key,
      bytes,
      mimeType: mime,
      namaBerkas: pathMedia.split("/").pop() ?? `${key}.png`,
    });
    return `<w:r><w:t> [[GAMBAR:${key}]] </w:t></w:r>`;
  };

  kerja = kerja
    .replace(
      /<a:blip\b[^>]*r:embed=["']([^"']+)["'][^>]*\/?>/g,
      (_, rId: string) => sisipkanGambar(rId),
    )
    .replace(
      /<v:imagedata\b[^>]*r:id=["']([^"']+)["'][^>]*\/?>/g,
      (_, rId: string) => sisipkanGambar(rId),
    );

  // Baca run <w:r>
  let teks = "";
  let totalRunTeks = 0;
  let runTersorot = 0;

  for (const runMatch of kerja.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
    const runBody = runMatch[1] ?? "";
    const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(runBody)?.[1] ?? "";
    const bold =
      /<w:b(?:\s+w:val=["'](?:true|1)["'])?\s*\/?>/.test(rPr) &&
      !/<w:b\s+w:val=["'](?:false|0)["']/.test(rPr);
    const highlight =
      /<w:highlight\b/.test(rPr) ||
      /<w:shd\b[^>]*w:fill=["'](?!auto|FFFFFF)([^"']+)["']/i.test(rPr);
    const vertAlignCocok =
      /<w:vertAlign\b[^>]*w:val=["'](superscript|subscript)["']/i.exec(rPr);
    const vertAlign = (vertAlignCocok?.[1]?.toLowerCase() ?? null) as
      | "superscript"
      | "subscript"
      | null;

    let bagian = "";
    const tokens = runBody.matchAll(
      /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>|<w:cr\s*\/>/g,
    );
    for (const tok of tokens) {
      if (tok[1] !== undefined) {
        bagian += terapkanVertAlign(dekodeEntitasXml(tok[1]), vertAlign);
      } else if (tok[0].startsWith("<w:tab")) {
        bagian += "\t";
      } else {
        bagian += "\n";
      }
    }

    if (bagian.trim()) {
      totalRunTeks++;
      if (bold || highlight) runTersorot++;
    }
    teks += bagian;
  }

  const rapi = teks.trim();
  const seluruhOpsiDisorot =
    totalRunTeks > 0 &&
    runTersorot === totalRunTeks &&
    /^(?:\([A-Ea-e]\)|[A-Ea-e]\s*[.)])\s+\S/.test(rapi);

  return seluruhOpsiDisorot ? `${rapi} ${PENANDA_KUNCI_INTERNAL}` : teks;
}

/**
 * Mengurai isi berkas `.docx` menjadi draf butir soal + gambar lokal tersemat.
 */
export async function uraiDokumenDocx(
  buffer: ArrayBuffer,
  opsi?: { kunciTerpisah?: string },
): Promise<HasilParseImporSoal & { teksTerstruktur: string }> {
  const { teksXml, media } = await ekstrakZipDocx(buffer);
  const docXml = teksXml.get("word/document.xml") ?? "";
  const numbering = parseNumberingXml(teksXml.get("word/numbering.xml"));
  const stylesNumbering = parseStylesNumberingXml(
    teksXml.get("word/styles.xml"),
  );
  const rels = parseRelasiMedia(teksXml.get("word/_rels/document.xml.rels"));

  const body = ekstrakIsiTagXml(docXml, "w:body")[0] ?? docXml;
  const gambarMap = new Map<string, GambarLokalImpor>();
  const peringatanGlobal: string[] = [];
  const counterGambar = { nilai: 0 };
  const counterList = new Map<string, Map<number, number>>();

  const ambilPrefixNumbering = (pXml: string): string => {
    const pPr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(pXml)?.[1] ?? "";
    const numPr = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(pPr)?.[1];
    let numId = numPr
      ? /<w:numId\b[^>]*w:val=["']([^"']+)["']/.exec(numPr)?.[1]
      : undefined;
    let ilvlStr = numPr
      ? /<w:ilvl\b[^>]*w:val=["'](\d+)["']/.exec(numPr)?.[1]
      : undefined;

    if (numId === "0") return "";

    if (!numId) {
      const styleId = /<w:pStyle\b[^>]*w:val=["']([^"']+)["']/.exec(pPr)?.[1];
      const dariStyle = styleId ? stylesNumbering.get(styleId) : undefined;
      if (!dariStyle) return "";
      numId = dariStyle.numId;
      ilvlStr = ilvlStr ?? String(dariStyle.ilvl);
    }

    const ilvl = Number(ilvlStr ?? "0");
    const absId = numbering.numKeAbstract.get(numId);
    const lvlInfo = absId
      ? numbering.levelInfo.get(absId)?.get(ilvl)
      : undefined;

    let perLevel = counterList.get(numId);
    if (!perLevel) {
      perLevel = new Map<number, number>();
      counterList.set(numId, perLevel);
    }

    // Reset level lebih dalam saat level induk naik
    for (const keyLevel of Array.from(perLevel.keys())) {
      if (keyLevel > ilvl) perLevel.delete(keyLevel);
    }

    const nilaiSebelumnya = perLevel.get(ilvl);
    const awalOverride = numbering.startOverride.get(numId)?.get(ilvl);
    const nilaiBerikutnya =
      nilaiSebelumnya === undefined
        ? (awalOverride ?? lvlInfo?.start ?? 1)
        : nilaiSebelumnya + 1;
    perLevel.set(ilvl, nilaiBerikutnya);

    return formatNomorList(nilaiBerikutnya, lvlInfo?.format ?? "decimal");
  };

  // Jalan terurut di tingkat atas <w:body> (paragraf <w:p> dan tabel <w:tbl>)
  const barisHasil: string[] = [];
  let cursor = 0;

  while (cursor < body.length) {
    const idxP = body.indexOf("<w:p", cursor);
    const idxTbl = body.indexOf("<w:tbl", cursor);

    let pilih: "p" | "tbl" | null = null;
    let idx = -1;
    if (idxP !== -1 && (idxTbl === -1 || idxP < idxTbl)) {
      const ch = body[idxP + 4];
      if (ch === ">" || ch === " " || ch === "/") {
        pilih = "p";
        idx = idxP;
      }
    } else if (idxTbl !== -1) {
      const ch = body[idxTbl + 6];
      if (ch === ">" || ch === " ") {
        pilih = "tbl";
        idx = idxTbl;
      }
    }

    if (pilih === null) {
      const next = Math.min(
        idxP === -1 ? body.length : idxP + 4,
        idxTbl === -1 ? body.length : idxTbl + 6,
      );
      if (next <= cursor) break;
      cursor = next;
      continue;
    }

    if (pilih === "p") {
      const isiP = ekstrakIsiTagXml(body.slice(idx), "w:p")[0];
      const endP = body.indexOf("</w:p>", idx);
      if (isiP === undefined || endP === -1) {
        const selfClose = body.indexOf("/>", idx);
        cursor = selfClose !== -1 ? selfClose + 2 : idx + 4;
        continue;
      }
      const teksP = ekstrakRunDanGambarParagraf(
        isiP,
        rels,
        media,
        gambarMap,
        peringatanGlobal,
        counterGambar,
      );
      const prefix = teksP.trim() ? ambilPrefixNumbering(isiP) : "";
      barisHasil.push(`${prefix}${teksP}`.trimEnd());
      cursor = endP + 6;
    } else {
      const isiTbl = ekstrakIsiTagXml(body.slice(idx), "w:tbl")[0];
      const endTbl = body.indexOf("</w:tbl>", idx);
      if (isiTbl === undefined || endTbl === -1) {
        cursor = idx + 6;
        continue;
      }
      const barisSel: string[][] = [];
      for (const trXml of ekstrakIsiTagXml(isiTbl, "w:tr")) {
        const selList: string[] = [];
        for (const tcXml of ekstrakIsiTagXml(trXml, "w:tc")) {
          const teksSel = ekstrakIsiTagXml(tcXml, "w:p")
            .map((p) =>
              ekstrakRunDanGambarParagraf(
                p,
                rels,
                media,
                gambarMap,
                peringatanGlobal,
                counterGambar,
              ).trim(),
            )
            .filter(Boolean)
            .join(" ");
          selList.push(
            teksSel.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim(),
          );
        }
        if (selList.length > 0) barisSel.push(selList);
      }

      if (barisSel.length > 0) {
        const maksKolom = Math.max(...barisSel.map((r) => r.length));
        if (maksKolom >= 2) {
          const norm = (r: string[]) =>
            Array.from({ length: maksKolom }, (_, k) => r[k] ?? "");
          const header = norm(barisSel[0] ?? []);
          const sep = Array.from({ length: maksKolom }, () => "---");
          barisHasil.push("");
          barisHasil.push(`| ${header.join(" | ")} |`);
          barisHasil.push(`| ${sep.join(" | ")} |`);
          for (const r of barisSel.slice(1)) {
            barisHasil.push(`| ${norm(r).join(" | ")} |`);
          }
          barisHasil.push("");
        } else {
          for (const r of barisSel) {
            if (r[0]) barisHasil.push(r[0]);
          }
        }
      }
      cursor = endTbl + 8;
    }
  }

  const teksTerstruktur = barisHasil
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const hasil = parseImporSoalDariTeks(teksTerstruktur, {
    kunciTerpisah: opsi?.kunciTerpisah,
    gambarMap,
  });

  return {
    ...hasil,
    peringatanGlobal: [...peringatanGlobal, ...hasil.peringatanGlobal],
    teksTerstruktur,
  };
}

export async function bacaBerkasDocx(
  file: File,
  opsi?: { kunciTerpisah?: string },
): Promise<HasilParseImporSoal & { teksTerstruktur: string }> {
  const nama = file.name.toLowerCase();
  if (nama.endsWith(".doc")) {
    throw new Error(
      "Format .doc (Word 97-2003) belum didukung langsung. Simpan ulang sebagai .docx di Microsoft Word atau gunakan tab 'Tempel dari Word'.",
    );
  }
  if (!nama.endsWith(".docx")) {
    throw new Error("Pilih berkas Microsoft Word berformat .docx.");
  }
  if (file.size > MAKS_BYTE_DOCX) {
    throw new Error("Ukuran berkas .docx maksimal 15 MB.");
  }

  const buffer = await file.arrayBuffer();
  return uraiDokumenDocx(buffer, opsi);
}
