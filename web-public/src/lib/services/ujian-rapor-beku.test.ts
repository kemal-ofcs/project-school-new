import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { sinkronNilaiPesertaKeBukuNilai } from "./ujian-jadwal";

let client: Client;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE setting_gex_system (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE ujian_jadwal (
      id_jadwal TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_penilaian TEXT,
      id_jadwal_induk TEXT,
      kebijakan_remedial TEXT,
      nilai_maks INTEGER NOT NULL DEFAULT 100,
      kkm INTEGER NOT NULL DEFAULT 75,
      created_at TEXT
    );
    CREATE TABLE ujian_peserta (
      id_peserta TEXT PRIMARY KEY,
      id_jadwal TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      status_koreksi TEXT NOT NULL,
      skor_akhir REAL,
      disinkron_nilai_at TEXT
    );
    CREATE TABLE nilai_penilaian (id_penilaian TEXT PRIMARY KEY);
    CREATE TABLE nilai_siswa (
      id_nilai TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      skor REAL,
      keterangan TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE rapor_snapshot (
      id_snapshot TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      status TEXT NOT NULL
    );

    INSERT INTO ujian_jadwal VALUES ('jdw-1', 'ta-1', 'Genap', 'rmb-1', 'pnl-ujn-jdw-1', NULL, NULL, 100, 75, NULL);
    INSERT INTO ujian_peserta VALUES ('pes-1', 'jdw-1', 'sis-1', 'Selesai', 88, NULL);
    INSERT INTO nilai_penilaian VALUES ('pnl-ujn-jdw-1');
    INSERT INTO rapor_snapshot VALUES ('rps-1', 'ta-1', 'Genap', 'rmb-1', 'Dibekukan');
  `);
});

afterAll(() => {
  client.close();
});

describe("sinkronNilaiPesertaKeBukuNilai vs Rapor Beku", () => {
  test("menolak sinkronisasi skor ujian jika rombel sudah dibekukan", async () => {
    const res = await sinkronNilaiPesertaKeBukuNilai(client, "pes-1");
    expect(res.tersinkron).toBe(false);
    expect(res.alasan).toContain("Rapor Beku");
    const rows = await client.execute("SELECT COUNT(*) AS c FROM nilai_siswa;");
    expect(Number(rows.rows[0]?.c ?? 0)).toBe(0);
  });
});
