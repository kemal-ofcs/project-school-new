"use client";

import { type DownloadResult, saveFileWithPicker } from "./download";
import { createXlsxBuffer } from "./xlsx";

export async function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
): Promise<DownloadResult> {
  const xlsxBytes = createXlsxBuffer(headers, rows, sheetName || "Sheet1");
  const blob = new Blob([xlsxBytes as unknown as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  return saveFileWithPicker(
    blob,
    filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`,
    {
      description: "Spreadsheet Excel (.xlsx)",
      accept: {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [
          ".xlsx",
        ],
      },
    },
  );
}

/**
 * Sel CSV yang diawali `=`, `@`, tab, CR, atau `+`/`-` yang bukan angka biasa
 * dijalankan Excel sebagai formula (`=HYPERLINK(...)`, DDE). Awalan `'`
 * membuatnya teks (T-44). `-` tunggal dan angka bertanda dibiarkan.
 * `.xlsx` tidak perlu ini: teksnya ditulis sebagai `inlineStr`.
 */
export function netralkanFormula(teks: string): string {
  if (/^[\t\r\n]/.test(teks) || /^\s*[=@]/.test(teks)) return `'${teks}`;
  const trimmed = teks.trim();
  if (
    /^\s*[+-]/.test(teks) &&
    trimmed !== "-" &&
    trimmed !== "+" &&
    !/^\s*[+-]\d+([.,]\d+)?$/.test(teks)
  ) {
    return `'${teks}`;
  }
  return teks;
}

const selCsv = (teks: string) =>
  `"${netralkanFormula(teks).replace(/"/g, '""')}"`;

export async function exportToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
): Promise<DownloadResult> {
  let csvText = `${headers.map((h) => selCsv(String(h))).join(",")}\n`;
  for (const row of rows) {
    const formatted = row.map((val) => {
      if (val === null || val === undefined) return '""';
      if (typeof val === "number") return String(val);
      return selCsv(String(val));
    });
    csvText += `${formatted.join(",")}\n`;
  }
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  return saveFileWithPicker(
    blob,
    filename.endsWith(".csv") ? filename : `${filename}.csv`,
    {
      description: "File CSV (.csv)",
      accept: {
        "text/csv": [".csv"],
      },
    },
  );
}
