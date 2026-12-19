import { labelKelompokMapel } from "@/lib/validations/jenjang";
import type { RaporBundleData, RaporBundleSiswa } from "./rapor-bundle";

/**
 * Generator PDF Rapor Resmi & Leger Nilai Offline (Standar Desember 2026).
 *
 * Menggunakan `jspdf` + `jspdf-autotable` + `qrcode` lazy-loaded tanpa CDN.
 * Berjalan identik di Web, Desktop, Android SAF (`saveFileWithPicker`),
 * dan Portal Publik `web-public`.
 */

export type GayaCetakRapor = "resmi_dinas" | "modern_digital";
export type UkuranKertasRapor = "a4" | "f4";

export interface OpsiCetakRapor {
  gaya?: GayaCetakRapor;
  kertas?: UkuranKertasRapor;
  logoDataUrl?: string | null;
}

interface TemaPdf {
  gaya: GayaCetakRapor;
  headFill: [number, number, number];
  headText: [number, number, number];
  accentLine: [number, number, number];
  gridLine: [number, number, number];
  groupFill: [number, number, number];
  zebraFill: [number, number, number] | null;
  sectionTitleColor: [number, number, number];
}

function temaDariOpsi(opsi?: OpsiCetakRapor): TemaPdf {
  const gaya: GayaCetakRapor = opsi?.gaya ?? "resmi_dinas";
  if (gaya === "modern_digital") {
    return {
      gaya,
      headFill: [30, 58, 95], // #1e3a5f
      headText: [255, 255, 255],
      accentLine: [217, 119, 6], // #d97706
      gridLine: [203, 213, 225], // #cbd5e1
      groupFill: [241, 245, 249],
      zebraFill: [248, 250, 252], // #f8fafc
      sectionTitleColor: [30, 58, 95],
    };
  }
  return {
    gaya: "resmi_dinas",
    headFill: [241, 245, 249], // #f1f5f9
    headText: [15, 41, 74], // #0f294a
    accentLine: [15, 41, 74],
    gridLine: [203, 213, 225], // #cbd5e1
    groupFill: [248, 250, 252],
    zebraFill: null,
    sectionTitleColor: [15, 41, 74],
  };
}

function formatKertas(
  kertas: UkuranKertasRapor = "a4",
  orientation: "portrait" | "landscape" = "portrait",
): [number, number] {
  const [w, h] = kertas === "f4" ? [215, 330] : [210, 297];
  return orientation === "landscape" ? [h, w] : [w, h];
}

function winAnsi(teks: string | null | undefined): string {
  return String(teks ?? "")
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replaceAll("…", "...")
    .replaceAll("“", '"')
    .replaceAll("”", '"')
    .replaceAll("‘", "'")
    .replaceAll("’", "'")
    .replaceAll("·", "|");
}

function tanggalCetak(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) return "-";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return winAnsi(s);
  const bulan = [
    "",
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  const idx = Number(m[2]);
  return `${Number(m[3])} ${bulan[idx] ?? m[2]} ${m[1]}`;
}

function pilihSiswa(
  bundle: RaporBundleData,
  idSiswa?: string | null,
): RaporBundleSiswa[] {
  if (!idSiswa) return bundle.siswa;
  return bundle.siswa.filter((s) => s.id_siswa === idSiswa);
}

function namaMapelRapor(m: RaporBundleData["mapel"][number]): string {
  const baku = (m.nama_mapel_dapodik ?? "").trim();
  return baku || m.nama_mapel;
}

function apakahPaudFondasi(bundle: RaporBundleData): boolean {
  const jenjang = (bundle.jenjang ?? "").trim().toUpperCase();
  const fase = (bundle.rombel.fase ?? "").trim().toUpperCase();
  return jenjang === "PAUD" || jenjang === "TK" || fase === "FONDASI";
}

function tableThemeOptions(tema: TemaPdf) {
  return {
    theme: "grid" as const,
    rowPageBreak: "avoid" as const,
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: 2,
      textColor: [20, 20, 20] as [number, number, number],
      lineColor: tema.gridLine,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: tema.headFill,
      textColor: tema.headText,
      fontStyle: "bold" as const,
      lineColor: tema.accentLine,
      lineWidth: { top: 0.5, bottom: 0.5, left: 0.15, right: 0.15 },
    },
    ...(tema.zebraFill
      ? { alternateRowStyles: { fillColor: tema.zebraFill } }
      : {}),
  };
}

type JsPdfInstance = InstanceType<typeof import("jspdf").jsPDF>;

async function buatQrDataUrl(teks: string): Promise<string | null> {
  try {
    const mod = await import("qrcode");
    const toDataURL =
      mod.toDataURL ??
      (mod.default as { toDataURL?: typeof mod.toDataURL } | undefined)
        ?.toDataURL;
    if (!toDataURL) return null;
    return await toDataURL(teks, {
      margin: 1,
      width: 96,
      errorCorrectionLevel: "M",
    });
  } catch {
    return null;
  }
}

function deteksiLogoDataUrl(
  bundle: RaporBundleData,
  opsi?: OpsiCetakRapor,
): { dataUrl: string; format: "PNG" | "JPEG" } | null {
  const kandidat = (opsi?.logoDataUrl ?? bundle.sekolah.logo_url ?? "").trim();
  if (!kandidat.startsWith("data:image/")) return null;
  if (kandidat.startsWith("data:image/png")) {
    return { dataUrl: kandidat, format: "PNG" };
  }
  if (
    kandidat.startsWith("data:image/jpeg") ||
    kandidat.startsWith("data:image/jpg")
  ) {
    return { dataUrl: kandidat, format: "JPEG" };
  }
  return null;
}

