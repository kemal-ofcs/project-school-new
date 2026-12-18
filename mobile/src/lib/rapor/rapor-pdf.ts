import { labelKelompokMapel } from "@/lib/validations/jenjang";
import type { RaporBundleData, RaporBundleSiswa } from "./rapor-bundle";

/**
 * Generator PDF Rapor Resmi & Leger Nilai Offline (Fase 3C, FR-27).
 *
 * Menggunakan `jspdf` + `jspdf-autotable` lazy-loaded tanpa CDN.
 * Berjalan identik di Web, Desktop, Android SAF (`saveFileWithPicker`),
 * dan Portal Publik `web-public`.
 */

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

type JsPdfInstance = InstanceType<typeof import("jspdf").jsPDF>;

function tambahWatermarkDraf(doc: JsPdfInstance, isBeku: boolean) {
  if (isBeku) return;
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  doc.saveGraphicsState();
  doc.setTextColor(215, 215, 215);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(34);
  doc.text("DRAF - BELUM DIBEKUKAN", w / 2, h / 2, {
    align: "center",
    angle: 35,
  });
  doc.restoreGraphicsState();
  doc.setTextColor(0, 0, 0);
}

function gambarKop(
  doc: JsPdfInstance,
  bundle: RaporBundleData,
  judulDokumen: string,
): number {
  const w = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(winAnsi(bundle.sekolah.company_name.toUpperCase()), w / 2, 14, {
    align: "center",
  });
  if (bundle.rombel.nama_unit) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    const namaUnit = bundle.rombel.nama_unit.trim();
    const jenjang = bundle.jenjang?.trim() ?? "";
    const labelUnit =
      jenjang && namaUnit.toUpperCase() !== jenjang.toUpperCase()
        ? `${namaUnit} (${jenjang})`
        : namaUnit;
    doc.text(winAnsi(labelUnit), w / 2, 19, { align: "center" });
  }
  if (bundle.sekolah.address) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(winAnsi(bundle.sekolah.address), w / 2, 23.5, {
      align: "center",
    });
  }
  doc.setLineWidth(0.5);
  doc.line(14, 26, w - 14, 26);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(winAnsi(judulDokumen), w / 2, 32, { align: "center" });
  return 37;
}

function gambarIdentitasSiswa(
  doc: JsPdfInstance,
  bundle: RaporBundleData,
  siswa: RaporBundleSiswa,
  y: number,
): number {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const kiriX = 14;
  const kananX = 115;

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
  ];

  let curY = y;
  for (const [labelKiri, valKiri, labelKanan, valKanan] of baris) {
    const linesKiri = doc.splitTextToSize(valKiri, 63) as string[];
    const linesKanan = doc.splitTextToSize(valKanan, 55) as string[];
    doc.text(labelKiri, kiriX, curY);
    doc.text(linesKiri, kiriX + 34, curY);
    doc.text(labelKanan, kananX, curY);
    doc.text(linesKanan, kananX + 26, curY);
    curY += Math.max(linesKiri.length, linesKanan.length) * 4.5 + 1.2;
  }

  return curY + 2;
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
  if (y + butuhMm > h - 14) {
    doc.addPage();
    tambahWatermarkDraf(doc, bundle.is_beku);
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
  const y = pastikanCukupHalaman(doc, bundle, yMulai, 62);
  const tempat = winAnsi(bundle.config.tempat_terbit || "Tempat");
  const tgl = tanggalCetak(tanggalStr);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);

  doc.text("Mengetahui,", 18, y);
  doc.text("Orang Tua / Wali,", 18, y + 5);
  doc.text("__________________________", 18, y + 23);

  doc.text(`${tempat}, ${tgl}`, 130, y);
  doc.text("Wali Kelas,", 130, y + 5);
  doc.setFont("helvetica", "bold");
  doc.text(winAnsi(bundle.rombel.nama_wali_kelas || "Wali Kelas"), 130, y + 23);

  const w = doc.internal.pageSize.getWidth();
  const yKepsek = y + 30;
  doc.setFont("helvetica", "normal");
  doc.text("Mengetahui,", w / 2, yKepsek, { align: "center" });
  doc.text("Kepala Sekolah,", w / 2, yKepsek + 5, { align: "center" });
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
  const nip = bundle.config.nip_kepsek || bundle.sekolah.leader_nip;
  if (nip) {
    doc.text(`NIP/NIY. ${winAnsi(nip)}`, w / 2, yKepsek + 26.5, {
      align: "center",
    });
  }
  if (
    bundle.is_beku &&
    bundle.config.tampil_qr_verifikasi === 1 &&
    bundle.sha256_hash
  ) {
    doc.setFontSize(7);
    doc.setTextColor(100, 100, 100);
    doc.text(
      `Arsip Terverifikasi Rapor Beku v${bundle.versi ?? 1} | SHA-256: ${bundle.sha256_hash.slice(0, 24)}`,
      14,
      doc.internal.pageSize.getHeight() - 8,
    );
    doc.setTextColor(0, 0, 0);
  }
}

