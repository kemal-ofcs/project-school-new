import * as readline from "node:readline";
import { createClient } from "@libsql/client";
import {
  hashPassword,
  validatePasswordStrength,
} from "../src/lib/auth/password";
import { resolveServerDatabaseConfig } from "../src/lib/server/database-config";

const NAIKKAN_RBAC_REVISION_SQL = `INSERT INTO setting_gex_system (key, value) VALUES ('rbac_revision', '2')
  ON CONFLICT(key) DO UPDATE SET
    value = CAST(CAST(COALESCE(setting_gex_system.value, '1') AS INTEGER) + 1 AS TEXT);`;

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer.trim()));
  });
}

async function main() {
  console.log("\n========================================================");
  console.log("      MANAJEMEN SEKOLAH — PEMULIHAN AKUN SUPERADMIN     ");
  console.log("========================================================\n");

  let dbUrl = (
    process.env.KOS_DATABASE_URL ??
    process.env.TURSO_DATABASE_URL ??
    process.env.SPPG_DATABASE_URL
  )?.trim();
  let authToken = (
    process.env.KOS_DATABASE_AUTH_TOKEN ??
    process.env.TURSO_AUTH_TOKEN ??
    process.env.SPPG_DATABASE_AUTH_TOKEN
  )?.trim();

  if (!dbUrl) {
    dbUrl = await ask(
      "Masukkan URL Database (contoh: libsql://db-name.turso.io): ",
    );
  }

  if (!dbUrl) {
    console.error("Error: URL Database wajib diisi.");
    rl.close();
    process.exit(1);
  }

  if (!authToken && !dbUrl.startsWith("file:")) {
    authToken = await ask(
      "Masukkan Auth Token Database (kosongkan bila LAN tanpa token): ",
    );
  }

  const resolved = resolveServerDatabaseConfig({
    ...process.env,
    KOS_DATABASE_URL: dbUrl,
    KOS_DATABASE_AUTH_TOKEN: authToken,
  });

  const client = createClient({
    url: resolved.url,
    authToken: resolved.authToken,
  });

  try {
    console.log("\nMenghubungkan ke database...");
    const operators = await client.execute(
      `SELECT m.id, m.kode_operator, m.nama_operator, m.username, m.role, m.status, 
              COALESCE(r.is_superadmin, 0) as is_superadmin
       FROM master_operator m
       LEFT JOIN app_role r ON m.role_id = r.id;`,
    );

    console.log("\nDaftar Akun Operator yang Terdaftar:");
    console.table(
      operators.rows.map((row) => ({
        ID: row.id,
        Kode: row.kode_operator,
        Nama: row.nama_operator,
        Username: row.username,
        Role: row.role,
        Superadmin: Number(row.is_superadmin) === 1 ? "Ya" : "Bukan",
        Status: row.status,
      })),
    );

    console.log("\nPilih tindakan:");
    console.log("1. Reset Password Akun (Ganti password langsung)");
    console.log(
      "2. Hapus Akun Superadmin (Buka kembali wizard Aktivasi Superadmin bila belum punya riwayat reset)",
    );
    console.log(
      "3. Buka Kunci Login / Reset Rate Limit (Hapus blokir 5x salah password)",
    );
    console.log("4. Keluar");

    const choice = await ask("\nMasukkan pilihan (1/2/3/4): ");

    if (choice === "1") {
      const username = await ask(
        "Masukkan Username akun yang ingin di-reset: ",
      );
      const newPassword = await ask(
        "Masukkan Password baru (min. 12 karakter): ",
      );

      const strengthError = validatePasswordStrength(newPassword);
      if (strengthError) {
        console.error(`\nError: ${strengthError}`);
        return;
      }

      const found = await client.execute({
        sql: "SELECT id, username FROM master_operator WHERE LOWER(username) = LOWER(?) LIMIT 1;",
        args: [username],
      });
      const target = found.rows[0];
      if (!target) {
        console.error(`\nAkun dengan username '${username}' tidak ditemukan.`);
        return;
      }
      const targetId = Number(target.id);
      const passwordHash = await hashPassword(newPassword);
      const cekPortalGuru = await client.execute(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'guru_portal_session') AS ada;",
      );
      const adaPortalGuru = Number(cekPortalGuru.rows[0]?.ada ?? 0) === 1;
      await client.batch(
        [
          {
            sql: "UPDATE master_operator SET password_hash = ?, status = 'Aktif', updated_at = datetime('now') WHERE id = ?;",
            args: [passwordHash, targetId],
          },
          {
            sql: "UPDATE app_session SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), revoked_reason = 'cli-password-reset' WHERE operator_id = ? AND revoked_at IS NULL;",
            args: [targetId],
          },
          ...(adaPortalGuru
            ? [
                {
                  sql: "UPDATE guru_portal_session SET revoked_at = datetime('now'), revoked_reason = 'cli-password-reset' WHERE operator_id = ? AND revoked_at IS NULL;",
                  args: [targetId],
                },
              ]
            : []),
          { sql: NAIKKAN_RBAC_REVISION_SQL, args: [] },
          { sql: "DELETE FROM auth_login_rate_limit;", args: [] },
        ],
        "write",
      );
      console.log(
        `\nSukses: Password untuk user '${String(target.username)}' berhasil diubah, seluruh sesi dicabut, dan rate limit dibersihkan.`,
      );
      console.log(
        "Silakan login kembali di aplikasi menggunakan password baru.",
      );
    } else if (choice === "2") {
      const username = await ask(
        "Masukkan Username Superadmin yang ingin dihapus: ",
      );
      const found = await client.execute({
        sql: `
          SELECT m.id, m.username, COALESCE(r.is_superadmin, 0) AS is_superadmin
          FROM master_operator m
          JOIN app_role r ON r.id = m.role_id
          WHERE LOWER(m.username) = LOWER(?) AND r.is_superadmin = 1
          LIMIT 1;
        `,
        args: [username],
      });
      const target = found.rows[0];
      if (!target) {
        console.error(
          `\nAkun Superadmin dengan username '${username}' tidak ditemukan.`,
        );
        return;
      }
      const targetId = Number(target.id);
      // Aturan 23: tolak penghapusan selama riwayat reset password masih ada
      // supaya foto bukti verifikasi tidak ikut musnah oleh ON DELETE CASCADE.
      const resetHistory = await client.execute({
        sql: "SELECT COUNT(*) AS total FROM password_reset_request WHERE operator_id = ?;",
        args: [targetId],
      });
      if (Number(resetHistory.rows[0]?.total ?? 0) > 0) {
        console.error(
          "\nError: Akun Superadmin ini memiliki riwayat pengajuan reset password beserta foto verifikasinya. Hapus riwayat itu lebih dulu di halaman Riwayat Reset Password, atau gunakan pilihan 1 untuk reset password.",
        );
        return;
      }

      const confirm = await ask(
        `Yakin ingin menghapus Superadmin '${String(target.username)}'? (y/n): `,
      );

      if (confirm.toLowerCase() === "y") {
        const cekPortalGuru = await client.execute(
          "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'guru_portal_session') AS ada;",
        );
        const adaPortalGuru = Number(cekPortalGuru.rows[0]?.ada ?? 0) === 1;
        await client.batch(
          [
            {
              sql: "UPDATE app_session SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), revoked_reason = 'cli-superadmin-deleted' WHERE operator_id = ? AND revoked_at IS NULL;",
              args: [targetId],
            },
            ...(adaPortalGuru
              ? [
                  {
                    sql: "UPDATE guru_portal_session SET revoked_at = datetime('now'), revoked_reason = 'cli-superadmin-deleted' WHERE operator_id = ? AND revoked_at IS NULL;",
                    args: [targetId],
                  },
                ]
              : []),
            {
              sql: "DELETE FROM master_operator WHERE id = ?;",
              args: [targetId],
            },
            {
              // Buka kembali klaim bootstrap hanya bila tidak ada lagi Superadmin
              // aktif yang tersisa (temuan A2-27).
              sql: `
                DELETE FROM app_bootstrap_state
                WHERE bootstrap_key = 'superadmin'
                  AND NOT EXISTS (
                    SELECT 1 FROM master_operator m
                    JOIN app_role r ON r.id = m.role_id
                    WHERE m.status = 'Aktif' AND r.is_superadmin = 1
                  );
              `,
              args: [],
            },
            { sql: NAIKKAN_RBAC_REVISION_SQL, args: [] },
            { sql: "DELETE FROM auth_login_rate_limit;", args: [] },
          ],
          "write",
        );
        console.log(
          `\nSukses: Akun Superadmin '${String(target.username)}' berhasil dihapus.`,
        );
        console.log(
          "Bila tidak ada Superadmin aktif tersisa, wizard 'Aktivasi Superadmin Baru' akan terbuka kembali.",
        );
      } else {
        console.log("\nPenghapusan dibatalkan.");
      }
    } else if (choice === "3") {
      await client.execute("DELETE FROM auth_login_rate_limit;");
      console.log(
        "\nSukses: Seluruh rate limit login berhasil dibersihkan. Anda dapat mencoba login kembali.",
      );
    } else {
      console.log("\nKeluar.");
    }
  } catch (error) {
    console.error("\nTerjadi kesalahan koneksi atau eksekusi database:", error);
  } finally {
    client.close();
    rl.close();
  }
}

main();
