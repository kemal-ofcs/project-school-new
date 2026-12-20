import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

mock.module("server-only", () => ({}));

const testDirectory = mkdtempSync(join(tmpdir(), "kos-transition-web-"));
process.env.KOS_DATABASE_URL = `file:${join(testDirectory, "test.db")}`;
delete process.env.KOS_DATABASE_AUTH_TOKEN;
delete process.env.KOS_DATABASE_PROVIDER;
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.SPPG_DATABASE_URL;
delete process.env.SPPG_DATABASE_AUTH_TOKEN;

const { hashPassword } = await import("@/lib/auth/password");
const { db, ensureDbInitialized } = await import("@/lib/db");
const {
  cloneAcademicStructure,
  executeAcademicTransition,
  getStudentClassHistory,
  previewAcademicTransition,
  rollbackAcademicTransition,
} = await import("./transition");

describe("academic transition service (in-memory)", () => {
  afterAll(() => {
    db.close();
    try {
      rmSync(testDirectory, { recursive: true, force: true });
    } catch {
      // Abaikan EBUSY pelepasan berkas WAL SQLite di Windows saat proses selesai.
    }
  });

  const actor = {
    id: 9901,
    username: "super_transisi",
    namaOperator: "Super Transisi",
  };
  const password = "PasswordKuat123!";

  beforeEach(async () => {
    await ensureDbInitialized();
    const passHash = await hashPassword(password);

    await db.batch(
      [
        "DELETE FROM akademik_transisi_batch;",
        "DELETE FROM siswa_riwayat_rombel WHERE id_siswa LIKE 't_sis_%';",
        "DELETE FROM wali_otp WHERE subjek_id LIKE 't_sis_%';",
        "DELETE FROM wali_session WHERE id_siswa LIKE 't_sis_%';",
        "DELETE FROM siswa_portal_session WHERE id_siswa LIKE 't_sis_%';",
        "DELETE FROM keu_keringanan WHERE id_siswa LIKE 't_sis_%';",
        "DELETE FROM presensi_mapel WHERE id_tahun_ajaran IN ('t_ta_2026', 't_ta_2027');",
        "DELETE FROM siswa_data WHERE id_siswa LIKE 't_sis_%';",
        "DELETE FROM master_data WHERE id_unik LIKE 't_sis_%';",
        "DELETE FROM akademik_rombel WHERE id_tahun_ajaran IN ('t_ta_2026', 't_ta_2027');",
        "DELETE FROM akademik_unit WHERE id_unit = 't_unit_sma';",
        "DELETE FROM akademik_tahun_ajaran WHERE id_tahun_ajaran IN ('t_ta_2026', 't_ta_2027');",
        "DELETE FROM master_operator WHERE id = 9901;",
      ],
      "write",
    );

    await db.batch(
      [
        {
          sql: `INSERT INTO master_operator (
                  id, kode_operator, nama_operator, username, password_hash,
                  role, role_id, status, totp_enabled
                ) VALUES (9901, 'OP-T99', 'Super Transisi', 'super_transisi', ?,
                  'Admin', (SELECT id FROM app_role WHERE is_superadmin = 1 LIMIT 1), 'Aktif', 0);`,
          args: [passHash],
        },
        {
          sql: `INSERT INTO akademik_tahun_ajaran (
                  id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai,
                  is_aktif, created_at, updated_at
                ) VALUES
                  ('t_ta_2026', '2026/2027', 'Genap', '2027-01-04', '2027-06-20', 0, datetime('now'), datetime('now')),
                  ('t_ta_2027', '2027/2028', 'Ganjil', '2027-07-12', '2027-12-20', 0, datetime('now'), datetime('now'));`,
          args: [],
        },
        {
          sql: `INSERT INTO akademik_unit (
                  id_unit, nama_unit, keterangan, urutan, status_aktif, jenjang, created_at, updated_at
                ) VALUES ('t_unit_sma', 'SMA Uji', '', 99, 1, 'SMA', datetime('now'), datetime('now'));`,
          args: [],
        },
        {
          sql: `INSERT INTO akademik_rombel (
                  id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif, id_unit
                ) VALUES
                  ('t_rmb_10a', 't_ta_2026', 10, 'X A', 36, 1, 't_unit_sma'),
                  ('t_rmb_12a', 't_ta_2026', 12, 'XII A', 36, 1, 't_unit_sma'),
                  ('t_rmb_11a_next', 't_ta_2027', 11, 'XI A', 36, 1, 't_unit_sma');`,
          args: [],
        },
        {
          sql: `INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif, jenis_personil)
                VALUES
                  ('t_sis_naik', 'TSIS1', 'Siswa Naik', 'X A', 1, 'Aktif', 'SISWA'),
                  ('t_sis_lulus', 'TSIS2', 'Siswa Lulus', 'XII A', 1, 'Aktif', 'SISWA'),
                  ('t_sis_do', 'TSIS3', 'Siswa DO', 'X A', 1, 'Aktif', 'SISWA');`,
          args: [],
        },
        {
          sql: `INSERT INTO siswa_data (
                  id_siswa, nis, nama_lengkap, jenis_kelamin, id_rombel, angkatan, status, created_at, updated_at
                ) VALUES
                  ('t_sis_naik', '9001', 'Siswa Naik', 'L', 't_rmb_10a', 2026, 'Aktif', datetime('now'), datetime('now')),
                  ('t_sis_lulus', '9002', 'Siswa Lulus', 'P', 't_rmb_12a', 2024, 'Aktif', datetime('now'), datetime('now')),
                  ('t_sis_do', '9003', 'Siswa DO', 'L', 't_rmb_10a', 2026, 'Aktif', datetime('now'), datetime('now'));`,
          args: [],
        },
        {
          sql: `INSERT INTO siswa_portal_session (session_id, token_hash, id_siswa, created_at, expires_at, last_seen_at)
                VALUES
                  ('t_sp_lulus', 'hash_lulus_1', 't_sis_lulus', datetime('now'), datetime('now', '+1 day'), datetime('now')),
                  ('t_sp_do', 'hash_do_1', 't_sis_do', datetime('now'), datetime('now', '+1 day'), datetime('now'));`,
          args: [],
        },
        {
          sql: `INSERT INTO wali_session (session_id, token_hash, id_siswa, no_whatsapp_wali, created_at, expires_at, last_seen_at)
                VALUES
                  ('t_ws_do', 'hash_ws_do_1', 't_sis_do', '628123456789', datetime('now'), datetime('now', '+1 day'), datetime('now'));`,
          args: [],
        },
      ],
      "write",
    );
  });

  test("clone, preview, execute (revoke DO / keep Lulus), idempotency, dan rollback", async () => {
    const cloneRes = await cloneAcademicStructure(
      {
        id_tahun_asal: "t_ta_2026",
        id_tahun_tujuan: "t_ta_2027",
        mode: "ganti_tahun",
        salin_wali_kelas: true,
        salin_guru_mapel: false,
        salin_jadwal: false,
      },
      actor,
    );
    expect(cloneRes.rombel_dibuat).toBe(2);

    const preview = await previewAcademicTransition({
      id_tahun_asal: "t_ta_2026",
      id_tahun_tujuan: "t_ta_2027",
      mode: "ganti_tahun",
    });
    expect(preview.items.length).toBe(3);

    const siswaNaik = preview.items.find((i) => i.id_siswa === "t_sis_naik");
    const siswaLulus = preview.items.find((i) => i.id_siswa === "t_sis_lulus");
    expect(siswaNaik?.aksi_default).toBe("naik_kelas");
    expect(siswaNaik?.id_rombel_tujuan_default).toBe("t_rmb_11a_next");
    expect(siswaLulus?.aksi_default).toBe("lulus");

    const execPayload = {
      id_batch: "tbatch_12345678",
      mode: "ganti_tahun" as const,
      id_tahun_asal: "t_ta_2026",
      id_tahun_tujuan: "t_ta_2027",
      items: [
        {
          id_siswa: "t_sis_naik",
          aksi: "naik_kelas" as const,
          id_rombel_tujuan: "t_rmb_11a_next",
        },
        { id_siswa: "t_sis_lulus", aksi: "lulus" as const },
        { id_siswa: "t_sis_do", aksi: "drop_out" as const, alasan: "DO Uji" },
      ],
      konfirmasi_frasa: "TRANSISI 2027/2028",
      ack_preflight_warnings: true,
      reauth_password: password,
      aktifkan_tahun_tujuan: false,
    };

    const execRes = await executeAcademicTransition(execPayload, actor);
    expect(execRes.sukses).toBe(true);
    expect(execRes.idempotent).toBe(false);

    // Idempotent retry
    const retryRes = await executeAcademicTransition(execPayload, actor);
    expect(retryRes.idempotent).toBe(true);

    // Verify portal sessions: DO revoked, Lulus kept for Mode Arsip Read-Only
    const sessRes = await db.execute(
      "SELECT session_id, revoked_at FROM siswa_portal_session WHERE id_siswa IN ('t_sis_lulus', 't_sis_do');",
    );
    const byId = new Map(
      sessRes.rows.map((r) => [String(r.session_id), r.revoked_at]),
    );
    expect(byId.get("t_sp_lulus")).toBeNull();
    expect(byId.get("t_sp_do")).not.toBeNull();

    // Verify student history recorded
    const historyNaik = await getStudentClassHistory("t_sis_naik");
    expect(historyNaik.length).toBeGreaterThanOrEqual(2);

    // Rollback succeeds when no new attendance/grades exist
    const rbRes = await rollbackAcademicTransition(
      {
        id_batch: "tbatch_12345678",
        alasan_batal: "Koreksi uji rollback",
        konfirmasi_frasa: "BATAL TBATCH_1",
        reauth_password: password,
      },
      actor,
    );
    expect(rbRes.status).toBe("Dibatalkan");

    const restored = await db.execute(
      "SELECT id_rombel, status FROM siswa_data WHERE id_siswa = 't_sis_naik';",
    );
    expect(String(restored.rows[0]?.id_rombel)).toBe("t_rmb_10a");
    expect(String(restored.rows[0]?.status)).toBe("Aktif");
  });
});
