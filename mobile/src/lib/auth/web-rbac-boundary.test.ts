import { describe, expect, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  consumeLoginAttempt,
  recordLoginFailure,
  refundLoginAttempt,
} from "@/lib/auth/login-rate-limit";
import type { OperatorUser } from "@/lib/auth/operator-user";
import {
  AuthorizationError,
  assertActorPermission,
} from "@/lib/auth/permission-assertion";
import { isSameOriginRequest } from "@/lib/auth/request-origin";
import {
  createSessionRecord,
  readSessionRecord,
} from "@/lib/auth/session-store";
import { WEB_SESSION_TTL_SECONDS } from "@/lib/auth/web-session";
import { initDatabaseSchema } from "@/lib/db-schema";
import { editOperator } from "@/lib/operators/operator-admin";
import { replaceRolePermissions } from "@/lib/rbac/role-admin";

interface Fixture {
  client: Client;
  superadmin: OperatorUser;
  admin: OperatorUser;
}

async function createFixture(): Promise<Fixture> {
  const client = createClient({ url: "file::memory:" });
  await initDatabaseSchema(client);
  const roles = await client.execute(
    "SELECT id, role_key, nama_role, is_superadmin FROM app_role;",
  );
  const superRole = roles.rows.find((row) => row.role_key === "superadmin");
  const adminRole = roles.rows.find((row) => row.role_key === "admin");
  if (!superRole || !adminRole) throw new Error("Fixture role tidak tersedia.");
  await client.execute({
    sql: `
      INSERT INTO master_operator (
        kode_operator, nama_operator, username, email, no_hp,
        password_hash, role, role_id, status
      ) VALUES
        ('SPD_TEST', 'Superadmin Test', 'super-test', 'super-test@sppg.id', '+6281200000001', 'unused', 'Operator', ?, 'Aktif'),
        ('ADM_TEST', 'Admin Test', 'admin-test', 'admin-test@sppg.id', '+6281200000002', 'unused', 'Admin', ?, 'Aktif');
    `,
    args: [Number(superRole.id), Number(adminRole.id)],
  });
  const operators = await client.execute(
    "SELECT id, kode_operator, role_id FROM master_operator ORDER BY id;",
  );
  const superRow = operators.rows.find(
    (row) => row.kode_operator === "SPD_TEST",
  );
  const adminRow = operators.rows.find(
    (row) => row.kode_operator === "ADM_TEST",
  );
  if (!superRow || !adminRow) throw new Error("Fixture operator gagal dibuat.");

  return {
    client,
    superadmin: {
      id: Number(superRow.id),
      kode_operator: "SPD_TEST",
      nama_operator: "Superadmin Test",
      username: "super-test",
      role: String(superRole.nama_role),
      roleId: Number(superRow.role_id),
      roleKey: "superadmin",
      isSuperadmin: true,
      permissions: ["operators.view", "operators.manage", "roles.manage"],
      permissionRevision: 1,
    },
    admin: {
      id: Number(adminRow.id),
      kode_operator: "ADM_TEST",
      nama_operator: "Admin Test",
      username: "admin-test",
      role: String(adminRole.nama_role),
      roleId: Number(adminRow.role_id),
      roleKey: "admin",
      isSuperadmin: false,
      permissions: ["home.view"],
      permissionRevision: 1,
    },
  };
}

