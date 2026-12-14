import { describe, expect, test } from "bun:test";
import {
  ekstrakTokenAngkaSoal,
  hitungSkorIsianAngka,
  hitungSkorIsianSingkat,
  hitungSkorPg,
  hitungSkorUjian,
  idGambarUjianSah,
  idVideoUjianSah,
  MAKS_BYTE_FOTO_JAWABAN_UJIAN,
  MAKS_BYTE_GAMBAR_UJIAN,
  MAKS_BYTE_VIDEO_UJIAN,
  MAKS_IMPOR_BUTIR_SEKALI,
  skemaAksiVideoUjian,
  skemaButirUjianInput,
  skemaImporButirRequest,
  skemaPaketUjianBuat,
  tandaTanganVideoUjianCocok,
  terapkanGantiAngkaSoal,
  UKURAN_POTONGAN_VIDEO_UJIAN,
  uraiAngkaIndonesia,
  uraiGambarUjian,
  uraiRangeByteVideo,
} from "./ujian-bank-soal";

function decodeBase64Prefix(b64: string): Uint8Array {
  return Uint8Array.from(Buffer.from(b64, "base64"));
}

describe("Parser Angka & Pecahan Indonesia", () => {
  test("menangani desimal koma, titik, ribuan Indonesia, dan tanda negatif Unicode", () => {
    const a = uraiAngkaIndonesia("12,5");
    expect(a.ok && a.nilai).toBe(12.5);

    const b = uraiAngkaIndonesia("12,50");
    expect(b.ok && b.nilai).toBe(12.5);

    const c = uraiAngkaIndonesia("1.250,5");
    expect(c.ok && c.nilai).toBe(1250.5);

    const d = uraiAngkaIndonesia("1.250.000");
    expect(d.ok && d.nilai).toBe(1250000);

    const e = uraiAngkaIndonesia("−3,14");
    expect(e.ok && e.nilai).toBeCloseTo(-3.14, 6);

    const f = uraiAngkaIndonesia("1.250");
    expect(f.ok).toBe(true);
    if (f.ok) {
      expect(f.nilai).toBe(1250);
      expect(f.kandidat).toContain(1.25);
    }

    const g = uraiAngkaIndonesia("0.125");
    expect(g.ok).toBe(true);
    if (g.ok) {
      expect(g.nilai).toBe(0.125);
      expect(g.kandidat).toEqual([0.125]);
    }

    const h = uraiAngkaIndonesia("-0.500");
    expect(h.ok && h.nilai).toBe(-0.5);
  });

  test("menangani pecahan biasa, campuran, dan cek bentuk paling sederhana", () => {
    const p1 = uraiAngkaIndonesia("3/4");
    expect(p1.ok).toBe(true);
    if (p1.ok) {
      expect(p1.nilai).toBeCloseTo(0.75, 6);
      expect(p1.adalahPecahan).toBe(true);
      expect(p1.adalahSederhana).toBe(true);
    }

    const p2 = uraiAngkaIndonesia("6/8");
    expect(p2.ok).toBe(true);
    if (p2.ok) {
      expect(p2.nilai).toBeCloseTo(0.75, 6);
      expect(p2.adalahSederhana).toBe(false);
    }

    const p3 = uraiAngkaIndonesia("1 1/2");
    expect(p3.ok).toBe(true);
    if (p3.ok) {
      expect(p3.nilai).toBeCloseTo(1.5, 6);
    }

    const p4 = uraiAngkaIndonesia("-1 1/2");
    expect(p4.ok).toBe(true);
    if (p4.ok) {
      expect(p4.nilai).toBeCloseTo(-1.5, 6);
    }

    expect(uraiAngkaIndonesia("3/0").ok).toBe(false);
    expect(uraiAngkaIndonesia("bukan angka").ok).toBe(false);
  });
});

