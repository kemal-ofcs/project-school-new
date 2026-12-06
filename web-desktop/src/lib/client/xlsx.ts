"use client";

/**
 * Pembaca & penulis XLSX/CSV tanpa dependensi, dipakai bersama oleh workbook
 * karyawan, siswa, dan guru.
 *
 * Dulu seluruhnya hidup di dalam `employee-workbook.ts`; dipindah apa adanya
 * supaya impor siswa dan guru tidak menyalin ulang ratusan baris kode ZIP/XML
 * yang pasti drift begitu salah satunya diperbaiki.
 */

import { type DownloadResult, saveFileWithPicker } from "./download";
import { createXlsxBuffer } from "./xlsx-writer";

export {
  AngkaExcel,
  createXlsxBuffer,
  createXlsxWorkbook,
  type LembarXlsx,
} from "./xlsx-writer";

/** Batas ukuran berkas yang mau dibaca ke memori. */
export const MAX_WORKBOOK_BYTES = 10 * 1024 * 1024;

async function decompressDeflateRaw(
  compressed: Uint8Array,
): Promise<Uint8Array> {
  const blob = new Blob([compressed as unknown as BlobPart]);
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Response(blob.stream().pipeThrough(ds));
  const buffer = await stream.arrayBuffer();
  return new Uint8Array(buffer);
}

