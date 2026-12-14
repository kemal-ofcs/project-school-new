import { describe, expect, test } from "bun:test";
import type { DetailPaketUjian } from "@/lib/services/ujian-bank-soal";
import {
  bangunDokumenPaketDocx,
  type GambarEksporDocx,
  namaBerkasPaketDocx,
} from "./ekspor-docx";
import { ekstrakZipDocx, uraiDokumenDocx } from "./impor-docx";

// PNG 1x1 valid (header IHDR dengan lebar=1, tinggi=1)
const PNG_1X1 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d,
  0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
  0x60, 0x82,
]);

const DETAIL_CONTOH: DetailPaketUjian = {
  paket: {
    idPaket: "pkt-1",
    idGuru: "guru-1",
    idMapel: "mat-8",
    kodeMapel: "MTK",
    namaMapel: "Matematika",
    judul: "PTS Semester Ganjil Kelas 8",
    deskripsi: "Kerjakan soal dengan teliti.",
    tingkat: 8,
    isArsip: false,
    jumlahButir: 4,
    totalBobot: 15,
    jumlahPg: 1,
    jumlahIsianAngka: 1,
    jumlahIsianSingkat: 1,
    jumlahUraian: 1,
    createdAt: "2026-12-01 00:00:00",
    updatedAt: "2026-12-01 00:00:00",
  },
  butir: [
    {
      idButir: "b-1",
      idPaket: "pkt-1",
      urutan: 1,
      tipe: "pg",
      pertanyaanTeks:
        "Perhatikan tabel nilai berikut:\n\n| Nama | Nilai |\n| --- | --- |\n| Budi | 80 |\n\nBerapakah nilai $2x$ jika $x = 4$?",
      idGambarSoal: "a".repeat(32),
      idVideoSoal: "b".repeat(32),
      opsi: [
        { kunci: "A", teks: "6", idGambar: null },
        { kunci: "B", teks: "8", idGambar: null },
        { kunci: "C", teks: "10", idGambar: null },
        { kunci: "D", teks: "12", idGambar: null },
      ],
      kunci: { jawaban: "B" },
      pembahasanTeks: "Karena 2 × 4 = 8.",
      bobotPoin: 2,
      izinkanFotoJawaban: false,
      isAnulir: false,
      createdAt: "2026-12-01 00:00:00",
      updatedAt: "2026-12-01 00:00:00",
    },
    {
      idButir: "b-2",
      idPaket: "pkt-1",
      urutan: 2,
      tipe: "isian_angka",
      pertanyaanTeks: "Luas persegi dengan sisi 5 cm adalah...",
      idGambarSoal: null,
      idVideoSoal: null,
      opsi: null,
      kunci: {
        nilai: 25,
        toleransi: 0,
        satuan: "cm²",
        izinkanPecahan: false,
        wajibPecahanSederhana: false,
      },
      pembahasanTeks: null,
      bobotPoin: 3,
      izinkanFotoJawaban: false,
      isAnulir: false,
      createdAt: "2026-12-01 00:00:00",
      updatedAt: "2026-12-01 00:00:00",
    },
    {
      idButir: "b-3",
      idPaket: "pkt-1",
      urutan: 3,
      tipe: "isian_singkat",
      pertanyaanTeks: "Bangun ruang bersisi 6 persegi kongruen disebut...",
      idGambarSoal: null,
      idVideoSoal: null,
      opsi: null,
      kunci: {
        jawabanBenar: ["Kubus", "kubus"],
        pekaHurufBesar: false,
      },
      pembahasanTeks: null,
      bobotPoin: 2,
      izinkanFotoJawaban: false,
      isAnulir: false,
      createdAt: "2026-12-01 00:00:00",
      updatedAt: "2026-12-01 00:00:00",
    },
    {
      idButir: "b-4",
      idPaket: "pkt-1",
      urutan: 4,
      tipe: "uraian",
      pertanyaanTeks: "Jelaskan perbedaan prisma dan limas!",
      idGambarSoal: null,
      idVideoSoal: null,
      opsi: null,
      kunci: { pedomanPenskoran: "Prisma punya alas dan tutup kongruen." },
      pembahasanTeks: "Sebutkan bentuk alas dan tutup.",
      bobotPoin: 8,
      izinkanFotoJawaban: true,
      isAnulir: false,
      createdAt: "2026-12-01 00:00:00",
      updatedAt: "2026-12-01 00:00:00",
    },
  ],
};

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const salinan = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(salinan).set(bytes);
  return salinan;
}

