import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { type Client, createClient } from "@libsql/client";
import {
  bacaRaporTerpublikasiSiswa,
  cekIzinSiswaLihatRapor,
} from "./portal-rapor";

let client: Client;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE akademik_unit (
      id_unit TEXT PRIMARY KEY,
      nama_unit TEXT NOT NULL,
      jenjang TEXT
    );
    CREATE TABLE akademik_rombel (
      id_rombel TEXT PRIMARY KEY,
      nama_rombel TEXT NOT NULL,
      id_unit TEXT
    );
    CREATE TABLE siswa_data (
      id_siswa TEXT PRIMARY KEY,
      id_rombel TEXT NOT NULL,
      nama_lengkap TEXT NOT NULL
    );
    CREATE TABLE penilaian_config (
      id_config TEXT PRIMARY KEY,
      id_unit TEXT NOT NULL,
      izinkan_siswa_lihat_rapor INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE rapor_snapshot (
      id_snapshot TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      versi INTEGER NOT NULL,
      status TEXT NOT NULL,
      payload_version INTEGER NOT NULL DEFAULT 2,
      payload_json TEXT NOT NULL,
      sha256_hash TEXT NOT NULL,
      dibekukan_oleh TEXT NOT NULL,
      dibekukan_at TEXT NOT NULL,
      dipublikasikan_oleh TEXT,
      dipublikasikan_at TEXT
    );
  `);
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  await client.executeMultiple(`
    DELETE FROM rapor_snapshot;
    DELETE FROM penilaian_config;
    DELETE FROM siswa_data;
    DELETE FROM akademik_rombel;
    DELETE FROM akademik_unit;

    INSERT INTO akademik_unit (id_unit, nama_unit, jenjang) VALUES ('u1', 'SMA Kemal', 'SMA');
    INSERT INTO akademik_rombel (id_rombel, nama_rombel, id_unit) VALUES ('r1', 'X-A', 'u1');
    INSERT INTO siswa_data (id_siswa, id_rombel, nama_lengkap) VALUES
      ('s1', 'r1', 'Ani'),
      ('s2', 'r1', 'Budi');
    INSERT INTO penilaian_config (id_config, id_unit, izinkan_siswa_lihat_rapor)
    VALUES ('cfg-u1', 'u1', 0);
  `);
});

describe("Portal Rapor web-public (isolasi siswa & status publikasi)", () => {
  test("hanya membaca snapshot Dipublikasikan dan mengisolasi 1 siswa", async () => {
    const payload = JSON.stringify({
      payload_version: 2,
      id_tahun_ajaran: "ta-2026",
      nama_tahun: "2026/2027",
      semester: "Ganjil",
      jenjang: "SMA",
      sekolah: { company_name: "SMA Kemal" },
      config: {},
      rombel: { id_rombel: "r1", nama_rombel: "X-A", tingkat: 10 },
      siswa: [
        { id_siswa: "s1", nis: "101", nisn: "0123456789", nama_lengkap: "Ani" },
        {
          id_siswa: "s2",
          nis: "102",
          nisn: "9876543210",
          nama_lengkap: "Budi",
        },
      ],
      mapel: [{ id_mapel: "m1", nama_mapel: "Matematika", kelompok: "Wajib" }],
      nilai_mapel: [
        {
          id_mapel: "m1",
          id_siswa: "s1",
          nilai_akhir: 90,
          predikat: "Sangat Baik",
        },
        { id_mapel: "m1", id_siswa: "s2", nilai_akhir: 75, predikat: "Cukup" },
      ],
    });

    await client.execute({
      sql: `INSERT INTO rapor_snapshot VALUES
        ('snap-draft', 'ta-2026', 'Ganjil', 'r1', 1, 'Dibekukan', 2, ?, 'hash1', 'admin', '2026-12-14 09:00:00', NULL, NULL),
        ('snap-pub', 'ta-2026', 'Ganjil', 'r1', 2, 'Dipublikasikan', 2, ?, 'hash2', 'admin', '2026-12-14 10:00:00', 'admin', '2026-12-14 10:05:00');`,
      args: [payload, payload],
    });

    const listS1 = await bacaRaporTerpublikasiSiswa(client, "s1");
    expect(listS1).toHaveLength(1);
    expect(listS1[0]?.versi).toBe(2);
    expect(listS1[0]?.siswa).toHaveLength(1);
    expect(listS1[0]?.siswa[0]?.id_siswa).toBe("s1");
    expect(listS1[0]?.nilai_mapel).toHaveLength(1);
    expect(JSON.stringify(listS1[0])).not.toContain("Budi");
    expect(JSON.stringify(listS1[0])).not.toContain("9876543210");
  });

  test("sakelar izinkan_siswa_lihat_rapor default nonaktif dan aktif bila 1", async () => {
    expect(await cekIzinSiswaLihatRapor(client, "s1")).toBe(false);
    await client.execute(
      "UPDATE penilaian_config SET izinkan_siswa_lihat_rapor = 1 WHERE id_unit = 'u1';",
    );
    expect(await cekIzinSiswaLihatRapor(client, "s1")).toBe(true);
  });
});
