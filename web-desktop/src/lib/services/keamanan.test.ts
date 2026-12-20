import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";

mock.module("server-only", () => ({}));

const { initDatabaseSchema } = await import("@/lib/db-schema");
const { runDatabaseMigrations } = await import("@/lib/db-migrations");
const {
  applyCanaryLockoutPenalty,
  checkLoginRateLimit,
  clearTotpFailures,
  recordTotpFailure,
} = await import("@/lib/auth/login-rate-limit");
const {
  addCanaryAccount,
  appendSecurityLogFile,
  assertNotCanaryUsername,
  catatKejadianKeamanan,
  deleteCanaryAccount,
  emitStructuredSecurityLog,
  getKeamananPanel,
  isCanaryUsername,
  toggleCanaryAccount,
} = await import("./keamanan");

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0";
const client: Client = createClient({ url: "file::memory:" });

beforeAll(async () => {
  await initDatabaseSchema(client);
  await runDatabaseMigrations(client);
  await client.execute(
    "INSERT INTO app_role (id, role_key, nama_role, is_superadmin, status, created_at, updated_at) VALUES (99, 'uji_role', 'Uji Role', 0, 'Aktif', datetime('now'), datetime('now'));",
  );
  await client.execute(
    "INSERT INTO master_operator (id, kode_operator, nama_operator, username, password_hash, role, role_id, status) VALUES (99, 'OP99', 'Operator Asli', 'op_asli', 'pbkdf2-sha256$100000$AAAA$AAAA', 'Operator', 99, 'Aktif');",
  );
}, 60_000);

beforeEach(async () => {
  await client.batch(
    [
      "DELETE FROM app_security_canary;",
      "DELETE FROM keamanan_log_kejadian;",
      "DELETE FROM notifikasi_telegram;",
      "DELETE FROM app_telegram_setting;",
      "DELETE FROM auth_login_rate_limit;",
    ],
    "write",
  );
  await client.batch(
    [
      {
        sql: "INSERT INTO app_telegram_setting (kunci, nilai) VALUES ('aktif', '1');",
        args: [],
      },
      {
        sql: "INSERT INTO app_telegram_setting (kunci, nilai) VALUES ('bot_token', ?);",
        args: [TOKEN],
      },
      {
        sql: "INSERT INTO app_telegram_setting (kunci, nilai) VALUES ('grup:keamanan', '-100999');",
        args: [],
      },
      {
        sql: "INSERT INTO app_telegram_setting (kunci, nilai) VALUES ('kirim:keamanan_canary', '1');",
        args: [],
      },
      {
        sql: "INSERT INTO app_telegram_setting (kunci, nilai) VALUES ('kirim:keamanan_brute_force', '1');",
        args: [],
      },
      {
        sql: "INSERT INTO app_telegram_setting (kunci, nilai) VALUES ('aktif_sejak', datetime('now', '-1 hour'));",
        args: [],
      },
    ],
    "write",
  );
});

afterAll(() => {
  client.close();
});