function gambarBadgeDraf(doc: JsPdfInstance, isBeku: boolean) {
  if (isBeku) return;
  const w = doc.internal.pageSize.getWidth();
  const label = "DRAFT - BELUM FINAL";
  const pillW = 36;
  const pillH = 5.5;
  const x = w - 14 - pillW;
  const y = 6;

  doc.saveGraphicsState();
  doc.setFillColor(254, 243, 199); // amber-100
  doc.setDrawColor(217, 119, 6); // amber-600
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, pillW, pillH, 1.5, 1.5, "FD");
  doc.setTextColor(146, 64, 14); // amber-800
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  doc.text(label, x + pillW / 2, y + 3.8, { align: "center" });
  doc.restoreGraphicsState();
  doc.setTextColor(0, 0, 0);
}

function gambarKop(
  doc: JsPdfInstance,
  bundle: RaporBundleData,
  judulDokumen: string,
  tema: TemaPdf,
  opsi?: OpsiCetakRapor,
): number {
  const w = doc.internal.pageSize.getWidth();
  const logo = deteksiLogoDataUrl(bundle, opsi);
  const logoX = 14;
  const logoY = 9;
  const logoSize = 18;
  let adaLogo = false;

  if (logo) {
    try {
      doc.addImage(logo.dataUrl, logo.format, logoX, logoY, logoSize, logoSize);
      adaLogo = true;
    } catch {
      adaLogo = false;
    }
  }

  const textCenterX = adaLogo ? (logoX + logoSize + (w - 14)) / 2 : w / 2;
  const maxTextW = adaLogo ? w - 28 - logoSize - 4 : w - 28;
  let curY = 12;

  const yayasan = (bundle.sekolah.yayasan_nama ?? "").trim();
  if (yayasan) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(winAnsi(yayasan.toUpperCase()), textCenterX, curY, {
      align: "center",
      maxWidth: maxTextW,
    });
    curY += 4.2;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    winAnsi(bundle.sekolah.company_name.toUpperCase()),
    textCenterX,
    curY,
    {
      align: "center",
      maxWidth: maxTextW,
    },
  );
  curY += 4.5;

  if (bundle.rombel.nama_unit) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const namaUnit = bundle.rombel.nama_unit.trim();
    const jenjang = bundle.jenjang?.trim() ?? "";
    const labelUnit =
      jenjang && namaUnit.toUpperCase() !== jenjang.toUpperCase()
        ? `${namaUnit} (${jenjang})`
        : namaUnit;
    doc.text(winAnsi(labelUnit), textCenterX, curY, {
      align: "center",
      maxWidth: maxTextW,
    });
    curY += 4;
  }

  if (bundle.sekolah.address) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    const addrLines = doc.splitTextToSize(
      winAnsi(bundle.sekolah.address),
      maxTextW,
    ) as string[];
    doc.text(addrLines.slice(0, 2), textCenterX, curY, { align: "center" });
    curY += Math.min(addrLines.length, 2) * 3.4;
  }

  const metaParts: string[] = [];
  if (bundle.sekolah.npsn) metaParts.push(`NPSN: ${bundle.sekolah.npsn}`);
  if (bundle.sekolah.phone) metaParts.push(`Telp: ${bundle.sekolah.phone}`);
  if (bundle.sekolah.email) metaParts.push(`Email: ${bundle.sekolah.email}`);
  if (bundle.sekolah.website) metaParts.push(bundle.sekolah.website);
  if (metaParts.length > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(winAnsi(metaParts.join(" | ")), textCenterX, curY + 0.5, {
      align: "center",
      maxWidth: maxTextW,
    });
    curY += 3.6;
  }

  const lineY = Math.max(
    curY + 1.5,
    adaLogo ? logoY + logoSize + 2 : curY + 1.5,
  );
  // Garis ganda kop surat (tebal 0.8pt + tipis 0.25pt)
  doc.setDrawColor(tema.accentLine[0], tema.accentLine[1], tema.accentLine[2]);
  doc.setLineWidth(0.28); // ~0.8pt
  doc.line(14, lineY, w - 14, lineY);
  doc.setLineWidth(0.09); // ~0.25pt
  doc.line(14, lineY + 1.1, w - 14, lineY + 1.1);
  doc.setDrawColor(0, 0, 0);

  doc.setTextColor(
    tema.sectionTitleColor[0],
    tema.sectionTitleColor[1],
    tema.sectionTitleColor[2],
  );
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(winAnsi(judulDokumen), w / 2, lineY + 6.5, { align: "center" });
  doc.setTextColor(0, 0, 0);
  return lineY + 11;
}

