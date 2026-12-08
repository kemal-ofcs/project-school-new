import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { muatKonteksAkademikGuru } from "./guru-data";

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
    CREATE TABLE siswa_data (
      id_siswa TEXT PRIMARY KEY,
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

    INSERT INTO akademik_tahun_ajaran VALUES
      ('TA-2026', '2026/2027', 'Ganjil', 1),
      ('TA-2025', '2025/2026', 'Genap', 0);
    INSERT INTO akademik_rombel VALUES
      ('R-7A', 'TA-2026', 7, 'VII-A', 1),
      ('R-7B', 'TA-2026', 7, 'VII-B', 1),
      ('R-LAMA', 'TA-2025', 7, 'VII-A', 1);
    INSERT INTO akademik_mapel VALUES
      ('M-MTK', 'MTK', 'Matematika', 75, 1);
    INSERT INTO akademik_guru_mapel VALUES
      ('P-1', 'TA-2026', 'R-7A', 'M-MTK', 'G-1'),
      ('P-2', 'TA-2026', 'R-7B', 'M-MTK', 'G-1'),
      ('P-3', 'TA-2025', 'R-LAMA', 'M-MTK', 'G-1');
    INSERT INTO siswa_data VALUES
      ('S-1', 'R-7A', 'Aktif'),
      ('S-2', 'R-7A', 'Aktif'),
      ('S-3', 'R-7B', 'Aktif'),
      ('S-4', 'R-7B', 'Keluar');
    INSERT INTO nilai_jenis VALUES
      ('jns-uh', 'Ulangan Harian', 30, 1, 1),
      ('jns-uas', 'UAS', 70, 2, 1),
      ('jns-off', 'Nonaktif', 0, 3, 0);
  `);
});

afterAll(() => client.close());

describe("Konteks Akademik Guru", () => {
  test("memuat penugasan aktif, riwayat, ringkasan siswa unik, dan jenis nilai aktif", async () => {
    const ctx = await muatKonteksAkademikGuru(client, "G-1");
    expect(ctx.tahunAktif?.namaTahun).toBe("2026/2027");
    expect(ctx.penugasanAktif).toHaveLength(2);
    expect(ctx.penugasanAktif[0]?.namaUnit).toBeNull();
    expect(ctx.penugasanRiwayat).toHaveLength(1);
    expect(ctx.ringkasan.totalMapelAktif).toBe(1);
    expect(ctx.ringkasan.totalRombelAktif).toBe(2);
    expect(ctx.ringkasan.totalSiswaAktif).toBe(3);
    expect(ctx.jenisNilai.map((j) => j.nama)).toEqual([
      "Ulangan Harian",
      "UAS",
    ]);
  });

  test("guru tanpa penugasan mengembalikan daftar kosong", async () => {
    const ctx = await muatKonteksAkademikGuru(client, "G-KOSONG");
    expect(ctx.penugasanAktif).toHaveLength(0);
    expect(ctx.ringkasan.totalSiswaAktif).toBe(0);
  });

  test("memuat namaUnit saat tabel akademik_unit dan id_unit tersedia", async () => {
    const dbUnit = createClient({ url: "file::memory:" });
    try {
      await dbUnit.executeMultiple(`
        CREATE TABLE akademik_tahun_ajaran (
          id_tahun_ajaran TEXT PRIMARY KEY,
          nama_tahun TEXT NOT NULL,
          semester TEXT NOT NULL,
          is_aktif INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE akademik_unit (
          id_unit TEXT PRIMARY KEY,
          nama_unit TEXT NOT NULL
        );
        CREATE TABLE akademik_rombel (
          id_rombel TEXT PRIMARY KEY,
          id_tahun_ajaran TEXT NOT NULL,
          tingkat INTEGER NOT NULL,
          nama_rombel TEXT NOT NULL,
          id_unit TEXT,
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
        CREATE TABLE siswa_data (
          id_siswa TEXT PRIMARY KEY,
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
        INSERT INTO akademik_tahun_ajaran VALUES ('TA-1', '2026/2027', 'Ganjil', 1);
        INSERT INTO akademik_unit VALUES ('U-SMP', 'SMP');
        INSERT INTO akademik_rombel VALUES ('R-7A', 'TA-1', 7, '7 A', 'U-SMP', 1);
        INSERT INTO akademik_mapel VALUES ('M-1', 'MTK', 'Matematika', 75, 1);
        INSERT INTO akademik_guru_mapel VALUES ('P-1', 'TA-1', 'R-7A', 'M-1', 'G-1');
      `);

      const ctx = await muatKonteksAkademikGuru(dbUnit, "G-1");
      expect(ctx.penugasanAktif).toHaveLength(1);
      expect(ctx.penugasanAktif[0]?.namaUnit).toBe("SMP");
    } finally {
      dbUnit.close();
    }
  });
});