describe("Mesin Hitung Skor Murni", () => {
  test("menilai PG, Isian Angka (toleransi & pecahan), Isian Singkat, dan Total Ujian", () => {
    expect(hitungSkorPg("b", { jawaban: "B" }, 2).skorPoin).toBe(2);
    expect(hitungSkorPg("C", { jawaban: "B" }, 2).skorPoin).toBe(0);

    // Toleransi pi = 3.14 vs 22/7
    const skorPi = hitungSkorIsianAngka(
      "31,43",
      { nilai: 31.4, toleransi: 0.05, izinkanPecahan: true },
      5,
    );
    expect(skorPi.benar).toBe(true);
    expect(skorPi.skorPoin).toBe(5);

    // Tolak pecahan bila dimatikan
    const tolakPecahan = hitungSkorIsianAngka(
      "3/4",
      { nilai: 0.75, toleransi: 0, izinkanPecahan: false },
      5,
    );
    expect(tolakPecahan.benar).toBe(false);

    // Wajib pecahan paling sederhana
    const tolakBelumSederhana = hitungSkorIsianAngka(
      "6/8",
      {
        nilai: 0.75,
        toleransi: 0,
        izinkanPecahan: true,
        wajibPecahanSederhana: true,
      },
      5,
    );
    expect(tolakBelumSederhana.benar).toBe(false);

    // Isian singkat tidak peka huruf besar & spasi ganda
    const singkat = hitungSkorIsianSingkat(
      "  ir.   soekarno ",
      { jawabanBenar: ["Soekarno", "Ir. Soekarno"] },
      3,
    );
    expect(singkat.benar).toBe(true);
    expect(singkat.skorPoin).toBe(3);

    // Total ujian dengan 1 soal dianulir (bobot aktif 2 + 3 = 5, skor 2 + 0 = 2 -> 40)
    const total = hitungSkorUjian(
      [
        { bobotPoin: 2, isAnulir: false, skorPoin: 2 },
        { bobotPoin: 3, isAnulir: false, skorPoin: 0 },
        { bobotPoin: 5, isAnulir: true, skorPoin: 0 },
      ],
      100,
    );
    expect(total).toBe(40);
  });
});

describe("Validasi Gambar Soal (Magic Bytes & Batas 400 KB)", () => {
  test("menerima PNG dan JPEG sah, menolak MIME palsu dan melebihi 400 KB", () => {
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const pngUrl = `data:image/png;base64,${pngBytes.toString("base64")}`;
    const okPng = uraiGambarUjian(pngUrl, decodeBase64Prefix);
    expect(okPng.ok).toBe(true);

    // JPEG header diklaim sebagai PNG -> wajib ditolak
    const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const spoofUrl = `data:image/png;base64,${jpgBytes.toString("base64")}`;
    expect(uraiGambarUjian(spoofUrl, decodeBase64Prefix).ok).toBe(false);

    // Melebihi 400 KB
    const besar = Buffer.alloc(MAKS_BYTE_GAMBAR_UJIAN + 12, 0xff);
    besar[0] = 0xff;
    besar[1] = 0xd8;
    besar[2] = 0xff;
    const besarUrl = `data:image/jpeg;base64,${besar.toString("base64")}`;
    expect(uraiGambarUjian(besarUrl, decodeBase64Prefix).ok).toBe(false);

    // Foto jawaban siswa dibatasi 300 KB
    const batas300 = Buffer.alloc(MAKS_BYTE_FOTO_JAWABAN_UJIAN, 0xff);
    batas300[0] = 0xff;
    batas300[1] = 0xd8;
    batas300[2] = 0xff;
    const ok300Url = `data:image/jpeg;base64,${batas300.toString("base64")}`;
    expect(
      uraiGambarUjian(
        ok300Url,
        decodeBase64Prefix,
        MAKS_BYTE_FOTO_JAWABAN_UJIAN,
      ).ok,
    ).toBe(true);

    const lebih300 = Buffer.alloc(MAKS_BYTE_FOTO_JAWABAN_UJIAN + 12, 0xff);
    lebih300[0] = 0xff;
    lebih300[1] = 0xd8;
    lebih300[2] = 0xff;
    const tolak300Url = `data:image/jpeg;base64,${lebih300.toString("base64")}`;
    const res300 = uraiGambarUjian(
      tolak300Url,
      decodeBase64Prefix,
      MAKS_BYTE_FOTO_JAWABAN_UJIAN,
    );
    expect(res300.ok).toBe(false);
    if (!res300.ok) {
      expect(res300.pesan).toContain("300 KB");
    }

    expect(idGambarUjianSah("0123456789abcdef0123456789abcdef")).toBe(true);
    expect(idGambarUjianSah("../etc/passwd")).toBe(false);
  });
});