function gambarIdentitasSiswa(
  doc: JsPdfInstance,
  bundle: RaporBundleData,
  siswa: RaporBundleSiswa,
  y: number,
): number {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  const w = doc.internal.pageSize.getWidth();
  const kiriX = 14;
  const kananX = w / 2 + 8;
  const labelWLeft = 33;
  const labelWRight = 24;
  const valWLeft = kananX - (kiriX + labelWLeft) - 4;
  const valWRight = w - 14 - (kananX + labelWRight);

  const baris: Array<[string, string, string, string]> = [
    [
      "Nama Peserta Didik",
      `: ${winAnsi(siswa.nama_lengkap)}`,
      "Kelas / Fase",
      `: ${winAnsi(bundle.rombel.nama_rombel)}${bundle.rombel.fase ? ` / Fase ${bundle.rombel.fase}` : ""}`,
    ],
    [
      "NIS / NISN",
      `: ${winAnsi(siswa.nis ?? "-")} / ${winAnsi(siswa.nisn ?? "-")}`,
      "Semester",
      `: ${bundle.semester === "Genap" ? "2 (Genap)" : "1 (Ganjil)"}`,
    ],
    [
      "Satuan Pendidikan",
      `: ${winAnsi(bundle.rombel.nama_unit ?? bundle.sekolah.company_name)}`,
      "Tahun Ajaran",
      `: ${winAnsi(bundle.nama_tahun)}`,
    ],
    ["Alamat Sekolah", `: ${winAnsi(bundle.sekolah.address ?? "-")}`, "", ""],
  ];

  let curY = y;
  for (const [labelKiri, valKiri, labelKanan, valKanan] of baris) {
    const linesKiri = doc.splitTextToSize(
      valKiri,
      Math.max(40, valWLeft),
    ) as string[];
    const linesKanan = labelKanan
      ? (doc.splitTextToSize(valKanan, Math.max(30, valWRight)) as string[])
      : [];
    doc.text(labelKiri, kiriX, curY);
    doc.text(linesKiri, kiriX + labelWLeft, curY);
    if (labelKanan) {
      doc.text(labelKanan, kananX, curY);
      doc.text(linesKanan, kananX + labelWRight, curY);
    }
    curY += Math.max(linesKiri.length, linesKanan.length, 1) * 4.2 + 1;
  }

  return curY + 2;
}

function gambarJudulSeksi(
  doc: JsPdfInstance,
  teks: string,
  y: number,
  tema: TemaPdf,
): number {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(
    tema.sectionTitleColor[0],
    tema.sectionTitleColor[1],
    tema.sectionTitleColor[2],
  );
  doc.text(winAnsi(teks), 14, y);
  doc.setTextColor(0, 0, 0);
  if (tema.gaya === "modern_digital") {
    doc.setDrawColor(
      tema.accentLine[0],
      tema.accentLine[1],
      tema.accentLine[2],
    );
    doc.setLineWidth(0.4);
    doc.line(14, y + 1, 50, y + 1);
    doc.setDrawColor(0, 0, 0);
  }
  return y + 3;
}

function lastY(doc: JsPdfInstance, fallback: number): number {
  return (
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? fallback
  );
}

function pastikanCukupHalaman(
  doc: JsPdfInstance,
  bundle: RaporBundleData,
  y: number,
  butuhMm: number,
): number {
  const h = doc.internal.pageSize.getHeight();
  if (y + butuhMm > h - 22) {
    doc.addPage();
    gambarBadgeDraf(doc, bundle.is_beku);
    return 18;
  }
  return y;
}

function gambarTandaTangan(
  doc: JsPdfInstance,
  bundle: RaporBundleData,
  tanggalStr: string,
  yMulai: number,
) {
  const y = pastikanCukupHalaman(doc, bundle, yMulai, 64);
  const w = doc.internal.pageSize.getWidth();
  const tempat = winAnsi(
    bundle.config.tempat_terbit || bundle.sekolah.branch_name || "Tempat",
  );
  const tgl = tanggalCetak(tanggalStr);
  const kananX = w - 74;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);

  doc.text("Mengetahui,", 18, y);
  doc.text("Orang Tua / Wali,", 18, y + 4.8);
  doc.text("__________________________", 18, y + 22);

  doc.text(`${tempat}, ${tgl}`, kananX, y);
  doc.text("Wali Kelas,", kananX, y + 4.8);
  doc.setFont("helvetica", "bold");
  doc.text(
    winAnsi(bundle.rombel.nama_wali_kelas || "Wali Kelas"),
    kananX,
    y + 22,
  );
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(
    `NIP. ${winAnsi(bundle.rombel.nip_wali_kelas || "-")}`,
    kananX,
    y + 26,
  );

  const yKepsek = y + 32;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Mengetahui,", w / 2, yKepsek, { align: "center" });
  doc.text("Kepala Sekolah,", w / 2, yKepsek + 4.8, { align: "center" });
  doc.setFont("helvetica", "bold");
  doc.text(
    winAnsi(
      bundle.config.nama_kepsek ||
        bundle.sekolah.leader_name ||
        "Kepala Sekolah",
    ),
    w / 2,
    yKepsek + 22,
    { align: "center" },
  );
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  const nipKepsek = bundle.config.nip_kepsek || bundle.sekolah.leader_nip;
  doc.text(`NIP. ${winAnsi(nipKepsek || "-")}`, w / 2, yKepsek + 26, {
    align: "center",
  });
}

interface RentangHalamanSiswa {
  siswa: RaporBundleSiswa;
  startPage: number;
  endPage: number;
}

