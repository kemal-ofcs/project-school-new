/**
 * Generator ekspor kalender `.ics` (RFC 5545) zero-dependency.
 *
 * Hanya mengekspor item jadwal umum non-PII (agenda kegiatan, hari libur,
 * hari khusus, PMB, semester, dan rencana belanja inventaris aktif).
 */
import type { RadarItem } from "@/lib/gateways/agenda";
import { saveFileWithPicker } from "./download";

const EXPORTABLE_SOURCES = new Set([
  "agenda_kegiatan",
  "tbl_hari_libur",
  "hari_khusus",
  "pmb_gelombang",
  "akademik_tahun_ajaran",
  "inventory_rencana_belanja",
]);

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  let i = 0;
  while (i < line.length) {
    const chunkSize = i === 0 ? 75 : 74;
    parts.push(line.slice(i, i + chunkSize));
    i += chunkSize;
  }
  return parts.join("\r\n ");
}

function compactDate(iso: string): string {
  return iso.replace(/-/g, "");
}

function nextDayIso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1),
  );
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function buildIcsCalendar(
  items: readonly RadarItem[],
  schoolName = "Manajemen Sekolah",
): string {
  const nowStamp = `${new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .slice(0, 15)}Z`;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Manajemen Sekolah//Kalender//ID",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(schoolName)}`),
    "X-WR-TIMEZONE:Asia/Jakarta",
  ];

  for (const it of items) {
    if (!EXPORTABLE_SOURCES.has(it.sumber)) continue;
    if (it.status === "DIBATALKAN") continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(it.tanggal)) continue;

    lines.push("BEGIN:VEVENT");
    lines.push(
      foldIcsLine(`UID:${escapeIcsText(it.id)}@manajemen-sekolah.local`),
    );
    lines.push(`DTSTAMP:${nowStamp}`);

    const endDate =
      it.tanggalSelesai && /^\d{4}-\d{2}-\d{2}$/.test(it.tanggalSelesai)
        ? it.tanggalSelesai
        : it.tanggal;

    if (it.jamMulai && /^\d{2}:\d{2}$/.test(it.jamMulai)) {
      const startTime = `${compactDate(it.tanggal)}T${it.jamMulai.replace(":", "")}00`;
      const endJam =
        it.jamSelesai && /^\d{2}:\d{2}$/.test(it.jamSelesai)
          ? it.jamSelesai
          : it.jamMulai;
      const endTime = `${compactDate(endDate)}T${endJam.replace(":", "")}00`;
      lines.push(`DTSTART;TZID=Asia/Jakarta:${startTime}`);
      lines.push(`DTEND;TZID=Asia/Jakarta:${endTime}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(it.tanggal)}`);
      lines.push(`DTEND;VALUE=DATE:${compactDate(nextDayIso(endDate))}`);
    }

    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(it.judul)}`));
    const desc = [it.subKategori, it.ringkasan].filter(Boolean).join(": ");
    if (desc) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(desc)}`));
    }
    const lokasi =
      typeof it.meta?.lokasi === "string" ? it.meta.lokasi.trim() : "";
    if (lokasi) {
      lines.push(foldIcsLine(`LOCATION:${escapeIcsText(lokasi)}`));
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export async function exportKalenderIcs(
  items: readonly RadarItem[],
  filename = "kalender-sekolah.ics",
  schoolName?: string,
) {
  const content = buildIcsCalendar(items, schoolName);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  return await saveFileWithPicker(blob, filename, {
    description: "iCalendar (.ics)",
    accept: { "text/calendar": [".ics"] },
  });
}
