import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { hashPasswordValue } from "@/lib/auth/password";
import {
  autentikasiSiswa,
  bacaSesiSiswa,
  cabutSesiSiswa,
  cekSkemaPortalSiswa,
  terbitkanSesiSiswa,
} from "./siswa-auth";

let client: Client;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE akademik_rombel (
      id_rombel TEXT PRIMARY KEY,
      tingkat INTEGER NOT NULL,
      nama_rombel TEXT NOT NULL
    );
    CREATE TABLE master_data (
      id_unik TEXT PRIMARY KEY,
      unit TEXT
    );
    CREATE TABLE siswa_data (
      id_siswa TEXT PRIMARY KEY,
      nis TEXT,
      nisn TEXT,
      nama_lengkap TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aktif'
    );
    CREATE TABLE wali_kredensial (
      id_siswa TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      changed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE siswa_kredensial (
      id_siswa TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      changed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE siswa_portal_session (
      session_id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      id_siswa TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT,
      user_agent_hash TEXT
    );
  `);
});

beforeEach(async () => {
  await client.executeMultiple(`
    DELETE FROM siswa_portal_session;
    DELETE FROM siswa_kredensial;
    DELETE FROM wali_kredensial;
    DELETE FROM siswa_data;
    DELETE FROM master_data;
    DELETE FROM akademik_rombel;
  `);

  const passUjian = await hashPasswordValue("UJIAN12345");
  const passWali = await hashPasswordValue("WALISANDI9");

  await client.executeMultiple(`
    INSERT INTO akademik_rombel VALUES ('R-1', 7, 'VII-A');
    INSERT INTO master_data VALUES ('S-1', 'SMP'), ('S-2', 'SMP');
    INSERT INTO siswa_data VALUES
      ('S-1', '1001', '001001', 'Budi Siswa', 'R-1', 'Aktif'),
      ('S-2', '1002', '001002', 'Siti Lulus', 'R-1', 'Lulus'),
      ('S-3', '1003', '001003', 'Ani Tanpa Akun', 'R-1', 'Aktif'),
      ('S-4', '1004', '001004', 'Dodi Keluar', 'R-1', 'Drop Out');
  `);
  await client.execute({
    sql: `INSERT INTO siswa_kredensial VALUES ('S-1', ?, NULL, datetime('now'), datetime('now'));`,
    args: [passUjian],
  });
  await client.execute({
    sql: `INSERT INTO wali_kredensial VALUES ('S-1', ?, NULL, datetime('now'), datetime('now'));`,
    args: [passWali],
  });
  await client.execute({
    sql: `INSERT INTO siswa_kredensial VALUES ('S-2', ?, NULL, datetime('now'), datetime('now'));`,
    args: [passUjian],
  });
  await client.execute({
    sql: `INSERT INTO siswa_kredensial VALUES ('S-4', ?, NULL, datetime('now'), datetime('now'));`,
    args: [passUjian],
  });
});

afterAll(() => client.close());

describe("Autentikasi Portal Ujian Siswa", () => {
  test("cekSkemaPortalSiswa lolos bila tabel tersedia", async () => {
    await expect(cekSkemaPortalSiswa(client)).resolves.toBeUndefined();
  });

  test("siswa aktif masuk dengan NIS atau NISN dan sandi ujian, terisolasi dari wali_kredensial", async () => {
    const okNis = await autentikasiSiswa(client, "1001", "UJIAN12345");
    expect(okNis.sukses).toBe(true);
    expect(okNis.idSiswa).toBe("S-1");

    const okNisn = await autentikasiSiswa(client, "001001", "UJIAN12345");
    expect(okNisn.sukses).toBe(true);

    // Password milik akun wali TIDAK boleh bisa dipakai di /siswa
    const pakaiSandiWali = await autentikasiSiswa(client, "1001", "WALISANDI9");
    expect(pakaiSandiWali.sukses).toBe(false);
  });

  test("siswa lulus boleh masuk mode arsip read-only; DO/keluar atau tanpa akun ditolak", async () => {
    const alumni = await autentikasiSiswa(client, "1002", "UJIAN12345");
    expect(alumni.sukses).toBe(true);
    const { token: tokenAlumni } = await terbitkanSesiSiswa(
      client,
      "S-2",
      "Chrome",
    );
    const sesiAlumni = await bacaSesiSiswa(client, tokenAlumni);
    expect(sesiAlumni?.modeArsip).toBe(true);
    expect(sesiAlumni?.statusSiswa).toBe("Lulus");

    const dropOut = await autentikasiSiswa(client, "1004", "UJIAN12345");
    expect(dropOut.sukses).toBe(false);

    const tanpaAkun = await autentikasiSiswa(client, "1003", "UJIAN12345");
    expect(tanpaAkun.sukses).toBe(false);
  });

  test("terbitkanSesiSiswa, bacaSesiSiswa, dan cabutSesiSiswa", async () => {
    const { token } = await terbitkanSesiSiswa(client, "S-1", "Chrome");
    const sesi = await bacaSesiSiswa(client, token);
    expect(sesi?.idSiswa).toBe("S-1");
    expect(sesi?.rombel).toBe("Kelas 7 - VII-A");

    await cabutSesiSiswa(client, token);
    expect(await bacaSesiSiswa(client, token)).toBeNull();
  });
});