async function gambarFooterVerifikasi(
  doc: JsPdfInstance,
  bundle: RaporBundleData,
  rentangSiswa: RentangHalamanSiswa[],
) {
  const tampilQr =
    bundle.is_beku &&
    bundle.config.tampil_qr_verifikasi === 1 &&
    Boolean(bundle.sha256_hash);
  const hash16 = (bundle.sha256_hash ?? "").slice(0, 16);

  for (const r of rentangSiswa) {
    const totalHal = r.endPage - r.startPage + 1;
    const qrText = `RAPOR|v${bundle.versi ?? 1}|${bundle.rombel.id_rombel}|${r.siswa.nisn ?? r.siswa.nis ?? r.siswa.id_siswa}|${hash16}`;
    const qrDataUrl = tampilQr ? await buatQrDataUrl(qrText) : null;

    for (let p = r.startPage; p <= r.endPage; p++) {
      doc.setPage(p);
      const w = doc.internal.pageSize.getWidth();
      const h = doc.internal.pageSize.getHeight();
      const halKe = p - r.startPage + 1;

      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);
      doc.line(14, h - 16, w - 14, h - 16);

      if (qrDataUrl) {
        try {
          doc.addImage(qrDataUrl, "PNG", 14, h - 14.5, 10.5, 10.5);
        } catch {
          // Lewati gambar QR bila renderer menolak PNG
        }
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text(winAnsi(`v${bundle.versi ?? 1} | ${hash16}`), 26.5, h - 8.5);
      } else if (tampilQr) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text(
          winAnsi(`Arsip Rapor Beku v${bundle.versi ?? 1} | ${hash16}`),
          14,
          h - 8.5,
        );
      }

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        winAnsi(
          `${r.siswa.nama_lengkap} | ${bundle.rombel.nama_rombel} | Semester ${bundle.semester} ${bundle.nama_tahun}`,
        ),
        w / 2,
        h - 8.5,
        { align: "center" },
      );

      doc.text(`Halaman ${halKe} dari ${totalHal}`, w - 14, h - 8.5, {
        align: "right",
      });
      doc.setTextColor(0, 0, 0);
    }
  }
}

/** 1. Rapor STS / Tengah Semester (PDF). */
export async function buatPdfRaporSts(
  bundle: RaporBundleData,
  idSiswa?: string | null,
  opsi?: OpsiCetakRapor,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const tema = temaDariOpsi(opsi);
  const tblTema = tableThemeOptions(tema);
  const daftar = pilihSiswa(bundle, idSiswa);
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: formatKertas(opsi?.kertas, "portrait"),
  });
  const rentang: RentangHalamanSiswa[] = [];

  daftar.forEach((siswa, idx) => {
    if (idx > 0) doc.addPage();
    const startPage = doc.getNumberOfPages();
    gambarBadgeDraf(doc, bundle.is_beku);
    let y = gambarKop(
      doc,
      bundle,
      "LAPORAN HASIL SUMATIF TENGAH SEMESTER (STS)",
      tema,
      opsi,
    );
    y = gambarIdentitasSiswa(doc, bundle, siswa, y);

    const body: import("jspdf-autotable").RowInput[] = [];
    const kelompokOrder = Array.from(
      new Set(bundle.mapel.map((m) => m.kelompok)),
    );
    const tampilSubHeader =
      kelompokOrder.length > 1 ||
      bundle.jenjang === "SMA" ||
      bundle.jenjang === "SMK";
    let no = 1;
    for (const kel of kelompokOrder) {
      if (tampilSubHeader) {
        const labelKel = labelKelompokMapel(kel, bundle.jenjang);
        body.push([
          {
            content: winAnsi(labelKel),
            colSpan: 5,
            styles: { fontStyle: "bold", fillColor: tema.groupFill },
          },
        ]);
      }
      for (const m of bundle.mapel.filter((x) => x.kelompok === kel)) {
        const n = bundle.nilai_mapel.find(
          (x) => x.id_mapel === m.id_mapel && x.id_siswa === siswa.id_siswa,
        );
        body.push([
          no++,
          winAnsi(namaMapelRapor(m)),
          n?.rata_lm !== null && n?.rata_lm !== undefined
            ? Math.round(n.rata_lm)
            : "-",
          n?.sts !== null && n?.sts !== undefined ? Math.round(n.sts) : "-",
          n?.nilai_akhir !== null && n?.nilai_akhir !== undefined
            ? Math.round(n.nilai_akhir)
            : "-",
        ]);
      }
    }

    autoTable(doc, {
      ...tblTema,
      head: [["No", "Mata Pelajaran", "Rata LM", "STS", "Nilai Berjalan"]],
      body,
      startY: y,
      styles: { ...tblTema.styles, fontSize: 8.5 },
      columnStyles: {
        0: { halign: "center", cellWidth: 12 },
        2: { halign: "center", cellWidth: 24 },
        3: { halign: "center", cellWidth: 24 },
        4: { halign: "center", cellWidth: 28 },
      },
      margin: { left: 14, right: 14, bottom: 20 },
    });

    y = lastY(doc, y + 20) + 6;
    y = pastikanCukupHalaman(doc, bundle, y, 24);
    const had = bundle.kehadiran.find((h) => h.id_siswa === siswa.id_siswa);
    autoTable(doc, {
      ...tblTema,
      head: [["Ketidakhadiran", "Jumlah"]],
      body: [
        ["Sakit", `${had?.sakit ?? 0} hari`],
        ["Izin", `${had?.izin ?? 0} hari`],
        ["Tanpa Keterangan (Alfa)", `${had?.alfa ?? 0} hari`],
      ],
      startY: y,
      tableWidth: 90,
      styles: { ...tblTema.styles, fontSize: 8.5, cellPadding: 1.8 },
      margin: { left: 14, bottom: 20 },
    });

    gambarTandaTangan(
      doc,
      bundle,
      bundle.config.tanggal_rapor_sts,
      lastY(doc, y + 30) + 10,
    );
    rentang.push({
      siswa,
      startPage,
      endPage: doc.getNumberOfPages(),
    });
  });

  await gambarFooterVerifikasi(doc, bundle, rentang);
  return doc.output("arraybuffer");
}

