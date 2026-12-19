import { describe, expect, test } from "bun:test";
import { buatXlsxLegerNilai } from "./leger-export";
import type { RaporBundleData } from "./rapor-bundle";
import {
  buatPdfLegerNilai,
  buatPdfRaporAkhir,
  buatPdfRaporKokurikuler,
  buatPdfRaporSts,
} from "./rapor-pdf";

function sampleBundle(jenjang: "SD" | "SMK", isBeku: boolean): RaporBundleData {
  return {
    is_beku: isBeku,
    versi: isBeku ? 1 : null,
    status: isBeku ? "Dibekukan" : "Draft",
    sha256_hash: isBeku ? "abcdef1234567890abcdef1234567890" : null,
    dibekukan_at: isBeku ? "2026-12-14 10:00:00" : null,
    dipublikasikan_at: null,
    id_tahun_ajaran: "ta-2026",
    nama_tahun: "2026/2027",
    semester: "Genap",
    jenjang,
    sekolah: {
      company_name: "Sekolah Kemal",
      address: "Jl. Pendidikan No. 1",
      leader_name: "Drs. H. Ahmad",
      leader_nip: "197001012000011001",
    },
    config: {
      tempat_terbit: "Jakarta",
      tanggal_rapor_sts: "2026-10-15",
      tanggal_rapor_akhir: "2026-12-20",
      nama_kepsek: "Drs. H. Ahmad",
      nip_kepsek: "197001012000011001",
      tampil_qr_verifikasi: 1,
      tampil_fisik_sd: jenjang === "SD" ? 1 : 0,
      kktp_ambang: 75,
      kktp_intervals: [
        { min: 0, max: 60, label: "Perlu Bimbingan" },
        { min: 61, max: 75, label: "Cukup" },
        { min: 76, max: 88, label: "Baik" },
        { min: 89, max: 100, label: "Sangat Baik" },
      ],
    },
    rombel: {
      id_rombel: "r1",
      nama_rombel: jenjang === "SD" ? "IV-A" : "XI-RPL",
      tingkat: jenjang === "SD" ? 4 : 11,
      fase: jenjang === "SD" ? "B" : "F",
      id_unit: "u1",
      nama_unit: jenjang === "SD" ? "SD Kemal" : "SMK Kemal",
      jenjang,
      id_wali_kelas: "g1",
      nama_wali_kelas: "Budi Santoso, S.Pd.",
    },
    siswa: [
      {
        id_siswa: "s1",
        nis: "1001",
        nisn: "0123456789",
        nama_lengkap: "Ani Lestari",
        jenis_kelamin: "P",
      },
      {
        id_siswa: "s2",
        nis: "1002",
        nisn: "0987654321",
        nama_lengkap: "Budi Hartono",
        jenis_kelamin: "L",
      },
    ],
    mapel: [
      {
        id_mapel: "m1",
        kode_mapel: "MTK",
        kode_mapel_dapodik: "MTK-01",
        kelompok: "Wajib",
        urutan_cetak_rapor: 1,
        nama_mapel: "Matematika",
        guru: "Siti Aminah",
      },
    ],
    nilai_mapel: [
      {
        id_mapel: "m1",
        id_siswa: "s1",
        nilai_akhir: 90,
        predikat: "Sangat Baik",
        rata_lm: 88,
        sts: 90,
        sas: 92,
        kode_tp_max: "TP-01",
        kode_tp_min: "TP-02",
        deskripsi_tertinggi: "Menguasai aljabar dengan sangat baik.",
        deskripsi_terendah: "Dapat terus mengembangkan geometri.",
      },
      {
        id_mapel: "m1",
        id_siswa: "s2",
        nilai_akhir: 78,
        predikat: "Baik",
        rata_lm: 76,
        sts: 78,
        sas: 80,
        kode_tp_max: "TP-01",
        kode_tp_min: "TP-02",
        deskripsi_tertinggi: "Menguasai aljabar dengan baik.",
        deskripsi_terendah: "Perlu penguatan geometri.",
      },
    ],
    kokurikuler: [
      {
        id_projek: "p1",
        tema: "Gaya Hidup Berkelanjutan",
        judul: "Kompos Sekolah",
        deskripsi: "Pengolahan sampah organik.",
        id_siswa: "s1",
        capaian_json: JSON.stringify({ "Gotong Royong": "BSH" }),
        catatan_proses: "Aktif memimpin kelompok.",
      },
    ],
    ekskul: [
      {
        nama_ekskul: "Pramuka",
        id_siswa: "s1",
        predikat: "Sangat Baik",
        keterangan: "Rajin mengikuti latihan.",
      },
    ],
    prestasi: [],
    pkl:
      jenjang === "SMK"
        ? [
            {
              id_siswa: "s1",
              mitra_dudi: "PT Nusantara Tech",
              lokasi: "Jakarta",
              tanggal_mulai: "2026-01-05",
              tanggal_selesai: "2026-04-05",
              durasi_bulan: 3,
              nilai_angka: 92,
              predikat: "Sangat Baik",
              keterangan: "Kompeten di backend.",
            },
          ]
        : [],
    fisik_sd:
      jenjang === "SD"
        ? [
            {
              id_siswa: "s1",
              tinggi_cm: 138,
              berat_kg: 32,
              pendengaran: "Baik",
              penglihatan: "Normal",
              gigi: "Sehat",
              catatan: null,
            },
          ]
        : [],
    kehadiran: [
      {
        id_siswa: "s1",
        total_hari_efektif: 100,
        hadir: 98,
        sakit: 1,
        izin: 1,
        alfa: 0,
        dispensasi: 0,
      },
    ],
    catatan_wali: [
      {
        id_siswa: "s1",
        catatan_wali: "Pertahankan prestasimu.",
        tanggapan_ortu: "Terima kasih.",
        keputusan: "Naik Kelas",
        tujuan_kelas: "Kelas V",
      },
    ],
  };
}

