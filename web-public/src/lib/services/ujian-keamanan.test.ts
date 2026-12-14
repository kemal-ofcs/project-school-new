import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import {
  buatButirUjian,
  buatPaketUjian,
  simpanGambarUjian,
} from "./ujian-bank-soal";
import { UjianError } from "./ujian-error";
import {
  bacaGambarUjianTerotorisasi,
  buatJadwalUjianGuru,
  buatRemedialUjianGuru,
  ubahJadwalUjianGuru,
} from "./ujian-jadwal";
import {
  bukaKunciPesertaGuru,
  catatPelanggaranSiswa,
  cekStatusKunciSiswa,
  muatDataPengawasanGuru,
  paksaKumpulPesertaGuru,
  resetPerangkatPesertaGuru,
} from "./ujian-keamanan";
import {
  kumpulUjianSiswa,
  muatRuangUjianSiswa,
  mulaiUjianSiswa,
  simpanGambarJawabanSiswa,
  simpanJawabanSiswa,
} from "./ujian-siswa";

let client: Client;
let idPaket: string;
let idButirPg: string;
let idButirUraian: string;
let idGambarSoal: string;

const PNG_1X1_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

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
      id_penugasan TEXT PRIMARY KEY,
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
    CREATE TABLE nilai_penilaian (
      id_penilaian TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      jenis TEXT NOT NULL,
      id_jenis TEXT,
      nama_penilaian TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 1,
      kkm INTEGER NOT NULL DEFAULT 75,
      nilai_maks INTEGER NOT NULL DEFAULT 100,
      catatan TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE nilai_siswa (
      id_nilai TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      skor REAL,
      keterangan TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
    CREATE TABLE ujian_pelanggaran (
      id_pelanggaran TEXT PRIMARY KEY,
      id_peserta TEXT NOT NULL,
      id_jadwal TEXT NOT NULL,
      jenis TEXT NOT NULL,
      tingkat TEXT NOT NULL DEFAULT 'berat',
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT INTO akademik_tahun_ajaran VALUES ('ta-1', '2026/2027', 'Ganjil', 1);
    INSERT INTO akademik_rombel VALUES ('rmb-7a', 'VII-A', 7, 1), ('rmb-7b', 'VII-B', 7, 1);
    INSERT INTO akademik_mapel VALUES ('map-mat', 'MAT', 'Matematika', 75, 1);
    INSERT INTO akademik_guru_mapel VALUES
      ('tug-1', 'guru-1', 'map-mat', 'rmb-7a', 'ta-1'),
      ('tug-2', 'guru-2', 'map-mat', 'rmb-7b', 'ta-1');
    INSERT INTO master_data VALUES ('guru-1', 'Budi Santoso'), ('guru-2', 'Ani Wijaya');
    INSERT INTO siswa_data VALUES
      ('sis-1', '1001', '001', 'Alya Putri', 'rmb-7a', 'Aktif'),
      ('sis-2', '1002', '002', 'Bima Pratama', 'rmb-7a', 'Aktif'),
      ('sis-3', '1003', '003', 'Citra Dewi', 'rmb-7a', 'Aktif'),
      ('sis-4', '1004', '004', 'Damar Putra', 'rmb-7b', 'Aktif');
    INSERT INTO nilai_jenis VALUES ('jns-uh', 'Ulangan Harian', 30, 1, 1);
  `);

  const img = await simpanGambarUjian(client, "guru-1", PNG_1X1_DATA_URL);
  idGambarSoal = img.idGambar;

  const pkt = await buatPaketUjian(client, "guru-1", {
    idMapel: "map-mat",
    judul: "Paket Keamanan Ujian",
  });
  idPaket = pkt.idPaket;

  const pg = await buatButirUjian(client, "guru-1", idPaket, {
    tipe: "pg",
    pertanyaanTeks: "Hasil dari 3 + 4 adalah...",
    idGambarSoal,
    opsi: [
      { kunci: "A", teks: "6" },
      { kunci: "B", teks: "7" },
    ],
    kunci: { jawaban: "B" },
    bobotPoin: 10,
  });
  idButirPg = pg.idButir;

  const ur = await buatButirUjian(client, "guru-1", idPaket, {
    tipe: "uraian",
    pertanyaanTeks: "Jelaskan caranya!",
    kunci: { pedomanPenskoran: "Langkah jelas" },
    bobotPoin: 10,
    izinkanFotoJawaban: true,
  });
  idButirUraian = ur.idButir;
});

afterAll(() => {
  client.close();
});

describe("Keamanan Ujian Lapis 1 (Backend Fase 2)", () => {
  const tokenPerangkatA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const tokenPerangkatB = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const tokenPerangkatC = "cccccccccccccccccccccccccccccccc";
  let idJadwalKunci: string;

  test("mode kunci_pengawas: ringan tidak mengunci, berat mencapai batas mengunci & blokade 423, lalu buka kunci", async () => {
    const { jadwalIds } = await buatJadwalUjianGuru(client, "guru-1", {
      idPaket,
      rombelIds: ["rmb-7a"],
      idJenis: "jns-uh",
      namaPenilaian: "UH Keamanan 1",
      tanggalNilai: "2026-12-08",
      bobotPenilaian: 20,
      mulaiWib: "2020-01-01T00:00",
      selesaiWib: "2099-12-31T23:59",
      durasiMenit: 90,
      nilaiMaks: 100,
      kkm: 75,
      acakSoal: false,
      acakOpsi: false,
      pakaiToken: false,
      modeHasil: "skor_saja",
      terbitkanLangsung: true,
      modeKeamanan: "ketat",
      batasPelanggaran: 2,
      aksiPelanggaran: "kunci_pengawas",
      wajibFullscreen: true,
      kunciPerangkat: true,
      blokirSalinTempel: true,
      watermarkLayar: true,
    });
    idJadwalKunci = jadwalIds[0] ?? "";
    expect(idJadwalKunci).toBeTruthy();

    const mulai = await mulaiUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      null,
      tokenPerangkatA,
    );
    expect(mulai.statusKoreksi).toBe("Mengerjakan");

    await simpanJawabanSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      { items: [{ idButir: idButirPg, pilihanPg: "B" }] },
      tokenPerangkatA,
    );

    const awalRow = await client.execute({
      sql: "SELECT batas_at FROM ujian_peserta WHERE id_peserta = ?;",
      args: [mulai.idPeserta],
    });
    const batasAtAwal = String(awalRow.rows[0]?.batas_at ?? "");

    // Pelanggaran ringan tidak menambah kuota kunci, duplikat cepat ter-throttle.
    const r1 = await catatPelanggaranSiswa(client, {
      idSiswa: "sis-1",
      idRombel: "rmb-7a",
      idJadwal: idJadwalKunci,
      jenis: "salin_tempel",
      tokenPerangkat: tokenPerangkatA,
    });
    expect(r1.tercatat).toBe(true);
    expect(r1.tingkat).toBe("ringan");
    expect(r1.pelanggaranEfektif).toBe(0);
    expect(r1.isTerkunci).toBe(false);

    const r2 = await catatPelanggaranSiswa(client, {
      idSiswa: "sis-1",
      idRombel: "rmb-7a",
      idJadwal: idJadwalKunci,
      jenis: "salin_tempel",
      tokenPerangkat: tokenPerangkatA,
    });
    expect(r2.tercatat).toBe(false);

    // Pelanggaran berat ke-1 (belum kunci).
    const b1 = await catatPelanggaranSiswa(client, {
      idSiswa: "sis-1",
      idRombel: "rmb-7a",
      idJadwal: idJadwalKunci,
      jenis: "pindah_tab",
      tokenPerangkat: tokenPerangkatA,
    });
    expect(b1.tercatat).toBe(true);
    expect(b1.pelanggaranEfektif).toBe(1);
    expect(b1.isTerkunci).toBe(false);

    // Pelanggaran berat ke-2 -> mencapai batas 2 -> terkunci!
    const b2 = await catatPelanggaranSiswa(client, {
      idSiswa: "sis-1",
      idRombel: "rmb-7a",
      idJadwal: idJadwalKunci,
      jenis: "split_screen",
      tokenPerangkat: tokenPerangkatA,
    });
    expect(b2.tercatat).toBe(true);
    expect(b2.pelanggaranEfektif).toBe(2);
    expect(b2.isTerkunci).toBe(true);
    expect(b2.alasanTerkunci).toBe("split_screen");

    // Saat terkunci, muatRuangUjianSiswa tidak boleh mengirim butir soal!
    const ruangTerkunci = await muatRuangUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      tokenPerangkatA,
    );
    expect(ruangTerkunci.isTerkunci).toBe(true);
    expect(ruangTerkunci.butir).toHaveLength(0);

    // Gambar soal ditolak untuk siswa terkunci.
    const imgTerkunci = await bacaGambarUjianTerotorisasi(
      client,
      { peran: "siswa", idSiswa: "sis-1", idRombel: "rmb-7a" },
      idGambarSoal,
    );
    expect(imgTerkunci).toBeNull();

    // Simpan jawaban, foto, dan kumpul ditolak dengan 423 Locked.
    await expect(
      simpanJawabanSiswa(
        client,
        "sis-1",
        "rmb-7a",
        idJadwalKunci,
        { items: [{ idButir: idButirPg, pilihanPg: "A" }] },
        tokenPerangkatA,
      ),
    ).rejects.toMatchObject({ status: 423, code: "UJIAN_TERKUNCI" });

    await expect(
      simpanGambarJawabanSiswa(
        client,
        "sis-1",
        "rmb-7a",
        idJadwalKunci,
        idButirUraian,
        PNG_1X1_DATA_URL,
        tokenPerangkatA,
      ),
    ).rejects.toMatchObject({ status: 423, code: "UJIAN_TERKUNCI" });

    await expect(
      kumpulUjianSiswa(
        client,
        "sis-1",
        "rmb-7a",
        idJadwalKunci,
        0,
        tokenPerangkatA,
      ),
    ).rejects.toMatchObject({ status: 423, code: "UJIAN_TERKUNCI" });

    // Guru buka kunci dengan mode 'satu_kesempatan' (batas 2 -> efektif 1), batas_at tidak berubah (D-2).
    const buka = await bukaKunciPesertaGuru(client, "guru-1", idJadwalKunci, {
      idPeserta: mulai.idPeserta,
      mode: "satu_kesempatan",
    });
    expect(buka.isTerkunci).toBe(false);
    expect(buka.pelanggaranEfektif).toBe(1);

    const statusSetelahBuka = await cekStatusKunciSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      tokenPerangkatA,
    );
    expect(statusSetelahBuka.isTerkunci).toBe(false);

    const setelahRow = await client.execute({
      sql: "SELECT batas_at FROM ujian_peserta WHERE id_peserta = ?;",
      args: [mulai.idPeserta],
    });
    expect(String(setelahRow.rows[0]?.batas_at ?? "")).toBe(batasAtAwal);

    // Siswa kembali bisa mengakses soal dan menyimpan jawaban.
    const ruangBuka = await muatRuangUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      tokenPerangkatA,
    );
    expect(ruangBuka.isTerkunci).toBe(false);
    expect(ruangBuka.butir.length).toBe(2);

    // Buka kunci dengan 'reset_nol' mengembalikan pelanggaranEfektif ke 0.
    const bukaNol = await bukaKunciPesertaGuru(
      client,
      "guru-1",
      idJadwalKunci,
      { idPeserta: mulai.idPeserta, mode: "reset_nol" },
    );
    expect(bukaNol.pelanggaranEfektif).toBe(0);
  });

  test("kunci 1 perangkat: perangkat lain ditolak 409 + dicatat ke log, perangkat asli aman, reset perangkat mengizinkan klaim ulang", async () => {
    // Perangkat B mencoba mengakses ujian milik sis-1 -> ditolak 409.
    await expect(
      muatRuangUjianSiswa(
        client,
        "sis-1",
        "rmb-7a",
        idJadwalKunci,
        tokenPerangkatB,
      ),
    ).rejects.toMatchObject({ status: 409, code: "PERANGKAT_BERBEDA" });

    await expect(
      simpanJawabanSiswa(
        client,
        "sis-1",
        "rmb-7a",
        idJadwalKunci,
        { items: [{ idButir: idButirPg, pilihanPg: "A" }] },
        tokenPerangkatB,
      ),
    ).rejects.toMatchObject({ status: 409, code: "PERANGKAT_BERBEDA" });

    // Log akses_perangkat_lain hanya 1 baris dalam 1 menit (throttled), dan sis-1 tidak terkunci (anti-DoS).
    const logRes = await client.execute({
      sql: "SELECT COUNT(*) AS total FROM ujian_pelanggaran WHERE id_jadwal = ? AND jenis = 'akses_perangkat_lain';",
      args: [idJadwalKunci],
    });
    expect(Number(logRes.rows[0]?.total ?? 0)).toBe(1);

    const statusSis1 = await cekStatusKunciSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      tokenPerangkatA,
    );
    expect(statusSis1.isTerkunci).toBe(false);

    // Guru reset perangkat sis-1.
    const idPesertaSis1 = `ups-${idJadwalKunci}-sis-1`;
    const resetRes = await resetPerangkatPesertaGuru(
      client,
      "guru-1",
      idJadwalKunci,
      idPesertaSis1,
    );
    expect(resetRes.jumlahResetPerangkat).toBe(1);

    // Setelah reset, akses tanpa cookie mengembalikan perluIkatPerangkat: true tanpa soal.
    const tanpaCookie = await muatRuangUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      null,
    );
    expect(tanpaCookie.perluIkatPerangkat).toBe(true);
    expect(tanpaCookie.butir).toHaveLength(0);

    // Perangkat B memanggil mulaiUjianSiswa -> mengikat perangkat B & dapat mengerjakan.
    await mulaiUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      null,
      tokenPerangkatB,
    );
    const ruangB = await muatRuangUjianSiswa(
      client,
      "sis-1",
      "rmb-7a",
      idJadwalKunci,
      tokenPerangkatB,
    );
    expect(ruangB.perluIkatPerangkat).toBe(false);
    expect(ruangB.butir.length).toBe(2);

    // Perangkat A lama kini tertolak 409.
    await expect(
      muatRuangUjianSiswa(
        client,
        "sis-1",
        "rmb-7a",
        idJadwalKunci,
        tokenPerangkatA,
      ),
    ).rejects.toMatchObject({ status: 409, code: "PERANGKAT_BERBEDA" });
  });

  test("mode auto_kumpul langsung memfinalisasi peserta saat mencapai batas pelanggaran", async () => {
    const pktObj = await buatPaketUjian(client, "guru-1", {
      idMapel: "map-mat",
      judul: "Paket PG Auto Kumpul",
    });
    const pgObj = await buatButirUjian(client, "guru-1", pktObj.idPaket, {
      tipe: "pg",
      pertanyaanTeks: "2 x 5 = ?",
      opsi: [
        { kunci: "A", teks: "10" },
        { kunci: "B", teks: "12" },
      ],
      kunci: { jawaban: "A" },
      bobotPoin: 10,
    });

    const { jadwalIds } = await buatJadwalUjianGuru(client, "guru-1", {
      idPaket: pktObj.idPaket,
      rombelIds: ["rmb-7a"],
      idJenis: "jns-uh",
      namaPenilaian: "UH Auto Kumpul",
      tanggalNilai: "2026-12-08",
      bobotPenilaian: 20,
      mulaiWib: "2020-01-01T00:00",
      selesaiWib: "2099-12-31T23:59",
      durasiMenit: 60,
      nilaiMaks: 100,
      kkm: 75,
      acakSoal: false,
      acakOpsi: false,
      pakaiToken: false,
      modeHasil: "skor_saja",
      terbitkanLangsung: true,
      modeKeamanan: "ketat",
      batasPelanggaran: 1,
      aksiPelanggaran: "auto_kumpul",
    });
    const idJdw = jadwalIds[0] ?? "";

    await mulaiUjianSiswa(
      client,
      "sis-2",
      "rmb-7a",
      idJdw,
      null,
      tokenPerangkatC,
    );
    await simpanJawabanSiswa(
      client,
      "sis-2",
      "rmb-7a",
      idJdw,
      { items: [{ idButir: pgObj.idButir, pilihanPg: "A" }] },
      tokenPerangkatC,
    );

    const hasil = await catatPelanggaranSiswa(client, {
      idSiswa: "sis-2",
      idRombel: "rmb-7a",
      idJadwal: idJdw,
      jenis: "keluar_fullscreen",
      tokenPerangkat: tokenPerangkatC,
    });
    expect(hasil.statusKoreksi).toBe("Selesai");
    expect(hasil.skorAkhir).toBe(100);
    expect(hasil.isTerkunci).toBe(false);

    const nilaiRes = await client.execute({
      sql: "SELECT skor FROM nilai_siswa WHERE id_siswa = 'sis-2' LIMIT 1;",
    });
    expect(Number(nilaiRes.rows[0]?.skor ?? 0)).toBe(100);
  });

  test("keputusan D-3: setelah peserta mulai, hanya boleh melonggarkan dan menolak pengetatan", async () => {
    // Pengetatan batasPelanggaran (2 -> 1) ditolak.
    await expect(
      ubahJadwalUjianGuru(client, "guru-1", idJadwalKunci, {
        batasPelanggaran: 1,
      }),
    ).rejects.toMatchObject({
      status: 400,
      code: "KEAMANAN_TIDAK_BISA_DIPERKETAT",
    });

    // Pelonggaran batasPelanggaran (2 -> 5) & matikan wajibFullscreen diterima.
    const dilonggarkan = await ubahJadwalUjianGuru(
      client,
      "guru-1",
      idJadwalKunci,
      {
        batasPelanggaran: 5,
        wajibFullscreen: false,
      },
    );
    expect(dilonggarkan.batasPelanggaran).toBe(5);
    expect(dilonggarkan.wajibFullscreen).toBe(false);

    // Pengetatan ulang (nyalakan wajibFullscreen lagi) ditolak.
    await expect(
      ubahJadwalUjianGuru(client, "guru-1", idJadwalKunci, {
        wajibFullscreen: true,
      }),
    ).rejects.toMatchObject({
      status: 400,
      code: "KEAMANAN_TIDAK_BISA_DIPERKETAT",
    });

    // Pengetatan aksiPelanggaran (kunci_pengawas -> auto_kumpul) ditolak.
    await expect(
      ubahJadwalUjianGuru(client, "guru-1", idJadwalKunci, {
        aksiPelanggaran: "auto_kumpul",
      }),
    ).rejects.toMatchObject({
      status: 400,
      code: "KEAMANAN_TIDAK_BISA_DIPERKETAT",
    });
  });

  test("remedial mewarisi pengaturan keamanan jadwal induk", async () => {
    const { idJadwal: idRem } = await buatRemedialUjianGuru(client, "guru-1", {
      idJadwalInduk: idJadwalKunci,
      idPaket,
      kebijakanRemedial: "maks_kkm",
      mulaiWib: "2026-12-09T08:00",
      selesaiWib: "2026-12-09T10:00",
      durasiMenit: 45,
      acakSoal: true,
      acakOpsi: true,
      pakaiToken: false,
      modeHasil: "skor_saja",
      terbitkanLangsung: false,
    });
    const dataRem = await muatDataPengawasanGuru(client, "guru-1", idRem);
    expect(dataRem.jadwal.modeKeamanan).toBe("ketat");
    expect(dataRem.jadwal.batasPelanggaran).toBe(5);
    expect(dataRem.jadwal.kunciPerangkat).toBe(true);
  });

  test("panel pengawasan guru, paksa kumpul, dan isolasi akses lintas guru/siswa", async () => {
    const pengawasan = await muatDataPengawasanGuru(
      client,
      "guru-1",
      idJadwalKunci,
    );
    expect(pengawasan.ringkasan.totalPeserta).toBe(3);
    expect(pengawasan.ringkasan.sedangMengerjakan).toBe(1);
    const sis1 = pengawasan.peserta.find((p) => p.idSiswa === "sis-1");
    expect(sis1?.logPelanggaran.length).toBeGreaterThanOrEqual(3);

    const paksa = await paksaKumpulPesertaGuru(
      client,
      "guru-1",
      idJadwalKunci,
      `ups-${idJadwalKunci}-sis-1`,
    );
    expect(paksa.statusKoreksi).toBe("Menunggu_Uraian");

    // Guru lain tidak boleh mengawasi atau membuka kunci jadwal milik guru-1.
    await expect(
      muatDataPengawasanGuru(client, "guru-2", idJadwalKunci),
    ).rejects.toBeInstanceOf(UjianError);

    await expect(
      bukaKunciPesertaGuru(client, "guru-2", idJadwalKunci, {
        idPeserta: `ups-${idJadwalKunci}-sis-1`,
        mode: "reset_nol",
      }),
    ).rejects.toBeInstanceOf(UjianError);

    // Siswa rombel lain ditolak mencatat pelanggaran di jadwal rmb-7a.
    await expect(
      catatPelanggaranSiswa(client, {
        idSiswa: "sis-4",
        idRombel: "rmb-7b",
        idJadwal: idJadwalKunci,
        jenis: "pindah_tab",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