describe("Web RBAC trusted boundary", () => {
  test("direct call guest dan role tanpa permission ditolak", () => {
    expect(() => assertActorPermission(null, "operators.view", true)).toThrow(
      AuthorizationError,
    );
    try {
      assertActorPermission(null, "operators.view", true);
    } catch (error) {
      expect((error as AuthorizationError).status).toBe(401);
    }

    const admin: OperatorUser = {
      id: 9,
      kode_operator: "ADM009",
      nama_operator: "Admin",
      username: "admin9",
      role: "Admin",
      roleId: 2,
      roleKey: "admin",
      isSuperadmin: false,
      permissions: ["home.view"],
      permissionRevision: 1,
    };
    expect(() =>
      assertActorPermission(admin, "operators.manage", true),
    ).toThrow(AuthorizationError);
    try {
      assertActorPermission(admin, "operators.manage", true);
    } catch (error) {
      expect((error as AuthorizationError).status).toBe(403);
    }
  });

  test("origin publik tetap valid saat URL internal memakai localhost", () => {
    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/operators", {
          headers: {
            origin: "https://absensi.example.com",
            host: "localhost:3000",
            "x-forwarded-host": "absensi.example.com",
            "x-forwarded-proto": "https",
          },
        }),
      ),
    ).toBe(true);

    expect(
      isSameOriginRequest(
        new Request("http://localhost:3000/api/operators", {
          headers: {
            origin: "https://evil.example",
            "x-forwarded-host": "absensi.example.com",
            "x-forwarded-proto": "https",
          },
        }),
      ),
    ).toBe(false);

    expect(
      isSameOriginRequest(new Request("http://localhost:3000/api/operators")),
    ).toBe(false);

    // Temuan A2-34: downgrade skema http:// ke endpoint https:// tanpa
    // X-Forwarded-Proto wajib ditolak.
    expect(
      isSameOriginRequest(
        new Request("https://absensi.example.com/api/operators", {
          headers: {
            origin: "http://absensi.example.com",
            host: "absensi.example.com",
          },
        }),
      ),
    ).toBe(false);
  });

  test("session kedaluwarsa dan operator nonaktif tidak dapat dipakai", async () => {
    const { client, admin } = await createFixture();
    try {
      const now = new Date("2026-08-09T00:00:00.000Z");
      const expired = await createSessionRecord(client, admin, "test", now);
      expect(
        await readSessionRecord(
          client,
          expired.token,
          new Date(now.getTime() + WEB_SESSION_TTL_SECONDS * 1_000 + 1),
        ),
      ).toBeNull();

      const active = await createSessionRecord(client, admin, "test", now);
      await client.execute({
        sql: "UPDATE master_operator SET status = 'Nonaktif' WHERE id = ?;",
        args: [admin.id],
      });
      expect(await readSessionRecord(client, active.token, now)).toBeNull();
    } finally {
      client.close();
    }
  });

  test("Superadmin aktif terakhir tidak dapat diturunkan", async () => {
    const { client, superadmin, admin } = await createFixture();
    try {
      await expect(
        editOperator(client, admin.id, superadmin.id, {
          kodeOperator: superadmin.kode_operator,
          name: superadmin.nama_operator,
          username: superadmin.username,
          email: "super-test@sppg.id",
          noHp: "+6281200000001",
          password: "",
          roleId: admin.roleId,
          status: "Aktif",
        }),
      ).rejects.toThrow("Superadmin aktif terakhir");
    } finally {
      client.close();
    }
  });

  test("perubahan permission mencabut session role terkait", async () => {
    const { client, superadmin, admin } = await createFixture();
    try {
      const session = await createSessionRecord(client, admin, "test");
      await replaceRolePermissions(client, superadmin.id, admin.roleId, [
        "home.view",
      ]);
      expect(await readSessionRecord(client, session.token)).toBeNull();
      const audit = await client.execute({
        sql: "SELECT COUNT(*) AS total FROM role_permission_audit WHERE role_id = ?;",
        args: [admin.roleId],
      });
      expect(Number(audit.rows[0]?.total)).toBeGreaterThan(0);
    } finally {
      client.close();
    }
  });

  test("lima kegagalan login mengaktifkan rate limit persisten", async () => {
    const { client } = await createFixture();
    try {
      const now = new Date("2026-08-09T01:00:00.000Z");
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await recordLoginFailure(client, "203.0.113.10", "unknown-user", now);
      }
      const result = await checkLoginRateLimit(
        client,
        "203.0.113.10",
        "unknown-user",
        now,
      );
      expect(result.allowed).toBe(false);
      expect(result.retryAfterSeconds).toBeGreaterThan(0);
    } finally {
      client.close();
    }
  });

  test("reservasi login atomik menolak percobaan setelah batas", async () => {
    const { client } = await createFixture();
    try {
      const now = new Date("2026-08-09T01:00:00.000Z");
      const results = [];
      for (let attempt = 0; attempt < 6; attempt += 1) {
        results.push(
          await consumeLoginAttempt(
            client,
            "203.0.113.11",
            "parallel-user",
            now,
          ),
        );
      }
      expect(results.slice(0, 5).every((result) => result.allowed)).toBe(true);
      expect(results[5]?.allowed).toBe(false);
    } finally {
      client.close();
    }
  });

  // Temuan T-25: tebakan ke satu akun yang disebar ke banyak alamat.
  test("satu akun terblokir lintas alamat setelah 20 percobaan", async () => {
    const { client } = await createFixture();
    try {
      const now = new Date("2026-08-09T01:00:00.000Z");
      const results = [];
      for (let attempt = 0; attempt < 21; attempt += 1) {
        results.push(
          await consumeLoginAttempt(
            client,
            `198.51.100.${attempt}`,
            "target-user",
            now,
          ),
        );
      }
      expect(results.slice(0, 20).every((result) => result.allowed)).toBe(true);
      expect(results[20]?.allowed).toBe(false);
    } finally {
      client.close();
    }
  });

  // Temuan T-25: login sukses tidak menghapus jejak gagal dari alamat yang sama.
  test("login sukses hanya mengembalikan satu jatah alamat", async () => {
    const { client } = await createFixture();
    try {
      const now = new Date("2026-08-09T01:00:00.000Z");
      const alamat = "203.0.113.12";
      for (let target = 0; target < 10; target += 1) {
        await consumeLoginAttempt(client, alamat, `korban-${target}`, now);
        await consumeLoginAttempt(client, alamat, "akun-sendiri", now);
        await clearLoginFailures(client, alamat, "akun-sendiri");
      }
      const berikutnya = await consumeLoginAttempt(
        client,
        alamat,
        "korban-baru",
        now,
      );
      expect(berikutnya.allowed).toBe(false);
    } finally {
      client.close();
    }
  });

  // Temuan A2-33: sesi aktif ditolak begitu role mewajibkan 2FA sementara akun
  // belum mengaktifkannya.
  test("sesi aktif ditolak ketika role mewajibkan 2FA dan akun belum aktif 2FA", async () => {
    const { client, admin } = await createFixture();
    try {
      const now = new Date("2026-08-09T00:00:00.000Z");
      const session = await createSessionRecord(client, admin, "test", now);
      expect(
        await readSessionRecord(client, session.token, now),
      ).not.toBeNull();
      await client.execute({
        sql: "UPDATE app_role SET require_totp = 1 WHERE id = ?;",
        args: [admin.roleId],
      });
      expect(await readSessionRecord(client, session.token, now)).toBeNull();
    } finally {
      client.close();
    }
  });

  // Temuan A2-31: 2FA langkah 1 tidak menyisakan residu IP, bucket langkah
  // tanpa identifier tidak memblokir lintas IP, dan clearLoginFailures melepas
  // blocked_until saat hitungan IP kembali di bawah batas.
  test("refundLoginAttempt, skipAccountBucket, dan reset blocked_until bekerja bersih", async () => {
    const { client } = await createFixture();
    try {
      const now = new Date("2026-08-09T02:00:00.000Z");
      const alamat = "203.0.113.55";
      for (let i = 0; i < 12; i += 1) {
        const res = await consumeLoginAttempt(
          client,
          alamat,
          `user2fa-${i}`,
          now,
        );
        expect(res.allowed).toBe(true);
        await refundLoginAttempt(client, alamat, `user2fa-${i}`);
      }
      expect(
        (await checkLoginRateLimit(client, alamat, "user-baru", now)).allowed,
      ).toBe(true);

      for (let i = 0; i < 21; i += 1) {
        const res = await consumeLoginAttempt(
          client,
          `198.51.100.${i}`,
          "reset:verify",
          now,
          { skipAccountBucket: true },
        );
        expect(res.allowed).toBe(true);
      }

      const ipPenuh = "203.0.113.88";
      for (let i = 0; i < 9; i += 1) {
        await consumeLoginAttempt(client, ipPenuh, `salah-${i}`, now);
      }
      const kesepuluh = await consumeLoginAttempt(
        client,
        ipPenuh,
        "benar",
        now,
      );
      expect(kesepuluh.allowed).toBe(true);
      await clearLoginFailures(client, ipPenuh, "benar");
      expect(
        (await checkLoginRateLimit(client, ipPenuh, "akun-lain", now)).allowed,
      ).toBe(true);
    } finally {
      client.close();
    }
  });
});