function kumpulkanKokurikulerSiswa(bundle: RaporBundleData, idSiswa: string) {
  const projekMap = new Map<
    string,
    {
      tema: string;
      judul: string;
      deskripsi: string | null;
      capaian: Record<string, string>;
      catatan: string | null;
    }
  >();
  for (const k of bundle.kokurikuler) {
    const existing = projekMap.get(k.id_projek);
    if (!existing) {
      projekMap.set(k.id_projek, {
        tema: k.tema,
        judul: k.judul,
        deskripsi: k.deskripsi ?? null,
        capaian: {},
        catatan: null,
      });
    }
    if (k.id_siswa === idSiswa) {
      const entry = projekMap.get(k.id_projek);
      if (entry) {
        entry.catatan = k.catatan_proses;
        try {
          const parsed = JSON.parse(k.capaian_json ?? "{}");
          if (parsed && typeof parsed === "object") {
            entry.capaian = parsed as Record<string, string>;
          }
        } catch {
          // Abaikan JSON capaian rusak agar PDF tetap bisa dicetak
        }
      }
    }
  }
  return Array.from(projekMap.values());
}

/** 2. Rapor Akhir Semester Resmi Standar Desember 2026 (Adaptif Jenjang). */
export async function buatPdfRaporAkhir(
  bundle: RaporBundleData,
  idSiswa?: string | null,
  opsi?: OpsiCetakRapor,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const tema = temaDariOpsi(opsi);
  const tblTema = tableThemeOptions(tema);
  const isPaud = apakahPaudFondasi(bundle);
  const daftar = pilihSiswa(bundle, idSiswa);
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: formatKertas(opsi?.kertas, "portrait"),
  });
  const rentang: RentangHalamanSiswa[] = [];

  daftar.forEach((siswa, idx) => {
    if (idx > 0) doc.addPage();
    const startPage = doc.getNumberOfPages();
    gambarBadgeDraf(doc, bundle.is_beku);
    let y = gambarKop(doc, bundle, "LAPORAN HASIL BELAJAR (RAPOR)", tema, opsi);
    y = gambarIdentitasSiswa(doc, bundle, siswa, y);

    // Bagian A: Nilai & Capaian Kompetensi (tanpa kolom Predikat!)
    if (isPaud) {
      const bodyPaud: import("jspdf-autotable").RowInput[] = bundle.mapel.map(
        (m, i) => {
          const n = bundle.nilai_mapel.find(
            (x) => x.id_mapel === m.id_mapel && x.id_siswa === siswa.id_siswa,
          );
          const gabungDes = [n?.deskripsi_tertinggi, n?.deskripsi_terendah]
            .filter((x) => x && x.trim().length > 0)
            .join("\n");
          return [i + 1, winAnsi(namaMapelRapor(m)), winAnsi(gabungDes || "-")];
        },
      );
      y = gambarJudulSeksi(
        doc,
        "A. CAPAIAN PEMBELAJARAN FASE FONDASI",
        y,
        tema,
      );
      autoTable(doc, {
        ...tblTema,
        head: [["No", "Elemen Capaian Pembelajaran", "Deskripsi Perkembangan"]],
        body:
          bodyPaud.length > 0
            ? bodyPaud
            : [["-", "Belum ada elemen capaian pembelajaran", "-"]],
        startY: y,
        columnStyles: {
          0: { halign: "center", cellWidth: 10 },
          1: { cellWidth: 55 },
          2: { cellWidth: "auto" },
        },
        margin: { left: 14, right: 14, bottom: 20 },
      });
    } else {
      const bodyIntra: import("jspdf-autotable").RowInput[] = [];
      const kelompokOrder = Array.from(
        new Set(bundle.mapel.map((m) => m.kelompok)),
      );
      const tampilSubHeader =
        kelompokOrder.length > 1 ||
        bundle.jenjang === "SMA" ||
        bundle.jenjang === "SMK";
      let no = 1;
      for (const kel of kelompokOrder) {
        if (tampilSubHeader) {
          const labelKel = labelKelompokMapel(kel, bundle.jenjang);
          bodyIntra.push([
            {
              content: winAnsi(labelKel),
              colSpan: 4,
              styles: { fontStyle: "bold", fillColor: tema.groupFill },
            },
          ]);
        }
        for (const m of bundle.mapel.filter((x) => x.kelompok === kel)) {
          const n = bundle.nilai_mapel.find(
            (x) => x.id_mapel === m.id_mapel && x.id_siswa === siswa.id_siswa,
          );
          const gabungDes = [n?.deskripsi_tertinggi, n?.deskripsi_terendah]
            .filter((x) => x && x.trim().length > 0)
            .join("\n");
          bodyIntra.push([
            no++,
            winAnsi(namaMapelRapor(m)),
            n?.nilai_akhir !== null && n?.nilai_akhir !== undefined
              ? Math.round(n.nilai_akhir)
              : "-",
            winAnsi(gabungDes || "-"),
          ]);
        }
      }

      y = gambarJudulSeksi(doc, "A. INTRAKURIKULER", y, tema);
      autoTable(doc, {
        ...tblTema,
        head: [["No", "Mata Pelajaran", "Nilai Akhir", "Capaian Kompetensi"]],
        body: bodyIntra,
        startY: y,
        columnStyles: {
          0: { halign: "center", cellWidth: 10 },
          1: { cellWidth: 48 },
          2: { halign: "center", cellWidth: 20, fontStyle: "bold" },
          3: { cellWidth: "auto" },
        },
        margin: { left: 14, right: 14, bottom: 20 },
      });
    }

    y = lastY(doc, y + 30) + 5;

    // Ringkasan Kokurikuler / P5 di dalam Rapor Akhir
    const kokurikulerSiswa = kumpulkanKokurikulerSiswa(bundle, siswa.id_siswa);
    if (kokurikulerSiswa.length > 0) {
      y = pastikanCukupHalaman(doc, bundle, y, 26);
      y = gambarJudulSeksi(doc, "B. KOKURIKULER / PROJEK (P5)", y, tema);
      autoTable(doc, {
        ...tblTema,
        head: [["No", "Projek & Tema", "Ringkasan Capaian / Catatan"]],
        body: kokurikulerSiswa.map((p, i) => {
          const capText = Object.entries(p.capaian)
            .map(([dim, skala]) => `${dim}: ${skala}`)
            .join("; ");
          const ringkas = [capText, p.catatan].filter(Boolean).join("\n");
          return [
            i + 1,
            winAnsi(`${p.judul}\nTema: ${p.tema}`),
            winAnsi(ringkas || "-"),
          ];
        }),
        startY: y,
        columnStyles: {
          0: { halign: "center", cellWidth: 10 },
          1: { cellWidth: 56 },
          2: { cellWidth: "auto" },
        },
        margin: { left: 14, right: 14, bottom: 20 },
      });
      y = lastY(doc, y + 18) + 5;
    }

    // Ekstrakurikuler
    y = pastikanCukupHalaman(doc, bundle, y, 24);
    const labelEks =
      kokurikulerSiswa.length > 0 ? "C. EKSTRAKURIKULER" : "B. EKSTRAKURIKULER";
    y = gambarJudulSeksi(doc, labelEks, y, tema);
    const eks = bundle.ekskul.filter((e) => e.id_siswa === siswa.id_siswa);
    autoTable(doc, {
      ...tblTema,
      head: [["No", "Kegiatan Ekstrakurikuler", "Predikat", "Keterangan"]],
      body:
        eks.length > 0
          ? eks.map((e, i) => [
              i + 1,
              winAnsi(e.nama_ekskul ?? "-"),
              winAnsi(e.predikat ?? "-"),
              winAnsi(e.keterangan ?? "-"),
            ])
          : [["-", "Belum mengikuti ekstrakurikuler", "-", "-"]],
      startY: y,
      styles: { ...tblTema.styles, cellPadding: 1.8 },
      columnStyles: {
        0: { halign: "center", cellWidth: 10 },
        2: { halign: "center", cellWidth: 26 },
      },
      margin: { left: 14, right: 14, bottom: 20 },
    });
    y = lastY(doc, y + 18) + 5;

    // Prestasi (jika ada)
    const pres = bundle.prestasi.filter((p) => p.id_siswa === siswa.id_siswa);
    if (pres.length > 0) {
      y = pastikanCukupHalaman(doc, bundle, y, 22);
      autoTable(doc, {
        ...tblTema,
        head: [["No", "Jenis / Kategori", "Tingkat", "Nama Prestasi"]],
        body: pres.map((p, i) => [
          i + 1,
          winAnsi(p.kategori),
          winAnsi(p.tingkat),
          winAnsi(
            `${p.nama_prestasi}${p.penyelenggara ? ` (${p.penyelenggara})` : ""}`,
          ),
        ]),
        startY: y,
        styles: { ...tblTema.styles, cellPadding: 1.8 },
        columnStyles: { 0: { halign: "center", cellWidth: 10 } },
        margin: { left: 14, right: 14, bottom: 20 },
      });
      y = lastY(doc, y + 18) + 5;
    }

    // Khusus SMK -> PKL
    if (bundle.jenjang === "SMK") {
      y = pastikanCukupHalaman(doc, bundle, y, 24);
      const pkl = bundle.pkl.filter((p) => p.id_siswa === siswa.id_siswa);
      autoTable(doc, {
        ...tblTema,
        head: [
          ["No", "Mitra DUDI / Lokasi", "Durasi", "Nilai", "Keterangan PKL"],
        ],
        body:
          pkl.length > 0
            ? pkl.map((p, i) => [
                i + 1,
                winAnsi(`${p.mitra_dudi}${p.lokasi ? ` (${p.lokasi})` : ""}`),
                `${p.durasi_bulan} bulan`,
                p.nilai_angka !== null
                  ? String(p.nilai_angka)
                  : (p.predikat ?? "-"),
                winAnsi(p.keterangan ?? "-"),
              ])
            : [["-", "Belum ada data PKL", "-", "-", "-"]],
        startY: y,
        styles: { ...tblTema.styles, cellPadding: 1.8 },
        columnStyles: { 0: { halign: "center", cellWidth: 10 } },
        margin: { left: 14, right: 14, bottom: 20 },
      });
      y = lastY(doc, y + 18) + 5;
    }

    // Khusus SD atau tampil_fisik_sd == 1 -> Fisik & Kesehatan
    if (bundle.jenjang === "SD" || bundle.config.tampil_fisik_sd === 1) {
      y = pastikanCukupHalaman(doc, bundle, y, 22);
      const fs = bundle.fisik_sd.find((f) => f.id_siswa === siswa.id_siswa);
      autoTable(doc, {
        ...tblTema,
        head: [
          ["Tinggi (cm)", "Berat (kg)", "Pendengaran", "Penglihatan", "Gigi"],
        ],
        body: [
          [
            fs?.tinggi_cm !== null && fs?.tinggi_cm !== undefined
              ? `${fs.tinggi_cm} cm`
              : "-",
            fs?.berat_kg !== null && fs?.berat_kg !== undefined
              ? `${fs.berat_kg} kg`
              : "-",
            winAnsi(fs?.pendengaran ?? "-"),
            winAnsi(fs?.penglihatan ?? "-"),
            winAnsi(fs?.gigi ?? "-"),
          ],
        ],
        startY: y,
        styles: { ...tblTema.styles, cellPadding: 1.8, halign: "center" },
        margin: { left: 14, right: 14, bottom: 20 },
      });
      y = lastY(doc, y + 16) + 5;
    }

    // Ketidakhadiran
    y = pastikanCukupHalaman(doc, bundle, y, 26);
    const had = bundle.kehadiran.find((h) => h.id_siswa === siswa.id_siswa);
    const cat = bundle.catatan_wali.find((c) => c.id_siswa === siswa.id_siswa);

    autoTable(doc, {
      ...tblTema,
      head: [["Ketidakhadiran", "Jumlah"]],
      body: [
        ["Sakit", `${had?.sakit ?? 0} hari`],
        ["Izin", `${had?.izin ?? 0} hari`],
        ["Tanpa Keterangan (Alfa)", `${had?.alfa ?? 0} hari`],
      ],
      startY: y,
      tableWidth: 92,
      styles: { ...tblTema.styles, cellPadding: 1.8 },
      margin: { left: 14, bottom: 20 },
    });
    y = lastY(doc, y + 22) + 5;

    // Catatan Wali Kelas (lebar penuh)
    y = pastikanCukupHalaman(doc, bundle, y, 20);
    autoTable(doc, {
      ...tblTema,
      head: [["Catatan Wali Kelas"]],
      body: [
        [
          {
            content: winAnsi(cat?.catatan_wali ?? "-"),
            styles: { minCellHeight: 12 },
          },
        ],
      ],
      startY: y,
      styles: { ...tblTema.styles, cellPadding: 2.5 },
      margin: { left: 14, right: 14, bottom: 20 },
    });
    y = lastY(doc, y + 16) + 4;

    // Tanggapan Orang Tua / Wali (lebar penuh, ruang tulisan tangan lega)
    y = pastikanCukupHalaman(doc, bundle, y, 26);
    autoTable(doc, {
      ...tblTema,
      head: [["Tanggapan Orang Tua / Wali"]],
      body: [
        [
          {
            content: winAnsi(cat?.tanggapan_ortu ?? ""),
            styles: { minCellHeight: 18 },
          },
        ],
      ],
      startY: y,
      styles: { ...tblTema.styles, cellPadding: 2.5 },
      margin: { left: 14, right: 14, bottom: 20 },
    });
    y = lastY(doc, y + 22) + 5;

    if (bundle.semester === "Genap") {
      y = pastikanCukupHalaman(doc, bundle, y, 16);
      const kep = cat?.keputusan ?? "-";
      const tuj = cat?.tujuan_kelas ? ` (${cat.tujuan_kelas})` : "";
      autoTable(doc, {
        ...tblTema,
        body: [
          [
            {
              content: winAnsi(`Keputusan Semester Genap: ${kep}${tuj}`),
              styles: { fontStyle: "bold", fillColor: [240, 248, 242] },
            },
          ],
        ],
        startY: y,
        styles: { ...tblTema.styles, fontSize: 9, cellPadding: 2.8 },
        margin: { left: 14, right: 14, bottom: 20 },
      });
      y = lastY(doc, y + 12) + 6;
    }

    gambarTandaTangan(doc, bundle, bundle.config.tanggal_rapor_akhir, y + 2);
    rentang.push({
      siswa,
      startPage,
      endPage: doc.getNumberOfPages(),
    });
  });

  await gambarFooterVerifikasi(doc, bundle, rentang);
  return doc.output("arraybuffer");
}

