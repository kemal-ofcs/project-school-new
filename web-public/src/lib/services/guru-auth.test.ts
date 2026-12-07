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
import { generateTotp, generateTotpSecret } from "@/lib/security/totp";
import {
  autentikasiGuru,
  bacaSesiGuru,
  cabutSesiGuru,
  cekSkemaPortalGuru,
  terbitkanSesiGuru,
} from "./guru-auth";

let client: Client;

async function sha256Hex(v: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(v),
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE app_role (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_key TEXT UNIQUE NOT NULL,
      nama_role TEXT NOT NULL,
      is_superadmin INTEGER NOT NULL DEFAULT 0,
      require_totp INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Aktif'
    );
    CREATE TABLE master_operator (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kode_operator TEXT UNIQUE NOT NULL,
      nama_operator TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Operator',
      role_id INTEGER NOT NULL,
      email TEXT,
      id_karyawan TEXT,
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_recovery_codes TEXT,
      totp_last_step INTEGER,
      status TEXT DEFAULT 'Aktif'
    );
    CREATE TABLE master_data (
      id_unik TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      status_aktif TEXT DEFAULT 'Aktif',
      unit TEXT
    );
    CREATE TABLE guru_data (
      id_guru TEXT PRIMARY KEY,
      nip TEXT
    );
    CREATE TABLE guru_portal_session (
      session_id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      operator_id INTEGER NOT NULL,
      id_guru TEXT NOT NULL,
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
    DELETE FROM guru_portal_session;
    DELETE FROM guru_data;
    DELETE FROM master_data;
    DELETE FROM master_operator;
    DELETE FROM app_role;
  `);

  const passHash = await hashPasswordValue("RahasiaGuru123!");
  await client.executeMultiple(`
    INSERT INTO app_role (id, role_key, nama_role, require_totp, status)
    VALUES (1, 'guru', 'Guru Mapel', 0, 'Aktif'),
           (2, 'guru_2fa', 'Guru 2FA', 1, 'Aktif');
    INSERT INTO master_data (id_unik, nama, status_aktif, unit)
    VALUES ('G-1', 'Budi Guru, S.Pd', 'Aktif', 'SMP'),
           ('G-2', 'Siti Nonaktif', 'Nonaktif', 'SMP');
    INSERT INTO guru_data (id_guru, nip)
    VALUES ('G-1', '198501012010011001'),
           ('G-2', '198601012010011002');
  `);
  await client.execute({
    sql: `INSERT INTO master_operator (id, kode_operator, nama_operator, username, password_hash, role_id, email, id_karyawan, status)
          VALUES (10, 'OP-G1', 'Budi Guru', 'budi.guru', ?, 1, 'budi@sekolah.sch.id', 'G-1', 'Aktif'),
                 (11, 'OP-STAF', 'Staf TU', 'staf.tu', ?, 1, 'staf@sekolah.sch.id', NULL, 'Aktif');`,
    args: [passHash, passHash],
  });
});

afterAll(() => client.close());

describe("Autentikasi Portal Guru (web-public)", () => {
  test("cekSkemaPortalGuru lolos bila tabel guru_portal_session tersedia", async () => {
    await expect(cekSkemaPortalGuru(client)).resolves.toBeUndefined();
  });

  test("login dengan username atau email berhasil dan menerbitkan sesi", async () => {
    const res1 = await autentikasiGuru(client, "budi.guru", "RahasiaGuru123!");
    expect(res1.status).toBe("sukses");
    if (res1.status === "sukses") {
      expect(res1.idGuru).toBe("G-1");
      const { token } = await terbitkanSesiGuru(
        client,
        res1.operatorId,
        res1.idGuru,
        "Mozilla",
      );
      const sesi = await bacaSesiGuru(client, token);
      expect(sesi?.idGuru).toBe("G-1");
      expect(sesi?.namaGuru).toBe("Budi Guru, S.Pd");

      // Menjadikan operator nonaktif menggugurkan sesi seketika
      await client.execute(
        "UPDATE master_operator SET status = 'Nonaktif' WHERE id = 10;",
      );
      expect(await bacaSesiGuru(client, token)).toBeNull();
    }

    // Login dengan email juga didukung
    await client.execute(
      "UPDATE master_operator SET status = 'Aktif' WHERE id = 10;",
    );
    const res2 = await autentikasiGuru(
      client,
      "BUDI@SEKOLAH.SCH.ID",
      "RahasiaGuru123!",
    );
    expect(res2.status).toBe("sukses");
  });

  test("password salah dan akun operator tanpa tautan guru ditolak", async () => {
    const salah = await autentikasiGuru(client, "budi.guru", "Salah123!");
    expect(salah.status).toBe("gagal");

    const nonGuru = await autentikasiGuru(client, "staf.tu", "RahasiaGuru123!");
    expect(nonGuru.status).toBe("bukan_guru");
  });

  test("TOTP wajib bila aktif, mencegah replay langkah yang sama, dan mendukung recovery code", async () => {
    const secret = generateTotpSecret();
    const recHash = await sha256Hex("ABCD1234");
    await client.execute({
      sql: `UPDATE master_operator
               SET totp_enabled = 1, totp_secret = ?, totp_recovery_codes = ?
             WHERE id = 10;`,
      args: [secret, JSON.stringify([recHash])],
    });

    const perlu = await autentikasiGuru(client, "budi.guru", "RahasiaGuru123!");
    expect(perlu.status).toBe("perlu_totp");

    const waktu = await client.execute(
      "SELECT CAST(strftime('%s', 'now') AS INTEGER) AS now;",
    );
    const kode = await generateTotp(secret, Number(waktu.rows[0]?.now));

    const ok = await autentikasiGuru(
      client,
      "budi.guru",
      "RahasiaGuru123!",
      kode,
    );
    expect(ok.status).toBe("sukses");

    // Replay kode pada langkah waktu yang sama harus ditolak
    const replay = await autentikasiGuru(
      client,
      "budi.guru",
      "RahasiaGuru123!",
      kode,
    );
    expect(replay.status).toBe("totp_salah");

    // Recovery code sekali pakai berhasil lalu hangus
    const recOk = await autentikasiGuru(
      client,
      "budi.guru",
      "RahasiaGuru123!",
      "abcd-1234",
    );
    expect(recOk.status).toBe("sukses");

    const recReplay = await autentikasiGuru(
      client,
      "budi.guru",
      "RahasiaGuru123!",
      "abcd-1234",
    );
    expect(recReplay.status).toBe("totp_salah");
  });

  test("cabutSesiGuru mengakhiri sesi dengan logout", async () => {
    const { token } = await terbitkanSesiGuru(client, 10, "G-1", null);
    expect(await bacaSesiGuru(client, token)).not.toBeNull();
    await cabutSesiGuru(client, token);
    expect(await bacaSesiGuru(client, token)).toBeNull();
  });

  test("bacaSesiGuru menolak sesi bila role mewajibkan TOTP namun operator belum mengaktifkannya", async () => {
    const { token } = await terbitkanSesiGuru(client, 10, "G-1", null);
    expect(await bacaSesiGuru(client, token)).not.toBeNull();

    await client.execute("UPDATE app_role SET require_totp = 1 WHERE id = 1;");
    await client.execute(
      "UPDATE master_operator SET totp_enabled = 0 WHERE id = 10;",
    );
    expect(await bacaSesiGuru(client, token)).toBeNull();

    await client.execute("UPDATE app_role SET require_totp = 0 WHERE id = 1;");
  });

  test("periksaBatasKanonic menolak sebelum verifikasi sandi bila operator dibatasi", async () => {
    const res = await autentikasiGuru(
      client,
      "budi@sekolah.sch.id",
      "SandiSalah",
      undefined,
      {
        periksaBatasKanonic: async () => ({
          diizinkan: false,
          cobaLagiDetik: 120,
        }),
      },
    );
    expect(res.status).toBe("dibatasi");
  });
});
