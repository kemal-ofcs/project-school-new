import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import {
  ambilDetailPaketGuru,
  BankSoalError,
  bacaGambarUjianGuru,
  bacaMetaVideoUjianGuru,
  batalkanUnggahVideoUjian,
  buatButirUjian,
  buatButirUjianMassal,
  buatPaketUjian,
  daftarMapelGuru,
  daftarPaketUjianGuru,
  duplikatButirUjian,
  hapusButirUjian,
  hapusPaketUjian,
  mulaiUnggahVideoUjian,
  selesaikanUnggahVideoUjian,
  simpanGambarUjian,
  simpanPotonganVideoUjian,
  ubahButirUjian,
  ubahPaketUjian,
  urutkanButirUjian,
} from "./ujian-bank-soal";

let client: Client;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE akademik_tahun_ajaran (
      id_tahun_ajaran TEXT PRIMARY KEY,
      nama_tahun TEXT NOT NULL,
      semester TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE akademik_rombel (
      id_rombel TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      tingkat INTEGER NOT NULL,
      nama_rombel TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE akademik_mapel (
      id_mapel TEXT PRIMARY KEY,
      kode_mapel TEXT NOT NULL,
      nama_mapel TEXT NOT NULL,
      kkm INTEGER NOT NULL DEFAULT 75,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE akademik_guru_mapel (
      id_penugasan TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL
    );
    CREATE TABLE ujian_gambar (
      id_gambar TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      diunggah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_video (
      id_video TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      jumlah_potongan INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'unggah',
      diunggah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_video_chunk (
      id_video TEXT NOT NULL,
      indeks INTEGER NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      data_blob BLOB NOT NULL,
      PRIMARY KEY (id_video, indeks)
    );
    CREATE TABLE ujian_paket (
      id_paket TEXT PRIMARY KEY,
      id_guru TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      judul TEXT NOT NULL,
      deskripsi TEXT,
      tingkat INTEGER,
      is_arsip INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_butir (
      id_butir TEXT PRIMARY KEY,
      id_paket TEXT NOT NULL,
      urutan INTEGER NOT NULL DEFAULT 1,
      tipe TEXT NOT NULL,
      pertanyaan_teks TEXT NOT NULL,
      id_gambar_soal TEXT,
      id_video_soal TEXT,
      opsi_json TEXT,
      kunci_json TEXT,
      pembahasan_teks TEXT,
      bobot_poin REAL NOT NULL DEFAULT 1,
      izinkan_foto_jawaban INTEGER NOT NULL DEFAULT 0,
      is_anulir INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT INTO akademik_tahun_ajaran VALUES ('TA-1', '2026/2027', 'Ganjil', 1);
    INSERT INTO akademik_rombel VALUES ('R-7A', 'TA-1', 7, 'VII-A', 1);
    INSERT INTO akademik_mapel VALUES
      ('M-MTK', 'MTK', 'Matematika', 75, 1),
      ('M-IPA', 'IPA', 'Ilmu Pengetahuan Alam', 75, 1);
    INSERT INTO akademik_guru_mapel VALUES
      ('PG-1', 'TA-1', 'R-7A', 'M-MTK', 'G-1'),
      ('PG-2', 'TA-1', 'R-7A', 'M-IPA', 'G-2');
  `);
});

afterAll(() => client.close());

describe("Service Bank Soal Guru", () => {
  test("memuat mapel guru sesuai penugasan dan menolak mapel luar penugasan", async () => {
    const mapelG1 = await daftarMapelGuru(client, "G-1");
    expect(mapelG1).toHaveLength(1);
    expect(mapelG1[0]?.idMapel).toBe("M-MTK");
    expect(mapelG1[0]?.tingkatTersedia).toEqual([7]);

    await expect(
      buatPaketUjian(client, "G-1", {
        idMapel: "M-IPA",
        judul: "Ulangan IPA Ilegal",
      }),
    ).rejects.toThrow(BankSoalError);
  });

  test("CRUD paket, 4 tipe butir, duplikat, urutkan, hapus, dan isolasi antar guru", async () => {
    const { idPaket } = await buatPaketUjian(client, "G-1", {
      idMapel: "M-MTK",
      judul: "UH 1 Pecahan & Aljabar",
      deskripsi: "Materi kelas VII semester ganjil",
      tingkat: 7,
    });

    // Guru lain tidak boleh melihat atau mengubah paket G-1
    await expect(ambilDetailPaketGuru(client, "G-2", idPaket)).rejects.toThrow(
      BankSoalError,
    );
    await expect(
      ubahPaketUjian(client, "G-2", idPaket, { judul: "Dibajak" }),
    ).rejects.toThrow(BankSoalError);

    // Tambah 4 tipe butir
    const b1 = await buatButirUjian(client, "G-1", idPaket, {
      tipe: "pg",
      pertanyaanTeks: "Nilai dari $\\frac{1}{2} + \\frac{1}{4}$ adalah...",
      bobotPoin: 2,
      opsi: [
        { kunci: "A", teks: "1/2" },
        { kunci: "B", teks: "3/4" },
        { kunci: "C", teks: "2/3" },
        { kunci: "D", teks: "1" },
      ],
      kunci: { jawaban: "B" },
    });

    const b2 = await buatButirUjian(client, "G-1", idPaket, {
      tipe: "isian_angka",
      pertanyaanTeks:
        "Hitung keliling lingkaran berjari-jari 5 cm ($\\pi = 3{,}14$).",
      bobotPoin: 3,
      kunci: {
        nilai: 31.4,
        toleransi: 0.05,
        izinkanPecahan: true,
        satuan: "cm",
      },
    });

    const b3 = await buatButirUjian(client, "G-1", idPaket, {
      tipe: "isian_singkat",
      pertanyaanTeks: "Tokoh penemu bilangan nol dari India adalah...",
      bobotPoin: 2,
      kunci: { jawabanBenar: ["Brahmagupta"] },
    });

    const b4 = await buatButirUjian(client, "G-1", idPaket, {
      tipe: "uraian",
      pertanyaanTeks: "Jelaskan langkah menyelesaikan $2x + 5 = 15$!",
      bobotPoin: 5,
      izinkanFotoJawaban: true,
      kunci: { pedomanPenskoran: "2x = 10 -> x = 5 (skor penuh 5)" },
    });

    // Ubah butir b3
    await ubahButirUjian(client, "G-1", b3.idButir, {
      tipe: "isian_singkat",
      pertanyaanTeks: "Siapakah penemu bilangan nol dari India?",
      bobotPoin: 2,
      kunci: { jawabanBenar: ["Brahmagupta", "Aryabhata"] },
    });

    // Duplikat b2 tepat di bawahnya
    const b2Dup = await duplikatButirUjian(client, "G-1", b2.idButir, {
      tipe: "isian_angka",
      pertanyaanTeks:
        "Hitung keliling lingkaran berjari-jari 10 cm ($\\pi = 3{,}14$).",
      bobotPoin: 3,
      kunci: {
        nilai: 62.8,
        toleransi: 0.05,
        izinkanPecahan: true,
        satuan: "cm",
      },
    });

    let detail = await ambilDetailPaketGuru(client, "G-1", idPaket);
    expect(detail.butir.map((x) => x.idButir)).toEqual([
      b1.idButir,
      b2.idButir,
      b2Dup.idButir,
      b3.idButir,
      b4.idButir,
    ]);
    expect(detail.paket.totalBobot).toBe(15);

    // Urutkan ulang
    await urutkanButirUjian(client, "G-1", idPaket, [
      b4.idButir,
      b1.idButir,
      b2.idButir,
      b2Dup.idButir,
      b3.idButir,
    ]);
    detail = await ambilDetailPaketGuru(client, "G-1", idPaket);
    expect(detail.butir[0]?.idButir).toBe(b4.idButir);
    expect(detail.butir[0]?.urutan).toBe(1);

    // Hapus b2Dup dan pastikan urutan ter-renormalisasi 1..4
    await hapusButirUjian(client, "G-1", b2Dup.idButir);
    detail = await ambilDetailPaketGuru(client, "G-1", idPaket);
    expect(detail.butir.map((x) => x.urutan)).toEqual([1, 2, 3, 4]);

    // Cabut penugasan mapel -> aksi mutasi butir harus ditolak 403
    await client.execute(
      "DELETE FROM akademik_guru_mapel WHERE id_guru = 'G-1' AND id_mapel = 'M-MTK';",
    );
    await expect(
      ubahButirUjian(client, "G-1", b1.idButir, {
        tipe: "isian_singkat",
        pertanyaanTeks: "Uji cakupan?",
        bobotPoin: 1,
        kunci: { jawabanBenar: ["ya"] },
      }),
    ).rejects.toThrow("ditugaskan");
    await client.execute(
      "INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru) VALUES ('P-1', 'TA-1', 'R-7A', 'M-MTK', 'G-1');",
    );

    // Arsip & filter daftar paket
    await ubahPaketUjian(client, "G-1", idPaket, { isArsip: true });
    expect(await daftarPaketUjianGuru(client, "G-1")).toHaveLength(0);
    expect(
      await daftarPaketUjianGuru(client, "G-1", { sertakanArsip: true }),
    ).toHaveLength(1);

    await hapusPaketUjian(client, "G-1", idPaket);
    expect(
      await daftarPaketUjianGuru(client, "G-1", { sertakanArsip: true }),
    ).toHaveLength(0);
  });

  test("unggah gambar soal deduplikasi per guru dan isolasi baca", async () => {
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);
    const dataUrl = `data:image/png;base64,${pngBytes.toString("base64")}`;

    const g1 = await simpanGambarUjian(client, "G-1", dataUrl);
    const g1Lagi = await simpanGambarUjian(client, "G-1", dataUrl);
    expect(g1.idGambar).toBe(g1Lagi.idGambar);

    // Guru G-1 bisa membaca gambarnya, G-2 tidak
    const dibacaG1 = await bacaGambarUjianGuru(client, "G-1", g1.idGambar);
    expect(dibacaG1?.mimeType).toBe("image/png");
    const dibacaG2 = await bacaGambarUjianGuru(client, "G-2", g1.idGambar);
    expect(dibacaG2).toBeNull();
  });

  test("buatButirUjianMassal menyimpan batch campuran, melanjutkan urutan, dan menjaga batas/isolasi", async () => {
    const { idPaket } = await buatPaketUjian(client, "G-1", {
      idMapel: "M-MTK",
      judul: "Paket Impor Massal",
      tingkat: 7,
    });

    // Buat 1 butir awal agar urutan impor dimulai dari 2
    await buatButirUjian(client, "G-1", idPaket, {
      tipe: "pg",
      pertanyaanTeks: "Soal awal nomor 1",
      bobotPoin: 1,
      opsi: [
        { kunci: "A", teks: "1" },
        { kunci: "B", teks: "2" },
        { kunci: "C", teks: "3" },
        { kunci: "D", teks: "4" },
      ],
      kunci: { jawaban: "A" },
    });

    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);
    const dataUrl = `data:image/png;base64,${pngBytes.toString("base64")}`;
    const g1Img = await simpanGambarUjian(client, "G-1", dataUrl);
    const g2Img = await simpanGambarUjian(client, "G-2", dataUrl);

    const hasil = await buatButirUjianMassal(client, "G-1", idPaket, [
      {
        tipe: "pg",
        pertanyaanTeks: "Soal impor PG",
        idGambarSoal: g1Img.idGambar,
        bobotPoin: 2,
        opsi: [
          { kunci: "A", teks: "Satu" },
          { kunci: "B", teks: "Dua" },
          { kunci: "C", teks: "Tiga" },
          { kunci: "D", teks: "Empat" },
        ],
        kunci: { jawaban: "B" },
      },
      {
        tipe: "isian_angka",
        pertanyaanTeks: "Soal impor angka",
        bobotPoin: 3,
        kunci: { nilai: 42, toleransi: 0, izinkanPecahan: false },
      },
      {
        tipe: "uraian",
        pertanyaanTeks: "Soal impor uraian",
        bobotPoin: 5,
        izinkanFotoJawaban: false,
        kunci: { pedomanPenskoran: "Langkah jelas" },
      },
    ]);

    expect(hasil.jumlahTersimpan).toBe(3);
    expect(hasil.idButirList).toHaveLength(3);

    const detail = await ambilDetailPaketGuru(client, "G-1", idPaket);
    expect(detail.butir.map((b) => b.urutan)).toEqual([1, 2, 3, 4]);
    expect(detail.butir[1]?.idGambarSoal).toBe(g1Img.idGambar);
    expect(detail.butir[2]?.tipe).toBe("isian_angka");
    expect(detail.butir[3]?.tipe).toBe("uraian");

    // Tolak paket milik guru lain
    await expect(
      buatButirUjianMassal(client, "G-2", idPaket, [
        {
          tipe: "uraian",
          pertanyaanTeks: "Pembajakan",
          bobotPoin: 1,
          izinkanFotoJawaban: false,
          kunci: { pedomanPenskoran: "" },
        },
      ]),
    ).rejects.toThrow(BankSoalError);

    // Tolak gambar milik guru lain
    await expect(
      buatButirUjianMassal(client, "G-1", idPaket, [
        {
          tipe: "uraian",
          pertanyaanTeks: "Pakai gambar orang lain",
          idGambarSoal: g2Img.idGambar,
          bobotPoin: 1,
          izinkanFotoJawaban: false,
          kunci: { pedomanPenskoran: "" },
        },
      ]),
    ).rejects.toThrow("Gambar soal tidak ditemukan");

    // Tolak jika melebihi batas 300 butir per paket (saat ini sudah 4, coba tambah 150 x 2 = 304)
    const batch150 = Array.from({ length: 150 }, (_, i) => ({
      tipe: "uraian" as const,
      pertanyaanTeks: `Batch A-${i + 1}`,
      bobotPoin: 1,
      izinkanFotoJawaban: false,
      kunci: { pedomanPenskoran: "" },
    }));
    await buatButirUjianMassal(client, "G-1", idPaket, batch150);
    await expect(
      buatButirUjianMassal(client, "G-1", idPaket, batch150),
    ).rejects.toThrow("melebihi batas maksimal 300");

    await hapusPaketUjian(client, "G-1", idPaket);
  });

  test("unggah video berpotongan (MP4), validasi kepemilikan & magic-bytes, duplikasi, dan pembatalan", async () => {
    const { idPaket } = await buatPaketUjian(client, "G-1", {
      idMapel: "M-MTK",
      judul: "Paket Video Percobaan",
    });

    const potongan0 = new Uint8Array(1024 * 1024);
    potongan0.set([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    const potongan1 = new Uint8Array(512);
    potongan1.fill(0xaa);
    const totalByte = potongan0.byteLength + potongan1.byteLength;

    const sesiVideo = await mulaiUnggahVideoUjian(client, "G-1", {
      mimeType: "video/mp4",
      ukuranByte: totalByte,
      jumlahPotongan: 2,
    });

    await simpanPotonganVideoUjian(
      client,
      "G-1",
      sesiVideo.idVideo,
      0,
      potongan0,
    );
    await simpanPotonganVideoUjian(
      client,
      "G-1",
      sesiVideo.idVideo,
      1,
      potongan1,
    );

    // Sebelum selesai, video belum boleh dilampirkan ke soal
    await expect(
      buatButirUjian(client, "G-1", idPaket, {
        tipe: "uraian",
        pertanyaanTeks: "Belum selesai",
        idVideoSoal: sesiVideo.idVideo,
        bobotPoin: 1,
        izinkanFotoJawaban: false,
        kunci: { pedomanPenskoran: "" },
      }),
    ).rejects.toThrow("Video soal tidak ditemukan");

    const selesai = await selesaikanUnggahVideoUjian(
      client,
      "G-1",
      sesiVideo.idVideo,
    );
    expect(selesai.idVideo).toBe(sesiVideo.idVideo);
    expect(selesai.ukuranByte).toBe(totalByte);
    expect(
      await bacaMetaVideoUjianGuru(client, "G-1", selesai.idVideo),
    ).not.toBeNull();
    expect(
      await bacaMetaVideoUjianGuru(client, "G-2", selesai.idVideo),
    ).toBeNull();

    // Guru G-1 melampirkan video ke butir soal lalu menduplikasinya
    const { idButir } = await buatButirUjian(client, "G-1", idPaket, {
      tipe: "pg",
      pertanyaanTeks: "Amati video gerak parabola berikut!",
      idVideoSoal: selesai.idVideo,
      bobotPoin: 2,
      opsi: [
        { kunci: "A", teks: "1 m/s" },
        { kunci: "B", teks: "2 m/s" },
        { kunci: "C", teks: "3 m/s" },
        { kunci: "D", teks: "4 m/s" },
      ],
      kunci: { jawaban: "B" },
    });

    await duplikatButirUjian(client, "G-1", idButir);
    const detail = await ambilDetailPaketGuru(client, "G-1", idPaket);
    expect(detail.butir).toHaveLength(2);
    expect(detail.butir[0]?.idVideoSoal).toBe(selesai.idVideo);
    expect(detail.butir[1]?.idVideoSoal).toBe(selesai.idVideo);

    // batalkanUnggahVideoUjian tidak boleh menghapus video yang sudah 'siap'
    await batalkanUnggahVideoUjian(client, "G-1", selesai.idVideo);
    expect(
      await bacaMetaVideoUjianGuru(client, "G-1", selesai.idVideo),
    ).not.toBeNull();

    // Tolak magic-bytes palsu pada potongan 0
    const sesiPalsu = await mulaiUnggahVideoUjian(client, "G-1", {
      mimeType: "video/mp4",
      ukuranByte: 32,
      jumlahPotongan: 1,
    });
    const bukanMp4 = new Uint8Array(32);
    bukanMp4.fill(0x50);
    await expect(
      simpanPotonganVideoUjian(client, "G-1", sesiPalsu.idVideo, 0, bukanMp4),
    ).rejects.toThrow("format MP4 atau WebM");

    // Pembatalan menghapus sesi 'unggah'
    await batalkanUnggahVideoUjian(client, "G-1", sesiPalsu.idVideo);
    const cekSisa = await client.execute({
      sql: "SELECT COUNT(*) AS total FROM ujian_video WHERE id_video = ?;",
      args: [sesiPalsu.idVideo],
    });
    expect(Number(cekSisa.rows[0]?.total ?? 0)).toBe(0);

    await hapusPaketUjian(client, "G-1", idPaket);
  });
});