/** 3. Rapor Kokurikuler / Projek (P5) (PDF). */
export async function buatPdfRaporKokurikuler(
  bundle: RaporBundleData,
  idSiswa?: string | null,
  opsi?: OpsiCetakRapor,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const tema = temaDariOpsi(opsi);
  const tblTema = tableThemeOptions(tema);
  const daftar = pilihSiswa(bundle, idSiswa);
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: formatKertas(opsi?.kertas, "portrait"),
  });
  const rentang: RentangHalamanSiswa[] = [];

  daftar.forEach((siswa, idx) => {
    if (idx > 0) doc.addPage();
    const startPage = doc.getNumberOfPages();
    gambarBadgeDraf(doc, bundle.is_beku);
    let y = gambarKop(
      doc,
      bundle,
      "LAPORAN PROJEK PENGUATAN PROFIL PELAJAR PANCASILA (KOKURIKULER)",
      tema,
      opsi,
    );
    y = gambarIdentitasSiswa(doc, bundle, siswa, y);

    const projekList = kumpulkanKokurikulerSiswa(bundle, siswa.id_siswa);
    if (projekList.length === 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.text("Belum ada projek kokurikuler pada semester ini.", 14, y + 4);
      y += 14;
    } else {
      const w = doc.internal.pageSize.getWidth();
      for (const p of projekList) {
        y = pastikanCukupHalaman(doc, bundle, y, 28);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(winAnsi(`${p.judul} (Tema: ${p.tema})`), 14, y);
        y += 4.5;
        if (p.deskripsi) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          const lines = doc.splitTextToSize(
            winAnsi(p.deskripsi),
            w - 28,
          ) as string[];
          doc.text(lines, 14, y);
          y += lines.length * 3.8 + 2;
        }
        const entries = Object.entries(p.capaian);
        autoTable(doc, {
          ...tblTema,
          head: [["Sub-Elemen / Dimensi", "Capaian"]],
          body:
            entries.length > 0
              ? entries.map(([sub, skala]) => [winAnsi(sub), winAnsi(skala)])
              : [["Belum dinilai", "-"]],
          startY: y,
          styles: { ...tblTema.styles, cellPadding: 1.8 },
          columnStyles: { 1: { halign: "center", cellWidth: 28 } },
          margin: { left: 14, right: 14, bottom: 20 },
        });
        y = lastY(doc, y + 16) + 5;
        const catatanLines = doc.splitTextToSize(
          winAnsi(`Catatan Proses: ${p.catatan ?? "-"}`),
          w - 28,
        ) as string[];
        y = pastikanCukupHalaman(doc, bundle, y, catatanLines.length * 4 + 4);
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        doc.text(catatanLines, 14, y);
        y += catatanLines.length * 4 + 5;
      }
    }

    y = pastikanCukupHalaman(doc, bundle, y, 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.text(
      "Keterangan: MB = Mulai Berkembang | SB = Sedang Berkembang | BSH = Berkembang Sesuai Harapan | SAB = Sangat Berkembang",
      14,
      y,
    );
    gambarTandaTangan(doc, bundle, bundle.config.tanggal_rapor_akhir, y + 10);
    rentang.push({
      siswa,
      startPage,
      endPage: doc.getNumberOfPages(),
    });
  });

  await gambarFooterVerifikasi(doc, bundle, rentang);
  return doc.output("arraybuffer");
}