function pdfText(buf: ArrayBuffer): string {
  return new TextDecoder("latin1").decode(buf);
}

/**
 * Ekstrak koordinat Y terakhir (dalam PDF point, membesar ke atas) dari operator
 * `Td` atau `Tm` tepat sebelum kemunculan teks target di stream PDF jsPDF.
 */
function findPdfTextY(pdf: string, target: string): number {
  const escaped = target.replace(/[()\\]/g, "\\$&");
  const idx = pdf.indexOf(escaped);
  const pos = idx >= 0 ? idx : pdf.indexOf(target);
  if (pos < 0) {
    throw new Error(`Teks "${target}" tidak ditemukan di stream PDF.`);
  }
  const before = pdf.slice(Math.max(0, pos - 240), pos);
  let lastYPos: number | null = null;
  for (const m of before.matchAll(
    /(?:1\s+0\s+0\s+1\s+[\d.-]+\s+([\d.-]+)\s+Tm|[\d.-]+\s+([\d.-]+)\s+Td)/g,
  )) {
    lastYPos = Number(m[1] ?? m[2]);
  }
  if (lastYPos === null || !Number.isFinite(lastYPos)) {
    throw new Error(`Koordinat Y untuk "${target}" tidak terbaca di PDF.`);
  }
  return lastYPos;
}