describe("ekspor-docx", () => {
  test("namaBerkasPaketDocx membentuk nama berkas aman untuk versi siswa dan guru", () => {
    expect(namaBerkasPaketDocx(DETAIL_CONTOH.paket, false)).toBe(
      "matematika-pts-semester-ganjil-kelas-8-soal.docx",
    );
    expect(namaBerkasPaketDocx(DETAIL_CONTOH.paket, true)).toBe(
      "matematika-pts-semester-ganjil-kelas-8-guru-kunci.docx",
    );
  });

  test("bangunDokumenPaketDocx mode Guru dapat diekstrak dan diimpor balik (round-trip) beserta gambar, tabel, kunci, bobot, dan pembahasan", async () => {
    const gambarMap = new Map<string, GambarEksporDocx>([
      ["a".repeat(32), { bytes: PNG_1X1, mimeType: "image/png" }],
    ]);

    const docxBytes = bangunDokumenPaketDocx(DETAIL_CONTOH, {
      sertakanKunci: true,
      sertakanPembahasan: true,
      gambarMap,
      namaSekolah: "SMP Mekarsari 01",
    });

    const isiZip = await ekstrakZipDocx(toArrayBuffer(docxBytes));
    expect(isiZip.teksXml.has("word/document.xml")).toBe(true);
    expect(isiZip.media.has("word/media/image1.png")).toBe(true);

    const hasilImpor = await uraiDokumenDocx(toArrayBuffer(docxBytes));
    expect(hasilImpor.draf).toHaveLength(4);

    // Soal 1: PG + tabel + gambar + kunci B + bobot 2 + pembahasan
    const s1 = hasilImpor.draf[0];
    expect(s1?.tipe).toBe("pg");
    expect(s1?.pertanyaanTeks).toContain("| Nama | Nilai |");
    expect(s1?.pertanyaanTeks).toContain("$2x$");
    expect(s1?.gambarSoal?.mimeType).toBe("image/png");
    expect(s1?.opsi.map((o) => o.teks)).toEqual(["6", "8", "10", "12"]);
    expect(s1?.kunciPg).toBe("B");
    expect(s1?.bobotPoin).toBe(2);
    expect(s1?.pembahasanTeks).toBe("Karena 2 × 4 = 8.");

    // Soal 2, 3, 4 menjaga tipenya masing-masing
    expect(hasilImpor.draf[1]?.tipe).toBe("isian_angka");
    expect(hasilImpor.draf[1]?.bobotPoin).toBe(3);
    expect(hasilImpor.draf[2]?.tipe).toBe("isian_singkat");
    expect(hasilImpor.draf[3]?.tipe).toBe("uraian");
    expect(hasilImpor.draf[3]?.bobotPoin).toBe(8);
  });

  test("bangunDokumenPaketDocx mode Siswa menyembunyikan kunci jawaban dan pembahasan", async () => {
    const docxBytes = bangunDokumenPaketDocx(DETAIL_CONTOH, {
      sertakanKunci: false,
      sertakanPembahasan: false,
    });

    const isiZip = await ekstrakZipDocx(toArrayBuffer(docxBytes));
    const docXml = isiZip.teksXml.get("word/document.xml") ?? "";
    expect(docXml).toContain("PTS Semester Ganjil Kelas 8");
    expect(docXml).not.toContain("KUNCI JAWABAN");
    expect(docXml).not.toContain("Karena 2 × 4 = 8.");
    expect(docXml).not.toContain("Pedoman Penskoran");
    expect(docXml).toContain("Jawab: ____");
    expect(docXml).toContain("Lampiran Video Soal");
  });
});