/** 4. Leger Nilai Kelas (PDF Landscape). */
export async function buatPdfLegerNilai(
  bundle: RaporBundleData,
  opsi?: OpsiCetakRapor,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const tema = temaDariOpsi(opsi);
  const tblTema = tableThemeOptions(tema);
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: formatKertas(opsi?.kertas, "landscape"),
  });
  gambarBadgeDraf(doc, bundle.is_beku);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(winAnsi(`LEGER NILAI KELAS - ${bundle.rombel.nama_rombel}`), 14, 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    winAnsi(
      `${bundle.sekolah.company_name} | ${bundle.nama_tahun} | Semester ${bundle.semester} | ${bundle.is_beku ? `Rapor Beku v${bundle.versi ?? 1}` : "DRAFT"}`,
    ),
    14,
    19.5,
  );

  const head = [
    "No",
    "NIS",
    "Nama Siswa",
    ...bundle.mapel.map((m) =>
      winAnsi(m.kode_mapel?.trim() || namaMapelRapor(m).slice(0, 10)),
    ),
    "Jml",
    "Rata",
    "S",
    "I",
    "A",
    ...(bundle.semester === "Genap" ? ["Keputusan"] : []),
  ];

  const body = bundle.siswa.map((s, idx) => {
    const nilaiList = bundle.mapel.map((m) => {
      const n = bundle.nilai_mapel.find(
        (x) => x.id_mapel === m.id_mapel && x.id_siswa === s.id_siswa,
      );
      return n?.nilai_akhir !== null && n?.nilai_akhir !== undefined
        ? Math.round(n.nilai_akhir)
        : null;
    });
    const terisi = nilaiList.filter((v): v is number => v !== null);
    const jumlah = terisi.reduce((a, b) => a + b, 0);
    const rata = terisi.length > 0 ? (jumlah / terisi.length).toFixed(1) : "-";
    const had = bundle.kehadiran.find((h) => h.id_siswa === s.id_siswa);
    const cat = bundle.catatan_wali.find((c) => c.id_siswa === s.id_siswa);

    return [
      idx + 1,
      winAnsi(s.nis ?? "-"),
      winAnsi(s.nama_lengkap),
      ...nilaiList.map((v) => (v === null ? "-" : String(v))),
      terisi.length > 0 ? String(jumlah) : "-",
      rata,
      had?.sakit ?? 0,
      had?.izin ?? 0,
      had?.alfa ?? 0,
      ...(bundle.semester === "Genap" ? [winAnsi(cat?.keputusan ?? "-")] : []),
    ];
  });

  autoTable(doc, {
    ...tblTema,
    head: [head],
    body,
    startY: 23,
    styles: { ...tblTema.styles, fontSize: 7.2, cellPadding: 1.3 },
    margin: { left: 10, right: 10, bottom: 12 },
  });

  return doc.output("arraybuffer");
}
