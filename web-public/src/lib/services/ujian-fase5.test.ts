import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { UjianError } from "./ujian-error";
import { bacaGambarUjianTerotorisasi } from "./ujian-jadwal";
import { bacaPembahasanUjianSiswa } from "./ujian-pembahasan";
import { muatStatistikUjianGuru } from "./ujian-statistik";

let client: Client;

const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const ID_GAMBAR_SOAL = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ID_GAMBAR_OPSI = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ID_GAMBAR_JAWABAN = "cccccccccccccccccccccccccccccccc";

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE akademik_tahun_ajaran (
      id_tahun_ajaran TEXT PRIMARY KEY,
      nama_tahun TEXT NOT NULL,
      semester TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE akademik_rombel (
      id_rombel TEXT PRIMARY KEY,
      nama_rombel TEXT NOT NULL,
      tingkat INTEGER NOT NULL,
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
      id_guru TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_tahun_ajaran TEXT NOT NULL
    );
    CREATE TABLE master_data (
      id_unik TEXT PRIMARY KEY,
      nama TEXT NOT NULL
    );
    CREATE TABLE siswa_data (
      id_siswa TEXT PRIMARY KEY,
      nis TEXT,
      nisn TEXT,
      nama_lengkap TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aktif'
    );
    CREATE TABLE nilai_jenis (
      id_jenis TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 0,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE setting_gex_system (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE ujian_gambar (
      id_gambar TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      diunggah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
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
    CREATE TABLE ujian_jadwal (
      id_jadwal TEXT PRIMARY KEY,
      id_paket TEXT NOT NULL,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      id_jenis TEXT NOT NULL,
      id_penilaian TEXT,
      id_jadwal_induk TEXT,
      kebijakan_remedial TEXT,
      nama_penilaian TEXT NOT NULL,
      tanggal_nilai TEXT NOT NULL,
      bobot_penilaian INTEGER NOT NULL DEFAULT 10,
      mulai_at TEXT NOT NULL,
      selesai_at TEXT NOT NULL,
      durasi_menit INTEGER NOT NULL,
      nilai_maks INTEGER NOT NULL DEFAULT 100,
      kkm INTEGER NOT NULL DEFAULT 75,
      acak_soal INTEGER NOT NULL DEFAULT 1,
      acak_opsi INTEGER NOT NULL DEFAULT 1,
      token_ruang TEXT,
      mode_hasil TEXT NOT NULL DEFAULT 'skor_saja',
      status TEXT NOT NULL DEFAULT 'Draf',
      mode_keamanan TEXT NOT NULL DEFAULT 'standar',
      batas_pelanggaran INTEGER NOT NULL DEFAULT 3,
      aksi_pelanggaran TEXT NOT NULL DEFAULT 'peringatan',
      wajib_fullscreen INTEGER NOT NULL DEFAULT 0,
      kunci_perangkat INTEGER NOT NULL DEFAULT 0,
      blokir_salin_tempel INTEGER NOT NULL DEFAULT 0,
      watermark_layar INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_peserta (
      id_peserta TEXT PRIMARY KEY,
      id_jadwal TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      mulai_at TEXT,
      kumpul_at TEXT,
      batas_at TEXT,
      jumlah_pindah_tab INTEGER NOT NULL DEFAULT 0,
      pelanggaran_efektif INTEGER NOT NULL DEFAULT 0,
      is_terkunci INTEGER NOT NULL DEFAULT 0,
      terkunci_at TEXT,
      alasan_terkunci TEXT,
      jumlah_buka_kunci INTEGER NOT NULL DEFAULT 0,
      token_perangkat_hash TEXT,
      jumlah_reset_perangkat INTEGER NOT NULL DEFAULT 0,
      status_koreksi TEXT NOT NULL DEFAULT 'Belum_Mulai',
      skor_akhir REAL,
      disinkron_nilai_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_pelanggaran (
      id_pelanggaran TEXT PRIMARY KEY,
      id_peserta TEXT NOT NULL,
      id_jadwal TEXT NOT NULL,
      jenis TEXT NOT NULL,
      tingkat TEXT NOT NULL DEFAULT 'berat',
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE ujian_jawaban (
      id_jawaban TEXT PRIMARY KEY,
      id_peserta TEXT NOT NULL,
      id_butir TEXT NOT NULL,
      jawaban_json TEXT,
      id_gambar_jawaban TEXT,
      skor_poin REAL,
      dinilai_otomatis INTEGER NOT NULL DEFAULT 0,
      catatan_guru TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT INTO akademik_tahun_ajaran VALUES ('ta-1', '2026/2027', 'Ganjil', 1);
    INSERT INTO akademik_rombel VALUES ('rmb-7a', 'VII-A', 7, 1);
    INSERT INTO akademik_mapel VALUES ('map-mat', 'MAT', 'Matematika', 75, 1);
    INSERT INTO akademik_guru_mapel VALUES ('guru-1', 'map-mat', 'rmb-7a', 'ta-1');
    INSERT INTO master_data VALUES ('guru-1', 'Budi Santoso'), ('guru-2', 'Ani Wijaya');
    INSERT INTO siswa_data VALUES
      ('sis-1', '1001', '001', 'Andi Pratama', 'rmb-7a', 'Aktif'),
      ('sis-2', '1002', '002', 'Siti Rahma', 'rmb-7a', 'Aktif'),
      ('sis-3', '1003', '003', 'Doni Kusuma', 'rmb-7a', 'Aktif'),
      ('sis-4', '1004', '004', 'Rina Melati', 'rmb-7a', 'Aktif');
    INSERT INTO nilai_jenis VALUES ('jns-uh', 'Ulangan Harian', 30, 2, 1);

    INSERT INTO ujian_gambar (id_gambar, mime_type, ukuran_byte, data_base64, diunggah_oleh) VALUES
      ('${ID_GAMBAR_SOAL}', 'image/png', 68, '${PNG_1X1_BASE64}', 'guru-1'),
      ('${ID_GAMBAR_OPSI}', 'image/png', 68, '${PNG_1X1_BASE64}', 'guru-1'),
      ('${ID_GAMBAR_JAWABAN}', 'image/png', 68, '${PNG_1X1_BASE64}', 'siswa:sis-1');

    INSERT INTO ujian_paket (id_paket, id_guru, id_mapel, judul) VALUES
      ('pkt-1', 'guru-1', 'map-mat', 'Paket Aljabar');

    INSERT INTO ujian_butir (id_butir, id_paket, urutan, tipe, pertanyaan_teks, id_gambar_soal, opsi_json, kunci_json, pembahasan_teks, bobot_poin, izinkan_foto_jawaban) VALUES
      ('b1', 'pkt-1', 1, 'pg', 'Hitung $2+2$', '${ID_GAMBAR_SOAL}', '[{"kunci":"A","teks":"3","idGambar":"${ID_GAMBAR_OPSI}"},{"kunci":"B","teks":"4","idGambar":null},{"kunci":"C","teks":"5","idGambar":null},{"kunci":"D","teks":"6","idGambar":null}]', '{"jawaban":"B"}', 'Karena $2+2=4$.', 1, 0),
      ('b2', 'pkt-1', 2, 'isian_angka', 'Luas segitiga?', NULL, NULL, '{"nilai":12,"toleransi":0,"izinkanPecahan":false,"satuan":"cm2"}', 'Setengah alas kali tinggi.', 1, 0),
      ('b3', 'pkt-1', 3, 'uraian', 'Jelaskan langkahnya', NULL, NULL, '{"pedomanPenskoran":"Tulis rumus"}', 'Gunakan sifat distributif.', 2, 1);

    -- Jadwal 1: ditutup + skor_pembahasan
    INSERT INTO ujian_jadwal (id_jadwal, id_paket, id_tahun_ajaran, semester, id_rombel, id_mapel, id_guru, id_jenis, id_penilaian, nama_penilaian, tanggal_nilai, bobot_penilaian, mulai_at, selesai_at, durasi_menit, nilai_maks, kkm, mode_hasil, status) VALUES
      ('jdw-tutup', 'pkt-1', 'ta-1', 'Ganjil', 'rmb-7a', 'map-mat', 'guru-1', 'jns-uh', 'pnl-ujn-jdw-tutup', 'UH 1 Aljabar', '2026-10-01', 10, '2026-10-01 01:00:00', '2026-10-01 03:00:00', 60, 100, 75, 'skor_pembahasan', 'Ditutup');

    -- Jadwal 2: masih Terbit dan selesai_at masa depan + skor_pembahasan
    INSERT INTO ujian_jadwal (id_jadwal, id_paket, id_tahun_ajaran, semester, id_rombel, id_mapel, id_guru, id_jenis, id_penilaian, nama_penilaian, tanggal_nilai, bobot_penilaian, mulai_at, selesai_at, durasi_menit, nilai_maks, kkm, mode_hasil, status) VALUES
      ('jdw-buka', 'pkt-1', 'ta-1', 'Ganjil', 'rmb-7a', 'map-mat', 'guru-1', 'jns-uh', 'pnl-ujn-jdw-buka', 'UH 2 Aljabar', '2026-10-05', 10, '2026-10-05 01:00:00', '2099-12-31 23:59:59', 60, 100, 75, 'skor_pembahasan', 'Terbit');

    -- Jadwal 3: ditutup tapi mode_hasil = skor_saja
    INSERT INTO ujian_jadwal (id_jadwal, id_paket, id_tahun_ajaran, semester, id_rombel, id_mapel, id_guru, id_jenis, id_penilaian, nama_penilaian, tanggal_nilai, bobot_penilaian, mulai_at, selesai_at, durasi_menit, nilai_maks, kkm, mode_hasil, status) VALUES
      ('jdw-skor-saja', 'pkt-1', 'ta-1', 'Ganjil', 'rmb-7a', 'map-mat', 'guru-1', 'jns-uh', 'pnl-ujn-jdw-skor-saja', 'UH 3 Aljabar', '2026-10-10', 10, '2026-10-10 01:00:00', '2026-10-10 03:00:00', 60, 100, 75, 'skor_saja', 'Ditutup');

    INSERT INTO ujian_peserta (id_peserta, id_jadwal, id_siswa, mulai_at, kumpul_at, status_koreksi, skor_akhir) VALUES
      ('ups-1', 'jdw-tutup', 'sis-1', '2026-10-01 01:05:00', '2026-10-01 01:40:00', 'Selesai', 100),
      ('ups-2', 'jdw-tutup', 'sis-2', '2026-10-01 01:05:00', '2026-10-01 01:45:00', 'Selesai', 75),
      ('ups-3', 'jdw-tutup', 'sis-3', '2026-10-01 01:05:00', '2026-10-01 01:50:00', 'Selesai', 50),
      ('ups-4', 'jdw-tutup', 'sis-4', '2026-10-01 01:05:00', '2026-10-01 01:55:00', 'Selesai', 25),
      ('ups-buka-1', 'jdw-buka', 'sis-1', '2026-10-05 01:05:00', '2026-10-05 01:25:00', 'Selesai', 100),
      ('ups-skor-1', 'jdw-skor-saja', 'sis-1', '2026-10-10 01:05:00', '2026-10-10 01:25:00', 'Selesai', 100);

    INSERT INTO ujian_jawaban (id_jawaban, id_peserta, id_butir, jawaban_json, id_gambar_jawaban, skor_poin, dinilai_otomatis, catatan_guru) VALUES
      ('ujw-1-b1', 'ups-1', 'b1', '{"pilihanPg":"B"}', NULL, 1, 1, NULL),
      ('ujw-1-b2', 'ups-1', 'b2', '{"jawabanTeks":"12"}', NULL, 1, 1, NULL),
      ('ujw-1-b3', 'ups-1', 'b3', '{"jawabanTeks":"Langkah lengkap"}', '${ID_GAMBAR_JAWABAN}', 2, 0, 'Bagus sekali'),
      ('ujw-2-b1', 'ups-2', 'b1', '{"pilihanPg":"B"}', NULL, 1, 1, NULL),
      ('ujw-2-b2', 'ups-2', 'b2', '{"jawabanTeks":"24"}', NULL, 0, 1, NULL),
      ('ujw-2-b3', 'ups-2', 'b3', '{"jawabanTeks":"Cukup"}', NULL, 2, 0, NULL),
      ('ujw-3-b1', 'ups-3', 'b1', '{"pilihanPg":"A"}', NULL, 0, 1, NULL),
      ('ujw-3-b2', 'ups-3', 'b2', '{"jawabanTeks":"24"}', NULL, 0, 1, NULL),
      ('ujw-3-b3', 'ups-3', 'b3', '{"jawabanTeks":"Kurang"}', NULL, 2, 0, NULL),
      ('ujw-4-b1', 'ups-4', 'b1', '{"pilihanPg":"A"}', NULL, 0, 1, NULL),
      ('ujw-4-b2', 'ups-4', 'b2', '{"jawabanTeks":"10"}', NULL, 0, 1, NULL),
      ('ujw-4-b3', 'ups-4', 'b3', '{"jawabanTeks":"Singkat"}', NULL, 1, 0, NULL);
  `);
});

afterAll(() => {
  client.close();
});

describe("ujian fase 5: statistik, pembahasan, & otorisasi gambar wali", () => {
  test("muatStatistikUjianGuru menghitung statistik kelas, analisis butir, dan menolak guru lain", async () => {
    const stat = await muatStatistikUjianGuru(client, "guru-1", "jdw-tutup");

    expect(stat.kelas.jumlahSelesai).toBe(4);
    expect(stat.kelas.rataRata).toBe(62.5);
    expect(stat.kelas.median).toBe(62.5);
    expect(stat.kelas.jumlahTuntas).toBe(2);
    expect(stat.kelas.jumlahRemedial).toBe(2);
    expect(stat.butir).toHaveLength(3);
    expect(stat.butir[1]?.jawabanSalahTersering[0]?.teks).toBe("24");
    expect(stat.butir[1]?.jawabanSalahTersering[0]?.jumlah).toBe(2);

    await expect(
      muatStatistikUjianGuru(client, "guru-2", "jdw-tutup"),
    ).rejects.toBeInstanceOf(UjianError);
  });

  test("bacaPembahasanUjianSiswa hanya membuka kunci & pembahasan bila ditutup dan mode_hasil=skor_pembahasan", async () => {
    const terbuka = await bacaPembahasanUjianSiswa(
      client,
      "sis-1",
      "jdw-tutup",
    );
    expect(terbuka.status).toBe("tersedia");
    if (terbuka.status === "tersedia") {
      expect(terbuka.data.butir).toHaveLength(3);
      expect(terbuka.data.butir[0]?.kunciPgJawaban).toBe("B");
      expect(terbuka.data.butir[0]?.pembahasanTeks).toBe("Karena $2+2=4$.");
      expect(terbuka.data.butir[2]?.catatanGuru).toBe("Bagus sekali");
    }

    const masihBuka = await bacaPembahasanUjianSiswa(
      client,
      "sis-1",
      "jdw-buka",
    );
    expect(masihBuka.status).toBe("tertutup");
    if (masihBuka.status === "tertutup") {
      expect(masihBuka.menungguTutup).toBe(true);
    }

    const skorSaja = await bacaPembahasanUjianSiswa(
      client,
      "sis-1",
      "jdw-skor-saja",
    );
    expect(skorSaja.status).toBe("tertutup");
    if (skorSaja.status === "tertutup") {
      expect(skorSaja.menungguTutup).toBe(false);
    }

    const siswaLain = await bacaPembahasanUjianSiswa(
      client,
      "sis-4",
      "jdw-buka",
    );
    expect(siswaLain.status).toBe("tidak_ditemukan");
  });

  test("bacaGambarUjianTerotorisasi untuk wali hanya mengizinkan gambar ujian anak yang sudah ditutup & skor_pembahasan", async () => {
    const soalImg = await bacaGambarUjianTerotorisasi(
      client,
      { peran: "wali", idSiswa: "sis-1" },
      ID_GAMBAR_SOAL,
    );
    expect(soalImg?.mimeType).toBe("image/png");

    const opsiImg = await bacaGambarUjianTerotorisasi(
      client,
      { peran: "wali", idSiswa: "sis-1" },
      ID_GAMBAR_OPSI,
    );
    expect(opsiImg?.mimeType).toBe("image/png");

    const jawabanImg = await bacaGambarUjianTerotorisasi(
      client,
      { peran: "wali", idSiswa: "sis-1" },
      ID_GAMBAR_JAWABAN,
    );
    expect(jawabanImg?.mimeType).toBe("image/png");

    // Orang tua sis-2 tidak boleh melihat foto jawaban milik sis-1
    const fotoOrangLain = await bacaGambarUjianTerotorisasi(
      client,
      { peran: "wali", idSiswa: "sis-2" },
      ID_GAMBAR_JAWABAN,
    );
    expect(fotoOrangLain).toBeNull();

    // Siswa yang pindah rombel tetap boleh melihat gambar pembahasan ujian lamanya yang sudah ditutup & skor_pembahasan
    const gambarLintasRombel = await bacaGambarUjianTerotorisasi(
      client,
      { peran: "siswa", idSiswa: "sis-1", idRombel: "rmb-8a-baru" },
      ID_GAMBAR_SOAL,
    );
    expect(gambarLintasRombel?.mimeType).toBe("image/png");
  });

  test("pencabutan penugasan akademik_guru_mapel menolak akses statistik guru", async () => {
    await client.execute(
      "DELETE FROM akademik_guru_mapel WHERE id_guru = 'guru-1' AND id_mapel = 'map-mat' AND id_rombel = 'rmb-7a';",
    );
    await expect(
      muatStatistikUjianGuru(client, "guru-1", "jdw-tutup"),
    ).rejects.toThrow("ditugaskan");

    await client.execute(
      "INSERT INTO akademik_guru_mapel VALUES ('guru-1', 'map-mat', 'rmb-7a', 'ta-1');",
    );
  });
});