/** 1. Rapor STS / Tengah Semester (PDF). */
export async function buatPdfRaporSts(
  bundle: RaporBundleData,
  idSiswa?: string | null,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const daftar = pilihSiswa(bundle, idSiswa);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  daftar.forEach((siswa, idx) => {
    if (idx > 0) doc.addPage();
    tambahWatermarkDraf(doc, bundle.is_beku);
    let y = gambarKop(
      doc,
      bundle,
      "LAPORAN HASIL SUMATIF TENGAH SEMESTER (STS)",
    );
    y = gambarIdentitasSiswa(doc, bundle, siswa, y);

    const body: Array<Array<string | number>> = [];
    const kelompokOrder = Array.from(
      new Set(bundle.mapel.map((m) => m.kelompok)),
    );
    let no = 1;
    for (const kel of kelompokOrder) {
      const labelKel = labelKelompokMapel(kel, bundle.jenjang);
      body.push([
        {
          content: winAnsi(labelKel),
          colSpan: 5,
          styles: { fontStyle: "bold", fillColor: [240, 244, 248] },
        } as unknown as string,
      ]);
      for (const m of bundle.mapel.filter((x) => x.kelompok === kel)) {
        const n = bundle.nilai_mapel.find(
          (x) => x.id_mapel === m.id_mapel && x.id_siswa === siswa.id_siswa,
        );
        body.push([
          no++,
          winAnsi(m.nama_mapel),
          n?.rata_lm !== null && n?.rata_lm !== undefined
            ? Math.round(n.rata_lm)
            : "-",
          n?.sts !== null && n?.sts !== undefined ? Math.round(n.sts) : "-",
          n?.nilai_akhir !== null && n?.nilai_akhir !== undefined
            ? n.nilai_akhir
            : "-",
        ]);
      }
    }

    autoTable(doc, {
      head: [["No", "Mata Pelajaran", "Rata LM", "STS", "Nilai Berjalan"]],
      body,
      startY: y,
      styles: { fontSize: 8.5, cellPadding: 2, textColor: [20, 20, 20] },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      columnStyles: {
        0: { halign: "center", cellWidth: 12 },
        2: { halign: "center", cellWidth: 24 },
        3: { halign: "center", cellWidth: 24 },
        4: { halign: "center", cellWidth: 28 },
      },
      margin: { left: 14, right: 14 },
    });

    y = lastY(doc, y + 20) + 6;
    const had = bundle.kehadiran.find((h) => h.id_siswa === siswa.id_siswa);
    autoTable(doc, {
      head: [["Ketidakhadiran", "Jumlah"]],
      body: [
        ["Sakit", `${had?.sakit ?? 0} hari`],
        ["Izin", `${had?.izin ?? 0} hari`],
        ["Tanpa Keterangan (Alfa)", `${had?.alfa ?? 0} hari`],
      ],
      startY: y,
      tableWidth: 90,
      styles: { fontSize: 8.5, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      margin: { left: 14 },
    });

    gambarTandaTangan(
      doc,
      bundle,
      bundle.config.tanggal_rapor_sts,
      lastY(doc, y + 30) + 10,
    );
  });

  return doc.output("arraybuffer");
}

/** 2. Rapor Akhir Semester Resmi Adaptif 4 Jenjang (PDF satuan/massal). */
export async function buatPdfRaporAkhir(
  bundle: RaporBundleData,
  idSiswa?: string | null,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const daftar = pilihSiswa(bundle, idSiswa);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  daftar.forEach((siswa, idx) => {
    if (idx > 0) doc.addPage();
    tambahWatermarkDraf(doc, bundle.is_beku);
    let y = gambarKop(doc, bundle, "LAPORAN HASIL BELAJAR (RAPOR)");
    y = gambarIdentitasSiswa(doc, bundle, siswa, y);

    // Bagian A: Nilai & Capaian Kompetensi
    const bodyIntra: import("jspdf-autotable").RowInput[] = [];
    const kelompokOrder = Array.from(
      new Set(bundle.mapel.map((m) => m.kelompok)),
    );
    let no = 1;
    for (const kel of kelompokOrder) {
      const labelKel = labelKelompokMapel(kel, bundle.jenjang);
      bodyIntra.push([
        {
          content: winAnsi(labelKel),
          colSpan: 5,
          styles: { fontStyle: "bold", fillColor: [240, 244, 248] },
        },
      ]);
      for (const m of bundle.mapel.filter((x) => x.kelompok === kel)) {
        const n = bundle.nilai_mapel.find(
          (x) => x.id_mapel === m.id_mapel && x.id_siswa === siswa.id_siswa,
        );
        const gabungDes = [n?.deskripsi_tertinggi, n?.deskripsi_terendah]
          .filter((x) => x && x.trim().length > 0)
          .join("\n");
        bodyIntra.push([
          no++,
          winAnsi(m.nama_mapel),
          n?.nilai_akhir !== null && n?.nilai_akhir !== undefined
            ? n.nilai_akhir
            : "-",
          winAnsi(n?.predikat || "-"),
          winAnsi(gabungDes || "-"),
        ]);
      }
    }

    autoTable(doc, {
      head: [
        [
          "No",
          "Mata Pelajaran",
          "Nilai Akhir",
          "Predikat",
          "Capaian Kompetensi",
        ],
      ],
      body: bodyIntra,
      startY: y,
      styles: { fontSize: 8, cellPadding: 2, textColor: [20, 20, 20] },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      columnStyles: {
        0: { halign: "center", cellWidth: 10 },
        1: { cellWidth: 44 },
        2: { halign: "center", cellWidth: 18 },
        3: { halign: "center", cellWidth: 20 },
        4: { cellWidth: "auto" },
      },
      margin: { left: 14, right: 14 },
    });

    y = lastY(doc, y + 30) + 5;

    // Bagian B: Ekstrakurikuler
    y = pastikanCukupHalaman(doc, bundle, y, 24);
    const eks = bundle.ekskul.filter((e) => e.id_siswa === siswa.id_siswa);
    autoTable(doc, {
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
      styles: { fontSize: 8, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      columnStyles: {
        0: { halign: "center", cellWidth: 10 },
        2: { halign: "center", cellWidth: 26 },
      },
      margin: { left: 14, right: 14 },
    });
    y = lastY(doc, y + 18) + 5;

    // Prestasi (jika ada)
    const pres = bundle.prestasi.filter((p) => p.id_siswa === siswa.id_siswa);
    if (pres.length > 0) {
      y = pastikanCukupHalaman(doc, bundle, y, 22);
      autoTable(doc, {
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
        styles: { fontSize: 8, cellPadding: 1.8 },
        headStyles: { fillColor: [30, 58, 95], textColor: 255 },
        columnStyles: { 0: { halign: "center", cellWidth: 10 } },
        margin: { left: 14, right: 14 },
      });
      y = lastY(doc, y + 18) + 5;
    }

    // Bagian C1: Khusus SMK -> PKL
    if (bundle.jenjang === "SMK") {
      y = pastikanCukupHalaman(doc, bundle, y, 24);
      const pkl = bundle.pkl.filter((p) => p.id_siswa === siswa.id_siswa);
      autoTable(doc, {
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
        styles: { fontSize: 8, cellPadding: 1.8 },
        headStyles: { fillColor: [30, 58, 95], textColor: 255 },
        columnStyles: { 0: { halign: "center", cellWidth: 10 } },
        margin: { left: 14, right: 14 },
      });
      y = lastY(doc, y + 18) + 5;
    }

    // Bagian C2: Khusus SD atau tampil_fisik_sd == 1 -> Fisik & Kesehatan
    if (bundle.jenjang === "SD" || bundle.config.tampil_fisik_sd === 1) {
      y = pastikanCukupHalaman(doc, bundle, y, 22);
      const fs = bundle.fisik_sd.find((f) => f.id_siswa === siswa.id_siswa);
      autoTable(doc, {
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
        styles: { fontSize: 8, cellPadding: 1.8, halign: "center" },
        headStyles: { fillColor: [30, 58, 95], textColor: 255 },
        margin: { left: 14, right: 14 },
      });
      y = lastY(doc, y + 16) + 5;
    }

    // Bagian D: Ketidakhadiran & Catatan Wali
    const yMulaiBagianD = pastikanCukupHalaman(doc, bundle, y, 42);
    y = yMulaiBagianD;
    const had = bundle.kehadiran.find((h) => h.id_siswa === siswa.id_siswa);
    const cat = bundle.catatan_wali.find((c) => c.id_siswa === siswa.id_siswa);

    autoTable(doc, {
      head: [["Ketidakhadiran", "Jumlah"]],
      body: [
        ["Sakit", `${had?.sakit ?? 0} hari`],
        ["Izin", `${had?.izin ?? 0} hari`],
        ["Tanpa Keterangan (Alfa)", `${had?.alfa ?? 0} hari`],
      ],
      startY: yMulaiBagianD,
      tableWidth: 85,
      styles: { fontSize: 8, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      margin: { left: 14 },
    });
    const pageKiri = doc.getNumberOfPages();
    const yAkhirKiri = lastY(doc, yMulaiBagianD + 30);

    autoTable(doc, {
      head: [["Catatan Wali Kelas & Tanggapan Orang Tua"]],
      body: [
        [`Catatan Wali: ${winAnsi(cat?.catatan_wali ?? "-")}`],
        [`Tanggapan Wali Murid: ${winAnsi(cat?.tanggapan_ortu ?? "-")}`],
      ],
      startY: yMulaiBagianD,
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 58, 95], textColor: 255 },
      margin: { left: 104, right: 14 },
    });
    const pageKanan = doc.getNumberOfPages();
    const yAkhirKanan = lastY(doc, yMulaiBagianD + 22);

    y =
      (pageKanan > pageKiri ? yAkhirKanan : Math.max(yAkhirKiri, yAkhirKanan)) +
      8;

    if (bundle.semester === "Genap") {
      y = pastikanCukupHalaman(doc, bundle, y, 16);
      const kep = cat?.keputusan ?? "-";
      const tuj = cat?.tujuan_kelas ? ` (${cat.tujuan_kelas})` : "";
      autoTable(doc, {
        body: [
          [
            {
              content: winAnsi(`Keputusan Semester Genap: ${kep}${tuj}`),
              styles: { fontStyle: "bold", fillColor: [240, 248, 242] },
            },
          ],
        ],
        startY: y,
        styles: { fontSize: 9, cellPadding: 2.5 },
        margin: { left: 14, right: 14 },
      });
      y = lastY(doc, y + 12) + 8;
    }

    gambarTandaTangan(doc, bundle, bundle.config.tanggal_rapor_akhir, y + 2);
  });

  return doc.output("arraybuffer");
}

/** 3. Rapor Kokurikuler / Projek (P5) (PDF). */
export async function buatPdfRaporKokurikuler(
  bundle: RaporBundleData,
  idSiswa?: string | null,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const daftar = pilihSiswa(bundle, idSiswa);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  daftar.forEach((siswa, idx) => {
    if (idx > 0) doc.addPage();
    tambahWatermarkDraf(doc, bundle.is_beku);
    let y = gambarKop(
      doc,
      bundle,
      "LAPORAN PROJEK PENGUATAN PROFIL PELAJAR PANCASILA (KOKURIKULER)",
    );
    y = gambarIdentitasSiswa(doc, bundle, siswa, y);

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
      if (k.id_siswa === siswa.id_siswa) {
        const entry = projekMap.get(k.id_projek);
        if (entry) {
          entry.catatan = k.catatan_proses;
          try {
            const parsed = JSON.parse(k.capaian_json ?? "{}");
            if (parsed && typeof parsed === "object") {
              entry.capaian = parsed as Record<string, string>;
            }
          } catch {
            // Fallback ke capaian kosong bila JSON capaian rusak agar PDF rapor kokurikuler tetap dapat dicetak
          }
        }
      }
    }

    if (projekMap.size === 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.text("Belum ada projek kokurikuler pada semester ini.", 14, y + 4);
      y += 14;
    } else {
      for (const [, p] of projekMap) {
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
            180,
          ) as string[];
          doc.text(lines, 14, y);
          y += lines.length * 3.8 + 2;
        }
        const entries = Object.entries(p.capaian);
        autoTable(doc, {
          head: [["Sub-Elemen / Dimensi", "Capaian"]],
          body:
            entries.length > 0
              ? entries.map(([sub, skala]) => [winAnsi(sub), winAnsi(skala)])
              : [["Belum dinilai", "-"]],
          startY: y,
          styles: { fontSize: 8, cellPadding: 1.8 },
          headStyles: { fillColor: [30, 58, 95], textColor: 255 },
          columnStyles: { 1: { halign: "center", cellWidth: 28 } },
          margin: { left: 14, right: 14 },
        });
        y = lastY(doc, y + 16) + 5;
        const catatanLines = doc.splitTextToSize(
          winAnsi(`Catatan Proses: ${p.catatan ?? "-"}`),
          180,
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
  });

  return doc.output("arraybuffer");
}

/** 4. Leger Nilai Kelas (PDF Landscape). */
export async function buatPdfLegerNilai(
  bundle: RaporBundleData,
): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  tambahWatermarkDraf(doc, bundle.is_beku);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(winAnsi(`LEGER NILAI KELAS - ${bundle.rombel.nama_rombel}`), 14, 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    winAnsi(
      `${bundle.sekolah.company_name} | ${bundle.nama_tahun} | Semester ${bundle.semester} | ${bundle.is_beku ? `Rapor Beku v${bundle.versi ?? 1}` : "DRAF"}`,
    ),
    14,
    19.5,
  );

  const head = [
    "No",
    "NIS",
    "Nama Siswa",
    ...bundle.mapel.map((m) =>
      winAnsi(m.kode_mapel?.trim() || m.nama_mapel.slice(0, 10)),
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
      return n?.nilai_akhir ?? null;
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
    head: [head],
    body,
    startY: 23,
    styles: { fontSize: 7.2, cellPadding: 1.3 },
    headStyles: { fillColor: [30, 58, 95], textColor: 255 },
    margin: { left: 10, right: 10 },
  });

  return doc.output("arraybuffer");
}