describe("Generator PDF Resmi & Leger Nilai (Standar Desember 2026)", () => {
  test("menghasilkan 4 PDF valid dengan badge draf halus vs beku tanpa kolom Predikat di intrakurikuler", async () => {
    const drafSd = sampleBundle("SD", false);
    const bekuSmk = sampleBundle("SMK", true);
    bekuSmk.sekolah.npsn = "20101234";
    bekuSmk.sekolah.yayasan_nama = "Yayasan Pendidikan Kemal";
    bekuSmk.rombel.nip_wali_kelas = "198501012010011005";

    const sts = pdfText(await buatPdfRaporSts(drafSd));
    expect(sts.startsWith("%PDF-")).toBe(true);
    expect(sts).toContain("DRAFT - BELUM FINAL");
    expect(sts).toContain("Halaman 1 dari 1");

    const akhirSmk = pdfText(
      await buatPdfRaporAkhir(bekuSmk, null, {
        gaya: "modern_digital",
        kertas: "f4",
      }),
    );
    expect(akhirSmk.startsWith("%PDF-")).toBe(true);
    expect(akhirSmk).not.toContain("DRAFT - BELUM FINAL");
    expect(akhirSmk).toContain("PT Nusantara Tech");
    expect(akhirSmk).toContain("NPSN: 20101234");
    expect(akhirSmk).toContain("YAYASAN PENDIDIKAN KEMAL");
    expect(akhirSmk).toContain("NIP. 198501012010011005");
    expect(akhirSmk).toContain("Alamat Sekolah");
    expect(akhirSmk).toContain("Catatan Wali Kelas");
    expect(akhirSmk).toContain("Tanggapan Orang Tua / Wali");
    expect(akhirSmk).toContain("Keputusan Semester Genap:");
    expect(akhirSmk).toContain("B. KOKURIKULER / PROJEK \\(P5\\)");
    const intraSection = akhirSmk.slice(
      akhirSmk.indexOf("A. INTRAKURIKULER"),
      akhirSmk.indexOf("B. KOKURIKULER"),
    );
    expect(intraSection).not.toContain("(Predikat)");

    const kokurikuler = pdfText(await buatPdfRaporKokurikuler(drafSd, "s1"));
    expect(kokurikuler.startsWith("%PDF-")).toBe(true);
    expect(kokurikuler).toContain("Kompos Sekolah");

    const legerPdf = pdfText(
      await buatPdfLegerNilai(bekuSmk, { gaya: "resmi_dinas", kertas: "a4" }),
    );
    expect(legerPdf.startsWith("%PDF-")).toBe(true);
    expect(legerPdf).toContain("LEGER NILAI KELAS");
  });

  test("PAUD / Fase Fondasi merender tabel narasi tanpa kolom angka Nilai Akhir", async () => {
    const paud = sampleBundle("SD", false);
    paud.jenjang = "PAUD";
    paud.rombel.fase = "Fondasi";
    paud.fisik_sd = [];
    const pdf = pdfText(await buatPdfRaporAkhir(paud, "s1"));
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("Elemen Capaian Pembelajaran");
    expect(pdf).toContain("Deskripsi Perkembangan");
    expect(pdf).not.toContain("Nilai Akhir");
  });

  test("Rapor Akhir Semester Ganjil tidak menumpuk tanda tangan di atas tabel Ketidakhadiran, tanpa keputusan kenaikan kelas, dan tanpa menggandakan kop unit", async () => {
    const ganjilSmp = sampleBundle("SD", false);
    ganjilSmp.semester = "Ganjil";
    ganjilSmp.jenjang = "SMP";
    ganjilSmp.rombel.nama_unit = "SMP";
    ganjilSmp.rombel.nama_rombel = "7 A";
    ganjilSmp.rombel.fase = "D";
    ganjilSmp.fisik_sd = [];
    ganjilSmp.catatan_wali = [];

    const akhirGanjil = pdfText(await buatPdfRaporAkhir(ganjilSmp, "s1"));
    expect(akhirGanjil).not.toContain("SMP (SMP)");
    expect(akhirGanjil).not.toContain("Keputusan Semester Genap:");

    if (akhirGanjil.includes("Halaman 2 dari 2")) {
      expect(akhirGanjil).toContain("Orang Tua / Wali,");
      expect(akhirGanjil).toContain("Tanpa Keterangan \\(Alfa\\)");
    } else {
      const yAlfa = findPdfTextY(akhirGanjil, "Tanpa Keterangan (Alfa)");
      const yOrangTua = findPdfTextY(akhirGanjil, "Orang Tua / Wali,");
      expect(yAlfa - yOrangTua).toBeGreaterThanOrEqual(25);
    }
  });

  test("Leger Excel menjaga nol depan NISN dan menyertakan sheet Daftar Mapel", () => {
    const xlsx = buatXlsxLegerNilai(sampleBundle("SD", true));
    const xml = new TextDecoder().decode(xlsx);
    expect(xml).toContain("Leger Nilai");
    expect(xml).toContain("Daftar Mapel");
    expect(xml).toContain("<t>0123456789</t>");
    expect(xml).toContain("<v>90</v>");
  });
});