describe("layanan keamanan & Canary", () => {
  test("anti salah kunci: tolak username operator sebagai Canary dan sebaliknya", async () => {
    await expect(
      addCanaryAccount(client, {
        username: "OP_ASLI",
        catatan: "Uji",
        dibuatOleh: "superadmin",
      }),
    ).rejects.toThrow("sudah terdaftar sebagai akun operator");

    await addCanaryAccount(client, {
      username: "Admin_DB",
      catatan: "Umpan",
      dibuatOleh: "superadmin",
    });
    expect(await isCanaryUsername(client, "  admin_db ")).toBe(true);
    await expect(assertNotCanaryUsername(client, "ADMIN_DB")).rejects.toThrow(
      "akun jebakan (Canary)",
    );
  });

  test("batas maksimal 5 username Canary aktif", async () => {
    for (let i = 1; i <= 5; i++) {
      await addCanaryAccount(client, {
        username: `trap_${i}`,
        catatan: `Umpan ${i}`,
        dibuatOleh: "superadmin",
      });
    }
    await expect(
      addCanaryAccount(client, {
        username: "trap_6",
        catatan: "Kelebihan",
        dibuatOleh: "superadmin",
      }),
    ).rejects.toThrow("Maksimal 5 username Canary aktif");

    await toggleCanaryAccount(client, "trap_5", false);
    expect(await isCanaryUsername(client, "trap_5")).toBe(false);

    await addCanaryAccount(client, {
      username: "trap_6",
      catatan: "Pengganti",
      dibuatOleh: "superadmin",
    });
    const panel = await getKeamananPanel(client);
    expect(panel.canary.filter((c) => c.aktif)).toHaveLength(5);

    await deleteCanaryAccount(client, "trap_6");
    expect(await isCanaryUsername(client, "trap_6")).toBe(false);
  });

  test("Silent Trap: lockout 60 menit + anti-flood 15 menit (20 percobaan -> 1 pesan Telegram)", async () => {
    await addCanaryAccount(client, {
      username: "root",
      catatan: "Umpan utama",
      dibuatOleh: "superadmin",
    });

    const now = new Date("2026-12-21T03:00:00Z");
    const epoch = Math.floor(now.getTime() / 1_000);
    await applyCanaryLockoutPenalty(client, "203.0.113.5", "root", now);
    const rate = await checkLoginRateLimit(client, "203.0.113.5", "root", now);
    expect(rate.allowed).toBe(false);
    expect(rate.retryAfterSeconds).toBeGreaterThanOrEqual(3599);

    const fetchAsli = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response('{"ok":true,"result":{}}', {
        status: 200,
      })) as unknown as typeof fetch;
    try {
      for (let i = 0; i < 20; i++) {
        await catatKejadianKeamanan(
          client,
          {
            jenis: "keamanan_canary",
            tingkat: "kritis",
            usernameTarget: "root",
            ipKlien: "203.0.113.5",
            jalur: "web_login",
            ringkasan: "Percobaan login ke akun jebakan (Canary).",
          },
          { epochDetik: epoch + i * 10, tungguKirim: true },
        );
      }
    } finally {
      globalThis.fetch = fetchAsli;
    }

    const notif = await client.execute(
      "SELECT id_notifikasi, kejadian, isi_pesan FROM notifikasi_telegram;",
    );
    expect(notif.rows).toHaveLength(1);
    expect(notif.rows[0]?.kejadian).toBe("keamanan_canary");
    expect(String(notif.rows[0]?.isi_pesan)).not.toContain(TOKEN);

    const logs = await client.execute(
      "SELECT COUNT(*) AS n FROM keamanan_log_kejadian WHERE jenis = 'keamanan_canary';",
    );
    expect(Number(logs.rows[0]?.n)).toBe(20);
  });

  test("penghitung gagal 2FA dan log terstruktur JSON bebas password", async () => {
    expect(await recordTotpFailure(client, "10.0.0.1", "admin")).toBe(1);
    expect(await recordTotpFailure(client, "10.0.0.1", "admin")).toBe(2);
    expect(await recordTotpFailure(client, "10.0.0.1", "admin")).toBe(3);
    await clearTotpFailures(client, "10.0.0.1", "admin");
    expect(await recordTotpFailure(client, "10.0.0.1", "admin")).toBe(1);

    const warnAsli = console.warn;
    const emitted: string[] = [];
    console.warn = (...args: unknown[]) => emitted.push(args.join(" "));
    try {
      emitStructuredSecurityLog("SECURITY_CANARY", {
        ip: "198.51.100.7",
        jalur: "web_login",
        username: "Root",
      });
    } finally {
      console.warn = warnAsli;
    }
    expect(emitted).toHaveLength(1);
    const parsed = JSON.parse(emitted[0] ?? "{}") as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual([
      "event",
      "ip",
      "jalur",
      "ts",
      "username",
    ]);
    expect(parsed.event).toBe("SECURITY_CANARY");
    expect(parsed.username).toBe("root");
  });

  test("tulis dan rotasi berkas log keamanan JSONL via KOS_SECURITY_LOG_FILE", () => {
    const dir = mkdtempSync(join(tmpdir(), "kos-sec-log-"));
    const logPath = join(dir, "security.jsonl");
    const envLama = process.env.KOS_SECURITY_LOG_FILE;
    const warnAsli = console.warn;
    console.warn = () => {};
    process.env.KOS_SECURITY_LOG_FILE = logPath;
    try {
      emitStructuredSecurityLog("SECURITY_BRUTEFORCE", {
        ip: "198.51.100.9",
        jalur: "web_login",
        username: "AdminUji",
      });
      const isi = readFileSync(logPath, "utf8").trim().split("\n");
      expect(isi).toHaveLength(1);
      const obj = JSON.parse(isi[0] ?? "{}") as Record<string, unknown>;
      expect(obj.event).toBe("SECURITY_BRUTEFORCE");
      expect(obj.ip).toBe("198.51.100.9");
      expect(obj.username).toBe("adminuji");

      appendSecurityLogFile(logPath, JSON.stringify({ event: "ROTATE" }), 10);
      const rotated = readFileSync(`${logPath}.1`, "utf8").trim();
      expect(JSON.parse(rotated).event).toBe("SECURITY_BRUTEFORCE");
      const current = readFileSync(logPath, "utf8").trim();
      expect(JSON.parse(current).event).toBe("ROTATE");
    } finally {
      console.warn = warnAsli;
      if (envLama === undefined) {
        delete process.env.KOS_SECURITY_LOG_FILE;
      } else {
        process.env.KOS_SECURITY_LOG_FILE = envLama;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