describe("Skema Zod Strict & Helper Ubah Angka Cepat", () => {
  test("menolak field asing pada skema paket dan kunci PG di luar opsi", () => {
    const paketAsing = skemaPaketUjianBuat.safeParse({
      idMapel: "M-MTK",
      judul: "Latihan Pecahan",
      idGuru: "spoof-guru",
    });
    expect(paketAsing.success).toBe(false);

    const pgInvalid = skemaButirUjianInput.safeParse({
      tipe: "pg",
      pertanyaanTeks: "Hasil dari 2 + 3 adalah...",
      bobotPoin: 1,
      opsi: [
        { kunci: "A", teks: "4" },
        { kunci: "B", teks: "5" },
        { kunci: "C", teks: "6" },
        { kunci: "D", teks: "7" },
      ],
      kunci: { jawaban: "E" },
    });
    expect(pgInvalid.success).toBe(false);
  });

  test("ekstrak & ganti token angka tidak merusak angka lain seperti 12 saat mengganti 2", () => {
    const teks =
      "Sebuah persegi panjang memiliki panjang 12 cm dan lebar 2 cm.";
    const token = ekstrakTokenAngkaSoal(teks);
    expect(token).toEqual(["12", "2"]);
    const baru = terapkanGantiAngkaSoal(teks, [{ lama: "2", baru: "5" }]);
    expect(baru).toBe(
      "Sebuah persegi panjang memiliki panjang 12 cm dan lebar 5 cm.",
    );
  });

  test("skemaImporButirRequest memvalidasi batch campuran dan batas impor", () => {
    const contohPg = {
      tipe: "pg" as const,
      pertanyaanTeks: "Ibu kota Indonesia adalah...",
      bobotPoin: 1,
      opsi: [
        { kunci: "A" as const, teks: "Bandung" },
        { kunci: "B" as const, teks: "Jakarta" },
        { kunci: "C" as const, teks: "Surabaya" },
        { kunci: "D" as const, teks: "Medan" },
      ],
      kunci: { jawaban: "B" as const },
    };

    const contohUraian = {
      tipe: "uraian" as const,
      pertanyaanTeks: "Jelaskan proses fotosintesis!",
      bobotPoin: 5,
      izinkanFotoJawaban: false,
      kunci: { pedomanPenskoran: "Menyebutkan klorofil, cahaya, CO2, H2O" },
    };

    const contohAngka = {
      tipe: "isian_angka" as const,
      pertanyaanTeks: "Hasil dari 12 + 8 adalah...",
      bobotPoin: 2,
      kunci: { nilai: 20, toleransi: 0, izinkanPecahan: false },
    };

    const contohSingkat = {
      tipe: "isian_singkat" as const,
      pertanyaanTeks: "Proklamator RI pertama adalah...",
      bobotPoin: 2,
      kunci: { jawabanBenar: ["Soekarno"] },
    };

    const valid = skemaImporButirRequest.safeParse({
      idPaket: "pkt-1",
      butirList: [contohPg, contohUraian, contohAngka, contohSingkat],
    });
    expect(valid.success).toBe(true);

    const kosong = skemaImporButirRequest.safeParse({
      idPaket: "pkt-1",
      butirList: [],
    });
    expect(kosong.success).toBe(false);

    const terlaluBanyak = skemaImporButirRequest.safeParse({
      idPaket: "pkt-1",
      butirList: Array.from(
        { length: MAKS_IMPOR_BUTIR_SEKALI + 1 },
        () => contohPg,
      ),
    });
    expect(terlaluBanyak.success).toBe(false);

    const fieldAsing = skemaImporButirRequest.safeParse({
      idPaket: "pkt-1",
      butirList: [contohPg],
      idGuru: "spoof-guru",
    });
    expect(fieldAsing.success).toBe(false);
  });
});