async function extractZipEntries(
  buffer: ArrayBuffer,
): Promise<Map<string, string>> {
  const entries = new Map<string, string>();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const textDecoder = new TextDecoder();

  // Locate End of Central Directory (EOCD) signature: 0x06054b50
  let eocdOffset = -1;
  const searchLimit = Math.max(0, buffer.byteLength - 65557);
  for (let i = buffer.byteLength - 22; i >= searchLimit; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("Format file Excel (.xlsx) tidak valid atau file rusak.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  let cdPos = cdOffset;
  for (let i = 0; i < totalEntries && cdPos + 46 <= buffer.byteLength; i++) {
    if (view.getUint32(cdPos, true) !== 0x02014b50) break;

    const compression = view.getUint16(cdPos + 10, true);
    const compressedSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const name = textDecoder.decode(
      bytes.subarray(cdPos + 46, cdPos + 46 + nameLen),
    );

    if (
      name.endsWith(".xml") ||
      name.endsWith(".rels") ||
      name === "xl/sharedStrings.xml" ||
      name.startsWith("xl/worksheets/")
    ) {
      if (localHeaderOffset + 30 <= buffer.byteLength) {
        const localNameLen = view.getUint16(localHeaderOffset + 26, true);
        const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compressedSize;

        if (dataEnd <= buffer.byteLength) {
          const rawData = bytes.subarray(dataStart, dataEnd);
          if (compression === 0) {
            entries.set(name, textDecoder.decode(rawData));
          } else if (compression === 8) {
            try {
              const decompressed = await decompressDeflateRaw(rawData);
              entries.set(name, textDecoder.decode(decompressed));
            } catch {
              // Non-fatal if unused file fails
            }
          }
        }
      }
    }

    cdPos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function colLetterToIndex(colStr: string): number {
  let index = 0;
  for (let i = 0; i < colStr.length; i++) {
    index = index * 26 + (colStr.toUpperCase().charCodeAt(i) - 64);
  }
  return Math.max(0, index - 1);
}

/**
 * Baca sheet pertama berkas `.xlsx` (atau `.csv`) sebagai baris-baris teks.
 * Baris kosong dibuang; baris pertama adalah judul kolom.
 */
export async function readWorkbookRows(file: File): Promise<string[][]> {
  return (await readWorkbookTable(file)).rows;
}

/**
 * Seperti `readWorkbookRows`, ditambah penanda sel bertipe Angka. Isi sel
 * Angka selalu bertitik desimal (`1.234` = satu koma dua tiga empat) apa pun
 * pengaturan regional Excel, sedangkan sel Teks dan CSV berisi ketikan apa
 * adanya; tanpa penanda ini keduanya tidak bisa dibedakan.
 */
export async function readWorkbookTable(
  file: File,
): Promise<{ rows: string[][]; selAngka: boolean[][] }> {
  if (file.size > MAX_WORKBOOK_BYTES) {
    throw new Error("Ukuran file Excel maksimal 10 MB.");
  }

  const rows: string[][] = [];
  const selAngka: boolean[][] = [];

  if (file.name.toLowerCase().endsWith(".csv")) {
    // "CSV UTF-8" dari Excel diawali BOM: tanpa dibuang, judul kolom pertama
    // menjadi "﻿id_unik" dan kolom wajib dilaporkan tidak ditemukan.
    const text = (await file.text()).replace(/^﻿/, "");
    // Excel dengan regional Indonesia menyimpan CSV berpemisah titik koma.
    const pertama = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
    const pemisah =
      (pertama.match(/;/g)?.length ?? 0) > (pertama.match(/,/g)?.length ?? 0)
        ? ";"
        : ",";
    // Dibaca per karakter, bukan per baris: sel berkutip boleh memuat baris
    // baru, seperti judul "Jml. Saudara⏎Kandung" di berkas daftar_pd DAPODIK.
    let row: string[] = [];
    let inQuote = false;
    let cell = "";
    const tutupBaris = () => {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) {
        rows.push(row);
        selAngka.push(row.map(() => false));
      }
      row = [];
      cell = "";
    };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"' && inQuote && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuote = !inQuote;
      } else if (ch === pemisah && !inQuote) {
        row.push(cell.trim());
        cell = "";
      } else if ((ch === "\n" || ch === "\r") && !inQuote) {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        tutupBaris();
      } else {
        cell += ch;
      }
    }
    tutupBaris();
    return { rows, selAngka };
  }

  const buffer = await file.arrayBuffer();
  const entries = await extractZipEntries(buffer);
  const sheetXml =
    entries.get("xl/worksheets/sheet1.xml") ||
    entries.get("xl/worksheets/sheet.xml");

  if (!sheetXml) {
    throw new Error(
      "File Excel tidak memiliki sheet1 atau format tidak valid.",
    );
  }

  const sharedStrings: string[] = [];
  const ssXml = entries.get("xl/sharedStrings.xml");
  const parser = new DOMParser();

  if (ssXml) {
    const ssDoc = parser.parseFromString(ssXml, "application/xml");
    const siElements = ssDoc.querySelectorAll("si");
    siElements.forEach((si) => {
      let text = "";
      const tElements = si.querySelectorAll("t");
      tElements.forEach((t) => {
        text += t.textContent || "";
      });
      sharedStrings.push(text.trim());
    });
  }

  const doc = parser.parseFromString(sheetXml, "application/xml");
  const rowElements = doc.querySelectorAll("row");

  rowElements.forEach((rowEl) => {
    const rowCells: string[] = [];
    const rowAngka: boolean[] = [];
    const cElements = rowEl.querySelectorAll("c");

    cElements.forEach((cEl) => {
      const ref = cEl.getAttribute("r") || "";
      const colLetters = ref.replace(/[^a-zA-Z]/g, "");
      const colIdx = colLetters
        ? colLetterToIndex(colLetters)
        : rowCells.length;

      while (rowCells.length < colIdx) {
        rowCells.push("");
        rowAngka.push(false);
      }

      const type = cEl.getAttribute("t");
      let val = "";

      if (type === "inlineStr") {
        const tEl = cEl.querySelector("is t, t");
        val = tEl?.textContent?.trim() || "";
      } else if (type === "s") {
        const vEl = cEl.querySelector("v");
        const idx = vEl ? Number(vEl.textContent) : -1;
        val = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : "";
      } else {
        const vEl = cEl.querySelector("v");
        val = vEl?.textContent?.trim() || "";
      }

      rowCells[colIdx] = val;
      // Tanpa atribut `t` atau `t="n"` = sel Angka.
      rowAngka[colIdx] = (type === null || type === "n") && val !== "";
    });

    if (rowCells.some((c) => c !== "")) {
      rows.push(rowCells);
      selAngka.push(rowAngka);
    }
  });

  return { rows, selAngka };
}

/** Tulis satu sheet lalu serahkan ke dialog simpan milik platform. */
export async function saveWorkbook(spec: {
  headers: readonly string[];
  rows: Record<string, unknown>[];
  filename: string;
  sheetName: string;
}): Promise<DownloadResult> {
  const xlsxBytes = createXlsxBuffer(
    spec.headers,
    spec.rows.map((row) => spec.headers.map((header) => row[header])),
    spec.sheetName,
  );
  const blob = new Blob([xlsxBytes as unknown as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  return await saveFileWithPicker(blob, spec.filename, {
    description: "Excel Spreadsheet (*.xlsx)",
    accept: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [
        ".xlsx",
      ],
    },
  });
}
