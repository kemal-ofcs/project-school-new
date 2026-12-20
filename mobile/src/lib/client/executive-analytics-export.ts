"use client";

import {
  maskPersonName,
  maskSensitiveValue,
} from "@/components/analytics/chart-layout";
import { type DownloadResult, saveFileWithPicker } from "@/lib/client/download";
import { createXlsxWorkbook, type LembarXlsx } from "@/lib/client/xlsx";
import type {
  AnalyticsEnvelope,
  AnalyticsPersonnelGroup,
  ExecutiveAnalyticsSeries,
} from "@/lib/validations/executive-analytics";
import {
  ANALYTICS_PERSONNEL_GROUP_LABELS,
  formatBasisPoinPersen,
} from "@/lib/validations/executive-analytics";
import { labelJenisPersonil } from "@/lib/validations/kelompok-personil";

function namaBerkas(
  ext: "pdf" | "xlsx",
  dateRange: string,
  personnelGroup: AnalyticsPersonnelGroup = "SEMUA",
): string {
  const suffix =
    personnelGroup === "SEMUA" ? "" : `-${personnelGroup.toLowerCase()}`;
  return `dasbor-eksekutif-${dateRange.toLowerCase()}${suffix}.${ext}`;
}

export async function exportExecutiveAnalyticsPdf(
  envelope: AnalyticsEnvelope<ExecutiveAnalyticsSeries>,
  dateRange: string,
  privacyMode: boolean,
  personnelGroup: AnalyticsPersonnelGroup = "SEMUA",
): Promise<DownloadResult> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("Laporan Dasbor Eksekutif", 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `Periode: ${envelope.meta.period_start} s.d. ${envelope.meta.period_end} (${dateRange}) | Kelompok: ${ANALYTICS_PERSONNEL_GROUP_LABELS[personnelGroup]} | Diperbarui: ${envelope.meta.generated_at_wib} WIB | Mode Privasi: ${privacyMode ? "Aktif" : "Nonaktif"}`,
    14,
    22,
  );

  autoTable(doc, {
    head: [["Indikator KPI", "Nilai", "Keterangan"]],
    body: envelope.kpis.map((k) => [
      k.label,
      maskSensitiveValue(k.value_text, privacyMode && k.sensitive, k.kind),
      k.delta_text ?? "-",
    ]),
    startY: 28,
    styles: { fontSize: 9, cellPadding: 2 },
  });

  if (envelope.anomalies.length > 0) {
    const startY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
        ?.finalY ?? 50) + 8;
    autoTable(doc, {
      head: [["Domain", "Tingkat", "Temuan", "Ringkasan"]],
      body: envelope.anomalies.map((a) => [
        a.domain,
        a.severity,
        a.title,
        privacyMode && a.domain === "keuangan"
          ? "Nominal disamarkan (Mode Privasi)"
          : a.summary,
      ]),
      startY,
      styles: { fontSize: 8.5, cellPadding: 1.8 },
    });
  }

  return saveFileWithPicker(
    new Blob([doc.output("arraybuffer")], { type: "application/pdf" }),
    namaBerkas("pdf", dateRange, personnelGroup),
    {
      description: "Dokumen PDF (*.pdf)",
      accept: { "application/pdf": [".pdf"] },
    },
  );
}

export async function exportExecutiveAnalyticsXlsx(
  envelope: AnalyticsEnvelope<ExecutiveAnalyticsSeries>,
  dateRange: string,
  privacyMode: boolean,
  personnelGroup: AnalyticsPersonnelGroup = "SEMUA",
): Promise<DownloadResult> {
  const lembar: LembarXlsx[] = [
    {
      nama: "Ringkasan",
      headers: ["Indikator KPI", "Nilai", "Keterangan", "Status"],
      rows: [
        [
          "Kelompok Personil",
          ANALYTICS_PERSONNEL_GROUP_LABELS[personnelGroup],
          `${envelope.meta.period_start} s.d. ${envelope.meta.period_end}`,
          "Filter",
        ],
        ...envelope.kpis.map((k) => [
          k.label,
          maskSensitiveValue(k.value_text, privacyMode && k.sensitive, k.kind),
          k.delta_text ?? "-",
          k.restricted ? "Terkunci" : "Aktif",
        ]),
      ],
    },
  ];

  if (envelope.series.attendance) {
    lembar.push({
      nama: "Kehadiran",
      headers: [
        "Nama",
        "Kelompok",
        "Grup",
        "Hadir",
        "Telat",
        "Izin",
        "Alfa",
        "Persen",
      ],
      rows: envelope.series.attendance.individuals.map((p) => [
        maskPersonName(p.nama, privacyMode),
        labelJenisPersonil(p.jenis_personil),
        p.grup_label,
        p.hadir,
        p.telat,
        p.izin,
        p.alfa,
        formatBasisPoinPersen(p.persen_bp),
      ]),
    });
  }

  if (envelope.series.finance) {
    lembar.push({
      nama: "Keuangan",
      headers: ["Kategori Aging SPP", "Jumlah Tagihan", "Nominal Piutang"],
      rows: envelope.series.finance.spp_aging.map((s) => [
        s.label,
        s.count,
        privacyMode ? "Rp ••••••" : s.value,
      ]),
    });
  }

  if (envelope.series.inventory) {
    lembar.push({
      nama: "Inventaris",
      headers: ["Penyebab", "Jumlah Transaksi", "Nilai / Qty"],
      rows: envelope.series.inventory.reason_breakdown.map((s) => [
        s.label,
        s.count,
        privacyMode ? "••••••" : s.value,
      ]),
    });
  }

  const bytes = createXlsxWorkbook(lembar);
  return saveFileWithPicker(
    new Blob([bytes as unknown as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    namaBerkas("xlsx", dateRange, personnelGroup),
    {
      description: "Excel Spreadsheet (*.xlsx)",
      accept: {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [
          ".xlsx",
        ],
      },
    },
  );
}