describe("Validasi & Range Video Soal", () => {
  test("idVideoUjianSah hanya menerima 32 hex lowercase", () => {
    expect(idVideoUjianSah("0123456789abcdef0123456789abcdef")).toBe(true);
    expect(idVideoUjianSah("0123456789ABCDEF0123456789ABCDEF")).toBe(false);
    expect(idVideoUjianSah("pendek")).toBe(false);
    expect(idVideoUjianSah(null)).toBe(false);
  });

  test("tandaTanganVideoUjianCocok memvalidasi header MP4 (ftyp) dan WebM (EBML)", () => {
    const mp4Valid = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    const webmValid = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);
    const palsu = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);

    expect(tandaTanganVideoUjianCocok("video/mp4", mp4Valid)).toBe(true);
    expect(tandaTanganVideoUjianCocok("video/webm", webmValid)).toBe(true);
    expect(tandaTanganVideoUjianCocok("video/mp4", webmValid)).toBe(false);
    expect(tandaTanganVideoUjianCocok("video/webm", mp4Valid)).toBe(false);
    expect(tandaTanganVideoUjianCocok("video/mp4", palsu)).toBe(false);
    expect(tandaTanganVideoUjianCocok("video/mp4", mp4Valid.slice(0, 8))).toBe(
      false,
    );
  });

  test("uraiRangeByteVideo menangani tanpa header, range penuh, jendela terbuka, suffix, dan range tidak sah", () => {
    const total = 5 * 1024 * 1024;
    expect(uraiRangeByteVideo(null, total)).toEqual({ jenis: "penuh" });
    expect(uraiRangeByteVideo("bytes=0-1023", total)).toEqual({
      jenis: "parsial",
      awal: 0,
      akhir: 1023,
    });
    expect(uraiRangeByteVideo("bytes=0-", total)).toEqual({
      jenis: "parsial",
      awal: 0,
      akhir: 2 * UKURAN_POTONGAN_VIDEO_UJIAN - 1,
    });
    expect(uraiRangeByteVideo("bytes=500-", 1200, 1000)).toEqual({
      jenis: "parsial",
      awal: 500,
      akhir: 1199,
    });
    expect(uraiRangeByteVideo("bytes=-512", 2048)).toEqual({
      jenis: "parsial",
      awal: 1536,
      akhir: 2047,
    });
    expect(uraiRangeByteVideo("bytes=9999999-", total)).toEqual({
      jenis: "tidak_sah",
    });
    expect(uraiRangeByteVideo("bytes=500-100", total)).toEqual({
      jenis: "tidak_sah",
    });
    expect(uraiRangeByteVideo("bytes=0-10,20-30", total)).toEqual({
      jenis: "tidak_sah",
    });
  });

  test("skemaButirUjianInput dan skemaAksiVideoUjian memvalidasi idVideoSoal serta potongan", () => {
    const idVideo = "a".repeat(32);
    const butirValid = skemaButirUjianInput.safeParse({
      tipe: "pg",
      pertanyaanTeks: "Amati video percobaan berikut.",
      idVideoSoal: idVideo,
      bobotPoin: 2,
      opsi: [
        { kunci: "A", teks: "1" },
        { kunci: "B", teks: "2" },
        { kunci: "C", teks: "3" },
        { kunci: "D", teks: "4" },
      ],
      kunci: { jawaban: "A" },
    });
    expect(butirValid.success).toBe(true);

    const butirInvalid = skemaButirUjianInput.safeParse({
      tipe: "isian_singkat",
      pertanyaanTeks: "Soal",
      idVideoSoal: "bukan-hex",
      bobotPoin: 1,
      kunci: { jawabanBenar: ["ya"] },
    });
    expect(butirInvalid.success).toBe(false);

    expect(
      skemaAksiVideoUjian.safeParse({
        aksi: "mulai",
        mimeType: "video/mp4",
        ukuranByte: UKURAN_POTONGAN_VIDEO_UJIAN + 10,
        jumlahPotongan: 2,
      }).success,
    ).toBe(true);

    expect(
      skemaAksiVideoUjian.safeParse({
        aksi: "mulai",
        mimeType: "video/mp4",
        ukuranByte: UKURAN_POTONGAN_VIDEO_UJIAN + 10,
        jumlahPotongan: 1,
      }).success,
    ).toBe(false);

    expect(
      skemaAksiVideoUjian.safeParse({
        aksi: "mulai",
        mimeType: "video/webm",
        ukuranByte: MAKS_BYTE_VIDEO_UJIAN + 1,
        jumlahPotongan: 10,
      }).success,
    ).toBe(false);

    expect(
      skemaAksiVideoUjian.safeParse({ aksi: "selesai", idVideo }).success,
    ).toBe(true);
    expect(
      skemaAksiVideoUjian.safeParse({ aksi: "batal", idVideo }).success,
    ).toBe(true);
  });
});
