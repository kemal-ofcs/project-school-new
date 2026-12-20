import type { Client } from "@libsql/client";
import { BRANDING } from "@/lib/constants/branding";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  SUPERADMIN_ONLY_PERMISSIONS,
} from "@/lib/rbac/catalog";
import { AKUN_BAWAAN, SEED_AKUN_SQL } from "@/lib/validations/accounting";
import {
  SQL_BUANG_BERKAS_PMB_TERPINDAH,
  SQL_PINDAH_BERKAS_PMB,
} from "@/lib/validations/berkas-sekolah";
import {
  ALASAN_BAWAAN,
  SEED_ALASAN_SQL,
  seedAlasanArgs,
} from "@/lib/validations/hr-keluar";
import { seedKinerja } from "@/lib/validations/hr-kinerja";
import {
  JENIS_BAWAAN,
  SEED_JENIS_SQL as SEED_JENIS_PENGAJUAN_SQL,
  seedJenisArgs,
} from "@/lib/validations/hr-pengajuan";
import { SEED_JENIS_REIMBURSE_SQL } from "@/lib/validations/hr-reimburse";
import { MIGRASI_ORGANISASI_SQL } from "@/lib/validations/hris";
import {
  JENIS_NILAI_BAWAAN,
  SEED_JENIS_SQL,
} from "@/lib/validations/nilai-akhir";
import { SQL_SALIN_DAPODIK_PMB } from "@/lib/validations/siswa-dapodik";
import TARIF_PAYROLL_BAWAAN from "@/lib/validations/tarif-payroll-bawaan.json";
import {
  BANK_BAWAAN,
  SEED_BANK_SQL,
  seedBankArgs,
} from "@/lib/validations/transfer";

const RBAC_MIGRATION_VERSION = 1;
const WEB_SESSION_MIGRATION_VERSION = 2;
const LOGIN_RATE_LIMIT_MIGRATION_VERSION = 3;
const OPERATIONAL_SYNC_MIGRATION_VERSION = 4;
const OFFLINE_IMPORT_MIGRATION_VERSION = 5;
const OPERATIONAL_COLUMNS_MIGRATION_VERSION = 6;
const HOLIDAY_MIGRATION_VERSION = 7;
const COMPANY_PROFILE_AND_TEMPLATE_MIGRATION_VERSION = 8;
const TWO_TIER_SECURITY_MIGRATION_VERSION = 9;
const PAYROLL_MIGRATION_VERSION = 10;
const OPERATOR_CONTACT_AND_RESET_MIGRATION_VERSION = 11;
const TWO_FACTOR_MIGRATION_VERSION = 12;
const SCAN_SECURITY_MIGRATION_VERSION = 13;
const HOLIDAY_WHITELIST_MIGRATION_VERSION = 14;
const PASSWORD_RECOVERY_MIGRATION_VERSION = 15;
const ACADEMIC_FOUNDATION_MIGRATION_VERSION = 16;
const ACADEMIC_UNIQUE_RELAXATION_MIGRATION_VERSION = 17;
const CLASS_ATTENDANCE_MIGRATION_VERSION = 18;
const TEACHING_JOURNAL_AND_LEDGER_MIGRATION_VERSION = 19;
const PHASE_4_MIGRATION_VERSION = 20;
const SHIFT_TIME_RULES_MIGRATION_VERSION = 21;
const TEACHING_JP_RATE_MIGRATION_VERSION = 22;
const LESSON_PERIOD_MIGRATION_VERSION = 23;
const TEACHING_SCHEDULE_MIGRATION_VERSION = 24;
const PER_JP_ALLOWANCE_MIGRATION_VERSION = 25;
const PMB_MIGRATION_VERSION = 26;
const WALI_PORTAL_MIGRATION_VERSION = 27;
const GRADES_MIGRATION_VERSION = 28;
const ACADEMIC_UNIT_MIGRATION_VERSION = 29;
const WALI_KREDENSIAL_MIGRATION_VERSION = 30;
const CMS_LANDING_PAGE_MIGRATION_VERSION = 31;
const PERSONNEL_PHOTO_MIGRATION_VERSION = 32;
const EMPLOYEE_IDENTITY_HISTORY_MIGRATION_VERSION = 33;
const WA_SEND_CLAIM_MIGRATION_VERSION = 34;
const INVENTORY_MIGRATION_VERSION = 35;
const UKS_MIGRATION_VERSION = 36;
const INVENTORY_UNIT_MIGRATION_VERSION = 37;
const FACE_VERIFICATION_MIGRATION_VERSION = 38;
const ACCOUNTING_MIGRATION_VERSION = 39;
const EMPLOYEE_LOAN_MIGRATION_VERSION = 40;
const STUDENT_BILLING_MIGRATION_VERSION = 41;
const STUDENT_PAYMENT_MIGRATION_VERSION = 42;
const GRADE_TYPE_MIGRATION_VERSION = 43;
const WA_BILLING_REMINDER_MIGRATION_VERSION = 44;
const BOOK_CLOSING_MIGRATION_VERSION = 45;
const BOOK_CLOSING_DECISION_MIGRATION_VERSION = 46;
const WA_BOOK_CLOSING_MIGRATION_VERSION = 47;
const CONTENT_IMAGE_MIGRATION_VERSION = 48;
const PMB_DAPODIK_MIGRATION_VERSION = 49;
const SHIFT_WORK_DAYS_MIGRATION_VERSION = 50;
const PAYROLL_RAPEL_MIGRATION_VERSION = 51;
const PMB_PAYMENT_MIGRATION_VERSION = 52;
const INVENTORY_COLUMN_MIGRATION_VERSION = 53;
const INVENTORY_COLUMN_DELETE_MIGRATION_VERSION = 54;
const INVENTORY_DECIMAL_MIGRATION_VERSION = 55;
const PERSONNEL_EMAIL_MIGRATION_VERSION = 56;
const STUDENT_DAPODIK_MIGRATION_VERSION = 57;
const PMB_UNIT_MIGRATION_VERSION = 58;
const STUDENT_FILES_MIGRATION_VERSION = 59;
const UNIT_JP_BELL_MIGRATION_VERSION = 60;
const INVENTORY_ITEM_DELETE_MIGRATION_VERSION = 61;
const JOURNAL_SOURCE_INVENTORY_MIGRATION_VERSION = 62;
const INVENTORY_SERVICE_MIGRATION_VERSION = 63;
const INVENTORY_REQUEST_MIGRATION_VERSION = 64;
const INVENTORY_INSTALLMENT_MIGRATION_VERSION = 65;
const TELEGRAM_NOTIFICATION_MIGRATION_VERSION = 66;
const PAYROLL_TAX_PERIOD_MIGRATION_VERSION = 67;
const HRIS_ORG_MIGRATION_VERSION = 68;
const HRIS_PENGAJUAN_MIGRATION_VERSION = 69;
const HRIS_KELUAR_MIGRATION_VERSION = 70;
const HRIS_KINERJA_MIGRATION_VERSION = 71;
const HRIS_REKRUTMEN_MIGRATION_VERSION = 72;
const HRIS_TRANSFER_MIGRATION_VERSION = 73;
const ACCOUNT_DELETE_MIGRATION_VERSION = 74;
const KINERJA_REIMBURSE_MIGRATION_VERSION = 75;
const PERANGKAT_MIGRATION_VERSION = 76;
const TOTP_LANGKAH_MIGRATION_VERSION = 77;
const PAYROLL_BASIS_PERSONIL_MIGRATION_VERSION = 78;
const TEACHING_JOURNAL_SCOPE_MIGRATION_VERSION = 79;
const PAYROLL_SLIP_EMAIL_MIGRATION_VERSION = 80;
const PORTAL_UJIAN_AUTH_MIGRATION_VERSION = 81;
const PORTAL_UJIAN_BANK_SOAL_MIGRATION_VERSION = 82;
const PORTAL_UJIAN_PELAKSANAAN_MIGRATION_VERSION = 83;
const PORTAL_UJIAN_KEAMANAN_MIGRATION_VERSION = 84;
const PERANGKAT_PERSETUJUAN_MIGRATION_VERSION = 85;
const PORTAL_UJIAN_VIDEO_MIGRATION_VERSION = 86;
const PENILAIAN_ERAPOR_FASE1_MIGRATION_VERSION = 87;
const PENILAIAN_ERAPOR_FASE2_MIGRATION_VERSION = 88;
const PENILAIAN_ERAPOR_FASE3_MIGRATION_VERSION = 89;
const WA_GOWA_INTERVAL_MIGRATION_VERSION = 90;
const EXECUTIVE_ANALYTICS_MIGRATION_VERSION = 92;
const ACADEMIC_TRANSITION_MIGRATION_VERSION = 93;
const AGENDA_RADAR_MIGRATION_VERSION = 94;
const SECURITY_HARDENING_V1_MIGRATION_VERSION = 95;
const SYNC_SERVER_V1_MIGRATION_VERSION = 96;

/**
 * Bentuk `akademik_jam_pelajaran` sejak v60: jenis `Pulang`, cakupan unit +
 * hari, dan bunyi/suara bel. Dipakai `CREATE` dan rebuild supaya keduanya
 * tidak bisa berbeda. Cerminan DDL di `storage.rs` dan `turso.rs`.
 */
const LESSON_PERIOD_TABLE_SQL = `CREATE TABLE IF NOT EXISTS akademik_jam_pelajaran (
      id_jam_pelajaran TEXT PRIMARY KEY,
      jam_ke INTEGER NOT NULL CHECK (jam_ke >= 1),
      jam_mulai TEXT NOT NULL,
      jam_selesai TEXT NOT NULL,
      jenis TEXT NOT NULL DEFAULT 'KBM'
        CHECK (jenis IN ('KBM', 'Istirahat', 'Upacara', 'Ekstrakurikuler', 'Pulang')),
      keterangan TEXT,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      id_unit TEXT,
      hari INTEGER CHECK (hari IS NULL OR hari BETWEEN 1 AND 7),
      bunyi INTEGER NOT NULL DEFAULT 1 CHECK (bunyi IN (0, 1)),
      suara TEXT
    )`;

/**
 * v21 — aturan jam scan baru: Jam Kerja Normal = (Jam Pulang − Jam Masuk) −
 * Istirahat, tanpa "+ Batas Masuk" lama. Nilai tersimpan dihitung ulang SEKALI.
 *
 * Shift fleksibel (jam kerja normal 0, jam masuk = jam pulang, atau
 * 00:00–23:59) sengaja dilewati: nilainya adalah penanda fleksibel, dan
 * menghitung ulangnya akan diam-diam mengubah shift itu menjadi reguler.
 * Hasil ≤ 0 juga dilewati karena alasan yang sama. Teks SQL ini WAJIB identik
 * dengan `RECALCULATE_NORMAL_WORK_SQL` di `turso.rs`.
 */
export const RECALCULATE_NORMAL_WORK_SQL = `UPDATE tbl_shift
SET jam_kerja_normal_menit =
  (CAST(substr(jam_pulang, 1, 2) AS INTEGER) * 60 + CAST(substr(jam_pulang, 4, 2) AS INTEGER))
  - (CAST(substr(jam_masuk, 1, 2) AS INTEGER) * 60 + CAST(substr(jam_masuk, 4, 2) AS INTEGER))
  + (CASE WHEN substr(jam_pulang, 1, 5) < substr(jam_masuk, 1, 5) THEN 1440 ELSE 0 END)
  - COALESCE(istirahat_menit, 0)
WHERE COALESCE(jam_kerja_normal_menit, 0) > 0
  AND jam_masuk GLOB '[0-2][0-9]:[0-5][0-9]*'
  AND jam_pulang GLOB '[0-2][0-9]:[0-5][0-9]*'
  AND substr(jam_masuk, 1, 5) <> substr(jam_pulang, 1, 5)
  AND NOT (substr(jam_masuk, 1, 5) = '00:00' AND substr(jam_pulang, 1, 5) = '23:59')
  AND (CAST(substr(jam_pulang, 1, 2) AS INTEGER) * 60 + CAST(substr(jam_pulang, 4, 2) AS INTEGER))
    - (CAST(substr(jam_masuk, 1, 2) AS INTEGER) * 60 + CAST(substr(jam_masuk, 4, 2) AS INTEGER))
    + (CASE WHEN substr(jam_pulang, 1, 5) < substr(jam_masuk, 1, 5) THEN 1440 ELSE 0 END)
    - COALESCE(istirahat_menit, 0) > 0;`;

/**
 * Bangun ulang sebuah tabel untuk melepas UNIQUE yang terlanjur ikut terbuat.
 *
 * Cerminan `rebuild_without_unique` di `turso.rs` dan `storage.rs`; ketiganya
 * WAJIB menghasilkan bentuk tabel yang sama, karena satu database yang sama
 * bisa dibangun oleh jalur mana pun.
 */
async function rebuildWithoutUnique(
  client: Client,
  spec: {
    table: string;
    createSql: string;
    columns: string;
    indexes: string[];
  },
) {
  const current = await client.execute({
    sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?;",
    args: [spec.table],
  });
  const ddl = String(current.rows[0]?.sql ?? "");
  if (!ddl || !ddl.toUpperCase().includes("UNIQUE")) return;

  const staging = `${spec.table}__rebuild`;
  // Menghapus tabel ikut menghapus index dan trigger `sync_pulse` miliknya;
  // index dipasang ulang di sini, trigger oleh `ensure_sync_pulse` di `turso.rs`.
  await client.batch(
    [
      `DROP TABLE IF EXISTS ${staging};`,
      spec.createSql.replaceAll(spec.table, staging),
      `INSERT INTO ${staging} (${spec.columns}) SELECT ${spec.columns} FROM ${spec.table};`,
      `DROP TABLE ${spec.table};`,
      `ALTER TABLE ${staging} RENAME TO ${spec.table};`,
      ...spec.indexes,
    ],
    "write",
  );
}

const SYSTEM_ROLES = [
  {
    key: "superadmin",
    name: "Superadmin",
    description: "Pemilik akses penuh dan pengelola role aplikasi.",
    isSuperadmin: 1,
  },
  {
    key: "admin",
    name: "Admin",
    description: "Administrator operasional sesuai matriks permission.",
    isSuperadmin: 0,
  },
  {
    key: "operator",
    name: "Operator",
    description: "Operator harian sesuai matriks permission.",
    isSuperadmin: 0,
  },
  {
    key: "scanner",
    name: "Scanner",
    description: "Petugas terminal QR sesuai matriks permission.",
    isSuperadmin: 0,
  },
  // HRIS Fase 1 (Q-34), cermin seed `app_role` di `turso.rs`.
  {
    key: "yayasan",
    name: "Yayasan",
    description:
      "Pengurus yayasan: organisasi, kontrak, dan tugas tambahan pegawai.",
    isSuperadmin: 0,
  },
  {
    key: "kepala-sekolah",
    name: "Kepala Sekolah",
    description: "Kepala sekolah: data pegawai dan tugas tambahan.",
    isSuperadmin: 0,
  },
  {
    key: "kepegawaian",
    name: "Kepegawaian",
    description: "Petugas kepegawaian: data, kontrak, dan dokumen pegawai.",
    isSuperadmin: 0,
  },
  // HRIS Fase 2 (§20.4).
  {
    key: "kepala-tu",
    name: "Kepala TU",
    description:
      "Kepala tata usaha: mengajukan dan memutus cuti dan izin pegawai.",
    isSuperadmin: 0,
  },
  {
    key: "guru-piket",
    name: "Guru Piket",
    description: "Guru piket: menangani jam kosong karena guru izin.",
    isSuperadmin: 0,
  },
] as const;

const SUMBER_ABSENSI_LAMA = "'Import Offline', 'Generate Sistem'";
const SUMBER_ABSENSI_BARU =
  "'Import Offline', 'Import Manual', 'Generate Sistem'";

async function hasTable(client: Client, table: string) {
  const result = await client.execute({
    sql: "SELECT COUNT(*) as cnt FROM sqlite_master WHERE type = 'table' AND name = ?;",
    args: [table],
  });
  return Number(result.rows[0]?.cnt ?? 0) > 0;
}

async function hasColumn(client: Client, table: string, column: string) {
  if (!(await hasTable(client, table))) return true; // table will be created with all columns
  const result = await client.execute(`PRAGMA table_info(${table});`);
  return result.rows.some((row) => String(row.name) === column);
}

export async function runDatabaseMigrations(client: Client) {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS schema_migration (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_role (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_key TEXT UNIQUE NOT NULL,
      nama_role TEXT UNIQUE NOT NULL,
      deskripsi TEXT,
      is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0, 1)),
      is_superadmin INTEGER NOT NULL DEFAULT 0 CHECK(is_superadmin IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'Aktif' CHECK(status IN ('Aktif', 'Nonaktif')),
      require_totp INTEGER NOT NULL DEFAULT 0,
      require_scan_photo INTEGER NOT NULL DEFAULT 0,
      require_scan_ip_allowlist INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      created_by TEXT
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_permission (
      permission_key TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      grup TEXT NOT NULL,
      deskripsi TEXT,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
      sort_order INTEGER NOT NULL DEFAULT 0
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS role_permission (
      role_id INTEGER NOT NULL,
      permission_key TEXT NOT NULL,
      is_allowed INTEGER NOT NULL DEFAULT 0 CHECK(is_allowed IN (0, 1)),
      updated_at TEXT NOT NULL,
      updated_by TEXT,
      PRIMARY KEY (role_id, permission_key),
      FOREIGN KEY (role_id) REFERENCES app_role(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_key) REFERENCES app_permission(permission_key) ON DELETE CASCADE
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS role_permission_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL,
      permission_key TEXT NOT NULL,
      before_allowed INTEGER NOT NULL,
      after_allowed INTEGER NOT NULL,
      changed_at TEXT NOT NULL,
      changed_by TEXT NOT NULL,
      revision INTEGER NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_session (
      session_id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      operator_id INTEGER NOT NULL,
      permission_revision INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT,
      user_agent_hash TEXT,
      FOREIGN KEY (operator_id) REFERENCES master_operator(id) ON DELETE CASCADE
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS auth_login_rate_limit (
      rate_key TEXT PRIMARY KEY,
      attempt_count INTEGER NOT NULL,
      window_started_at TEXT NOT NULL,
      blocked_until TEXT,
      updated_at TEXT NOT NULL
    );
  `);

  // Permintaan "Lupa Password". Cloud-only (tidak ikut SNAPSHOT_TABLES):
  // berisi bukti foto liveness dan hash token reset yang tidak boleh
  // direplikasi ke SQLite lokal setiap perangkat.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS password_reset_request (
      id TEXT PRIMARY KEY,
      operator_id INTEGER NOT NULL,
      identifier_used TEXT NOT NULL,
      contact_channel TEXT NOT NULL DEFAULT 'email',
      contact_target TEXT NOT NULL,
      challenge_hash TEXT NOT NULL,
      challenge_sequence TEXT NOT NULL,
      token_hash TEXT,
      status TEXT NOT NULL DEFAULT 'Menunggu Verifikasi'
        CHECK(status IN (
          'Menunggu Verifikasi', 'Terkirim', 'Terpakai', 'Kedaluwarsa', 'Dibatalkan'
        )),
      liveness_score REAL,
      liveness_report TEXT,
      photo_mime TEXT,
      photo_base64 TEXT,
      delivery_status TEXT,
      delivery_error TEXT,
      requested_at TEXT NOT NULL,
      verified_at TEXT,
      sent_at TEXT,
      used_at TEXT,
      -- Siapa yang menyetujui permintaan ini, dan kapan. Jejaknya menempel pada
      -- permintaan yang disetujui, bukan di tabel lain: sebelumnya kedua penulis
      -- meng-INSERT ke role_permission_audit dengan empat kolom yang tidak pernah
      -- ada di sana, errornya dibuang diam-diam, dan catatan persetujuan sebuah
      -- aksi SENSITIVE_MUTATION tidak pernah tertulis sekalipun.
      approved_by INTEGER,
      approved_at TEXT,
      expires_at TEXT NOT NULL,
      request_ip_hash TEXT,
      user_agent_hash TEXT,
      FOREIGN KEY (operator_id) REFERENCES master_operator(id) ON DELETE CASCADE
    );
  `);

  // Konfigurasi pengirim email (HTTP API). Cloud-only dan tidak pernah
  // di-snapshot: kunci API tidak boleh mendarat di SQLite tiap perangkat.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_mail_config (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL DEFAULT 'resend'
        CHECK(provider IN ('resend', 'brevo')),
      api_key TEXT,
      sender_email TEXT,
      sender_name TEXT,
      reset_base_url TEXT,
      is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0, 1)),
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS sync_operation_receipt (
      event_id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      domain TEXT NOT NULL,
      operation TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('applied', 'rejected', 'conflict')),
      result_json TEXT NOT NULL,
      base_revision INTEGER,
      server_revision INTEGER,
      actor_operator_id INTEGER NOT NULL,
      receipt_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      processed_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS sync_changelog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL,
      event_id TEXT UNIQUE NOT NULL,
      domain TEXT NOT NULL,
      operation TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_bootstrap_state (
      bootstrap_key TEXT PRIMARY KEY,
      claimed_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS sync_change_log (
      revision INTEGER PRIMARY KEY AUTOINCREMENT,
      domain TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      changed_at TEXT NOT NULL,
      actor_operator_id INTEGER NOT NULL
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS import_offline (
      id_import INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT UNIQUE NOT NULL,
      timestamp_input TEXT NOT NULL,
      tanggal DATE NOT NULL,
      id_unik TEXT NOT NULL,
      nama TEXT,
      divisi TEXT,
      jam_masuk TEXT,
      jam_pulang TEXT,
      status_kehadiran TEXT,
      status_absen TEXT,
      keterangan TEXT,
      status_proses TEXT NOT NULL DEFAULT 'Belum Diproses',
      diproses_pada TEXT,
      pesan_error TEXT,
      kode_operator TEXT
    );
  `);

  // Kontak operator: wajib diisi lewat validasi aplikasi, tetapi NULL-able di
  // DDL supaya baris operator lama tidak rusak saat migrasi berjalan. Kolom ini
  // dipakai fitur "Lupa Password" untuk mengirim link reset.
  if (!(await hasColumn(client, "master_operator", "role_id"))) {
    await client.execute(
      "ALTER TABLE master_operator ADD COLUMN role_id INTEGER;",
    );
  }

  // Kolom di bawah dibuat oleh jalur provisioning Rust (`turso.rs`) tetapi dulu
  // tidak ada di jalur Web. Database yang di-provisioning dari Web membuat
  // Desktop/Mobile gagal: `authenticate_operator` menulis `updated_at` saat
  // meng-upgrade hash lama, dan seed tarif payroll menulis `created_at`.
  // Keduanya sekarang saling menyusul lewat migrasi idempoten ini.
  for (const [table, column, alterSql] of [
    [
      "master_operator",
      "created_at",
      "ALTER TABLE master_operator ADD COLUMN created_at TEXT;",
    ],
    [
      "master_operator",
      "email",
      "ALTER TABLE master_operator ADD COLUMN email TEXT;",
    ],
    [
      "master_operator",
      "no_hp",
      "ALTER TABLE master_operator ADD COLUMN no_hp TEXT;",
    ],
    // Jejak persetujuan "Lupa Password". Cerminan `ensure_column` di `turso.rs`,
    // sehingga database yang lahir dari jalur mana pun disembuhkan oleh klien
    // mana pun yang menyentuhnya.
    [
      "password_reset_request",
      "approved_by",
      "ALTER TABLE password_reset_request ADD COLUMN approved_by INTEGER;",
    ],
    [
      "password_reset_request",
      "approved_at",
      "ALTER TABLE password_reset_request ADD COLUMN approved_at TEXT;",
    ],
    // Verifikasi dua langkah. `totp_enabled` sengaja tanpa CHECK: SQLite
    // membatasi bentuk constraint pada ALTER TABLE ADD COLUMN, dan menaruh CHECK
    // hanya di CREATE TABLE akan membuat database hasil migrasi berbeda dari
    // database baru — persis drift yang dilarang di sini.
    [
      "master_operator",
      "totp_secret",
      "ALTER TABLE master_operator ADD COLUMN totp_secret TEXT;",
    ],
    [
      "master_operator",
      "totp_enabled",
      "ALTER TABLE master_operator ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "master_operator",
      "totp_confirmed_at",
      "ALTER TABLE master_operator ADD COLUMN totp_confirmed_at TEXT;",
    ],
    // v77: langkah TOTP terakhir yang dipakai login (temuan T-26).
    [
      "master_operator",
      "totp_last_step",
      "ALTER TABLE master_operator ADD COLUMN totp_last_step INTEGER;",
    ],
    [
      "master_operator",
      "totp_recovery_codes",
      "ALTER TABLE master_operator ADD COLUMN totp_recovery_codes TEXT;",
    ],
    [
      "app_role",
      "require_totp",
      "ALTER TABLE app_role ADD COLUMN require_totp INTEGER NOT NULL DEFAULT 0;",
    ],
    // Keamanan absensi per role (schema versi 13). Sengaja tanpa CHECK, sama
    // seperti `require_totp`: SQLite membatasi bentuk constraint pada
    // ALTER TABLE ADD COLUMN, dan menaruh CHECK hanya di CREATE TABLE membuat
    // database hasil migrasi berbeda dari database baru.
    [
      "app_role",
      "require_scan_photo",
      "ALTER TABLE app_role ADD COLUMN require_scan_photo INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "app_role",
      "require_scan_ip_allowlist",
      "ALTER TABLE app_role ADD COLUMN require_scan_ip_allowlist INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "master_operator",
      "updated_at",
      "ALTER TABLE master_operator ADD COLUMN updated_at TEXT;",
    ],
    // Kode pemulihan password Superadmin (schema versi 15). Dieja di sini DAN
    // di daftar ensure_column milik `turso.rs`, supaya klien mana pun bisa
    // menyembuhkan database yang dibuat jalur lainnya.
    [
      "master_operator",
      "password_recovery_codes",
      "ALTER TABLE master_operator ADD COLUMN password_recovery_codes TEXT;",
    ],
    [
      "master_operator",
      "password_recovery_created_at",
      "ALTER TABLE master_operator ADD COLUMN password_recovery_created_at TEXT;",
    ],
    [
      "tax_rules",
      "created_at",
      "ALTER TABLE tax_rules ADD COLUMN created_at TEXT;",
    ],
    [
      "bpjs_rules",
      "created_at",
      "ALTER TABLE bpjs_rules ADD COLUMN created_at TEXT;",
    ],
    [
      "payroll_components",
      "created_at",
      "ALTER TABLE payroll_components ADD COLUMN created_at TEXT;",
    ],
    // Unit satuan pendidikan (schema versi 29). Cerminan `ensure_column` di
    // `turso.rs`, sehingga database yang lahir dari jalur mana pun disembuhkan
    // oleh klien mana pun yang menyentuhnya. Nullable: baris personil lama
    // memang belum punya unit, dan NOT NULL akan menolak ALTER pada database
    // yang sudah berisi.
    ["master_data", "unit", "ALTER TABLE master_data ADD COLUMN unit TEXT;"],
    // Sakelar notifikasi WA untuk Koreksi Admin dan Import Manual. Bawaannya 0,
    // sama dengan yang dibaca mesin untuk kunci `wa_notify_*` yang belum ada:
    // pemasangan lama tidak mulai mengirim pesan ke wali hanya karena
    // aplikasinya diperbarui. Cerminan `ensure_column` di `turso.rs`.
    [
      "app_wa_config",
      "koreksi_admin_enabled",
      "ALTER TABLE app_wa_config ADD COLUMN koreksi_admin_enabled INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "app_wa_config",
      "import_manual_enabled",
      "ALTER TABLE app_wa_config ADD COLUMN import_manual_enabled INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "app_wa_config",
      "uks_enabled",
      "ALTER TABLE app_wa_config ADD COLUMN uks_enabled INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "app_wa_config",
      "tagihan_enabled",
      "ALTER TABLE app_wa_config ADD COLUMN tagihan_enabled INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "app_wa_config",
      "tutup_buku_enabled",
      "ALTER TABLE app_wa_config ADD COLUMN tutup_buku_enabled INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "app_wa_config",
      "rapor_enabled",
      "ALTER TABLE app_wa_config ADD COLUMN rapor_enabled INTEGER NOT NULL DEFAULT 0;",
    ],
    // Vonis verifikasi wajah pada foto bukti (v38). Cerminan `ensure_column`
    // di `turso.rs` dan `storage.rs`.
    [
      "absensi_foto",
      "wajah_vonis",
      "ALTER TABLE absensi_foto ADD COLUMN wajah_vonis TEXT;",
    ],
    [
      "absensi_foto",
      "wajah_skor",
      "ALTER TABLE absensi_foto ADD COLUMN wajah_skor REAL;",
    ],
    // Jenis penilaian dinamis (v43). Cerminan `ensure_column` di `turso.rs`
    // dan `storage.rs`; CHECK lama `jenis` dibiarkan.
    [
      "nilai_penilaian",
      "id_jenis",
      "ALTER TABLE nilai_penilaian ADD COLUMN id_jenis TEXT;",
    ],
    // Keputusan tutup buku (v46). Cerminan `ensure_column` di `turso.rs` dan
    // `storage.rs`.
    [
      "keu_tutup_buku",
      "diputuskan_oleh",
      "ALTER TABLE keu_tutup_buku ADD COLUMN diputuskan_oleh TEXT;",
    ],
    [
      "keu_tutup_buku",
      "diputuskan_pada",
      "ALTER TABLE keu_tutup_buku ADD COLUMN diputuskan_pada TEXT;",
    ],
    [
      "keu_tutup_buku",
      "catatan_keputusan",
      "ALTER TABLE keu_tutup_buku ADD COLUMN catatan_keputusan TEXT;",
    ],
    // Data DAPODIK pendaftar PMB (v49, JSON berversi). Cerminan
    // `ensure_column` di `turso.rs`; tabelnya cloud-only.
    [
      "pmb_pendaftar",
      "data_dapodik",
      "ALTER TABLE pmb_pendaftar ADD COLUMN data_dapodik TEXT;",
    ],
    // Pembayaran biaya pendaftaran PMB (v52). Cerminan `ensure_column` di
    // `turso.rs`; keadaan bayar diturunkan, lihat `validations/pmb-pembayaran.ts`.
    [
      "pmb_gelombang",
      "lama_bayar_hari",
      "ALTER TABLE pmb_gelombang ADD COLUMN lama_bayar_hari INTEGER NOT NULL DEFAULT 7 CHECK(lama_bayar_hari BETWEEN 1 AND 60);",
    ],
    [
      "pmb_pendaftar",
      "biaya_tagihan",
      "ALTER TABLE pmb_pendaftar ADD COLUMN biaya_tagihan INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "pmb_pendaftar",
      "batas_bayar",
      "ALTER TABLE pmb_pendaftar ADD COLUMN batas_bayar TEXT;",
    ],
    [
      "pmb_pendaftar",
      "dibayar_jumlah",
      "ALTER TABLE pmb_pendaftar ADD COLUMN dibayar_jumlah INTEGER;",
    ],
    [
      "pmb_pendaftar",
      "dibayar_tanggal",
      "ALTER TABLE pmb_pendaftar ADD COLUMN dibayar_tanggal TEXT;",
    ],
    [
      "pmb_pendaftar",
      "dibayar_metode",
      "ALTER TABLE pmb_pendaftar ADD COLUMN dibayar_metode TEXT CHECK(dibayar_metode IN ('tunai', 'transfer', 'qris', 'gateway'));",
    ],
    [
      "pmb_pendaftar",
      "dibayar_dicatat_oleh",
      "ALTER TABLE pmb_pendaftar ADD COLUMN dibayar_dicatat_oleh TEXT;",
    ],
    [
      "pmb_pendaftar",
      "dibayar_dicatat_at",
      "ALTER TABLE pmb_pendaftar ADD COLUMN dibayar_dicatat_at TEXT;",
    ],
    [
      "pmb_pendaftar",
      "pembayaran_batal_catatan",
      "ALTER TABLE pmb_pendaftar ADD COLUMN pembayaran_batal_catatan TEXT;",
    ],
    // Isi kolom tambahan barang (v53). Cerminan `ensure_column` di `turso.rs`
    // dan `storage.rs`; JSON berkunci id_kolom.
    [
      "inventory_barang",
      "atribut",
      "ALTER TABLE inventory_barang ADD COLUMN atribut TEXT;",
    ],
    // Hapus permanen kolom tambahan (v54). NULL = belum dihapus.
    [
      "inventory_kolom",
      "dihapus_pada",
      "ALTER TABLE inventory_kolom ADD COLUMN dihapus_pada TEXT;",
    ],
    // Jumlah desimal per barang (v55): 1 = setiap jumlah disimpan ×100.
    [
      "inventory_barang",
      "desimal",
      "ALTER TABLE inventory_barang ADD COLUMN desimal INTEGER NOT NULL DEFAULT 0 CHECK (desimal IN (0, 1));",
    ],
    // Email guru dan karyawan (v56). Cerminan `ensure_column` di `turso.rs`.
    ["master_data", "email", "ALTER TABLE master_data ADD COLUMN email TEXT;"],
    // Hapus barang salah input (v61). NULL = belum dihapus.
    [
      "inventory_barang",
      "dihapus_pada",
      "ALTER TABLE inventory_barang ADD COLUMN dihapus_pada TEXT;",
    ],
    // Hapus permanen akun yang belum dipakai (v74). NULL = belum dihapus.
    [
      "keu_akun",
      "dihapus_pada",
      "ALTER TABLE keu_akun ADD COLUMN dihapus_pada TEXT;",
    ],
  ] as const) {
    if (
      (await hasTable(client, table)) &&
      !(await hasColumn(client, table, column))
    ) {
      await client.execute(alterSql);
    }
  }

  const now = new Date().toISOString();

  if (!(await hasColumn(client, "sync_operation_receipt", "receipt_json"))) {
    await client.execute(
      "ALTER TABLE sync_operation_receipt ADD COLUMN receipt_json TEXT NOT NULL DEFAULT '{}';",
    );
  }
  for (const role of SYSTEM_ROLES) {
    await client.execute({
      sql: `
        INSERT OR IGNORE INTO app_role (
          role_key, nama_role, deskripsi, is_system, is_superadmin,
          status, created_at, updated_at, created_by
        ) VALUES (?, ?, ?, 1, ?, 'Aktif', ?, ?, 'migration');
      `,
      args: [
        role.key,
        role.name,
        role.description,
        role.isSuperadmin,
        now,
        now,
      ],
    });
  }

  for (const [index, permission] of PERMISSION_CATALOG.entries()) {
    await client.execute({
      sql: `
        INSERT INTO app_permission (
          permission_key, nama, grup, deskripsi, is_active, sort_order
        ) VALUES (?, ?, ?, ?, 1, ?)
        ON CONFLICT(permission_key) DO UPDATE SET
          nama = excluded.nama,
          grup = excluded.grup,
          deskripsi = excluded.deskripsi,
          sort_order = excluded.sort_order;
      `,
      args: [
        permission.key,
        permission.name,
        permission.group,
        `Akses ${permission.name.toLocaleLowerCase("id-ID")}.`,
        index + 1,
      ],
    });
  }

  await client.execute(`
    UPDATE master_operator
    SET role_id = (
      SELECT id FROM app_role
      WHERE role_key = LOWER(master_operator.role)
    )
    WHERE role_id IS NULL;
  `);

  for (const [roleKey, permissionKeys] of Object.entries(
    DEFAULT_ROLE_PERMISSIONS,
  )) {
    const roleResult = await client.execute({
      sql: "SELECT id FROM app_role WHERE role_key = ? LIMIT 1;",
      args: [roleKey],
    });
    const roleId = Number(roleResult.rows[0]?.id);
    if (!Number.isSafeInteger(roleId)) continue;

    for (const permissionKey of permissionKeys) {
      await client.execute({
        sql: `
          INSERT OR IGNORE INTO role_permission (
            role_id, permission_key, is_allowed, updated_at, updated_by
          ) VALUES (?, ?, 1, ?, 'migration');
        `,
        args: [roleId, permissionKey, now],
      });
    }
  }

  await client.execute(`
    INSERT OR IGNORE INTO setting_gex_system (key, value)
    VALUES ('rbac_revision', '1');
  `);

  await client.execute({
    sql: `
      INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
      VALUES (?, 'dynamic-rbac-foundation', ?);
    `,
    args: [RBAC_MIGRATION_VERSION, now],
  });

  await client.execute({
    sql: `
      INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
      VALUES (?, 'web-session-foundation', ?);
    `,
    args: [WEB_SESSION_MIGRATION_VERSION, now],
  });

  await client.execute({
    sql: `
      INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
      VALUES (?, 'login-rate-limit', ?);
    `,
    args: [LOGIN_RATE_LIMIT_MIGRATION_VERSION, now],
  });

  await client.execute({
    sql: `
      INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
      VALUES (?, 'operational-sync-foundation', ?);
    `,
    args: [OPERATIONAL_SYNC_MIGRATION_VERSION, now],
  });
  // Lebarkan CHECK `notifikasi_wa.jenis` pada database yang sudah ada.
  //
  // `CREATE TABLE IF NOT EXISTS` di atas tidak pernah memperbaiki tabel yang
  // sudah terlanjur dibuat, sehingga tanpa blok ini `koreksi_admin` dan
  // `import_manual` ditolak CHECK lama — dan pada jalur sinkronisasi penolakan
  // itu mengunci outbox secara permanen.
  //
  // Idempoten lewat pemeriksaan teks DDL-nya sendiri; keempat nilai lama tetap
  // sah pada CHECK baru sehingga tidak ada baris yang perlu diperbaiki.
  // Cerminan `ensure_wa_notification_kind_values` di `storage.rs` dan `turso.rs`.
  const notifDdl = await client.execute({
    sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifikasi_wa';",
  });
  const ddlNotif = String(notifDdl.rows[0]?.sql ?? "");
  if (ddlNotif && !ddlNotif.includes("'radar_morning_digest'")) {
    // Irisan kolom, bukan daftar tetap (cermin `storage.rs`/`turso.rs`): tabel
    // lama bisa belum punya `klaim_oleh`/`klaim_sampai`, dan tabel yang sudah
    // punya tidak boleh kehilangan klaim pengiriman yang sedang berjalan.
    const target = [
      "id_notifikasi",
      "dedupe_key",
      "jenis",
      "id_siswa",
      "tujuan_nomor",
      "isi_pesan",
      "status",
      "attempt_count",
      "last_error",
      "sent_at",
      "created_at",
      "updated_at",
      "klaim_oleh",
      "klaim_sampai",
    ];
    const info = await client.execute("PRAGMA table_info(notifikasi_wa);");
    const ada = new Set(info.rows.map((row) => String(row.name)));
    const kolomNotif = target.filter((nama) => ada.has(nama)).join(", ");
    await client.batch(
      [
        "DROP TABLE IF EXISTS notifikasi_wa__rebuild;",
        `CREATE TABLE notifikasi_wa__rebuild (
          id_notifikasi TEXT PRIMARY KEY,
          dedupe_key TEXT NOT NULL,
          jenis TEXT NOT NULL CHECK (jenis IN ('scan_masuk', 'scan_pulang', 'bolos', 'ambang_alfa', 'koreksi_admin', 'import_manual', 'uks', 'tagihan', 'tutup_buku', 'rapor', 'radar_morning_digest')),
          id_siswa TEXT,
          tujuan_nomor TEXT NOT NULL,
          isi_pesan TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Terkirim', 'Gagal', 'Dibatalkan')),
          attempt_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          sent_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          klaim_oleh TEXT,
          klaim_sampai TEXT
        );`,
        `INSERT INTO notifikasi_wa__rebuild (${kolomNotif}) SELECT ${kolomNotif} FROM notifikasi_wa;`,
        "DROP TABLE notifikasi_wa;",
        "ALTER TABLE notifikasi_wa__rebuild RENAME TO notifikasi_wa;",
        "CREATE INDEX IF NOT EXISTS idx_notifikasi_wa_status ON notifikasi_wa(status, created_at);",
        "CREATE INDEX IF NOT EXISTS idx_notifikasi_wa_dedupe ON notifikasi_wa(dedupe_key);",
      ],
      "write",
    );
  }

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'offline-import-foundation', ?);`,
    args: [OFFLINE_IMPORT_MIGRATION_VERSION, now],
  });

  if (!(await hasColumn(client, "tbl_shift", "shift_lanjutan_id"))) {
    await client.execute(
      "ALTER TABLE tbl_shift ADD COLUMN shift_lanjutan_id INTEGER DEFAULT 0;",
    );
  }
  // v50 — hari kerja mingguan shift. Cermin `ensure_column` di `turso.rs`.
  if (!(await hasColumn(client, "tbl_shift", "hari_kerja"))) {
    await client.execute(
      "ALTER TABLE tbl_shift ADD COLUMN hari_kerja TEXT DEFAULT '1,2,3,4,5,6,7';",
    );
  }
  if (!(await hasColumn(client, "tbl_shift", "izinkan_multi_sesi"))) {
    await client.execute(
      "ALTER TABLE tbl_shift ADD COLUMN izinkan_multi_sesi INTEGER DEFAULT 0;",
    );
  }

  if (!(await hasColumn(client, "absensi_harian", "mode_tugas"))) {
    await client.execute(
      "ALTER TABLE absensi_harian ADD COLUMN mode_tugas TEXT DEFAULT 'NORMAL';",
    );
  }
  if (!(await hasColumn(client, "absensi_harian", "id_backup"))) {
    await client.execute(
      "ALTER TABLE absensi_harian ADD COLUMN id_backup TEXT;",
    );
  }
  if (!(await hasColumn(client, "absensi_harian", "id_karyawan_asal"))) {
    await client.execute(
      "ALTER TABLE absensi_harian ADD COLUMN id_karyawan_asal TEXT;",
    );
  }
  if (!(await hasColumn(client, "absensi_harian", "tanggal_tugas"))) {
    await client.execute(
      "ALTER TABLE absensi_harian ADD COLUMN tanggal_tugas DATE;",
    );
  }
  if (!(await hasColumn(client, "master_data", "status_backup"))) {
    await client.execute(
      "ALTER TABLE master_data ADD COLUMN status_backup TEXT DEFAULT 'NORMAL';",
    );
  }

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'operational-columns-foundation', ?);`,
    args: [OPERATIONAL_COLUMNS_MIGRATION_VERSION, now],
  });

  await client.execute(`
    CREATE TABLE IF NOT EXISTS tbl_hari_libur (
      id_libur INTEGER PRIMARY KEY AUTOINCREMENT,
      tanggal DATE UNIQUE NOT NULL,
      nama_libur TEXT NOT NULL,
      jenis_libur TEXT DEFAULT 'Libur Nasional',
      keterangan TEXT,
      status_aktif INTEGER DEFAULT 1
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hari_libur_tanggal ON tbl_hari_libur(tanggal, status_aktif);",
  );

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'holiday-management-foundation', ?);`,
    args: [HOLIDAY_MIGRATION_VERSION, now],
  });

  await client.execute(`
    CREATE TABLE IF NOT EXISTS company_profile (
      id TEXT PRIMARY KEY DEFAULT 'default_company',
      company_name TEXT NOT NULL DEFAULT 'Nama Instansi',
      branch_name TEXT,
      logo_url TEXT,
      signature_url TEXT,
      address TEXT,
      phone TEXT,
      email TEXT,
      website TEXT,
      leader_name TEXT,
      leader_title TEXT,
      leader_nip TEXT,
      card_terms TEXT,
      timezone TEXT DEFAULT 'Asia/Jakarta',
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS id_card_template (
      id TEXT PRIMARY KEY DEFAULT 'default_template',
      name TEXT NOT NULL DEFAULT 'Template Standar ID Card',
      orientation TEXT NOT NULL DEFAULT 'landscape',
      front_bg_url TEXT,
      back_bg_url TEXT,
      elements_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Placeholder dari `BRANDING`, bukan nama orang atau alamat karangan: nilai
  // ini tercetak di kartu dan laporan sekolah baru sampai admin mengisinya.
  await client.execute({
    sql: `
      INSERT OR IGNORE INTO company_profile (
        id, company_name, branch_name, logo_url, signature_url,
        address, phone, email, website,
        leader_name, leader_title, leader_nip,
        card_terms, timezone, updated_at
      ) VALUES (
        'default_company', ?, ?, NULL, NULL,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, 'Asia/Jakarta', ?
      );
    `,
    args: [
      BRANDING.defaultCompanyName,
      BRANDING.defaultBranchName,
      BRANDING.defaultAddress,
      BRANDING.defaultPhone,
      BRANDING.defaultEmail,
      BRANDING.defaultWebsite,
      BRANDING.defaultLeaderName,
      BRANDING.defaultLeaderTitle,
      BRANDING.defaultLeaderNip,
      BRANDING.defaultCardTerms,
      now,
    ],
  });

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'company-profile-and-id-card-template-foundation', ?);`,
    args: [COMPANY_PROFILE_AND_TEMPLATE_MIGRATION_VERSION, now],
  });
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'two-tier-security-and-atomic-sync', ?);`,
    args: [TWO_TIER_SECURITY_MIGRATION_VERSION, now],
  });

  // Payroll Engine Tables Migration
  await client.execute(`
    CREATE TABLE IF NOT EXISTS salary_configs (
      id TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      rate_per_hour INTEGER NOT NULL CHECK (rate_per_hour >= 0),
      rate_per_jp INTEGER NOT NULL DEFAULT 0 CHECK (rate_per_jp >= 0),
      ptkp_status TEXT NOT NULL DEFAULT 'TK/0'
        CHECK (ptkp_status IN ('TK/0','TK/1','TK/2','TK/3','K/0','K/1','K/2','K/3')),
      effective_date TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(id_karyawan, effective_date)
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS overtime_tier_rules (
      id TEXT PRIMARY KEY,
      rule_type TEXT NOT NULL CHECK (rule_type IN ('HARI_KERJA', 'HARI_LIBUR')),
      tier_order INTEGER NOT NULL,
      hour_start REAL NOT NULL CHECK (hour_start >= 0),
      hour_end REAL,
      multiplier REAL NOT NULL CHECK (multiplier >= 1.0),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      UNIQUE(rule_type, tier_order)
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS payroll_components (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('ALLOWANCE', 'DEDUCTION')),
      calc_type TEXT NOT NULL
        CHECK (calc_type IN ('FIXED', 'PERCENTAGE', 'PER_JP', 'PER_HADIR')),
      default_value REAL NOT NULL DEFAULT 0 CHECK (default_value >= 0),
      applies_to TEXT NOT NULL DEFAULT 'ALL',
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      dasar_bpjs INTEGER NOT NULL DEFAULT 0 CHECK (dasar_bpjs IN (0, 1)),
      basis_persen TEXT NOT NULL DEFAULT 'BASIC' CHECK (basis_persen IN ('BASIC', 'GROSS'))
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS tax_rules (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('TER_A','TER_B','TER_C','PASAL_17')),
      bracket_min INTEGER NOT NULL,
      bracket_max INTEGER,
      rate_percentage REAL NOT NULL CHECK (rate_percentage >= 0),
      effective_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS bpjs_rules (
      id TEXT PRIMARY KEY,
      component_code TEXT NOT NULL UNIQUE,
      component_name TEXT NOT NULL,
      rate_percentage REAL NOT NULL CHECK (rate_percentage >= 0),
      wage_cap INTEGER,
      effective_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS payroll_runs (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL UNIQUE,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT','SUBMITTED','REVIEWED','APPROVED','PAID','REJECTED')),
      total_gross_payout INTEGER NOT NULL DEFAULT 0,
      total_net_payout INTEGER NOT NULL DEFAULT 0,
      total_employees INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS payroll_items (
      id TEXT PRIMARY KEY,
      payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
      id_karyawan TEXT NOT NULL,
      nama_karyawan TEXT NOT NULL,
      divisi TEXT NOT NULL,
      ptkp_status TEXT NOT NULL DEFAULT 'TK/0',
      total_regular_hours REAL NOT NULL,
      total_overtime_hours REAL NOT NULL,
      total_overtime_index REAL NOT NULL,
      rate_per_hour INTEGER NOT NULL,
      basic_salary INTEGER NOT NULL CHECK (basic_salary >= 0),
      overtime_salary INTEGER NOT NULL CHECK (overtime_salary >= 0),
      gross_salary INTEGER NOT NULL CHECK (gross_salary >= 0),
      total_allowances INTEGER NOT NULL DEFAULT 0,
      total_deductions INTEGER NOT NULL DEFAULT 0,
      bpjs_employee_total INTEGER NOT NULL DEFAULT 0,
      bpjs_company_total INTEGER NOT NULL DEFAULT 0,
      pph21_amount INTEGER NOT NULL DEFAULT 0,
      net_salary INTEGER NOT NULL CHECK (net_salary >= 0),
      breakdown_snapshot TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (payroll_run_id, id_karyawan)
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS payroll_audit_logs (
      id TEXT PRIMARY KEY,
      payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      old_status TEXT,
      new_status TEXT NOT NULL,
      performed_by TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Tarif default payroll dari `tarif-payroll-bawaan.json`, berkas yang SAMA
  // dengan seed Rust (`payroll_seed.rs`). Versi sebelumnya menulis tarif 2024
  // dengan id lama dan tanpa TER, sehingga PPh 21 di slip Web selalu nol dan
  // Rust terus menghapus baris yang terus ditanam ulang di sini.
  const idLama = TARIF_PAYROLL_BAWAAN.id_lama;
  const tandaIdLama = idLama.map(() => "?").join(", ");
  await client.batch(
    [
      ...["tax_rules", "bpjs_rules", "overtime_tier_rules"].map((tabel) => ({
        sql: `DELETE FROM ${tabel} WHERE id IN (${tandaIdLama});`,
        args: idLama,
      })),
      // Cermin `purge_legacy_rate_rows`: event lama ikut dibuang supaya
      // perangkat yang masih mengantrenya tidak menghidupkannya kembali.
      {
        sql: `DELETE FROM sync_changelog WHERE domain = 'payroll' AND entity_key IN (${tandaIdLama});`,
        args: idLama,
      },
      ...TARIF_PAYROLL_BAWAAN.tabel.flatMap((tabel) =>
        tabel.baris.map((baris) => ({
          sql: `INSERT OR IGNORE INTO ${tabel.nama} (${tabel.kolom.join(", ")}) VALUES (${tabel.kolom.map(() => "?").join(", ")});`,
          args: baris,
        })),
      ),
    ],
    "write",
  );

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'payroll-engine-foundation', ?);`,
    args: [PAYROLL_MIGRATION_VERSION, now],
  });

  await client.execute({
    sql: `INSERT OR IGNORE INTO app_mail_config (
            id, provider, api_key, sender_email, sender_name,
            reset_base_url, is_active, updated_at, updated_by
          ) VALUES ('default', 'resend', NULL, NULL, NULL, NULL, 0, ?, 'migration');`,
    args: [now],
  });

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'operator-contact-and-password-reset', ?);`,
    args: [OPERATOR_CONTACT_AND_RESET_MIGRATION_VERSION, now],
  });

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'two-factor-totp', ?);`,
    args: [TWO_FACTOR_MIGRATION_VERSION, now],
  });

  // Foto bukti absensi. SENGAJA di luar SNAPSHOT_TABLES: satu foto ~40 KB dan
  // ratusan baris per hari akan membuat setiap pull snapshot berukuran puluhan
  // megabyte di tiap perangkat. Foto didorong bersama event 'attendance/scan'
  // lalu dibaca satu per satu dari cloud saat ada yang meninjaunya.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS absensi_foto (
      id_foto TEXT PRIMARY KEY,
      id_sesi TEXT,
      tanggal_kerja TEXT NOT NULL,
      id_karyawan TEXT NOT NULL,
      nama TEXT NOT NULL,
      divisi TEXT,
      jenis_scan TEXT NOT NULL,
      timestamp_scan TEXT NOT NULL,
      sumber_data TEXT NOT NULL DEFAULT 'Scanner',
      kode_operator TEXT,
      ip_perangkat TEXT,
      client_id TEXT,
      foto_mime TEXT NOT NULL DEFAULT 'image/jpeg',
      foto_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL,
      wajah_vonis TEXT,
      wajah_skor REAL
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'attendance-scan-security', ?);`,
    args: [SCAN_SECURITY_MIGRATION_VERSION, now],
  });

  // ── v14: Whitelist Shift/Divisi hari libur + pemisahan upah jam hari libur ──
  //
  // Cakupan disimpan sebagai `kode_shift` (bukan `id_shift`) dan NAMA divisi,
  // karena `id_shift` adalah AUTOINCREMENT lokal yang berbeda antar perangkat.
  // PK-nya TEXT yang dibuat klien, bukan AUTOINCREMENT, supaya dua perangkat
  // yang offline tidak pernah menghasilkan id yang sama lalu saling menimpa.
  //
  // SENGAJA TANPA UNIQUE INDEX pada (scope_type, scope_value): dua perangkat
  // offline bisa mendaftarkan cakupan yang sama, dan sebuah unique constraint
  // akan membuat push sync-nya gagal PERMANEN. Duplikat tidak berbahaya di sini
  // (penilaiannya OR), dan pencegahannya dilakukan di lapisan aplikasi yang
  // bisa memberi pesan ramah.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hari_libur_whitelist (
      id TEXT PRIMARY KEY,
      scope_type TEXT NOT NULL CHECK (scope_type IN ('SHIFT', 'DIVISI')),
      scope_value TEXT NOT NULL,
      tanggal_libur DATE,
      keterangan TEXT,
      status_aktif INTEGER NOT NULL DEFAULT 1 CHECK (status_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Jam kerja pada tanggal libur dihitung dengan jenjang HARI_LIBUR, terpisah
  // dari lembur hari kerja yang memakai jenjang HARI_KERJA. Dua kolom ini
  // membekukan hasil pemisahan itu pada setiap slip yang sudah dibuat.
  if (!(await hasColumn(client, "payroll_items", "total_holiday_hours"))) {
    await client.execute(
      "ALTER TABLE payroll_items ADD COLUMN total_holiday_hours REAL NOT NULL DEFAULT 0;",
    );
  }
  if (
    !(await hasColumn(client, "payroll_items", "total_holiday_overtime_index"))
  ) {
    await client.execute(
      "ALTER TABLE payroll_items ADD COLUMN total_holiday_overtime_index REAL NOT NULL DEFAULT 0;",
    );
  }

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'holiday-whitelist-and-holiday-overtime', ?);`,
    args: [HOLIDAY_WHITELIST_MIGRATION_VERSION, now],
  });

  // Kode pemulihan password Superadmin. Baris versi ini WAJIB dicatat di sini:
  // `isDatabaseSchemaReady` membandingkan MAX(version) dengan
  // CURRENT_SCHEMA_VERSION, sehingga menaikkan konstanta tanpa mencatat
  // barisnya membuat aplikasi menganggap database selamanya belum siap dan
  // menjalankan ulang seluruh migrasi pada setiap permintaan.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'superadmin-password-recovery-codes', ?);`,
    args: [PASSWORD_RECOVERY_MIGRATION_VERSION, now],
  });

  // ── v16: Struktur Akademik & Master Data Sekolah (Fase 1) ──
  await client.execute(`
    CREATE TABLE IF NOT EXISTS akademik_tahun_ajaran (
      id_tahun_ajaran TEXT PRIMARY KEY,
      nama_tahun TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      tanggal_mulai TEXT NOT NULL,
      tanggal_selesai TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 0 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS akademik_jurusan (
      id_jurusan TEXT PRIMARY KEY,
      kode_jurusan TEXT NOT NULL,
      nama_jurusan TEXT NOT NULL,
      deskripsi TEXT,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      id_unit TEXT
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS akademik_rombel (
      id_rombel TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      tingkat INTEGER NOT NULL,
      id_jurusan TEXT,
      nama_rombel TEXT NOT NULL,
      id_wali_kelas TEXT,
      kapasitas INTEGER NOT NULL DEFAULT 36,
      ruang_kelas TEXT,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      id_unit TEXT,
      fase TEXT CHECK (fase IS NULL OR fase IN ('Fondasi', 'A', 'B', 'C', 'D', 'E', 'F'))
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS akademik_mapel (
      id_mapel TEXT PRIMARY KEY,
      kode_mapel TEXT NOT NULL,
      nama_mapel TEXT NOT NULL,
      tingkat INTEGER,
      kelompok TEXT NOT NULL DEFAULT 'Wajib' CHECK (kelompok IN ('Wajib', 'Peminatan', 'Muatan Lokal', 'Kejuruan')),
      beban_jam INTEGER NOT NULL DEFAULT 2 CHECK (beban_jam > 0),
      kkm INTEGER NOT NULL DEFAULT 75,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      id_unit TEXT,
      kode_mapel_dapodik TEXT,
      nama_mapel_dapodik TEXT,
      urutan_cetak_rapor INTEGER NOT NULL DEFAULT 0
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS akademik_guru_mapel (
      id_penugasan TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS guru_data (
      id_guru TEXT PRIMARY KEY,
      nip TEXT,
      nuptk TEXT,
      gelar TEXT,
      spesialisasi_mapel TEXT,
      status_kepegawaian TEXT DEFAULT 'Honorer',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS siswa_data (
      id_siswa TEXT PRIMARY KEY,
      nis TEXT,
      nisn TEXT,
      nama_lengkap TEXT NOT NULL,
      jenis_kelamin TEXT CHECK (jenis_kelamin IN ('L', 'P')),
      id_rombel TEXT NOT NULL,
      nama_wali TEXT,
      no_whatsapp_wali TEXT,
      alamat TEXT,
      angkatan INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Lulus', 'Pindah', 'Keluar', 'Drop Out')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'academic-foundation-v1', ?);`,
    args: [ACADEMIC_FOUNDATION_MIGRATION_VERSION, now],
  });

  // ── v17: Lepas UNIQUE dari tabel akademik yang ikut sinkronisasi ──
  //
  // UNIQUE pada tabel tersinkronisasi membuat push gagal PERMANEN: dua
  // perangkat offline boleh mendaftarkan NIS atau penugasan yang sama, dan
  // penolakan cloud menghentikan event-nya di `failed` dengan
  // `next_retry_at = NULL` — datanya hilang tanpa jalan pulih dari UI. Pelajaran
  // yang sama sudah dieja untuk `hari_libur_whitelist`; keunikannya kini
  // ditegakkan di lapisan aplikasi agar pesannya ramah dan bisa dikoreksi.
  //
  // SQLite tidak punya `DROP CONSTRAINT` dan `CREATE TABLE IF NOT EXISTS` tidak
  // memperbaiki tabel yang sudah ada, jadi tabelnya dibangun ulang — hanya bila
  // DDL tersimpan masih memuat `UNIQUE`, sehingga aman dijalankan berulang.
  await rebuildWithoutUnique(client, {
    table: "akademik_jurusan",
    createSql: `CREATE TABLE akademik_jurusan (
      id_jurusan TEXT PRIMARY KEY,
      kode_jurusan TEXT NOT NULL,
      nama_jurusan TEXT NOT NULL,
      deskripsi TEXT,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      id_unit TEXT
    );`,
    columns: "id_jurusan, kode_jurusan, nama_jurusan, deskripsi, is_aktif",
    indexes: [],
  });
  await rebuildWithoutUnique(client, {
    table: "akademik_mapel",
    createSql: `CREATE TABLE akademik_mapel (
      id_mapel TEXT PRIMARY KEY,
      kode_mapel TEXT NOT NULL,
      nama_mapel TEXT NOT NULL,
      tingkat INTEGER,
      kelompok TEXT NOT NULL DEFAULT 'Wajib' CHECK (kelompok IN ('Wajib', 'Peminatan', 'Muatan Lokal', 'Kejuruan')),
      beban_jam INTEGER NOT NULL DEFAULT 2 CHECK (beban_jam > 0),
      kkm INTEGER NOT NULL DEFAULT 75,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      id_unit TEXT
    );`,
    columns:
      "id_mapel, kode_mapel, nama_mapel, tingkat, kelompok, beban_jam, kkm, is_aktif",
    indexes: [],
  });
  await rebuildWithoutUnique(client, {
    table: "akademik_guru_mapel",
    createSql: `CREATE TABLE akademik_guru_mapel (
      id_penugasan TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL
    );`,
    columns: "id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru",
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_guru_mapel_lookup ON akademik_guru_mapel(id_rombel, id_mapel);",
    ],
  });
  await rebuildWithoutUnique(client, {
    table: "siswa_data",
    createSql: `CREATE TABLE siswa_data (
      id_siswa TEXT PRIMARY KEY,
      nis TEXT,
      nisn TEXT,
      nama_lengkap TEXT NOT NULL,
      jenis_kelamin TEXT CHECK (jenis_kelamin IN ('L', 'P')),
      id_rombel TEXT NOT NULL,
      nama_wali TEXT,
      no_whatsapp_wali TEXT,
      alamat TEXT,
      angkatan INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Lulus', 'Pindah', 'Keluar', 'Drop Out')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    columns:
      "id_siswa, nis, nisn, nama_lengkap, jenis_kelamin, id_rombel, nama_wali, no_whatsapp_wali, alamat, angkatan, status, created_at, updated_at",
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_siswa_rombel ON siswa_data(id_rombel, status);",
    ],
  });

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'academic-unique-relaxation', ?);`,
    args: [ACADEMIC_UNIQUE_RELAXATION_MIGRATION_VERSION, now],
  });

  // ── v18: Presensi Jam Mata Pelajaran & Rekonsiliasi Kehadiran Kelas (Fase 2) ──
  await client.execute(`
    CREATE TABLE IF NOT EXISTS presensi_mapel (
      id_presensi_mapel TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      jam_ke TEXT NOT NULL,
      materi_pokok TEXT,
      catatan TEXT,
      total_hadir INTEGER NOT NULL DEFAULT 0,
      total_izin INTEGER NOT NULL DEFAULT 0,
      total_sakit INTEGER NOT NULL DEFAULT 0,
      total_alfa INTEGER NOT NULL DEFAULT 0,
      total_dispensasi INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS presensi_mapel_detail (
      id_detail TEXT PRIMARY KEY,
      id_presensi_mapel TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Hadir', 'Izin', 'Sakit', 'Alfa', 'Dispensasi')),
      catatan TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'class-attendance-foundation', ?);`,
    args: [CLASS_ATTENDANCE_MIGRATION_VERSION, now],
  });

  // ── v19: Jurnal Mengajar, Kartu Pelajar & Leger Kehadiran (Fase 3) ──
  await client.execute(`
    CREATE TABLE IF NOT EXISTS jurnal_mengajar (
      id_jurnal TEXT PRIMARY KEY,
      id_presensi_mapel TEXT NOT NULL,
      materi_disampaikan TEXT,
      kendala TEXT,
      tindak_lanjut TEXT,
      paraf_nama TEXT,
      paraf_operator TEXT,
      paraf_at TEXT,
      tp_ids TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS leger_kehadiran (
      id_leger TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_siswa TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      total_hari_efektif INTEGER NOT NULL DEFAULT 0,
      hadir INTEGER NOT NULL DEFAULT 0,
      izin INTEGER NOT NULL DEFAULT 0,
      sakit INTEGER NOT NULL DEFAULT 0,
      alfa INTEGER NOT NULL DEFAULT 0,
      dispensasi INTEGER NOT NULL DEFAULT 0,
      persen_kehadiran REAL NOT NULL DEFAULT 0,
      dibekukan_at TEXT NOT NULL,
      dibekukan_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // v32 — foto profil seluruh personil, berkunci `master_data.id_unik`.
  // Cerminan DDL Rust di `storage.rs`/`turso.rs`; alasan lengkapnya di sana.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS personil_foto (
      id_unik TEXT PRIMARY KEY,
      foto_mime TEXT NOT NULL DEFAULT 'image/jpeg',
      foto_base64 TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Baris versi WAJIB dicatat: `isDatabaseSchemaReady` membandingkan
  // MAX(version) dengan CURRENT_SCHEMA_VERSION.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'personnel-photo', ?);`,
    args: [PERSONNEL_PHOTO_MIGRATION_VERSION, now],
  });

  // v33 — riwayat penggantian identitas karyawan. Khusus cloud, cerminan DDL
  // `turso.rs`; satu baris lahir setiap kali operator memilih "Gunakan Versi
  // Lokal" pada konflik ID Unik, di transaksi yang sama dengan penimpaannya.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS riwayat_identitas_karyawan (
      id_riwayat INTEGER PRIMARY KEY AUTOINCREMENT,
      waktu TEXT NOT NULL,
      id_unik TEXT NOT NULL,
      data_lama TEXT NOT NULL,
      data_baru TEXT NOT NULL,
      kode_operator TEXT,
      client_id TEXT,
      event_id TEXT
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_riwayat_identitas_id_unik ON riwayat_identitas_karyawan(id_unik);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'employee-identity-history', ?);`,
    args: [EMPLOYEE_IDENTITY_HISTORY_MIGRATION_VERSION, now],
  });

  // v34 — klaim pengiriman WhatsApp. Web dan perangkat kini sama-sama bisa
  // menguras antrean; tanpa klaim atomik dua pengirim bisa mengirim baris yang
  // sama ke wali. Dijalankan di sini, SETELAH rebuild `notifikasi_wa` di atas
  // yang menyalin daftar kolom eksplisit. Cerminan `ensure_column` di Rust.
  for (const column of ["klaim_oleh", "klaim_sampai"]) {
    if (!(await hasColumn(client, "notifikasi_wa", column))) {
      await client.execute(
        `ALTER TABLE notifikasi_wa ADD COLUMN ${column} TEXT;`,
      );
    }
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'wa-send-claim', ?);`,
    args: [WA_SEND_CLAIM_MIGRATION_VERSION, now],
  });

  // v35 — inventaris. DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  // Tidak ada kolom stok: stok dihitung dari mutasi lewat view
  // `inventory_saldo`, karena kolom stok yang ikut sync ditimpa siapa terakhir
  // menang saat dua perangkat offline.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_barang (
      id_barang TEXT PRIMARY KEY,
      kode_barang TEXT NOT NULL,
      nama_barang TEXT NOT NULL,
      kategori TEXT,
      tipe TEXT NOT NULL CHECK (tipe IN ('Aset', 'Habis Pakai')),
      satuan TEXT NOT NULL,
      bisa_expired INTEGER NOT NULL DEFAULT 0 CHECK (bisa_expired IN (0, 1)),
      stok_minimum INTEGER NOT NULL DEFAULT 0 CHECK (stok_minimum >= 0),
      tempat_utama TEXT,
      catatan TEXT,
      status_aktif INTEGER NOT NULL DEFAULT 1 CHECK (status_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      atribut TEXT,
      desimal INTEGER NOT NULL DEFAULT 0 CHECK (desimal IN (0, 1)),
      dihapus_pada TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_mutasi (
      id_mutasi TEXT PRIMARY KEY,
      id_barang TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('Masuk', 'Keluar', 'Pindah')),
      alasan TEXT NOT NULL CHECK (alasan IN (
        'Saldo Awal', 'Pengadaan', 'Hibah', 'Pengembalian',
        'Pemakaian', 'Peminjaman', 'Rusak/Afkir', 'Hilang', 'Kedaluwarsa',
        'Distribusi', 'Perubahan Kondisi',
        'Selisih Opname', 'Pembatalan')),
      tanggal TEXT NOT NULL,
      jumlah INTEGER NOT NULL CHECK (jumlah > 0),
      tempat_asal TEXT,
      kondisi_asal TEXT CHECK (kondisi_asal IN ('Baik', 'Rusak Ringan', 'Rusak Berat')),
      tempat_tujuan TEXT,
      kondisi_tujuan TEXT CHECK (kondisi_tujuan IN ('Baik', 'Rusak Ringan', 'Rusak Berat')),
      id_batch TEXT,
      tanggal_expired TEXT,
      id_ref TEXT,
      penerima_tipe TEXT CHECK (penerima_tipe IN ('Personil', 'Rombel', 'Unit', 'Umum')),
      penerima_id TEXT,
      penerima_nama TEXT,
      keperluan TEXT,
      sumber_dana TEXT,
      nomor_dokumen TEXT,
      harga_satuan INTEGER CHECK (harga_satuan IS NULL OR harga_satuan >= 0),
      catatan TEXT,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reason_code TEXT NOT NULL DEFAULT 'OPERASIONAL_RUTIN' CHECK (reason_code IN (
        'OPERASIONAL_RUTIN', 'AWAL_SEMESTER_UJIAN', 'GANTI_RUSAK_SERVIS',
        'GANTI_KEDALUWARSA', 'LONJAKAN_UKS', 'SELISIH_OPNAME', 'LAINNYA'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_mutasi_barang_tanggal ON inventory_mutasi(id_barang, tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_mutasi_batch ON inventory_mutasi(id_batch);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_mutasi_ref ON inventory_mutasi(id_ref);",
  );
  // Satu-satunya rumus stok. `CREATE VIEW IF NOT EXISTS` tidak memperbarui
  // view lama: mengubah rumusnya berarti DROP VIEW di ketiga lapis sekaligus.
  await client.execute(`
    CREATE VIEW IF NOT EXISTS inventory_saldo AS
      SELECT id_barang, MIN(tempat) AS tempat, kondisi, id_batch, SUM(delta) AS saldo
      FROM (
        SELECT id_barang, tempat_tujuan AS tempat, kondisi_tujuan AS kondisi, id_batch, jumlah AS delta
          FROM inventory_mutasi WHERE tempat_tujuan IS NOT NULL
        UNION ALL
        SELECT id_barang, tempat_asal, kondisi_asal, id_batch, -jumlah
          FROM inventory_mutasi WHERE tempat_asal IS NOT NULL
      )
      GROUP BY id_barang, LOWER(tempat), kondisi, id_batch;
  `);
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-foundation', ?);`,
    args: [INVENTORY_MIGRATION_VERSION, now],
  });

  // v36 — Buku Kunjungan UKS. Di luar snapshot (pola `absensi_foto`): data
  // kesehatan anak tidak boleh tersalin ke setiap perangkat. DDL WAJIB identik
  // dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS uks_kunjungan (
      id_kunjungan TEXT PRIMARY KEY,
      id_personil TEXT NOT NULL,
      nama_personil TEXT NOT NULL,
      kelas TEXT,
      tanggal TEXT NOT NULL,
      jam_masuk TEXT NOT NULL,
      jam_keluar TEXT,
      keluhan TEXT NOT NULL,
      tindakan TEXT,
      tindak_lanjut TEXT,
      catatan TEXT,
      dicatat_oleh TEXT NOT NULL,
      ditutup_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_uks_kunjungan_tanggal ON uks_kunjungan(tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_uks_kunjungan_personil ON uks_kunjungan(id_personil, tanggal);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'uks-visit-book', ?);`,
    args: [UKS_MIGRATION_VERSION, now],
  });

  // v37 — registri aset per unit. Hanya identitas unit; tempat dan kondisinya
  // diturunkan dari mutasi. DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_unit (
      id_unit TEXT PRIMARY KEY,
      id_barang TEXT NOT NULL,
      kode_unit TEXT NOT NULL,
      nomor_seri TEXT,
      catatan TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_unit_barang ON inventory_unit(id_barang);",
  );
  // v63: servis aset. DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_servis (
      id_servis TEXT PRIMARY KEY,
      id_barang TEXT NOT NULL,
      id_unit TEXT,
      jumlah INTEGER NOT NULL CHECK (jumlah > 0),
      tempat TEXT NOT NULL,
      kondisi_awal TEXT NOT NULL CHECK (kondisi_awal IN ('Baik', 'Rusak Ringan', 'Rusak Berat')),
      tanggal_mulai TEXT NOT NULL,
      penyedia TEXT,
      keluhan TEXT NOT NULL,
      tanggal_selesai TEXT,
      hasil TEXT CHECK (hasil IS NULL OR hasil IN ('Baik', 'Rusak Ringan', 'Rusak Berat', 'Tidak Bisa Diperbaiki')),
      biaya INTEGER CHECK (biaya IS NULL OR biaya >= 0),
      catatan_selesai TEXT,
      dibatalkan_pada TEXT,
      alasan_batal TEXT,
      dibuka_oleh TEXT NOT NULL,
      ditutup_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_servis_barang ON inventory_servis(id_barang);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-unit', ?);`,
    args: [INVENTORY_UNIT_MIGRATION_VERSION, now],
  });

  // v38 — vektor wajah terdaftar untuk verifikasi 1:1 saat scan. Ikut snapshot
  // supaya terminal offline bisa memeriksa; isinya int8 base64, bukan foto.
  // DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS personil_wajah (
      id_unik TEXT PRIMARY KEY,
      model TEXT NOT NULL,
      vektor TEXT NOT NULL,
      jumlah_sampel INTEGER NOT NULL DEFAULT 1,
      sumber TEXT NOT NULL CHECK (sumber IN ('kamera', 'foto_profil')),
      dibuat_oleh TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'face-verification', ?);`,
    args: [FACE_VERIFICATION_MIGRATION_VERSION, now],
  });

  // v39 — akuntansi berpasangan. Saldo TIDAK pernah disimpan: dihitung dari
  // baris jurnal. Jurnal append-only; koreksi = jurnal pembalik `batal-<id>`.
  // DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_akun (
      id_akun TEXT PRIMARY KEY,
      kode TEXT NOT NULL,
      nama TEXT NOT NULL,
      kelompok TEXT NOT NULL CHECK (kelompok IN ('Aset', 'Kewajiban', 'Aset Neto', 'Pendapatan', 'Beban')),
      saldo_normal TEXT NOT NULL CHECK (saldo_normal IN ('Debit', 'Kredit')),
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      dihapus_pada TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_jurnal (
      id_jurnal TEXT PRIMARY KEY,
      tanggal TEXT NOT NULL,
      seri TEXT NOT NULL,
      nomor_urut INTEGER NOT NULL CHECK (nomor_urut > 0),
      nomor TEXT NOT NULL,
      keterangan TEXT NOT NULL,
      sumber TEXT NOT NULL CHECK (sumber IN ('Manual', 'Kasbon', 'Payroll', 'Pembayaran', 'Tagihan', 'Inventaris', 'Cicilan', 'Reimburse', 'Pembatalan')),
      id_sumber TEXT,
      id_jurnal_batal TEXT,
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_jurnal_tanggal ON keu_jurnal(tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_jurnal_seri ON keu_jurnal(seri, nomor_urut);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_jurnal_baris (
      id_baris TEXT PRIMARY KEY,
      id_jurnal TEXT NOT NULL,
      id_akun TEXT NOT NULL,
      debit INTEGER NOT NULL DEFAULT 0 CHECK (debit >= 0),
      kredit INTEGER NOT NULL DEFAULT 0 CHECK (kredit >= 0),
      keterangan TEXT,
      urutan INTEGER NOT NULL DEFAULT 0,
      CHECK ((debit > 0 AND kredit = 0) OR (debit = 0 AND kredit > 0))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_jurnal_baris_jurnal ON keu_jurnal_baris(id_jurnal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_jurnal_baris_akun ON keu_jurnal_baris(id_akun);",
  );
  // Bagan akun bawaan dari berkas JSON yang sama dengan seed Rust.
  await client.batch(
    AKUN_BAWAAN.map((akun) => ({
      sql: SEED_AKUN_SQL,
      args: [
        akun.id_akun,
        akun.kode,
        akun.nama,
        akun.kelompok,
        akun.saldo_normal,
      ],
    })),
    "write",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'accounting-foundation', ?);`,
    args: [ACCOUNTING_MIGRATION_VERSION, now],
  });

  // v40 — kasbon karyawan. Sisa TIDAK disimpan: pokok dikurangi angsuran gaji
  // dan pelunasan tunai. DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_pinjaman (
      id_pinjaman TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      nama_karyawan TEXT NOT NULL,
      pokok INTEGER NOT NULL CHECK (pokok > 0),
      cicilan INTEGER NOT NULL CHECK (cicilan > 0),
      mulai_potong TEXT NOT NULL,
      keterangan TEXT,
      status TEXT NOT NULL DEFAULT 'Diajukan' CHECK (status IN ('Diajukan', 'Disetujui', 'Ditolak', 'Dibatalkan')),
      tanggal_pengajuan TEXT NOT NULL,
      diajukan_oleh TEXT NOT NULL,
      diputuskan_oleh TEXT,
      tanggal_cair TEXT,
      id_akun_kas TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_pinjaman_mutasi (
      id_mutasi TEXT PRIMARY KEY,
      id_pinjaman TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('Pencairan', 'Angsuran Gaji', 'Pelunasan Tunai', 'Pembatalan')),
      jumlah INTEGER NOT NULL CHECK (jumlah > 0),
      tanggal TEXT NOT NULL,
      id_ref TEXT,
      id_jurnal TEXT,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_pinjaman_tunda (
      id_tunda TEXT PRIMARY KEY,
      id_pinjaman TEXT NOT NULL,
      periode TEXT NOT NULL,
      alasan TEXT,
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_pinjaman_karyawan ON keu_pinjaman(id_karyawan, status);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_pinjaman_mutasi_pinjaman ON keu_pinjaman_mutasi(id_pinjaman);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_pinjaman_tunda_pinjaman ON keu_pinjaman_tunda(id_pinjaman, periode);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'employee-loan', ?);`,
    args: [EMPLOYEE_LOAN_MIGRATION_VERSION, now],
  });

  // v41 — tagihan siswa. `keu_tagihan` dan `keu_tagihan_batal` append-only;
  // status "Dibatalkan" diturunkan dari baris pembatalan. DDL WAJIB identik
  // dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_jenis_tagihan (
      id_jenis_tagihan TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      periodik TEXT NOT NULL CHECK (periodik IN ('Bulanan', 'Tahunan', 'Sekali')),
      nominal_bawaan INTEGER NOT NULL DEFAULT 0 CHECK (nominal_bawaan >= 0),
      id_akun_pendapatan TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_tarif_tagihan (
      id_tarif TEXT PRIMARY KEY,
      id_jenis_tagihan TEXT NOT NULL,
      nama_unit TEXT NOT NULL DEFAULT '',
      tingkat INTEGER,
      nominal INTEGER NOT NULL CHECK (nominal >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_keringanan (
      id_keringanan TEXT PRIMARY KEY,
      id_siswa TEXT NOT NULL,
      id_jenis_tagihan TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('Persen', 'Nominal')),
      nilai INTEGER NOT NULL CHECK (nilai > 0),
      periode_mulai TEXT,
      periode_selesai TEXT,
      alasan TEXT,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_tagihan (
      id_tagihan TEXT PRIMARY KEY,
      id_siswa TEXT NOT NULL,
      nama_siswa TEXT NOT NULL,
      id_jenis_tagihan TEXT NOT NULL,
      nama_tagihan TEXT NOT NULL,
      periode TEXT NOT NULL,
      nominal INTEGER NOT NULL CHECK (nominal >= 0),
      potongan INTEGER NOT NULL DEFAULT 0 CHECK (potongan >= 0),
      jatuh_tempo TEXT NOT NULL,
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (potongan <= nominal)
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_tagihan_batal (
      id_tagihan TEXT PRIMARY KEY,
      alasan TEXT NOT NULL,
      dibatalkan_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_tarif_jenis ON keu_tarif_tagihan(id_jenis_tagihan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_keringanan_jenis ON keu_keringanan(id_jenis_tagihan, id_siswa);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_tagihan_jenis_periode ON keu_tagihan(id_jenis_tagihan, periode);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_tagihan_siswa ON keu_tagihan(id_siswa);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'student-billing', ?);`,
    args: [STUDENT_BILLING_MIGRATION_VERSION, now],
  });

  // v42 — pembayaran tagihan siswa. `keu_pembayaran`, alokasinya, dan
  // pembatalannya append-only; `id_tagihan` alokasi yang NULL = Titipan Wali.
  // DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_seri_perangkat (
      device_code TEXT PRIMARY KEY,
      seri TEXT NOT NULL,
      nama_perangkat TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_pembayaran (
      id_pembayaran TEXT PRIMARY KEY,
      id_siswa TEXT NOT NULL,
      nama_siswa TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      seri TEXT NOT NULL,
      nomor_urut INTEGER NOT NULL CHECK (nomor_urut > 0),
      nomor TEXT NOT NULL,
      metode TEXT NOT NULL CHECK (metode IN ('Tunai', 'Transfer', 'Titipan')),
      id_akun_kas TEXT,
      total INTEGER NOT NULL CHECK (total > 0),
      keterangan TEXT,
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_pembayaran_alokasi (
      id_alokasi TEXT PRIMARY KEY,
      id_pembayaran TEXT NOT NULL,
      id_tagihan TEXT,
      nominal INTEGER NOT NULL CHECK (nominal > 0)
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_pembayaran_batal (
      id_pembayaran TEXT PRIMARY KEY,
      alasan TEXT NOT NULL,
      dibatalkan_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_pembayaran_siswa ON keu_pembayaran(id_siswa);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_pembayaran_tanggal ON keu_pembayaran(tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_pembayaran_alokasi_pembayaran ON keu_pembayaran_alokasi(id_pembayaran);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_pembayaran_alokasi_tagihan ON keu_pembayaran_alokasi(id_tagihan);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'student-payment', ?);`,
    args: [STUDENT_PAYMENT_MIGRATION_VERSION, now],
  });

  // v43 — jenis penilaian dinamis berbobot. DDL WAJIB identik dengan
  // `storage.rs` dan `turso.rs`; jenis bawaan dari berkas JSON yang sama.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS nilai_jenis (
      id_jenis TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 0 CHECK (bobot >= 0 AND bobot <= 100),
      urutan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.batch(
    JENIS_NILAI_BAWAAN.map((jenis) => ({
      sql: SEED_JENIS_SQL,
      args: [jenis.id_jenis, jenis.nama, jenis.urutan],
    })),
    "write",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'grade-type-dynamic', ?);`,
    args: [GRADE_TYPE_MIGRATION_VERSION, now],
  });

  // v44 — pengingat tagihan lewat WhatsApp: jenis `tagihan` di CHECK
  // `notifikasi_wa.jenis` (bangun ulang di atas) dan `app_wa_config.tagihan_enabled`.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'wa-billing-reminder', ?);`,
    args: [WA_BILLING_REMINDER_MIGRATION_VERSION, now],
  });

  // v45 — tutup buku. DDL WAJIB identik dengan `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_tutup_buku (
      id_tutup TEXT PRIMARY KEY,
      sampai_tanggal TEXT NOT NULL,
      dibuat_oleh TEXT NOT NULL,
      kode_perangkat TEXT NOT NULL,
      waktu_perangkat TEXT NOT NULL,
      diterima_cloud TEXT,
      saldo_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Dibuka', 'Digantikan', 'Menunggu')),
      alasan_buka TEXT,
      dibuka_oleh TEXT,
      dibuka_pada TEXT,
      diputuskan_oleh TEXT,
      diputuskan_pada TEXT,
      catatan_keputusan TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'book-closing', ?);`,
    args: [BOOK_CLOSING_MIGRATION_VERSION, now],
  });
  // v46 — kolom keputusan tutup buku (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'book-closing-decision', ?);`,
    args: [BOOK_CLOSING_DECISION_MIGRATION_VERSION, now],
  });
  // v47 — pemberitahuan WhatsApp tutup buku: jenis `tutup_buku` di CHECK
  // `notifikasi_wa.jenis` (bangun ulang di atas) dan `app_wa_config.tutup_buku_enabled`.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'wa-book-closing', ?);`,
    args: [WA_BOOK_CLOSING_MIGRATION_VERSION, now],
  });
  // v48 — foto konten situs publik (`konten_gambar`, dibuat di blok CMS).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'content-image', ?);`,
    args: [CONTENT_IMAGE_MIGRATION_VERSION, now],
  });
  // v49 — data DAPODIK pendaftar PMB (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'pmb-dapodik', ?);`,
    args: [PMB_DAPODIK_MIGRATION_VERSION, now],
  });
  // v50 — hari kerja mingguan shift (ALTER-nya ada di blok tbl_shift).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'shift-work-days', ?);`,
    args: [SHIFT_WORK_DAYS_MIGRATION_VERSION, now],
  });
  // v51 — rapel gaji. Id deterministik `rpl-<slip>-<tarif baru>`, status
  // diturunkan dari `dibatalkan_pada` dan `breakdown_snapshot.rapel` proses
  // gaji. Tanpa UNIQUE selain PK. DDL WAJIB identik dengan `storage.rs` dan
  // `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS payroll_rapel (
      id_rapel TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      nama_karyawan TEXT NOT NULL,
      id_item_asal TEXT NOT NULL,
      id_run_asal TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      rate_lama INTEGER NOT NULL CHECK (rate_lama >= 0),
      rate_baru INTEGER NOT NULL CHECK (rate_baru >= 0),
      selisih_pokok INTEGER NOT NULL,
      selisih_lembur INTEGER NOT NULL,
      selisih_komponen INTEGER NOT NULL,
      jumlah INTEGER NOT NULL CHECK (jumlah > 0),
      dibuat_oleh TEXT NOT NULL,
      dibatalkan_oleh TEXT,
      dibatalkan_pada TEXT,
      alasan_batal TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_payroll_rapel_karyawan ON payroll_rapel(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_payroll_rapel_item ON payroll_rapel(id_item_asal);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'payroll-rapel', ?);`,
    args: [PAYROLL_RAPEL_MIGRATION_VERSION, now],
  });
  // v52 — pembayaran biaya pendaftaran PMB (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'pmb-payment', ?);`,
    args: [PMB_PAYMENT_MIGRATION_VERSION, now],
  });
  // v53 — kolom tambahan barang inventaris. Isinya di `inventory_barang.atribut`
  // (ALTER-nya ada di daftar kolom di atas). DDL WAJIB identik dengan
  // `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_kolom (
      id_kolom TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      tipe TEXT NOT NULL CHECK (tipe IN ('Teks', 'Angka')),
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      dihapus_pada TEXT
    );
  `);
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-column', ?);`,
    args: [INVENTORY_COLUMN_MIGRATION_VERSION, now],
  });
  // v54 — hapus permanen kolom tambahan (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-column-delete', ?);`,
    args: [INVENTORY_COLUMN_DELETE_MIGRATION_VERSION, now],
  });
  // v55 — jumlah desimal per barang (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-decimal', ?);`,
    args: [INVENTORY_DECIMAL_MIGRATION_VERSION, now],
  });
  // v56 — email guru dan karyawan (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'personnel-email', ?);`,
    args: [PERSONNEL_EMAIL_MIGRATION_VERSION, now],
  });

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_jurnal_presensi ON jurnal_mengajar(id_presensi_mapel);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_leger_scope ON leger_kehadiran(id_tahun_ajaran, semester, id_rombel, id_siswa);",
  );

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'teaching-journal-and-attendance-ledger', ?);`,
    args: [TEACHING_JOURNAL_AND_LEDGER_MIGRATION_VERSION, now],
  });

  // ──────────────────────────────────────────────────────────────────────────
  // Versi 20: Fase 4 — Notifikasi WhatsApp & Bimbingan Konseling (BK)
  // ──────────────────────────────────────────────────────────────────────────
  await client.execute(`
    CREATE TABLE IF NOT EXISTS notifikasi_wa (
      id_notifikasi TEXT PRIMARY KEY,
      dedupe_key TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('scan_masuk', 'scan_pulang', 'bolos', 'ambang_alfa', 'koreksi_admin', 'import_manual', 'uks', 'tagihan', 'tutup_buku', 'rapor', 'radar_morning_digest')),
      id_siswa TEXT,
      tujuan_nomor TEXT NOT NULL,
      isi_pesan TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Terkirim', 'Gagal', 'Dibatalkan')),
      attempt_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      sent_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      klaim_oleh TEXT,
      klaim_sampai TEXT
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_wa_config (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL DEFAULT 'fonnte' CHECK (provider IN ('fonnte', 'wablas', 'gowa', 'custom')),
      api_key TEXT NOT NULL DEFAULT '',
      api_url TEXT,
      sender_number TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      daily_limit INTEGER NOT NULL DEFAULT 1000,
      scan_masuk_enabled INTEGER NOT NULL DEFAULT 0,
      scan_pulang_enabled INTEGER NOT NULL DEFAULT 0,
      bolos_enabled INTEGER NOT NULL DEFAULT 1,
      ambang_alfa_enabled INTEGER NOT NULL DEFAULT 1,
      koreksi_admin_enabled INTEGER NOT NULL DEFAULT 0,
      import_manual_enabled INTEGER NOT NULL DEFAULT 0,
      uks_enabled INTEGER NOT NULL DEFAULT 0,
      tagihan_enabled INTEGER NOT NULL DEFAULT 0,
      tutup_buku_enabled INTEGER NOT NULL DEFAULT 0,
      rapor_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS bk_kasus (
      id_kasus TEXT PRIMARY KEY,
      id_siswa TEXT NOT NULL,
      id_tahun_ajaran TEXT NOT NULL,
      kategori TEXT NOT NULL CHECK (kategori IN ('kedisiplinan', 'akademik', 'kehadiran', 'sosial')),
      ringkasan TEXT NOT NULL,
      kronologi TEXT,
      status TEXT NOT NULL DEFAULT 'Terbuka' CHECK (status IN ('Terbuka', 'Dalam Bimbingan', 'Selesai')),
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS bk_sesi (
      id_sesi TEXT PRIMARY KEY,
      id_kasus TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      catatan_konseling TEXT NOT NULL,
      tindak_lanjut TEXT,
      konselor TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_notifikasi_wa_status ON notifikasi_wa(status, created_at);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_notifikasi_wa_dedupe ON notifikasi_wa(dedupe_key);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_bk_kasus_siswa ON bk_kasus(id_siswa, id_tahun_ajaran);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_bk_sesi_kasus ON bk_sesi(id_kasus, tanggal);",
  );

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'phase-4-notification-and-counseling', ?);`,
    args: [PHASE_4_MIGRATION_VERSION, now],
  });

  // ── v21: Aturan jam scan baru (lihat RECALCULATE_NORMAL_WORK_SQL) ──
  //
  // Data migration, bukan DDL: dijalankan hanya sekali, dijaga baris versinya.
  // Setelah itu Jam Kerja Normal selalu ditulis dengan rumus baru oleh form
  // shift, jadi menjalankannya ulang tidak diperlukan.
  const shiftRulesApplied = await client.execute({
    sql: "SELECT COUNT(*) AS total FROM schema_migration WHERE version = ?;",
    args: [SHIFT_TIME_RULES_MIGRATION_VERSION],
  });
  if (
    Number(shiftRulesApplied.rows[0]?.total ?? 0) === 0 &&
    (await hasTable(client, "tbl_shift"))
  ) {
    await client.execute(RECALCULATE_NORMAL_WORK_SQL);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'shift-time-rules-v2', ?);`,
    args: [SHIFT_TIME_RULES_MIGRATION_VERSION, now],
  });

  // ── v22: Honor mengajar per jam pelajaran ──
  //
  // `id_guru` NULL berarti tarif berlaku untuk siapa pun yang mengajar mapel
  // itu; diisi berarti tarif khusus guru tersebut dan menang atas tarif umum.
  // SENGAJA tanpa UNIQUE selain PK: dua perangkat offline boleh membuat tarif
  // untuk mapel yang sama, dan sebuah UNIQUE akan membuat push-nya gagal
  // permanen. Cerminan DDL di `storage.rs` dan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS tarif_jp (
      id TEXT PRIMARY KEY,
      id_mapel TEXT NOT NULL,
      id_guru TEXT,
      rate_per_jp INTEGER NOT NULL CHECK (rate_per_jp >= 0),
      effective_date TEXT NOT NULL,
      status_aktif INTEGER NOT NULL DEFAULT 1 CHECK (status_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Tarif JP bawaan per orang, dan pembekuan honor mengajar di slip. Ketiganya
  // ditambahkan lewat ALTER karena tabelnya sudah ada di database lama, dan
  // pembuatan tabel yang dilewati begitu saja tidak pernah menambah kolom.
  if (!(await hasColumn(client, "salary_configs", "rate_per_jp"))) {
    await client.execute(
      "ALTER TABLE salary_configs ADD COLUMN rate_per_jp INTEGER NOT NULL DEFAULT 0;",
    );
  }
  if (!(await hasColumn(client, "payroll_items", "total_teaching_jp"))) {
    await client.execute(
      "ALTER TABLE payroll_items ADD COLUMN total_teaching_jp INTEGER NOT NULL DEFAULT 0;",
    );
  }
  if (!(await hasColumn(client, "payroll_items", "teaching_salary"))) {
    await client.execute(
      "ALTER TABLE payroll_items ADD COLUMN teaching_salary INTEGER NOT NULL DEFAULT 0;",
    );
  }

  // Baris versi ini WAJIB dicatat: `isDatabaseSchemaReady` membandingkan
  // MAX(version) dengan CURRENT_SCHEMA_VERSION, sehingga menaikkan konstanta
  // tanpa mencatat barisnya membuat aplikasi menganggap database selamanya
  // belum siap dan menjalankan ulang seluruh migrasi pada setiap permintaan.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'teaching-jp-rate', ?);`,
    args: [TEACHING_JP_RATE_MIGRATION_VERSION, now],
  });

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_tarif_jp_lookup ON tarif_jp(id_mapel, effective_date DESC);",
  );

  // ── v23: Jadwal bel sekolah (jam pelajaran ke berapa, pukul berapa) ──
  //
  // Tabel KETERANGAN: presensi kelas tetap menyimpan `jam_ke` dan honor tetap
  // dihitung per jam pelajaran, jadi baris yang belum lengkap tidak pernah
  // menghalangi presensi. Tanpa UNIQUE pada `jam_ke` — dua perangkat offline
  // boleh mendaftarkan jam yang sama, dan UNIQUE akan membuat push-nya gagal
  // permanen. Cerminan DDL di `storage.rs` dan `turso.rs`.
  await client.execute(`${LESSON_PERIOD_TABLE_SQL};`);

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_jam_pelajaran_urut ON akademik_jam_pelajaran(jam_ke, jam_mulai);",
  );

  // ── v24: Jadwal mengajar mingguan per rombel ──
  //
  // Seperti jadwal bel, tabel ini KETERANGAN: presensi kelas tetap bisa
  // dicatat tanpa jadwal, dan jadwal hanya memberi tombol isi-cepat. `hari`
  // 1=Senin sampai 7=Minggu, diturunkan dari tanggal lewat SQL supaya tidak ada
  // aritmetika tanggal yang dieja dua kali. Tanpa UNIQUE — dua perangkat
  // offline boleh menyusun jadwal yang sama.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS jadwal_mengajar (
      id_jadwal TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      hari INTEGER NOT NULL CHECK (hari BETWEEN 1 AND 7),
      jam_ke TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_jadwal_mengajar_lookup ON jadwal_mengajar(id_tahun_ajaran, id_rombel, hari);",
  );

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'teaching-schedule', ?);`,
    args: [TEACHING_SCHEDULE_MIGRATION_VERSION, now],
  });

  // ── v25: Tunjangan per JP dan per hari hadir ──
  //
  // SQLite tidak bisa mengubah CHECK lewat ALTER, jadi `payroll_components`
  // dibangun ulang. Tanpa ini hanya pemasangan BARU yang bisa memakai kedua
  // jenis itu; pemasangan lama akan menolaknya di titik simpan, dan pada jalur
  // sinkronisasi penolakan itu mengunci outbox secara permanen.
  //
  // Idempoten lewat pemeriksaan teks DDL-nya sendiri. Tidak ada baris yang
  // perlu diperbaiki lebih dulu: nilai lama tetap sah pada CHECK baru.
  // Cerminan `ensure_payroll_calc_type_values` di `storage.rs` dan `turso.rs`.
  const komponenDdl = await client.execute({
    sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payroll_components';",
  });
  const ddlKomponen = String(komponenDdl.rows[0]?.sql ?? "");
  if (ddlKomponen && !ddlKomponen.includes("'PER_JP'")) {
    const kolom =
      "id, name, category, calc_type, default_value, applies_to, is_active, created_at";
    await client.batch(
      [
        "DROP TABLE IF EXISTS payroll_components__rebuild;",
        `CREATE TABLE payroll_components__rebuild (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL CHECK (category IN ('ALLOWANCE', 'DEDUCTION')),
          calc_type TEXT NOT NULL
            CHECK (calc_type IN ('FIXED', 'PERCENTAGE', 'PER_JP', 'PER_HADIR')),
          default_value REAL NOT NULL DEFAULT 0 CHECK (default_value >= 0),
          applies_to TEXT NOT NULL DEFAULT 'ALL',
          is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        `INSERT INTO payroll_components__rebuild (${kolom}) SELECT ${kolom} FROM payroll_components;`,
        "DROP TABLE payroll_components;",
        "ALTER TABLE payroll_components__rebuild RENAME TO payroll_components;",
      ],
      "write",
    );
  }

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'payroll-per-jp-allowance', ?);`,
    args: [PER_JP_ALLOWANCE_MIGRATION_VERSION, now],
  });

  // Baris versi WAJIB dicatat: `isDatabaseSchemaReady` membandingkan
  // MAX(version) dengan CURRENT_SCHEMA_VERSION.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'lesson-period-schedule', ?);`,
    args: [LESSON_PERIOD_MIGRATION_VERSION, now],
  });

  // ── v26: Penerimaan Peserta Didik Baru (PMB) ──
  //
  // Ketiganya CLOUD-ONLY: tidak pernah masuk `SNAPSHOT_TABLES`, tidak pernah
  // dibuat `storage.rs`, dan tidak pernah melewati outbox. Presedennya
  // `password_reset_request` dan `app_mail_config`, dengan alasan yang sama
  // persis — berkas identitas seorang calon siswa tidak boleh tersalin ke
  // SQLite setiap terminal pemindai di lobi sekolah.
  //
  // Konsekuensinya PMB MENUNTUT JARINGAN, dan setiap layar yang membacanya
  // wajib mengatakan itu saat offline alih-alih menampilkan daftar kosong.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS pmb_gelombang (
      id_gelombang TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      tahun_ajaran TEXT NOT NULL,
      tanggal_buka TEXT NOT NULL,
      tanggal_tutup TEXT NOT NULL,
      kuota INTEGER NOT NULL DEFAULT 0,
      biaya_pendaftaran INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 0 CHECK(is_aktif IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      lama_bayar_hari INTEGER NOT NULL DEFAULT 7 CHECK(lama_bayar_hari BETWEEN 1 AND 60)
    );
  `);

  // PK TEXT buatan aplikasi (`pmb-<epoch>-<48 bit acak>`), bukan AUTOINCREMENT:
  // pola yang sama dengan `new_payroll_id`, yang lahir karena id epoch-detik
  // telanjang sudah pernah bertabrakan di dalam satu penyimpanan massal.
  //
  // `id_siswa` sengaja TANPA FOREIGN KEY ke `siswa_data`. Tabel itu ikut
  // snapshot, dan `apply_table` boleh menghapus lalu menulis ulang barisnya
  // saat rekonsiliasi — sebuah FK berkaskade akan menghapus jejak pendaftaran
  // diam-diam, dan gejalanya tidak akan pernah tertelusur ke sync.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS pmb_pendaftar (
      id_pendaftar TEXT PRIMARY KEY,
      nomor_pendaftaran TEXT NOT NULL,
      id_gelombang TEXT NOT NULL,
      nama_lengkap TEXT NOT NULL,
      nisn TEXT,
      jenis_kelamin TEXT CHECK(jenis_kelamin IN ('L', 'P')),
      tempat_lahir TEXT,
      tanggal_lahir TEXT,
      asal_sekolah TEXT,
      alamat TEXT,
      nama_wali TEXT NOT NULL,
      no_whatsapp_wali TEXT NOT NULL,
      email_wali TEXT,
      pilihan_jurusan TEXT,
      status TEXT NOT NULL DEFAULT 'Baru'
        CHECK(status IN ('Baru', 'Berkas Lengkap', 'Terverifikasi',
                         'Diterima', 'Ditolak', 'Dibatalkan', 'Terdaftar')),
      catatan_verifikator TEXT,
      diverifikasi_oleh TEXT,
      diverifikasi_at TEXT,
      id_siswa TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      data_dapodik TEXT,
      biaya_tagihan INTEGER NOT NULL DEFAULT 0,
      batas_bayar TEXT,
      dibayar_jumlah INTEGER,
      dibayar_tanggal TEXT,
      dibayar_metode TEXT CHECK(dibayar_metode IN ('tunai', 'transfer', 'qris', 'gateway')),
      dibayar_dicatat_oleh TEXT,
      dibayar_dicatat_at TEXT,
      pembayaran_batal_catatan TEXT,
      pilihan_unit TEXT
    );
  `);

  // `konten_base64` TIDAK boleh ikut query daftar. Satu berkas sampai 500 KB;
  // seratus pendaftar membuat balasannya puluhan megabyte. Aturan yang sama
  // dengan `photo_base64` di riwayat reset password.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS pmb_berkas (
      id_berkas TEXT PRIMARY KEY,
      id_pendaftar TEXT NOT NULL,
      jenis TEXT NOT NULL
        CHECK(jenis IN ('kartu_keluarga', 'akta_lahir', 'ijazah', 'rapor',
                        'foto', 'lainnya')),
      nama_file TEXT NOT NULL,
      mime TEXT NOT NULL
        CHECK(mime IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
      ukuran_byte INTEGER NOT NULL,
      konten_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (id_pendaftar) REFERENCES pmb_pendaftar(id_pendaftar)
        ON DELETE CASCADE
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'pmb-online', ?);`,
    args: [PMB_MIGRATION_VERSION, now],
  });

  // ── v27: Portal wali murid ──
  //
  // Dua tabel cloud-only lagi, alasan yang sama dengan PMB: sesi dan kode
  // sekali-pakai milik orang tua siswa tidak boleh tersalin ke SQLite setiap
  // terminal pemindai.
  //
  // Kode OTP disimpan sebagai hash SHA-256, tidak pernah bentuk aslinya —
  // siapa pun yang bisa membaca database sekolah tidak boleh bisa masuk sebagai
  // wali mana pun. Aturan yang sama dengan `token_hash` pada
  // `password_reset_request` dan kode pemulihan Superadmin.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS wali_otp (
      id TEXT PRIMARY KEY,
      subjek TEXT NOT NULL CHECK(subjek IN ('wali', 'pmb')),
      subjek_id TEXT NOT NULL,
      tujuan_nomor TEXT NOT NULL,
      kode_hash TEXT NOT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Menunggu'
        CHECK(status IN ('Menunggu', 'Terpakai', 'Kedaluwarsa', 'Dibatalkan')),
      delivery_status TEXT,
      delivery_error TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT
    );
  `);

  // `id_siswa` SENGAJA tanpa FOREIGN KEY ke `siswa_data`.
  //
  // Tabel itu ikut snapshot, dan `apply_table` boleh menghapus lalu menulis
  // ulang barisnya saat rekonsiliasi. Sebuah FK berkaskade akan menghapus sesi
  // wali diam-diam di tengah pemakaian, dan gejalanya ("kadang tiba-tiba
  // logout") tidak akan pernah tertelusur kembali ke sinkronisasi.
  //
  // `no_whatsapp_wali` dibekukan saat sesi lahir supaya perubahan nomor di
  // `siswa_data` langsung membuat sesi lama tidak sah pada pemeriksaan
  // berikutnya — nomor berubah berarti walinya mungkin orang yang berbeda.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS wali_session (
      session_id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      id_siswa TEXT NOT NULL,
      no_whatsapp_wali TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT,
      user_agent_hash TEXT
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'wali-portal', ?);`,
    args: [WALI_PORTAL_MIGRATION_VERSION, now],
  });

  // ── v28: Modul nilai akademik ──
  //
  // Berbeda dari seluruh tabel Fase 5: kedua tabel ini IKUT SINKRONISASI dan
  // melewati outbox. Konsekuensinya mengikat:
  //
  //   * TIDAK ADA UNIQUE selain primary key. Dua guru offline boleh menilai
  //     kelas yang sama; penolakan cloud akan menghentikan event-nya di
  //     `failed` dengan `next_retry_at = NULL` dan datanya hilang tanpa jalan
  //     pulih dari UI. Keunikan ditegakkan `assert_unique` di lapisan aplikasi.
  //   * TIDAK ADA FOREIGN KEY. `apply_table` menghapus lalu menulis ulang baris
  //     saat rekonsiliasi, dan urutan penerapan antar-tabel tidak dijamin —
  //     detail bisa tiba sebelum headernya.
  //   * Primary key TEXT buatan klien, bukan AUTOINCREMENT.
  //
  // `kkm` dibekukan dari `akademik_mapel.kkm` saat penilaian dibuat, bukan
  // di-join saat dibaca: KKM yang diubah admin di tengah semester tidak boleh
  // mengubah penilaian yang sudah berlangsung dan sudah dilihat orang tua.
  // Pola yang sama dengan `payroll_runs` yang menyimpan tarif yang dipakainya.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS nilai_penilaian (
      id_penilaian TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      jenis TEXT NOT NULL
        CHECK (jenis IN ('Tugas', 'Ulangan Harian', 'Praktik', 'UTS', 'UAS')),
      id_jenis TEXT,
      nama_penilaian TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 1,
      kkm INTEGER NOT NULL DEFAULT 75,
      nilai_maks INTEGER NOT NULL DEFAULT 100,
      catatan TEXT,
      peran_kurikulum TEXT CHECK (peran_kurikulum IS NULL OR peran_kurikulum IN ('sumatif_lm', 'sts', 'sas', 'lainnya')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // `skor` NULL berarti BELUM DINILAI, bukan nol.
  //
  // Ini perbedaan yang paling mudah salah dan paling mahal di modul ini: anak
  // yang belum sempat mengumpulkan tugas bukan anak yang mendapat nol. Setiap
  // agregasi WAJIB memakai `AVG(skor)` yang mengabaikan NULL, tidak pernah
  // `COALESCE(skor, 0)` — yang kedua menurunkan rata-rata seorang anak karena
  // gurunya belum selesai menilai.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS nilai_siswa (
      id_nilai TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      skor REAL,
      keterangan TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'academic-grades', ?);`,
    args: [GRADES_MIGRATION_VERSION, now],
  });

  // ── v29: Unit satuan pendidikan ──
  //
  // Daftar unit (TK, SD, SMP, ...) dikelola user di halaman Akademik, lalu
  // dipakai sebagai dropdown di formulir peserta didik, guru/PTK, dan karyawan.
  // SENGAJA tanpa UNIQUE pada `nama_unit`: tabel ini ikut sinkronisasi, dan dua
  // perangkat offline yang mendaftarkan nama sama akan membuat push-nya gagal
  // PERMANEN (`next_retry_at = NULL`). Duplikatnya dicegah di lapisan aplikasi.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS akademik_unit (
      id_unit TEXT PRIMARY KEY,
      nama_unit TEXT NOT NULL,
      keterangan TEXT,
      urutan INTEGER NOT NULL DEFAULT 0,
      status_aktif INTEGER NOT NULL DEFAULT 1 CHECK (status_aktif IN (0, 1)),
      jenjang TEXT CHECK (jenjang IS NULL OR jenjang IN ('PAUD', 'SD', 'SMP', 'SMA', 'SMK', 'UMUM')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'academic-unit', ?);`,
    args: [ACADEMIC_UNIT_MIGRATION_VERSION, now],
  });

  await client.execute(`
    CREATE TABLE IF NOT EXISTS wali_kredensial (
      id_siswa TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      changed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'wali-kredensial', ?);`,
    args: [WALI_KREDENSIAL_MIGRATION_VERSION, now],
  });

  await client.execute(`
    CREATE TABLE IF NOT EXISTS berita (
      id_berita TEXT PRIMARY KEY,
      judul TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      ringkasan TEXT NOT NULL,
      isi TEXT NOT NULL,
      gambar_sampul TEXT,
      status TEXT NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft', 'Terbit')),
      tanggal_terbit TEXT,
      penulis TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS konten_publik (
      halaman TEXT NOT NULL,
      kunci TEXT NOT NULL,
      nilai TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (halaman, kunci)
    );
  `);

  // v48 — foto konten situs publik. Cloud-only seperti `konten_publik`:
  // tidak pernah disalin ke perangkat, dirujuk dari konten lewat id hash.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS konten_gambar (
      id_gambar TEXT PRIMARY KEY,
      jenis TEXT NOT NULL CHECK (jenis IN ('image/webp', 'image/jpeg')),
      data_base64 TEXT NOT NULL,
      ukuran_byte INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'cms-landing-page', ?);`,
    args: [CMS_LANDING_PAGE_MIGRATION_VERSION, now],
  });

  await client.execute(`
    INSERT OR IGNORE INTO konten_publik (halaman, kunci, nilai) VALUES
    ('profil', 'visi', 'Mewujudkan generasi unggul, berakhlak mulia, berwawasan global, dan berdaya saing di era digital.'),
    ('profil', 'misi', '["Menyelenggarakan pendidikan holistik berbasis karakter dan nilai-nilai luhur.","Mengembangkan potensi akademik dan non-akademik siswa melalui kurikulum terintegrasi teknologi.","Menciptakan lingkungan belajar yang adaptif, inovatif, dan berstandar internasional.","Membangun kemitraan strategis dengan dunia industri dan perguruan tinggi terkemuka."]'),
    ('profil', 'sejarah', 'Didirikan dengan dedikasi untuk memajukan kualitas pendidikan, sekolah kami terus bertransformasi menjadi lembaga pendidikan percontohan yang melahirkan lulusan berprestasi di kancah nasional maupun internasional.'),
    ('profil', 'sambutan', 'Selamat datang di portal resmi sekolah kami. Kami berkomitmen memberikan layanan pendidikan terbaik yang menumbuhkan potensi setiap siswa secara optimal dalam lingkungan belajar yang aman, cerdas, dan berkarakter.'),
    ('kontak', 'jam_operasional', 'Senin – Jumat: 07.00 – 15.30 WIB'),
    ('kontak', 'catatan_pelayanan', 'Pelayanan administrasi dan konsultasi orang tua dilayani pada jam kerja operasional sekolah.'),
    ('kontak', 'instagram', ''),
    ('kontak', 'facebook', ''),
    ('kontak', 'youtube', ''),
    ('landing', 'hero_tagline', 'Pendidikan Karakter & Teknologi Menuju Masa Depan'),
    ('landing', 'hero_subtagline', 'Mempersiapkan Generasi Pemimpin Cerdas, Mandiri, dan Berakhlak Mulia di Era Digital'),
    ('landing', 'fasilitas_pengantar', 'Lingkungan kampus hijau dengan sarana prasarana modern untuk mendukung eksplorasi sains, seni, dan teknologi.'),
    ('landing', 'ekskul_pengantar', 'Wadah pembinaan minat dan bakat siswa dalam bidang kepemimpinan, olahraga, seni, dan sains teknologi.');
  `);

  await client.execute(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_berita_slug ON berita(slug);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_berita_status_terbit ON berita(status, tanggal_terbit DESC);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_konten_publik_halaman ON konten_publik(halaman);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_presensi_mapel_lookup ON presensi_mapel(id_tahun_ajaran, id_rombel, id_mapel, tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_presensi_mapel_detail_parent ON presensi_mapel_detail(id_presensi_mapel);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_presensi_mapel_detail_siswa ON presensi_mapel_detail(id_siswa, created_at);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_rombel_ta ON akademik_rombel(id_tahun_ajaran);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_siswa_rombel ON siswa_data(id_rombel, status);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_guru_mapel_lookup ON akademik_guru_mapel(id_rombel, id_mapel);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_master_operator_role_id ON master_operator(role_id);",
  );

  // Email operator dipakai sebagai identitas pencarian pada "Lupa Password",
  // jadi ia harus unik. Index parsial: baris operator lama yang email-nya masih
  // NULL tidak saling bentrok dan tetap boleh ada lebih dari satu.
  await client.execute(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_master_operator_email ON master_operator(LOWER(email)) WHERE email IS NOT NULL AND TRIM(email) <> '';",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_password_reset_operator ON password_reset_request(operator_id, status, requested_at DESC);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_password_reset_token ON password_reset_request(token_hash);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_password_reset_challenge ON password_reset_request(challenge_hash);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_absensi_foto_tanggal ON absensi_foto(tanggal_kerja, timestamp_scan DESC);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_absensi_foto_karyawan ON absensi_foto(id_karyawan, tanggal_kerja);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_absensi_foto_sesi ON absensi_foto(id_sesi);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_role_permission_role ON role_permission(role_id, is_allowed);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_app_session_operator_active ON app_session(operator_id, revoked_at, expires_at);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_auth_login_rate_limit_blocked ON auth_login_rate_limit(blocked_until);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_sync_receipt_client_status ON sync_operation_receipt(client_id, status, processed_at);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_sync_change_domain_revision ON sync_change_log(domain, revision);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_import_offline_status ON import_offline(status_proses, timestamp_input);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hari_libur_whitelist_scope ON hari_libur_whitelist(scope_type, scope_value, status_aktif);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hari_libur_whitelist_tanggal ON hari_libur_whitelist(tanggal_libur, status_aktif);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_payroll_items_run ON payroll_items(payroll_run_id);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_payroll_items_karyawan ON payroll_items(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_payroll_runs_status ON payroll_runs(status, period_start);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_salary_configs_karyawan ON salary_configs(id_karyawan, effective_date DESC);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_pmb_pendaftar_gelombang ON pmb_pendaftar(id_gelombang, status, created_at DESC);",
  );
  // Nomor pendaftaran dihasilkan MESIN dan dipakai pendaftar untuk memeriksa
  // statusnya. Unique aman di sini justru karena tabel ini tidak pernah
  // melewati outbox: ia ditulis langsung dalam keadaan online, sehingga
  // bentroknya muncul saat itu juga sebagai error yang bisa dijawab — bukan
  // sebagai push yang mati permanen dengan `next_retry_at = NULL`.
  await client.execute(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_pmb_pendaftar_nomor ON pmb_pendaftar(nomor_pendaftaran);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_pmb_berkas_pendaftar ON pmb_berkas(id_pendaftar);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_wali_otp_subjek ON wali_otp(subjek, subjek_id, status, created_at DESC);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_wali_session_siswa ON wali_session(id_siswa, expires_at);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_penilaian_kelas ON nilai_penilaian(id_tahun_ajaran, semester, id_rombel, id_mapel);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_siswa_penilaian ON nilai_siswa(id_penilaian);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_siswa_siswa ON nilai_siswa(id_siswa, created_at);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_akademik_unit_urut ON akademik_unit(status_aktif, urutan, nama_unit);",
  );

  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_wali_kredensial_siswa ON wali_kredensial(id_siswa);",
  );

  // ── v57: Data DAPODIK per siswa ──
  //
  // Cloud-only seperti PMB: NIK, No KK, dan penghasilan orang tua tidak boleh
  // tersalin ke SQLite setiap terminal pemindai. Tanpa FOREIGN KEY ke
  // `siswa_data`, alasan yang sama dengan `pmb_pendaftar.id_siswa`. Cerminan
  // `turso.rs`; salinan dari PMB ditaruh paling akhir supaya kolom
  // `pmb_pendaftar.data_dapodik` pasti sudah ada. Lihat `validations/siswa-dapodik.ts`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS siswa_dapodik (
      id_siswa TEXT PRIMARY KEY,
      tempat_lahir TEXT,
      tanggal_lahir TEXT,
      sekolah_asal TEXT,
      data_dapodik TEXT,
      diubah_oleh TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  await client.execute(`${SQL_SALIN_DAPODIK_PMB};`);
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'student-dapodik', ?);`,
    args: [STUDENT_DAPODIK_MIGRATION_VERSION, now],
  });

  // ── v58: Unit tujuan PMB dan unit pemilik jurusan ──
  //
  // Ditaruh paling akhir, SETELAH `rebuildWithoutUnique` membangun ulang
  // `akademik_jurusan` dengan daftar kolom eksplisit. NULL = jurusan berlaku
  // di semua unit. Cerminan `ensure_column` di `turso.rs` dan `storage.rs`.
  for (const [table, column, sql] of [
    [
      "akademik_jurusan",
      "id_unit",
      "ALTER TABLE akademik_jurusan ADD COLUMN id_unit TEXT;",
    ],
    [
      "pmb_pendaftar",
      "pilihan_unit",
      "ALTER TABLE pmb_pendaftar ADD COLUMN pilihan_unit TEXT;",
    ],
  ] as const) {
    if (!(await hasColumn(client, table, column))) await client.execute(sql);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'pmb-unit', ?);`,
    args: [PMB_UNIT_MIGRATION_VERSION, now],
  });

  // ── v59: Berkas siswa ──
  //
  // Cloud-only seperti `pmb_berkas`. Berkas pendaftar yang sudah menjadi
  // siswa dipindah ke sini, tidak disalin. Cerminan `turso.rs`; lihat
  // `validations/berkas-sekolah.ts`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS siswa_berkas (
      id_berkas TEXT PRIMARY KEY,
      id_siswa TEXT NOT NULL,
      jenis TEXT NOT NULL
        CHECK(jenis IN ('kartu_keluarga', 'akta_lahir', 'ijazah', 'rapor',
                        'foto', 'lainnya')),
      nama_file TEXT NOT NULL,
      mime TEXT NOT NULL
        CHECK(mime IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
      ukuran_byte INTEGER NOT NULL,
      konten_base64 TEXT NOT NULL,
      diunggah_oleh TEXT,
      created_at TEXT NOT NULL
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_siswa_berkas_siswa ON siswa_berkas(id_siswa);",
  );
  await client.batch(
    [`${SQL_PINDAH_BERKAS_PMB};`, `${SQL_BUANG_BERKAS_PMB_TERPINDAH};`],
    "write",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'student-files', ?);`,
    args: [STUDENT_FILES_MIGRATION_VERSION, now],
  });

  // ── v60: Unit mapel/rombel, jam pelajaran per unit dan hari, bunyi bel ──
  //
  // Kolom unit ditaruh SETELAH `rebuildWithoutUnique`, yang menyalin daftar
  // kolom eksplisit. NULL = mapel semua unit / rombel belum diatur.
  for (const [table, column, sql] of [
    [
      "akademik_mapel",
      "id_unit",
      "ALTER TABLE akademik_mapel ADD COLUMN id_unit TEXT;",
    ],
    [
      "akademik_rombel",
      "id_unit",
      "ALTER TABLE akademik_rombel ADD COLUMN id_unit TEXT;",
    ],
  ] as const) {
    if (!(await hasColumn(client, table, column))) await client.execute(sql);
  }

  // SQLite tidak bisa mengubah CHECK lewat ALTER, jadi jadwal bel dibangun
  // ulang untuk jenis `Pulang`; kolom barunya ikut di DDL yang sama. Baris
  // lama menjadi "semua unit, setiap hari, berbunyi". Idempoten lewat teks
  // DDL-nya. Cerminan `ensure_lesson_period_shape` di `storage.rs`/`turso.rs`.
  const belDdl = await client.execute({
    sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'akademik_jam_pelajaran';",
  });
  const ddlBel = String(belDdl.rows[0]?.sql ?? "");
  if (ddlBel && !ddlBel.includes("'Pulang'")) {
    const kolom =
      "id_jam_pelajaran, jam_ke, jam_mulai, jam_selesai, jenis, keterangan, is_aktif, created_at, updated_at";
    await client.batch(
      [
        "DROP TABLE IF EXISTS akademik_jam_pelajaran__rebuild;",
        `${LESSON_PERIOD_TABLE_SQL.replace(
          "IF NOT EXISTS akademik_jam_pelajaran",
          "akademik_jam_pelajaran__rebuild",
        )};`,
        `INSERT INTO akademik_jam_pelajaran__rebuild (${kolom}) SELECT ${kolom} FROM akademik_jam_pelajaran;`,
        "DROP TABLE akademik_jam_pelajaran;",
        "ALTER TABLE akademik_jam_pelajaran__rebuild RENAME TO akademik_jam_pelajaran;",
        "CREATE INDEX IF NOT EXISTS idx_jam_pelajaran_urut ON akademik_jam_pelajaran(jam_ke, jam_mulai);",
      ],
      "write",
    );
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'unit-jp-bell', ?);`,
    args: [UNIT_JP_BELL_MIGRATION_VERSION, now],
  });
  // v61: hapus barang salah input (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-item-delete', ?);`,
    args: [INVENTORY_ITEM_DELETE_MIGRATION_VERSION, now],
  });
  // v74: hapus permanen akun (ALTER-nya ada di daftar kolom di atas).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'accounting-account-delete', ?);`,
    args: [ACCOUNT_DELETE_MIGRATION_VERSION, now],
  });
  // v75: periode kinerja `Rentang Tanggal` dan sumber jurnal `Reimburse`; CHECK
  // keduanya dibangun ulang oleh blok salin-DDL dan blok `keu_jurnal` di bawah.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'kinerja-periode-reimburse-jurnal', ?);`,
    args: [KINERJA_REIMBURSE_MIGRATION_VERSION, now],
  });
  // v76: daftar perangkat dan sakelar cabut (`perangkat_terdaftar`, T-18).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'perangkat-terdaftar', ?);`,
    args: [PERANGKAT_MIGRATION_VERSION, now],
  });
  // v77: `master_operator.totp_last_step` (T-26; ALTER-nya di daftar kolom).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'totp-langkah-terakhir', ?);`,
    args: [TOTP_LANGKAH_MIGRATION_VERSION, now],
  });
  // v78: `payroll_components.basis_persen` & `master_data.created_at`.
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'payroll-basis-persen-dan-urutan-personil', ?);`,
    args: [PAYROLL_BASIS_PERSONIL_MIGRATION_VERSION, now],
  });
  // v79: izin `teaching_journal.manage_all` di `app_permission` (T-63).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'teaching-journal-manage-all', ?);`,
    args: [TEACHING_JOURNAL_SCOPE_MIGRATION_VERSION, now],
  });
  // v80: kirim slip gaji ke email karyawan (`app_payroll_slip_setting`,
  // `payroll_slip_email`, khusus cloud — tidak masuk snapshot/SQLite lokal)
  // dan izin sensitif `payroll.slip.send`. DDL wajib identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_payroll_slip_setting (
        kunci TEXT PRIMARY KEY,
        nilai TEXT NOT NULL,
        diubah_oleh TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS payroll_slip_email (
        id_kirim TEXT PRIMARY KEY,
        payroll_run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
        payroll_item_id TEXT NOT NULL,
        id_karyawan TEXT NOT NULL,
        nama_karyawan TEXT NOT NULL,
        email_tujuan TEXT NOT NULL DEFAULT '',
        jenis TEXT NOT NULL CHECK (jenis IN ('Otomatis', 'Manual')),
        status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Terkirim', 'Gagal', 'Tanpa Email', 'Dibatalkan')),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        klaim_oleh TEXT,
        klaim_sampai TEXT,
        dipicu_oleh TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        sent_at TEXT
    );
  `);
  await client.execute(
    `UPDATE payroll_slip_email
     SET status = 'Dibatalkan',
         last_error = 'Duplikat antrean dibersihkan migrasi',
         updated_at = datetime('now')
     WHERE status = 'Menunggu'
       AND id_kirim NOT IN (
         SELECT MIN(id_kirim) FROM payroll_slip_email
         WHERE status = 'Menunggu'
         GROUP BY payroll_item_id
       );`,
  );
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_payroll_slip_email_run ON payroll_slip_email(payroll_run_id, created_at DESC);",
    "CREATE INDEX IF NOT EXISTS idx_payroll_slip_email_status ON payroll_slip_email(status, created_at ASC);",
    "CREATE INDEX IF NOT EXISTS idx_payroll_slip_email_item ON payroll_slip_email(payroll_item_id, created_at DESC);",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_slip_email_menunggu_unik ON payroll_slip_email(payroll_item_id) WHERE status = 'Menunggu';",
  ]) {
    await client.execute(sql);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'payroll-slip-email', ?);`,
    args: [PAYROLL_SLIP_EMAIL_MIGRATION_VERSION, now],
  });
  // v81: fondasi autentikasi portal guru dan portal ujian siswa di web-public
  // (`guru_portal_session`, `siswa_kredensial`, `siswa_portal_session`, khusus cloud).
  // DDL wajib identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS guru_portal_session (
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
  await client.execute(`
    CREATE TABLE IF NOT EXISTS siswa_kredensial (
      id_siswa TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      changed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS siswa_portal_session (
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
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_guru_portal_session_guru ON guru_portal_session(id_guru, expires_at);",
    "CREATE INDEX IF NOT EXISTS idx_guru_portal_session_operator ON guru_portal_session(operator_id, expires_at);",
    "CREATE INDEX IF NOT EXISTS idx_siswa_kredensial_siswa ON siswa_kredensial(id_siswa);",
    "CREATE INDEX IF NOT EXISTS idx_siswa_portal_session_siswa ON siswa_portal_session(id_siswa, expires_at);",
  ]) {
    await client.execute(sql);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'portal-ujian-auth', ?);`,
    args: [PORTAL_UJIAN_AUTH_MIGRATION_VERSION, now],
  });
  // v82: bank soal guru, butir soal, dan gambar soal (khusus cloud).
  // DDL wajib identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_gambar (
      id_gambar TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
      ukuran_byte INTEGER NOT NULL CHECK (ukuran_byte > 0 AND ukuran_byte <= 409600),
      data_base64 TEXT NOT NULL,
      diunggah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_paket (
      id_paket TEXT PRIMARY KEY,
      id_guru TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      judul TEXT NOT NULL,
      deskripsi TEXT,
      tingkat INTEGER,
      is_arsip INTEGER NOT NULL DEFAULT 0 CHECK (is_arsip IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_butir (
      id_butir TEXT PRIMARY KEY,
      id_paket TEXT NOT NULL,
      urutan INTEGER NOT NULL DEFAULT 1,
      tipe TEXT NOT NULL CHECK (tipe IN ('pg', 'isian_angka', 'isian_singkat', 'uraian')),
      pertanyaan_teks TEXT NOT NULL,
      id_gambar_soal TEXT,
      id_video_soal TEXT,
      opsi_json TEXT,
      kunci_json TEXT,
      pembahasan_teks TEXT,
      bobot_poin REAL NOT NULL DEFAULT 1 CHECK (bobot_poin > 0),
      izinkan_foto_jawaban INTEGER NOT NULL DEFAULT 0 CHECK (izinkan_foto_jawaban IN (0, 1)),
      is_anulir INTEGER NOT NULL DEFAULT 0 CHECK (is_anulir IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_ujian_gambar_pengunggah ON ujian_gambar(diunggah_oleh, created_at);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_paket_guru_mapel ON ujian_paket(id_guru, id_mapel, is_arsip);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_paket_updated ON ujian_paket(id_guru, updated_at);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_butir_paket_urutan ON ujian_butir(id_paket, urutan);",
  ]) {
    await client.execute(sql);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'portal-ujian-bank-soal', ?);`,
    args: [PORTAL_UJIAN_BANK_SOAL_MIGRATION_VERSION, now],
  });
  // v83: jadwal ujian, peserta ujian, dan jawaban per butir (khusus cloud).
  // DDL wajib identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_jadwal (
      id_jadwal TEXT PRIMARY KEY,
      id_paket TEXT NOT NULL,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      id_jenis TEXT NOT NULL,
      id_penilaian TEXT,
      id_jadwal_induk TEXT,
      kebijakan_remedial TEXT CHECK (kebijakan_remedial IS NULL OR kebijakan_remedial IN ('maks_kkm', 'nilai_terbaik', 'nilai_terakhir')),
      nama_penilaian TEXT NOT NULL,
      tanggal_nilai TEXT NOT NULL,
      bobot_penilaian INTEGER NOT NULL DEFAULT 10 CHECK (bobot_penilaian >= 1 AND bobot_penilaian <= 100),
      mulai_at TEXT NOT NULL,
      selesai_at TEXT NOT NULL,
      durasi_menit INTEGER NOT NULL CHECK (durasi_menit >= 1 AND durasi_menit <= 600),
      nilai_maks INTEGER NOT NULL DEFAULT 100 CHECK (nilai_maks >= 1 AND nilai_maks <= 1000),
      kkm INTEGER NOT NULL DEFAULT 75 CHECK (kkm >= 0 AND kkm <= 100),
      acak_soal INTEGER NOT NULL DEFAULT 1 CHECK (acak_soal IN (0, 1)),
      acak_opsi INTEGER NOT NULL DEFAULT 1 CHECK (acak_opsi IN (0, 1)),
      token_ruang TEXT,
      mode_hasil TEXT NOT NULL DEFAULT 'skor_saja' CHECK (mode_hasil IN ('sembunyikan', 'skor_saja', 'skor_pembahasan')),
      status TEXT NOT NULL DEFAULT 'Draf' CHECK (status IN ('Draf', 'Terbit', 'Ditutup')),
      mode_keamanan TEXT NOT NULL DEFAULT 'standar' CHECK (mode_keamanan IN ('standar', 'ketat')),
      batas_pelanggaran INTEGER NOT NULL DEFAULT 3 CHECK (batas_pelanggaran >= 1 AND batas_pelanggaran <= 20),
      aksi_pelanggaran TEXT NOT NULL DEFAULT 'peringatan' CHECK (aksi_pelanggaran IN ('peringatan', 'kunci_pengawas', 'auto_kumpul')),
      wajib_fullscreen INTEGER NOT NULL DEFAULT 0 CHECK (wajib_fullscreen IN (0, 1)),
      kunci_perangkat INTEGER NOT NULL DEFAULT 0 CHECK (kunci_perangkat IN (0, 1)),
      blokir_salin_tempel INTEGER NOT NULL DEFAULT 0 CHECK (blokir_salin_tempel IN (0, 1)),
      watermark_layar INTEGER NOT NULL DEFAULT 0 CHECK (watermark_layar IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_peserta (
      id_peserta TEXT PRIMARY KEY,
      id_jadwal TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      mulai_at TEXT,
      kumpul_at TEXT,
      batas_at TEXT,
      jumlah_pindah_tab INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_pindah_tab >= 0),
      status_koreksi TEXT NOT NULL DEFAULT 'Belum_Mulai' CHECK (status_koreksi IN ('Belum_Mulai', 'Mengerjakan', 'Menunggu_Uraian', 'Selesai')),
      skor_akhir REAL,
      disinkron_nilai_at TEXT,
      pelanggaran_efektif INTEGER NOT NULL DEFAULT 0 CHECK (pelanggaran_efektif >= 0),
      is_terkunci INTEGER NOT NULL DEFAULT 0 CHECK (is_terkunci IN (0, 1)),
      terkunci_at TEXT,
      alasan_terkunci TEXT,
      jumlah_buka_kunci INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_buka_kunci >= 0),
      token_perangkat_hash TEXT,
      jumlah_reset_perangkat INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_reset_perangkat >= 0),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_jawaban (
      id_jawaban TEXT PRIMARY KEY,
      id_peserta TEXT NOT NULL,
      id_butir TEXT NOT NULL,
      jawaban_json TEXT,
      id_gambar_jawaban TEXT,
      skor_poin REAL,
      dinilai_otomatis INTEGER NOT NULL DEFAULT 0 CHECK (dinilai_otomatis IN (0, 1)),
      catatan_guru TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_ujian_jadwal_guru_status ON ujian_jadwal(id_guru, status, mulai_at);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_jadwal_rombel_status ON ujian_jadwal(id_rombel, status, mulai_at);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_jadwal_paket ON ujian_jadwal(id_paket);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_jadwal_induk ON ujian_jadwal(id_jadwal_induk);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_peserta_jadwal_status ON ujian_peserta(id_jadwal, status_koreksi);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_peserta_siswa ON ujian_peserta(id_siswa, updated_at);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_jawaban_peserta ON ujian_jawaban(id_peserta);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_jawaban_butir ON ujian_jawaban(id_butir);",
  ]) {
    await client.execute(sql);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'portal-ujian-pelaksanaan', ?);`,
    args: [PORTAL_UJIAN_PELAKSANAAN_MIGRATION_VERSION, now],
  });
  // v84: keamanan ruang ujian lapis 1 (khusus cloud).
  // DDL wajib identik dengan `turso.rs`.
  for (const [table, column, sql] of [
    [
      "ujian_jadwal",
      "mode_keamanan",
      "ALTER TABLE ujian_jadwal ADD COLUMN mode_keamanan TEXT NOT NULL DEFAULT 'standar' CHECK (mode_keamanan IN ('standar', 'ketat'));",
    ],
    [
      "ujian_jadwal",
      "batas_pelanggaran",
      "ALTER TABLE ujian_jadwal ADD COLUMN batas_pelanggaran INTEGER NOT NULL DEFAULT 3 CHECK (batas_pelanggaran >= 1 AND batas_pelanggaran <= 20);",
    ],
    [
      "ujian_jadwal",
      "aksi_pelanggaran",
      "ALTER TABLE ujian_jadwal ADD COLUMN aksi_pelanggaran TEXT NOT NULL DEFAULT 'peringatan' CHECK (aksi_pelanggaran IN ('peringatan', 'kunci_pengawas', 'auto_kumpul'));",
    ],
    [
      "ujian_jadwal",
      "wajib_fullscreen",
      "ALTER TABLE ujian_jadwal ADD COLUMN wajib_fullscreen INTEGER NOT NULL DEFAULT 0 CHECK (wajib_fullscreen IN (0, 1));",
    ],
    [
      "ujian_jadwal",
      "kunci_perangkat",
      "ALTER TABLE ujian_jadwal ADD COLUMN kunci_perangkat INTEGER NOT NULL DEFAULT 0 CHECK (kunci_perangkat IN (0, 1));",
    ],
    [
      "ujian_jadwal",
      "blokir_salin_tempel",
      "ALTER TABLE ujian_jadwal ADD COLUMN blokir_salin_tempel INTEGER NOT NULL DEFAULT 0 CHECK (blokir_salin_tempel IN (0, 1));",
    ],
    [
      "ujian_jadwal",
      "watermark_layar",
      "ALTER TABLE ujian_jadwal ADD COLUMN watermark_layar INTEGER NOT NULL DEFAULT 0 CHECK (watermark_layar IN (0, 1));",
    ],
    [
      "ujian_peserta",
      "pelanggaran_efektif",
      "ALTER TABLE ujian_peserta ADD COLUMN pelanggaran_efektif INTEGER NOT NULL DEFAULT 0 CHECK (pelanggaran_efektif >= 0);",
    ],
    [
      "ujian_peserta",
      "is_terkunci",
      "ALTER TABLE ujian_peserta ADD COLUMN is_terkunci INTEGER NOT NULL DEFAULT 0 CHECK (is_terkunci IN (0, 1));",
    ],
    [
      "ujian_peserta",
      "terkunci_at",
      "ALTER TABLE ujian_peserta ADD COLUMN terkunci_at TEXT;",
    ],
    [
      "ujian_peserta",
      "alasan_terkunci",
      "ALTER TABLE ujian_peserta ADD COLUMN alasan_terkunci TEXT;",
    ],
    [
      "ujian_peserta",
      "jumlah_buka_kunci",
      "ALTER TABLE ujian_peserta ADD COLUMN jumlah_buka_kunci INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_buka_kunci >= 0);",
    ],
    [
      "ujian_peserta",
      "token_perangkat_hash",
      "ALTER TABLE ujian_peserta ADD COLUMN token_perangkat_hash TEXT;",
    ],
    [
      "ujian_peserta",
      "jumlah_reset_perangkat",
      "ALTER TABLE ujian_peserta ADD COLUMN jumlah_reset_perangkat INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_reset_perangkat >= 0);",
    ],
  ] as const) {
    if (!(await hasColumn(client, table, column))) await client.execute(sql);
  }
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_pelanggaran (
      id_pelanggaran TEXT PRIMARY KEY,
      id_peserta TEXT NOT NULL,
      id_jadwal TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN (
        'pindah_tab',
        'hilang_fokus',
        'keluar_fullscreen',
        'split_screen',
        'akses_perangkat_lain',
        'salin_tempel',
        'shortcut_terlarang',
        'multi_monitor',
        'multi_tab_browser',
        'manipulasi_tampilan'
      )),
      tingkat TEXT NOT NULL DEFAULT 'berat' CHECK (tingkat IN ('ringan', 'berat')),
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_ujian_pelanggaran_peserta ON ujian_pelanggaran(id_peserta, created_at);",
    "CREATE INDEX IF NOT EXISTS idx_ujian_pelanggaran_jadwal ON ujian_pelanggaran(id_jadwal, created_at);",
  ]) {
    await client.execute(sql);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'portal-ujian-keamanan', ?);`,
    args: [PORTAL_UJIAN_KEAMANAN_MIGRATION_VERSION, now],
  });
  // v62: sumber jurnal `Inventaris`, lalu v65: `Cicilan`. Cermin `ensure_journal_source_values` di
  // `storage.rs`/`turso.rs`. Indeks dan trigger cloud dipasang ulang dari
  // definisinya sendiri SETELAH baris disalin: trigger `trg_sync_append_*`
  // hanya dibuat Rust, dan tanpanya perangkat tidak pernah menerima jurnal
  // baru dari Web.
  const jurnalDdl = await client.execute(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'keu_jurnal';",
  );
  const ddlJurnal = String(jurnalDdl.rows[0]?.sql ?? "");
  if (ddlJurnal && !ddlJurnal.includes("'Reimburse'")) {
    const turunan = await client.execute(
      "SELECT sql FROM sqlite_master WHERE tbl_name = 'keu_jurnal' AND type IN ('index', 'trigger') AND sql IS NOT NULL ORDER BY type, name;",
    );
    const kolom =
      "id_jurnal, tanggal, seri, nomor_urut, nomor, keterangan, sumber, id_sumber, id_jurnal_batal, dibuat_oleh, created_at";
    await client.batch(
      [
        "DROP TABLE IF EXISTS keu_jurnal__rebuild;",
        `CREATE TABLE keu_jurnal__rebuild (
          id_jurnal TEXT PRIMARY KEY,
          tanggal TEXT NOT NULL,
          seri TEXT NOT NULL,
          nomor_urut INTEGER NOT NULL CHECK (nomor_urut > 0),
          nomor TEXT NOT NULL,
          keterangan TEXT NOT NULL,
          sumber TEXT NOT NULL CHECK (sumber IN ('Manual', 'Kasbon', 'Payroll', 'Pembayaran', 'Tagihan', 'Inventaris', 'Cicilan', 'Reimburse', 'Pembatalan')),
          id_sumber TEXT,
          id_jurnal_batal TEXT,
          dibuat_oleh TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        `INSERT INTO keu_jurnal__rebuild (${kolom}) SELECT ${kolom} FROM keu_jurnal;`,
        "DROP TABLE keu_jurnal;",
        "ALTER TABLE keu_jurnal__rebuild RENAME TO keu_jurnal;",
        ...turunan.rows.map((row) => String(row.sql)),
      ],
      "write",
    );
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'journal-source-inventory', ?);`,
    args: [JOURNAL_SOURCE_INVENTORY_MIGRATION_VERSION, now],
  });
  // 'Import Manual' baru masuk CHECK `sumber`/`sumber_data` pada 2026-09-10;
  // cloud yang lebih tua menolak setiap import manual. DDL lama disalin apa
  // adanya dan hanya daftarnya yang diperluas, supaya kolom hasil ALTER ikut.
  // Cermin `ensure_import_manual_source` di `turso.rs`, termasuk
  // `hr_kinerja_penilaian.periode_jenis` (v75, `Rentang Tanggal`).
  for (const [tabel, lama, baru] of [
    ["absensi_harian", SUMBER_ABSENSI_LAMA, SUMBER_ABSENSI_BARU],
    ["log_scan", SUMBER_ABSENSI_LAMA, SUMBER_ABSENSI_BARU],
    [
      "hr_kinerja_penilaian",
      "'Semester', 'Tahun Ajaran')",
      "'Semester', 'Tahun Ajaran', 'Rentang Tanggal')",
    ],
  ] as const) {
    const ddl = String(
      (
        await client.execute({
          sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?;",
          args: [tabel],
        })
      ).rows[0]?.sql ?? "",
    );
    if (!ddl.includes(lama)) continue;
    const turunan = await client.execute({
      sql: "SELECT sql FROM sqlite_master WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL ORDER BY type, name;",
      args: [tabel],
    });
    const staging = `${tabel}__rebuild`;
    await client.batch(
      [
        `DROP TABLE IF EXISTS ${staging};`,
        ddl.replace(tabel, staging).replace(lama, baru),
        `INSERT INTO ${staging} SELECT * FROM ${tabel};`,
        `DROP TABLE ${tabel};`,
        `ALTER TABLE ${staging} RENAME TO ${tabel};`,
        ...turunan.rows.map((row) => String(row.sql)),
      ],
      "write",
    );
  }
  // v63: servis aset (DDL-nya di blok v37 di atas, bersama `inventory_unit`).
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-service', ?);`,
    args: [INVENTORY_SERVICE_MIGRATION_VERSION, now],
  });

  // v64: pengajuan pembelian dan penerimaannya. DDL WAJIB identik dengan
  // `storage.rs` dan `turso.rs`. Foto penerimaan di luar snapshot, pola
  // `absensi_foto`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_pengajuan (
      id_pengajuan TEXT PRIMARY KEY,
      tanggal TEXT NOT NULL,
      seri TEXT NOT NULL,
      nomor_urut INTEGER NOT NULL,
      nomor TEXT NOT NULL,
      keperluan TEXT NOT NULL,
      sumber_dana TEXT,
      catatan TEXT,
      sidik_baris TEXT NOT NULL,
      diajukan_oleh TEXT NOT NULL,
      disetujui_pada TEXT,
      disetujui_oleh TEXT,
      sidik_disetujui TEXT,
      catatan_persetujuan TEXT,
      ditolak_pada TEXT,
      ditolak_oleh TEXT,
      alasan_tolak TEXT,
      dibatalkan_pada TEXT,
      dibatalkan_oleh TEXT,
      alasan_batal TEXT,
      ditutup_pada TEXT,
      ditutup_oleh TEXT,
      alasan_tutup TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      cara_bayar TEXT NOT NULL DEFAULT 'Tunai' CHECK (cara_bayar IN ('Tunai', 'Cicilan')),
      reason_code TEXT NOT NULL DEFAULT 'OPERASIONAL_RUTIN' CHECK (reason_code IN (
        'OPERASIONAL_RUTIN', 'AWAL_SEMESTER_UJIAN', 'GANTI_RUSAK_SERVIS',
        'GANTI_KEDALUWARSA', 'LONJAKAN_UKS', 'SELISIH_OPNAME', 'LAINNYA')),
      target_tanggal_butuh TEXT
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_pengajuan_tanggal ON inventory_pengajuan(tanggal);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_pengajuan_baris (
      id_baris TEXT PRIMARY KEY,
      id_pengajuan TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan >= 1),
      id_barang TEXT,
      nama_barang TEXT NOT NULL,
      satuan TEXT NOT NULL,
      desimal INTEGER NOT NULL DEFAULT 0 CHECK (desimal IN (0, 1)),
      jumlah INTEGER NOT NULL CHECK (jumlah > 0),
      harga_satuan INTEGER NOT NULL CHECK (harga_satuan >= 0)
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_pengajuan_baris_induk ON inventory_pengajuan_baris(id_pengajuan);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_penerimaan (
      id_penerimaan TEXT PRIMARY KEY,
      id_pengajuan TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      catatan TEXT,
      jumlah_foto INTEGER NOT NULL CHECK (jumlah_foto BETWEEN 1 AND 5),
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_penerimaan_pengajuan ON inventory_penerimaan(id_pengajuan);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_penerimaan_foto (
      id_foto TEXT PRIMARY KEY,
      id_penerimaan TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan BETWEEN 1 AND 5),
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
      data_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_inventory_penerimaan_foto_induk ON inventory_penerimaan_foto(id_penerimaan);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-request', ?);`,
    args: [INVENTORY_REQUEST_MIGRATION_VERSION, now],
  });

  // v65: pembelian cicilan. DDL WAJIB identik dengan `storage.rs` dan
  // `turso.rs`. Sumber jurnal `Cicilan` ikut rebuild v62 di atas; tiga akun
  // bawaannya ikut seed `akun-bawaan.json` (`INSERT OR IGNORE`).
  if (!(await hasColumn(client, "inventory_pengajuan", "cara_bayar"))) {
    await client.execute(
      "ALTER TABLE inventory_pengajuan ADD COLUMN cara_bayar TEXT NOT NULL DEFAULT 'Tunai' CHECK (cara_bayar IN ('Tunai', 'Cicilan'));",
    );
  }
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_cicilan (
      id_cicilan TEXT PRIMARY KEY,
      id_pengajuan TEXT NOT NULL,
      kreditur TEXT NOT NULL,
      nomor_kontrak TEXT,
      uang_muka INTEGER NOT NULL CHECK (uang_muka >= 0),
      pola TEXT NOT NULL CHECK (pola IN ('Berkala', 'Manual')),
      setiap INTEGER,
      satuan TEXT CHECK (satuan IS NULL OR satuan IN ('Hari', 'Minggu', 'Bulan', 'Tahun')),
      id_akun_utang TEXT NOT NULL,
      id_akun_bunga TEXT NOT NULL,
      id_akun_denda TEXT NOT NULL,
      sidik_syarat TEXT NOT NULL,
      total_disetujui INTEGER,
      diaktifkan_pada TEXT,
      disetujui_ulang_pada TEXT,
      disetujui_ulang_oleh TEXT,
      sidik_disetujui_ulang TEXT,
      ditutup_pada TEXT,
      ditutup_oleh TEXT,
      alasan_tutup TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_cicilan_pengajuan ON keu_cicilan(id_pengajuan);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_cicilan_jadwal (
      id_jadwal TEXT PRIMARY KEY,
      id_cicilan TEXT NOT NULL,
      ke INTEGER NOT NULL CHECK (ke >= 0),
      jatuh_tempo TEXT NOT NULL,
      nominal INTEGER NOT NULL CHECK (nominal >= 0)
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_cicilan_jadwal_induk ON keu_cicilan_jadwal(id_cicilan);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_cicilan_bayar (
      id_bayar TEXT PRIMARY KEY,
      id_cicilan TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('Bayar', 'Denda')),
      tanggal TEXT NOT NULL,
      nominal INTEGER NOT NULL CHECK (nominal >= 0),
      potongan INTEGER NOT NULL DEFAULT 0 CHECK (potongan >= 0),
      alasan_potongan TEXT,
      keterangan TEXT,
      referensi TEXT,
      id_akun_bayar TEXT NOT NULL,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keu_cicilan_bayar_induk ON keu_cicilan_bayar(id_cicilan);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keu_cicilan_bayar_batal (
      id_bayar TEXT PRIMARY KEY,
      alasan TEXT NOT NULL,
      dibatalkan_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'inventory-installment', ?);`,
    args: [INVENTORY_INSTALLMENT_MIGRATION_VERSION, now],
  });

  // v76: daftar perangkat dan sakelar cabut, cloud-only (`perangkat.rs`,
  // `services/perangkat.ts`, temuan T-18). DDL WAJIB identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS perangkat_terdaftar (
      kode_perangkat TEXT PRIMARY KEY,
      nama TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT '',
      operator_terakhir TEXT,
      terakhir_terlihat TEXT NOT NULL,
      status_persetujuan TEXT NOT NULL DEFAULT 'disetujui',
      disetujui_pada TEXT,
      disetujui_oleh TEXT,
      dicabut_pada TEXT,
      dicabut_oleh TEXT,
      alasan_cabut TEXT,
      device_secret_hash TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // v85: persetujuan pairing perangkat terenkripsi (cloud-only).
  const perangkatColsResult = await client.execute(
    "PRAGMA table_info(perangkat_terdaftar);",
  );
  const perangkatCols = new Set(
    perangkatColsResult.rows.map((row) => String(row.name)),
  );
  if (!perangkatCols.has("status_persetujuan")) {
    await client.execute(
      "ALTER TABLE perangkat_terdaftar ADD COLUMN status_persetujuan TEXT NOT NULL DEFAULT 'disetujui';",
    );
  }
  if (!perangkatCols.has("disetujui_pada")) {
    await client.execute(
      "ALTER TABLE perangkat_terdaftar ADD COLUMN disetujui_pada TEXT;",
    );
  }
  if (!perangkatCols.has("disetujui_oleh")) {
    await client.execute(
      "ALTER TABLE perangkat_terdaftar ADD COLUMN disetujui_oleh TEXT;",
    );
  }
  if (!perangkatCols.has("device_secret_hash")) {
    await client.execute(
      "ALTER TABLE perangkat_terdaftar ADD COLUMN device_secret_hash TEXT;",
    );
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'perangkat-persetujuan', ?);`,
    args: [PERANGKAT_PERSETUJUAN_MIGRATION_VERSION, now],
  });

  // v86: lampiran video soal berpotongan (khusus cloud).
  // DDL wajib identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_video (
      id_video TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('video/mp4', 'video/webm')),
      ukuran_byte INTEGER NOT NULL CHECK (ukuran_byte > 0 AND ukuran_byte <= 10485760),
      jumlah_potongan INTEGER NOT NULL CHECK (jumlah_potongan >= 1 AND jumlah_potongan <= 16),
      status TEXT NOT NULL DEFAULT 'unggah' CHECK (status IN ('unggah', 'siap')),
      diunggah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS ujian_video_chunk (
      id_video TEXT NOT NULL,
      indeks INTEGER NOT NULL CHECK (indeks >= 0 AND indeks < 16),
      ukuran_byte INTEGER NOT NULL CHECK (ukuran_byte > 0 AND ukuran_byte <= 1048576),
      data_blob BLOB NOT NULL,
      PRIMARY KEY (id_video, indeks)
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_ujian_video_pengunggah ON ujian_video(diunggah_oleh, status, created_at);",
  );
  const butirColsResult = await client.execute(
    "PRAGMA table_info(ujian_butir);",
  );
  const butirCols = new Set(
    butirColsResult.rows.map((row) => String(row.name)),
  );
  if (!butirCols.has("id_video_soal")) {
    await client.execute(
      "ALTER TABLE ujian_butir ADD COLUMN id_video_soal TEXT;",
    );
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'portal-ujian-video', ?);`,
    args: [PORTAL_UJIAN_VIDEO_MIGRATION_VERSION, now],
  });

  // v66: notifikasi grup Telegram, cloud-only seperti `app_wa_config`. DDL
  // WAJIB identik dengan `turso.rs`. `kejadian` tanpa CHECK: barisnya hanya
  // ditulis pengirim (`services/telegram.ts`), dan kejadian fase berikutnya
  // tidak perlu membangun ulang tabel.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_telegram_setting (
      kunci TEXT PRIMARY KEY,
      nilai TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS notifikasi_telegram (
      id_notifikasi TEXT PRIMARY KEY,
      kejadian TEXT NOT NULL,
      isi_pesan TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu', 'Terkirim', 'Gagal', 'Dibatalkan')),
      attempt_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      klaim_oleh TEXT,
      klaim_sampai TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      sent_at TEXT
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_notifikasi_telegram_status ON notifikasi_telegram(status, created_at);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'telegram-notification', ?);`,
    args: [TELEGRAM_NOTIFICATION_MIGRATION_VERSION, now],
  });

  // v67: PPh 21 dan BPJS per masa pajak (HRIS Fase 0, `prd-hris.md` §6.5).
  // Kembar `ensure_pajak_masa_v67` di `turso.rs`. Kolom SESUDAH rebuild
  // `payroll_components` di atas, yang daftar kolomnya eksplisit.
  if (!(await hasColumn(client, "payroll_components", "dasar_bpjs"))) {
    await client.execute(
      "ALTER TABLE payroll_components ADD COLUMN dasar_bpjs INTEGER NOT NULL DEFAULT 0 CHECK (dasar_bpjs IN (0, 1));",
    );
  }
  // v78: basis pengali komponen persentase ('BASIC' | 'GROSS'). Juga SETELAH
  // rebuild `payroll_components` di atas.
  if (!(await hasColumn(client, "payroll_components", "basis_persen"))) {
    await client.execute(
      "ALTER TABLE payroll_components ADD COLUMN basis_persen TEXT NOT NULL DEFAULT 'BASIC' CHECK (basis_persen IN ('BASIC', 'GROSS'));",
    );
  }
  // Koreksi TER B/C dan batas JP seed lama, sekali per database dan hanya
  // baris yang belum disunting admin (Q-7 (a)). Lapis baru sudah ditanam seed
  // di atas (`INSERT OR IGNORE`).
  const koreksiTarif = await client.execute({
    sql: "SELECT COUNT(*) AS total FROM schema_migration WHERE version = ?;",
    args: [PAYROLL_TAX_PERIOD_MIGRATION_VERSION],
  });
  if (Number(koreksiTarif.rows[0]?.total ?? 0) === 0) {
    await client.batch(
      [
        ...koreksiPajakArgs().map((args) => ({ sql: KOREKSI_PAJAK_SQL, args })),
        ...koreksiJpArgs().map((args) => ({ sql: KOREKSI_JP_SQL, args })),
      ],
      "write",
    );
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'payroll-pajak-masa', ?);`,
    args: [PAYROLL_TAX_PERIOD_MIGRATION_VERSION, now],
  });

  // v68: organisasi, tugas tambahan, kontrak, dan data kepegawaian (HRIS
  // Fase 1, `prd-hris.md` §19.3). DDL WAJIB identik dengan `storage.rs`
  // (enam tabel tersinkron) dan `turso.rs` (kedua belas). Kolom SESUDAH
  // rebuild apa pun di atas yang menyalin daftar kolom eksplisit.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_bagian (
      id_bagian TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_bagian_nama (
      id_nama TEXT PRIMARY KEY,
      id_bagian TEXT NOT NULL,
      nama TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_jabatan (
      id_jabatan TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_tugas_jenis (
      id_jenis TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      ekuivalen_jp INTEGER NOT NULL DEFAULT 0 CHECK (ekuivalen_jp BETWEEN 0 AND 40),
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_tugas_tambahan (
      id_tugas TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      id_jenis TEXT NOT NULL,
      unit TEXT,
      tahun_ajaran TEXT NOT NULL,
      id_rombel TEXT,
      nomor_sk TEXT,
      tanggal_sk TEXT,
      ekuivalen_jp INTEGER CHECK (ekuivalen_jp IS NULL OR ekuivalen_jp BETWEEN 0 AND 40),
      tanggal_mulai TEXT NOT NULL,
      tanggal_selesai TEXT,
      dicatat_oleh TEXT,
      dibatalkan_pada TEXT,
      dibatalkan_oleh TEXT,
      alasan_batal TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_kontrak (
      id_kontrak TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('GTY', 'PTY', 'GTT', 'PTT', 'Honorer', 'PNS', 'PPPK', 'Pembatalan')),
      id_ref TEXT,
      nomor TEXT,
      tanggal_mulai TEXT NOT NULL,
      tanggal_selesai TEXT,
      percobaan_selesai TEXT,
      catatan TEXT,
      dicatat_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_profil (
      id_karyawan TEXT PRIMARY KEY,
      nik TEXT,
      no_kk TEXT,
      tempat_lahir TEXT,
      tanggal_lahir TEXT,
      agama TEXT CHECK (agama IS NULL OR agama IN ('Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya')),
      status_nikah TEXT CHECK (status_nikah IS NULL OR status_nikah IN ('Belum Kawin', 'Kawin', 'Cerai Hidup', 'Cerai Mati')),
      nama_ibu_kandung TEXT,
      alamat_ktp TEXT,
      alamat_domisili TEXT,
      darurat_nama TEXT,
      darurat_hubungan TEXT,
      darurat_hp TEXT,
      bank TEXT,
      no_rekening TEXT,
      nama_rekening TEXT,
      npwp TEXT,
      bpjs_kesehatan TEXT,
      bpjs_ketenagakerjaan TEXT,
      pribadi_diubah_oleh TEXT,
      pribadi_diubah_pada TEXT,
      keuangan_diubah_oleh TEXT,
      keuangan_diubah_pada TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pendidikan (
      id_pendidikan TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      jenjang TEXT NOT NULL CHECK (jenjang IN ('SD', 'SMP', 'SMA/SMK', 'D1', 'D2', 'D3', 'D4', 'S1', 'S2', 'S3')),
      prodi TEXT,
      perguruan_tinggi TEXT,
      tahun_lulus INTEGER,
      linier INTEGER NOT NULL DEFAULT 0 CHECK (linier IN (0, 1)),
      catatan TEXT,
      dicatat_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_sertifikasi (
      id_sertifikasi TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      nomor_sertifikat TEXT,
      nrg TEXT,
      tahun INTEGER,
      bidang_studi TEXT,
      catatan TEXT,
      dicatat_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_dokumen_jenis (
      id_jenis TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_dokumen (
      id_dokumen TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      id_jenis TEXT NOT NULL,
      nomor TEXT,
      tanggal_terbit TEXT,
      tanggal_kedaluwarsa TEXT,
      catatan TEXT,
      dicatat_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_dokumen_berkas (
      id_berkas TEXT PRIMARY KEY,
      id_dokumen TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan BETWEEN 1 AND 5),
      nama_berkas TEXT,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
      data_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_bagian_nama_bagian ON hr_bagian_nama(id_bagian);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_tugas_karyawan ON hr_tugas_tambahan(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_tugas_tahun ON hr_tugas_tambahan(tahun_ajaran);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_kontrak_karyawan ON hr_kontrak(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_pendidikan_karyawan ON hr_pendidikan(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_sertifikasi_karyawan ON hr_sertifikasi(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_dokumen_karyawan ON hr_dokumen(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_dokumen_kedaluwarsa ON hr_dokumen(tanggal_kedaluwarsa);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_dokumen_berkas_dokumen ON hr_dokumen_berkas(id_dokumen);",
  );
  for (const [table, column, sql] of [
    [
      "master_data",
      "id_bagian",
      "ALTER TABLE master_data ADD COLUMN id_bagian TEXT;",
    ],
    [
      "master_data",
      "id_jabatan",
      "ALTER TABLE master_data ADD COLUMN id_jabatan TEXT;",
    ],
    [
      "master_data",
      "id_atasan",
      "ALTER TABLE master_data ADD COLUMN id_atasan TEXT;",
    ],
    // Penanda pegawai keluar (v70, HRIS Fase 4); hanya ditulis Berlakukan/Batalkan.
    [
      "master_data",
      "id_keluar",
      "ALTER TABLE master_data ADD COLUMN id_keluar TEXT;",
    ],
    // Waktu pembuatan baris personil (v78), untuk pengurutan daftar terbaru.
    [
      "master_data",
      "created_at",
      "ALTER TABLE master_data ADD COLUMN created_at TEXT;",
    ],
    [
      "master_operator",
      "id_karyawan",
      "ALTER TABLE master_operator ADD COLUMN id_karyawan TEXT;",
    ],
  ] as const) {
    if (!(await hasColumn(client, table, column))) await client.execute(sql);
  }
  // Teks divisi/jabatan menjadi master + seed jenis tugas dan dokumen. SEKALI
  // per database (dijaga baris versi 68 yang ditulis sesudahnya): diulang
  // setelah ganti nama, ia melahirkan bagian kembar. Kembar
  // `ensure_hris_organisasi_v68` di `turso.rs`.
  const organisasi = await client.execute({
    sql: "SELECT COUNT(*) AS total FROM schema_migration WHERE version = ?;",
    args: [HRIS_ORG_MIGRATION_VERSION],
  });
  if (Number(organisasi.rows[0]?.total ?? 0) === 0) {
    await client.batch(
      MIGRASI_ORGANISASI_SQL.map((sql) => ({ sql, args: [] })),
      "write",
    );
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'hris-org', ?);`,
    args: [HRIS_ORG_MIGRATION_VERSION, now],
  });

  // v69: pengajuan cuti/izin, keputusan, jatah, penanganan JP (HRIS Fase 2,
  // `prd-hris.md` §20.3). DDL WAJIB identik dengan `storage.rs` (lima tabel
  // tersinkron) dan `turso.rs` (keenamnya; `hr_pengajuan_berkas` cloud-only).
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_jenis_pengajuan (
      id_jenis TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      kelompok TEXT NOT NULL CHECK (kelompok IN ('Cuti', 'Izin', 'Sakit', 'Dinas Luar')),
      izin_pemutus TEXT NOT NULL DEFAULT 'hr.request.decide' CHECK (izin_pemutus IN ('hr.request.decide', 'hr.request.decide_major')),
      boleh_urgent INTEGER NOT NULL DEFAULT 0 CHECK (boleh_urgent IN (0, 1)),
      potong_jatah INTEGER NOT NULL DEFAULT 0 CHECK (potong_jatah IN (0, 1)),
      wajib_dokumen INTEGER NOT NULL DEFAULT 0 CHECK (wajib_dokumen IN (0, 1)),
      dampak_gaji TEXT NOT NULL CHECK (dampak_gaji IN ('Dibayar', 'Potong Gaji', 'Tidak Berpengaruh')),
      maks_hari INTEGER CHECK (maks_hari IS NULL OR maks_hari > 0),
      satuan_maks TEXT NOT NULL DEFAULT 'Hari Kerja' CHECK (satuan_maks IN ('Hari Kerja', 'Hari Kalender')),
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (potong_jatah = 0 OR kelompok = 'Cuti')
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pengajuan (
      id_pengajuan TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      id_jenis TEXT NOT NULL,
      kelompok TEXT NOT NULL,
      potong_jatah INTEGER NOT NULL DEFAULT 0 CHECK (potong_jatah IN (0, 1)),
      dampak_gaji TEXT NOT NULL,
      izin_pemutus TEXT NOT NULL,
      tanggal_mulai TEXT NOT NULL,
      tanggal_selesai TEXT NOT NULL,
      jam_mulai_ke INTEGER CHECK (jam_mulai_ke IS NULL OR jam_mulai_ke BETWEEN 1 AND 20),
      jam_sampai_ke INTEGER CHECK (jam_sampai_ke IS NULL OR jam_sampai_ke BETWEEN 1 AND 20),
      setengah_hari INTEGER NOT NULL DEFAULT 0 CHECK (setengah_hari IN (0, 1)),
      alasan TEXT NOT NULL,
      sidik TEXT NOT NULL,
      diajukan_oleh TEXT NOT NULL,
      waktu_perangkat TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (tanggal_selesai >= tanggal_mulai)
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pengajuan_keputusan (
      id_keputusan TEXT PRIMARY KEY,
      id_pengajuan TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('Setujui', 'Tolak', 'Setujui Urgent', 'Diketahui', 'Batal')),
      sidik TEXT NOT NULL,
      alasan TEXT,
      oleh TEXT NOT NULL,
      id_karyawan_oleh TEXT,
      waktu_perangkat TEXT NOT NULL,
      diterima_cloud TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_cuti_penyesuaian (
      id_penyesuaian TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      periode TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('Saldo Awal', 'Koreksi', 'Pembatalan')),
      id_ref TEXT,
      hari INTEGER NOT NULL,
      alasan TEXT NOT NULL,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_jp_penanganan (
      id_penanganan TEXT PRIMARY KEY,
      id_pengajuan TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      id_jadwal TEXT NOT NULL,
      id_rombel TEXT,
      id_mapel TEXT,
      jam_ke TEXT,
      status TEXT NOT NULL CHECK (status IN ('Diganti', 'Tugas Mandiri', 'Digabung')),
      id_guru_pengganti TEXT,
      catatan TEXT,
      dicatat_oleh TEXT NOT NULL,
      waktu_perangkat TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pengajuan_berkas (
      id_berkas TEXT PRIMARY KEY,
      id_pengajuan TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan BETWEEN 1 AND 5),
      nama_berkas TEXT,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
      data_base64 TEXT NOT NULL,
      diunggah_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_pengajuan_karyawan ON hr_pengajuan(id_karyawan, tanggal_mulai);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_pengajuan_tanggal ON hr_pengajuan(tanggal_mulai, tanggal_selesai);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_pengajuan_keputusan_pengajuan ON hr_pengajuan_keputusan(id_pengajuan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_cuti_penyesuaian_karyawan ON hr_cuti_penyesuaian(id_karyawan, periode);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_jp_penanganan_tanggal ON hr_jp_penanganan(tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_jp_penanganan_pengajuan ON hr_jp_penanganan(id_pengajuan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_jp_penanganan_pengganti ON hr_jp_penanganan(id_guru_pengganti, tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_pengajuan_berkas_pengajuan ON hr_pengajuan_berkas(id_pengajuan);",
  );
  // Jenis pengajuan bawaan, berkas yang sama dengan seed Rust. `INSERT OR
  // IGNORE` berid tetap: jenis yang sudah disunting sekolah tidak ditimpa.
  await client.batch(
    JENIS_BAWAAN.map((jenis) => ({
      sql: SEED_JENIS_PENGAJUAN_SQL,
      args: seedJenisArgs(jenis),
    })),
    "write",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'hris-pengajuan', ?);`,
    args: [HRIS_PENGAJUAN_MIGRATION_VERSION, now],
  });

  // v70: surat peringatan dan pegawai keluar (HRIS Fase 4, `prd-hris.md`
  // §22.3). Keempatnya cloud-only; DDL WAJIB identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_sp (
      id_sp TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      tingkat TEXT NOT NULL CHECK (tingkat IN ('SP1', 'SP2', 'SP3')),
      usulan_tingkat TEXT NOT NULL CHECK (usulan_tingkat IN ('SP1', 'SP2', 'SP3')),
      alasan_tingkat TEXT,
      tanggal TEXT NOT NULL,
      masa_bulan INTEGER NOT NULL CHECK (masa_bulan BETWEEN 1 AND 12),
      berlaku_sampai TEXT NOT NULL,
      nomor TEXT,
      pelanggaran TEXT NOT NULL,
      harapan TEXT,
      penanda_nama TEXT NOT NULL,
      penanda_jabatan TEXT NOT NULL,
      penanda_nip TEXT,
      unit TEXT,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      diubah_oleh TEXT,
      diubah_pada TEXT,
      dicabut_oleh TEXT,
      dicabut_pada TEXT,
      alasan_cabut TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_keluar_alasan (
      id_alasan TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      pengali_up INTEGER NOT NULL DEFAULT 0 CHECK (pengali_up BETWEEN 0 AND 1000),
      pengali_upmk INTEGER NOT NULL DEFAULT 0 CHECK (pengali_upmk BETWEEN 0 AND 1000),
      uph INTEGER NOT NULL DEFAULT 0 CHECK (uph IN (0, 1)),
      kompensasi_pkwt INTEGER NOT NULL DEFAULT 0 CHECK (kompensasi_pkwt IN (0, 1)),
      uang_pisah INTEGER NOT NULL DEFAULT 0 CHECK (uang_pisah IN (0, 1)),
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      dasar_hukum TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_keluar (
      id_keluar TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      id_alasan TEXT NOT NULL,
      alasan_nama TEXT,
      id_sp TEXT,
      status_kepegawaian TEXT,
      tanggal_pemberitahuan TEXT,
      tanggal_terakhir TEXT NOT NULL,
      keterangan TEXT,
      masa_kerja_mulai TEXT,
      upah_pokok INTEGER NOT NULL DEFAULT 0 CHECK (upah_pokok >= 0),
      usulan_upah_pokok INTEGER NOT NULL DEFAULT 0 CHECK (usulan_upah_pokok >= 0),
      tunjangan_tetap INTEGER NOT NULL DEFAULT 0 CHECK (tunjangan_tetap >= 0),
      alasan_upah TEXT,
      kartu_ditarik INTEGER NOT NULL DEFAULT 0 CHECK (kartu_ditarik IN (0, 1)),
      catatan_checklist TEXT,
      checklist_saat_berlaku TEXT,
      nomor_sk TEXT,
      nomor_keterangan TEXT,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      diubah_oleh TEXT,
      diubah_pada TEXT,
      berlaku_oleh TEXT,
      berlaku_pada TEXT,
      dibatalkan_oleh TEXT,
      dibatalkan_pada TEXT,
      alasan_batal TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_keluar_rincian (
      id_rincian TEXT PRIMARY KEY,
      id_keluar TEXT NOT NULL,
      komponen TEXT NOT NULL CHECK (komponen IN ('UP', 'UPMK', 'UPH Cuti', 'UPH Lainnya', 'Kompensasi PKWT', 'Uang Pisah', 'Lainnya')),
      dasar TEXT,
      usulan INTEGER NOT NULL DEFAULT 0 CHECK (usulan >= 0),
      nominal INTEGER NOT NULL DEFAULT 0 CHECK (nominal >= 0),
      alasan_ubah TEXT,
      urutan INTEGER NOT NULL DEFAULT 0
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_sp_karyawan ON hr_sp(id_karyawan, tanggal);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_keluar_karyawan ON hr_keluar(id_karyawan);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_keluar_tanggal ON hr_keluar(tanggal_terakhir);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_hr_keluar_rincian_keluar ON hr_keluar_rincian(id_keluar);",
  );
  // Alasan keluar bawaan, berkas yang sama dengan seed Rust. `INSERT OR
  // IGNORE` berid tetap: alasan yang sudah disunting tidak ditimpa.
  await client.batch(
    ALASAN_BAWAAN.map((alasan) => ({
      sql: SEED_ALASAN_SQL,
      args: seedAlasanArgs(alasan),
    })),
    "write",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'hris-keluar', ?);`,
    args: [HRIS_KELUAR_MIGRATION_VERSION, now],
  });

  // v71: penilaian kinerja (HRIS Fase 5, `prd-hris.md` §23.3). Kelimanya
  // cloud-only; DDL WAJIB identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_kinerja_template (
      id_template TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      kelompok TEXT NOT NULL CHECK (kelompok IN ('Guru', 'Tendik')),
      keterangan TEXT,
      is_bawaan INTEGER NOT NULL DEFAULT 0 CHECK (is_bawaan IN (0, 1)),
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      diubah_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_kinerja_aspek (
      id_aspek TEXT PRIMARY KEY,
      id_template TEXT NOT NULL,
      nama TEXT NOT NULL,
      tipe TEXT NOT NULL CHECK (tipe IN ('Manual', 'Otomatis Kehadiran', 'Otomatis Presensi Kelas', 'Otomatis Jurnal')),
      bobot INTEGER NOT NULL CHECK (bobot BETWEEN 1 AND 100),
      panduan TEXT,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_kinerja_penilaian (
      id_penilaian TEXT PRIMARY KEY,
      id_karyawan TEXT NOT NULL,
      id_ref TEXT,
      alasan_koreksi TEXT,
      periode_jenis TEXT NOT NULL CHECK (periode_jenis IN ('Semester', 'Tahun Ajaran', 'Rentang Tanggal')),
      periode_kunci TEXT NOT NULL,
      periode_nama TEXT NOT NULL,
      periode_mulai TEXT NOT NULL,
      periode_selesai TEXT NOT NULL,
      id_template TEXT NOT NULL,
      template_nama TEXT NOT NULL,
      kelompok TEXT NOT NULL CHECK (kelompok IN ('Guru', 'Tendik')),
      unit TEXT,
      jabatan TEXT,
      status_kepegawaian TEXT,
      id_penilai TEXT,
      penilai_nama TEXT,
      penilai_oleh TEXT NOT NULL,
      catatan TEXT,
      dihitung_sampai TEXT,
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (periode_selesai >= periode_mulai)
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_kinerja_nilai (
      id_nilai TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      id_aspek TEXT NOT NULL,
      aspek_nama TEXT NOT NULL,
      tipe TEXT NOT NULL CHECK (tipe IN ('Manual', 'Otomatis Kehadiran', 'Otomatis Presensi Kelas', 'Otomatis Jurnal')),
      bobot INTEGER NOT NULL CHECK (bobot BETWEEN 1 AND 100),
      urutan INTEGER NOT NULL DEFAULT 0,
      skor INTEGER CHECK (skor IS NULL OR skor BETWEEN 1 AND 5),
      skor_hitung INTEGER CHECK (skor_hitung IS NULL OR skor_hitung BETWEEN 1 AND 5),
      catatan TEXT,
      rincian TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_kinerja_keputusan (
      id_keputusan TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      urut INTEGER NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('Ajukan', 'Kembalikan', 'Final', 'Batal')),
      alasan TEXT,
      nilai_akhir INTEGER CHECK (nilai_akhir IS NULL OR nilai_akhir BETWEEN 0 AND 10000),
      predikat TEXT,
      oleh TEXT NOT NULL,
      id_karyawan_oleh TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_hr_kinerja_template_kelompok ON hr_kinerja_template(kelompok);",
    "CREATE INDEX IF NOT EXISTS idx_hr_kinerja_aspek_template ON hr_kinerja_aspek(id_template);",
    "CREATE INDEX IF NOT EXISTS idx_hr_kinerja_penilaian_karyawan ON hr_kinerja_penilaian(id_karyawan, periode_mulai);",
    "CREATE INDEX IF NOT EXISTS idx_hr_kinerja_penilaian_ref ON hr_kinerja_penilaian(id_ref);",
    "CREATE INDEX IF NOT EXISTS idx_hr_kinerja_penilaian_periode ON hr_kinerja_penilaian(periode_mulai, periode_selesai);",
    "CREATE INDEX IF NOT EXISTS idx_hr_kinerja_nilai_penilaian ON hr_kinerja_nilai(id_penilaian);",
    "CREATE INDEX IF NOT EXISTS idx_hr_kinerja_keputusan_penilaian ON hr_kinerja_keputusan(id_penilaian);",
  ]) {
    await client.execute(sql);
  }
  // Template bawaan dan jenis tugas `tgs-ka-tu`, berkas dan SQL yang sama
  // dengan `hr_kinerja::seed_statements` Rust. `INSERT OR IGNORE` berid tetap.
  await client.batch(seedKinerja(), "write");
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'hris-kinerja', ?);`,
    args: [HRIS_KINERJA_MIGRATION_VERSION, now],
  });

  // v72: rekrutmen dan pelatihan (HRIS Fase 7, `prd-hris/fase-7.md` §25.3).
  // Keenamnya cloud-only; DDL WAJIB identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_lowongan (
      id_lowongan TEXT PRIMARY KEY,
      judul TEXT NOT NULL,
      kelompok TEXT NOT NULL CHECK (kelompok IN ('Guru', 'Tendik')),
      unit TEXT,
      id_bagian TEXT,
      id_jabatan TEXT,
      jumlah INTEGER NOT NULL CHECK (jumlah BETWEEN 1 AND 99),
      tanggal_buka TEXT NOT NULL,
      tanggal_tutup TEXT,
      keterangan TEXT,
      ditutup_pada TEXT,
      ditutup_oleh TEXT,
      pelamar_dihapus INTEGER NOT NULL DEFAULT 0 CHECK (pelamar_dihapus >= 0),
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      diubah_oleh TEXT,
      diubah_pada TEXT,
      CHECK (tanggal_tutup IS NULL OR tanggal_tutup >= tanggal_buka)
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pelamar (
      id_pelamar TEXT PRIMARY KEY,
      id_lowongan TEXT NOT NULL,
      nama TEXT NOT NULL,
      no_hp TEXT,
      email TEXT,
      lp TEXT CHECK (lp IS NULL OR lp IN ('L', 'P')),
      tanggal_lahir TEXT,
      alamat TEXT,
      pendidikan TEXT CHECK (pendidikan IS NULL OR pendidikan IN ('SD', 'SMP', 'SMA/SMK', 'D1', 'D2', 'D3', 'D4', 'S1', 'S2', 'S3')),
      prodi TEXT,
      sumber TEXT,
      tanggal_lamaran TEXT NOT NULL,
      catatan TEXT,
      id_karyawan TEXT,
      dijadikan_oleh TEXT,
      dijadikan_pada TEXT,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      diubah_oleh TEXT,
      diubah_pada TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pelamar_tahap (
      id_tahap TEXT PRIMARY KEY,
      id_pelamar TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan >= 1),
      tahap TEXT NOT NULL CHECK (tahap IN ('Lamaran', 'Seleksi Berkas', 'Wawancara', 'Microteaching', 'Penawaran', 'Diterima', 'Ditolak', 'Mundur')),
      tanggal TEXT NOT NULL,
      catatan TEXT,
      oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      dibatalkan_oleh TEXT,
      dibatalkan_pada TEXT,
      alasan_batal TEXT
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pelamar_berkas (
      id_berkas TEXT PRIMARY KEY,
      id_pelamar TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan BETWEEN 1 AND 3),
      nama_berkas TEXT,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
      data_base64 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pelatihan (
      id_pelatihan TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      jenis_penyelenggara TEXT NOT NULL CHECK (jenis_penyelenggara IN ('KKG', 'MGMP', 'Dinas', 'Internal', 'Lainnya')),
      penyelenggara TEXT,
      tanggal_mulai TEXT NOT NULL,
      tanggal_selesai TEXT NOT NULL,
      lokasi TEXT,
      jumlah_jam INTEGER NOT NULL CHECK (jumlah_jam BETWEEN 1 AND 1000),
      biaya INTEGER NOT NULL DEFAULT 0 CHECK (biaya >= 0),
      keterangan TEXT,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      diubah_oleh TEXT,
      diubah_pada TEXT,
      dibatalkan_oleh TEXT,
      dibatalkan_pada TEXT,
      alasan_batal TEXT,
      CHECK (tanggal_selesai >= tanggal_mulai)
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_pelatihan_peserta (
      id_peserta TEXT PRIMARY KEY,
      id_pelatihan TEXT NOT NULL,
      id_karyawan TEXT NOT NULL,
      hasil TEXT CHECK (hasil IS NULL OR hasil IN ('Lulus', 'Tidak Lulus', 'Tidak Hadir')),
      id_dokumen TEXT,
      catatan TEXT,
      dicatat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_hr_lowongan_buka ON hr_lowongan(tanggal_buka);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelamar_lowongan ON hr_pelamar(id_lowongan);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelamar_karyawan ON hr_pelamar(id_karyawan);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelamar_tahap_pelamar ON hr_pelamar_tahap(id_pelamar);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelamar_berkas_pelamar ON hr_pelamar_berkas(id_pelamar);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelatihan_mulai ON hr_pelatihan(tanggal_mulai);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelatihan_peserta_pelatihan ON hr_pelatihan_peserta(id_pelatihan);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelatihan_peserta_karyawan ON hr_pelatihan_peserta(id_karyawan);",
    "CREATE INDEX IF NOT EXISTS idx_hr_pelatihan_peserta_dokumen ON hr_pelatihan_peserta(id_dokumen);",
  ]) {
    await client.execute(sql);
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'hris-rekrutmen-pelatihan', ?);`,
    args: [HRIS_REKRUTMEN_MIGRATION_VERSION, now],
  });

  // v73: transfer gaji, pelaporan, reimbursement (HRIS Fase 8,
  // `prd-hris/fase-8.md` §26.3). Kesepuluhnya cloud-only; DDL WAJIB identik
  // dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_bank (
        id_bank TEXT PRIMARY KEY,
        nama TEXT NOT NULL,
        kode TEXT CHECK (kode IS NULL OR (length(kode) = 3 AND kode NOT GLOB '*[^0-9]*')),
        alias TEXT NOT NULL DEFAULT '[]',
        is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
        is_bawaan INTEGER NOT NULL DEFAULT 0 CHECK (is_bawaan IN (0, 1)),
        diubah_oleh TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_bank_rekening (
        id_rekening TEXT PRIMARY KEY,
        id_bank TEXT NOT NULL,
        no_rekening TEXT NOT NULL CHECK (length(no_rekening) BETWEEN 5 AND 20 AND no_rekening NOT GLOB '*[^0-9]*'),
        nama_rekening TEXT NOT NULL,
        keterangan TEXT,
        is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
        diubah_oleh TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_bank_format (
        id_format TEXT PRIMARY KEY,
        nama TEXT NOT NULL,
        id_bank TEXT,
        jenis TEXT NOT NULL CHECK (jenis IN ('csv', 'txt', 'xlsx')),
        pemisah TEXT CHECK (pemisah IS NULL OR pemisah IN (',', ';', char(9), '|')),
        pakai_judul INTEGER NOT NULL DEFAULT 1 CHECK (pakai_judul IN (0, 1)),
        kutip INTEGER NOT NULL DEFAULT 0 CHECK (kutip IN (0, 1)),
        desimal INTEGER NOT NULL DEFAULT 0 CHECK (desimal IN (0, 1)),
        cakupan TEXT NOT NULL DEFAULT 'semua' CHECK (cakupan IN ('semua', 'sesama', 'antarbank')),
        kolom TEXT NOT NULL,
        maks_berita INTEGER CHECK (maks_berita IS NULL OR maks_berita BETWEEN 1 AND 200),
        is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
        diubah_oleh TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((jenis = 'xlsx') = (pemisah IS NULL))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_lapor_setting (
        kunci TEXT PRIMARY KEY,
        nilai TEXT NOT NULL,
        diubah_oleh TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_reimburse_jenis (
        id_jenis TEXT PRIMARY KEY,
        nama TEXT NOT NULL,
        wajib_nota INTEGER NOT NULL DEFAULT 0 CHECK (wajib_nota IN (0, 1)),
        batas_bulanan INTEGER CHECK (batas_bulanan IS NULL OR batas_bulanan BETWEEN 1 AND 1000000000),
        is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
        diubah_oleh TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_reimburse (
        id_klaim TEXT PRIMARY KEY,
        id_karyawan TEXT NOT NULL,
        id_jenis TEXT NOT NULL,
        tanggal TEXT NOT NULL,
        nominal INTEGER NOT NULL CHECK (nominal BETWEEN 1 AND 1000000000),
        keperluan TEXT NOT NULL,
        diajukan_oleh TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_reimburse_keputusan (
        id_keputusan TEXT PRIMARY KEY,
        id_klaim TEXT NOT NULL,
        aksi TEXT NOT NULL CHECK (aksi IN ('Setujui', 'Tolak', 'Batal')),
        nominal_disetujui INTEGER CHECK (nominal_disetujui IS NULL OR nominal_disetujui BETWEEN 1 AND 1000000000),
        alasan TEXT,
        diputus_oleh TEXT NOT NULL,
        batas_bayar TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((aksi = 'Setujui') = (nominal_disetujui IS NOT NULL))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_reimburse_berkas (
        id_berkas TEXT PRIMARY KEY,
        id_klaim TEXT NOT NULL,
        urutan INTEGER NOT NULL CHECK (urutan BETWEEN 1 AND 5),
        nama_berkas TEXT,
        mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
        data_base64 TEXT NOT NULL,
        diunggah_oleh TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_reimburse_bayar (
        id_bayar TEXT PRIMARY KEY,
        jenis TEXT NOT NULL CHECK (jenis IN ('Bayar', 'Pembatalan')),
        id_ref TEXT,
        id_karyawan TEXT NOT NULL,
        tanggal TEXT NOT NULL,
        total INTEGER NOT NULL CHECK (total >= 0),
        keterangan TEXT,
        dicatat_oleh TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((jenis = 'Pembatalan') = (id_ref IS NOT NULL))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS hr_reimburse_bayar_baris (
        id_baris TEXT PRIMARY KEY,
        id_bayar TEXT NOT NULL,
        id_klaim TEXT NOT NULL,
        nominal INTEGER NOT NULL CHECK (nominal >= 0)
    );
  `);
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_karyawan ON hr_reimburse(id_karyawan, tanggal);",
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_tanggal ON hr_reimburse(tanggal);",
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_keputusan_klaim ON hr_reimburse_keputusan(id_klaim);",
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_berkas_klaim ON hr_reimburse_berkas(id_klaim);",
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_bayar_karyawan ON hr_reimburse_bayar(id_karyawan);",
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_bayar_ref ON hr_reimburse_bayar(id_ref);",
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_bayar_baris_bayar ON hr_reimburse_bayar_baris(id_bayar);",
    "CREATE INDEX IF NOT EXISTS idx_hr_reimburse_bayar_baris_klaim ON hr_reimburse_bayar_baris(id_klaim);",
  ]) {
    await client.execute(sql);
  }
  // Bank bawaan dan jenis reimbursement bawaan. `INSERT OR IGNORE` berid
  // tetap: yang sudah disunting tidak ditimpa. Kembar `ensure_hris_transfer_v73`.
  await client.batch(
    [
      ...BANK_BAWAAN.map((bank) => ({
        sql: SEED_BANK_SQL,
        args: seedBankArgs(bank),
      })),
      { sql: SEED_JENIS_REIMBURSE_SQL, args: [] },
    ],
    "write",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'hris-transfer-lapor-reimburse', ?);`,
    args: [HRIS_TRANSFER_MIGRATION_VERSION, now],
  });

  // ── v87: Fondasi Penilaian & e-Rapor Multi-Jenjang (Fase 1) ──
  // Kolom tambahan (setelah seluruh rebuild tabel lama) + 5 tabel tersinkronisasi baru.
  for (const [table, column, sql] of [
    [
      "akademik_unit",
      "jenjang",
      "ALTER TABLE akademik_unit ADD COLUMN jenjang TEXT CHECK (jenjang IS NULL OR jenjang IN ('PAUD', 'SD', 'SMP', 'SMA', 'SMK', 'UMUM'));",
    ],
    [
      "akademik_rombel",
      "fase",
      "ALTER TABLE akademik_rombel ADD COLUMN fase TEXT CHECK (fase IS NULL OR fase IN ('Fondasi', 'A', 'B', 'C', 'D', 'E', 'F'));",
    ],
    [
      "akademik_mapel",
      "kode_mapel_dapodik",
      "ALTER TABLE akademik_mapel ADD COLUMN kode_mapel_dapodik TEXT;",
    ],
    [
      "akademik_mapel",
      "nama_mapel_dapodik",
      "ALTER TABLE akademik_mapel ADD COLUMN nama_mapel_dapodik TEXT;",
    ],
    [
      "akademik_mapel",
      "urutan_cetak_rapor",
      "ALTER TABLE akademik_mapel ADD COLUMN urutan_cetak_rapor INTEGER NOT NULL DEFAULT 0;",
    ],
    [
      "nilai_penilaian",
      "peran_kurikulum",
      "ALTER TABLE nilai_penilaian ADD COLUMN peran_kurikulum TEXT CHECK (peran_kurikulum IS NULL OR peran_kurikulum IN ('sumatif_lm', 'sts', 'sas', 'lainnya'));",
    ],
    [
      "jurnal_mengajar",
      "tp_ids",
      "ALTER TABLE jurnal_mengajar ADD COLUMN tp_ids TEXT;",
    ],
  ] as const) {
    if (!(await hasColumn(client, table, column))) await client.execute(sql);
  }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS penilaian_config (
      id_config TEXT PRIMARY KEY,
      id_unit TEXT NOT NULL,
      mode_hitung TEXT NOT NULL DEFAULT 'bobot_internal' CHECK (mode_hitung IN ('kurikulum_nasional', 'bobot_internal')),
      kurikulum_mode_agregasi TEXT NOT NULL DEFAULT 'rata_murni' CHECK (kurikulum_mode_agregasi IN ('rata_murni', 'bobot_rasio')),
      bobot_lm INTEGER NOT NULL DEFAULT 60 CHECK (bobot_lm >= 0 AND bobot_lm <= 100),
      bobot_sts INTEGER NOT NULL DEFAULT 15 CHECK (bobot_sts >= 0 AND bobot_sts <= 100),
      bobot_sas INTEGER NOT NULL DEFAULT 25 CHECK (bobot_sas >= 0 AND bobot_sas <= 100),
      bobot_kehadiran INTEGER NOT NULL DEFAULT 0 CHECK (bobot_kehadiran >= 0 AND bobot_kehadiran <= 100),
      sertakan_sts INTEGER NOT NULL DEFAULT 1 CHECK (sertakan_sts IN (0, 1)),
      kktp_ambang INTEGER NOT NULL DEFAULT 75 CHECK (kktp_ambang >= 0 AND kktp_ambang <= 100),
      kktp_interval_json TEXT NOT NULL,
      maks_karakter_deskripsi INTEGER NOT NULL DEFAULT 300 CHECK (maks_karakter_deskripsi >= 150 AND maks_karakter_deskripsi <= 500),
      tampil_fisik_sd INTEGER NOT NULL DEFAULT 0 CHECK (tampil_fisik_sd IN (0, 1)),
      izinkan_siswa_lihat_rapor INTEGER NOT NULL DEFAULT 0 CHECK (izinkan_siswa_lihat_rapor IN (0, 1)),
      tempat_terbit TEXT,
      tanggal_rapor_sts TEXT,
      tanggal_rapor_akhir TEXT,
      nama_kepsek TEXT,
      nip_kepsek TEXT,
      tampil_qr_verifikasi INTEGER NOT NULL DEFAULT 1 CHECK (tampil_qr_verifikasi IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_penilaian_config_unit ON penilaian_config(id_unit);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS master_tp (
      id_tp TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_unit TEXT,
      fase TEXT CHECK (fase IS NULL OR fase IN ('Fondasi', 'A', 'B', 'C', 'D', 'E', 'F')),
      tingkat INTEGER,
      id_mapel TEXT NOT NULL,
      kode_tp TEXT NOT NULL,
      rumusan TEXT NOT NULL,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_master_tp_scope ON master_tp(id_tahun_ajaran, semester, id_mapel, is_aktif);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS nilai_penilaian_tp (
      id_tautan TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      id_tp TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_penilaian_tp_penilaian ON nilai_penilaian_tp(id_penilaian);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_penilaian_tp_tp ON nilai_penilaian_tp(id_tp);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS nilai_formatif_tp (
      id_formatif TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_tp TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      status TEXT CHECK (status IS NULL OR status IN ('tercapai', 'perlu_bimbingan')),
      catatan TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_formatif_kelas ON nilai_formatif_tp(id_tahun_ajaran, semester, id_rombel, id_mapel);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_formatif_siswa ON nilai_formatif_tp(id_siswa, id_tp);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS nilai_deskripsi_mapel (
      id_deskripsi TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      deskripsi_tertinggi TEXT,
      deskripsi_terendah TEXT,
      is_manual_tertinggi INTEGER NOT NULL DEFAULT 0 CHECK (is_manual_tertinggi IN (0, 1)),
      is_manual_terendah INTEGER NOT NULL DEFAULT 0 CHECK (is_manual_terendah IN (0, 1)),
      status_verifikasi TEXT NOT NULL DEFAULT 'draft' CHECK (status_verifikasi IN ('draft', 'siap_verifikasi')),
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_nilai_deskripsi_kelas ON nilai_deskripsi_mapel(id_tahun_ajaran, semester, id_rombel, id_mapel);",
  );

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'penilaian-erapor-fase1', ?);`,
    args: [PENILAIAN_ERAPOR_FASE1_MIGRATION_VERSION, now],
  });

  // ── v88: Komponen Rapor Lengkap, Konsolidasi Wali & Rapor Beku (Fase 2) ──
  for (const [table, column, sql] of [
    [
      "uks_kunjungan",
      "tinggi_cm",
      "ALTER TABLE uks_kunjungan ADD COLUMN tinggi_cm REAL CHECK (tinggi_cm IS NULL OR (tinggi_cm >= 30 AND tinggi_cm <= 250));",
    ],
    [
      "uks_kunjungan",
      "berat_kg",
      "ALTER TABLE uks_kunjungan ADD COLUMN berat_kg REAL CHECK (berat_kg IS NULL OR (berat_kg >= 5 AND berat_kg <= 250));",
    ],
  ] as const) {
    if (!(await hasColumn(client, table, column))) await client.execute(sql);
  }

  await client.execute(`
    CREATE TABLE IF NOT EXISTS kokurikuler_projek (
      id_projek TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_unit TEXT,
      id_rombel TEXT NOT NULL,
      fase TEXT CHECK (fase IS NULL OR fase IN ('Fondasi', 'A', 'B', 'C', 'D', 'E', 'F')),
      tema TEXT NOT NULL,
      judul TEXT NOT NULL,
      deskripsi TEXT,
      id_koordinator TEXT,
      sub_elemen_json TEXT NOT NULL,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_kokurikuler_projek_scope ON kokurikuler_projek(id_tahun_ajaran, semester, id_rombel, is_aktif);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS kokurikuler_nilai (
      id_nilai_projek TEXT PRIMARY KEY,
      id_projek TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      capaian_json TEXT NOT NULL,
      catatan_proses TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_kokurikuler_nilai_projek ON kokurikuler_nilai(id_projek, id_siswa);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS ekskul_master (
      id_ekskul TEXT PRIMARY KEY,
      id_unit TEXT,
      nama_ekskul TEXT NOT NULL,
      id_pembina TEXT,
      is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_ekskul_master_unit ON ekskul_master(id_unit, is_aktif);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS ekskul_anggota_nilai (
      id_anggota TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_ekskul TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      predikat TEXT CHECK (predikat IS NULL OR predikat IN ('Sangat Baik', 'Baik', 'Cukup', 'Kurang')),
      keterangan TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_ekskul_anggota_scope ON ekskul_anggota_nilai(id_tahun_ajaran, semester, id_rombel, id_ekskul);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS prestasi_siswa (
      id_prestasi TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      kategori TEXT NOT NULL CHECK (kategori IN ('Akademik', 'Non-Akademik')),
      tingkat TEXT NOT NULL CHECK (tingkat IN ('Sekolah', 'Kecamatan', 'Kabupaten/Kota', 'Provinsi', 'Nasional', 'Internasional')),
      nama_prestasi TEXT NOT NULL,
      penyelenggara TEXT,
      tanggal TEXT,
      keterangan TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_prestasi_siswa_scope ON prestasi_siswa(id_tahun_ajaran, semester, id_rombel, id_siswa);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS pkl_nilai_smk (
      id_pkl TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      id_pembimbing TEXT,
      mitra_dudi TEXT NOT NULL,
      lokasi TEXT,
      tanggal_mulai TEXT NOT NULL,
      tanggal_selesai TEXT NOT NULL,
      durasi_bulan REAL NOT NULL CHECK (durasi_bulan > 0),
      nilai_angka REAL CHECK (nilai_angka IS NULL OR (nilai_angka >= 0 AND nilai_angka <= 100)),
      predikat TEXT CHECK (predikat IS NULL OR predikat IN ('Sangat Baik', 'Baik', 'Cukup', 'Kurang')),
      keterangan TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_pkl_nilai_scope ON pkl_nilai_smk(id_tahun_ajaran, semester, id_rombel, id_siswa);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS fisik_kesehatan_sd (
      id_fisik TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      tinggi_cm REAL CHECK (tinggi_cm IS NULL OR (tinggi_cm >= 30 AND tinggi_cm <= 250)),
      berat_kg REAL CHECK (berat_kg IS NULL OR (berat_kg >= 5 AND berat_kg <= 250)),
      pendengaran TEXT,
      penglihatan TEXT,
      gigi TEXT,
      catatan TEXT,
      sumber_uks_at TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_fisik_sd_scope ON fisik_kesehatan_sd(id_tahun_ajaran, semester, id_rombel, id_siswa);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS catatan_wali_kelas (
      id_catatan TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      catatan_wali TEXT,
      tanggapan_ortu TEXT,
      keputusan TEXT CHECK (keputusan IS NULL OR keputusan IN ('Naik Kelas', 'Tinggal Kelas', 'Lulus', 'Tidak Lulus')),
      tujuan_kelas TEXT,
      status_verifikasi TEXT NOT NULL DEFAULT 'draft' CHECK (status_verifikasi IN ('draft', 'terverifikasi_wali')),
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_catatan_wali_scope ON catatan_wali_kelas(id_tahun_ajaran, semester, id_rombel, id_siswa);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS rapor_snapshot (
      id_snapshot TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      versi INTEGER NOT NULL CHECK (versi >= 1),
      status TEXT NOT NULL CHECK (status IN ('Dibekukan', 'Dipublikasikan', 'Dibatalkan')),
      payload_version INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL,
      sha256_hash TEXT NOT NULL,
      dibekukan_oleh TEXT NOT NULL,
      dibekukan_at TEXT NOT NULL,
      dipublikasikan_oleh TEXT,
      dipublikasikan_at TEXT,
      dibatalkan_oleh TEXT,
      dibatalkan_at TEXT,
      alasan_batal TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_rapor_snapshot_scope ON rapor_snapshot(id_tahun_ajaran, semester, id_rombel, versi);",
  );

  await client.execute(`
    CREATE TABLE IF NOT EXISTS rapor_audit_log (
      id_log TEXT PRIMARY KEY,
      id_snapshot TEXT,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
      id_rombel TEXT NOT NULL,
      versi INTEGER,
      aksi TEXT NOT NULL CHECK (aksi IN ('freeze', 'unfreeze', 'publish', 'unpublish', 'update_erapor_mapper')),
      aktor TEXT NOT NULL,
      alasan TEXT,
      waktu_wib TEXT NOT NULL
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_rapor_audit_scope ON rapor_audit_log(id_tahun_ajaran, semester, id_rombel, waktu_wib);",
  );

  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'penilaian-erapor-fase2', ?);`,
    args: [PENILAIAN_ERAPOR_FASE2_MIGRATION_VERSION, now],
  });

  // ── v89: Jembatan e-Rapor 4 Jenjang, PDF, & WA Rapor (Fase 3) ─────────────
  await client.execute(`
    CREATE TABLE IF NOT EXISTS erapor_export_profile (
      id_profile TEXT PRIMARY KEY,
      kode_profile TEXT NOT NULL,
      nama_profile TEXT NOT NULL,
      jenjang TEXT NOT NULL CHECK (jenjang IN ('SD', 'SMP', 'SMA', 'SMK', 'UMUM')),
      versi_template TEXT NOT NULL DEFAULT '2026',
      config_json TEXT NOT NULL,
      is_bawaan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_erapor_profile_jenjang ON erapor_export_profile(jenjang, is_aktif);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'penilaian-erapor-fase3', ?);`,
    args: [PENILAIAN_ERAPOR_FASE3_MIGRATION_VERSION, now],
  });

  // ── v90: Integrasi GOWA & Interval Anti-Ban WhatsApp ────────────────────────
  const waConfigDdl = await client.execute(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'app_wa_config';",
  );
  const waConfigSql = String(waConfigDdl.rows[0]?.sql ?? "");
  if (waConfigDdl.rows.length > 0 && !waConfigSql.includes("'gowa'")) {
    const waConfigCols = [
      "id",
      "provider",
      "api_key",
      "api_url",
      "sender_number",
      "is_active",
      "daily_limit",
      "scan_masuk_enabled",
      "scan_pulang_enabled",
      "bolos_enabled",
      "ambang_alfa_enabled",
      "koreksi_admin_enabled",
      "import_manual_enabled",
      "uks_enabled",
      "tagihan_enabled",
      "tutup_buku_enabled",
      "rapor_enabled",
      "created_at",
      "updated_at",
    ];
    const info = await client.execute("PRAGMA table_info(app_wa_config);");
    const ada = new Set(info.rows.map((row) => String(row.name)));
    const kolomWaConfig = waConfigCols.filter((c) => ada.has(c)).join(", ");
    await client.batch(
      [
        "DROP TABLE IF EXISTS app_wa_config__rebuild;",
        `CREATE TABLE app_wa_config__rebuild (
          id TEXT PRIMARY KEY,
          provider TEXT NOT NULL DEFAULT 'fonnte' CHECK (provider IN ('fonnte', 'wablas', 'gowa', 'custom')),
          api_key TEXT NOT NULL DEFAULT '',
          api_url TEXT,
          sender_number TEXT,
          is_active INTEGER NOT NULL DEFAULT 0,
          daily_limit INTEGER NOT NULL DEFAULT 1000,
          scan_masuk_enabled INTEGER NOT NULL DEFAULT 0,
          scan_pulang_enabled INTEGER NOT NULL DEFAULT 0,
          bolos_enabled INTEGER NOT NULL DEFAULT 1,
          ambang_alfa_enabled INTEGER NOT NULL DEFAULT 1,
          koreksi_admin_enabled INTEGER NOT NULL DEFAULT 0,
          import_manual_enabled INTEGER NOT NULL DEFAULT 0,
          uks_enabled INTEGER NOT NULL DEFAULT 0,
          tagihan_enabled INTEGER NOT NULL DEFAULT 0,
          tutup_buku_enabled INTEGER NOT NULL DEFAULT 0,
          rapor_enabled INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );`,
        `INSERT INTO app_wa_config__rebuild (${kolomWaConfig}) SELECT ${kolomWaConfig} FROM app_wa_config;`,
        "DROP TABLE app_wa_config;",
        "ALTER TABLE app_wa_config__rebuild RENAME TO app_wa_config;",
      ],
      "write",
    );
  }
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'wa-gowa-interval-anti-ban', ?);`,
    args: [WA_GOWA_INTERVAL_MIGRATION_VERSION, now],
  });

  // ── v92: Executive Analytics Dashboard (/dasbor-eksekutif) ──────────────────
  if (!(await hasColumn(client, "inventory_mutasi", "reason_code"))) {
    await client.execute(
      "ALTER TABLE inventory_mutasi ADD COLUMN reason_code TEXT NOT NULL DEFAULT 'OPERASIONAL_RUTIN';",
    );
  }
  if (!(await hasColumn(client, "inventory_pengajuan", "reason_code"))) {
    await client.execute(
      "ALTER TABLE inventory_pengajuan ADD COLUMN reason_code TEXT NOT NULL DEFAULT 'OPERASIONAL_RUTIN';",
    );
  }
  await client.execute(`
    CREATE TABLE IF NOT EXISTS analitik_audit_log (
      id_log TEXT PRIMARY KEY,
      operator_id TEXT NOT NULL,
      operator_nama TEXT NOT NULL,
      role_key TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN (
        'DRILLDOWN_ATTENDANCE', 'DRILLDOWN_FINANCE', 'DRILLDOWN_INVENTORY',
        'EXPORT_PDF', 'EXPORT_XLSX')),
      domain TEXT NOT NULL CHECK (domain IN ('ringkasan', 'kehadiran', 'keuangan', 'inventaris')),
      target_id TEXT,
      filter_json TEXT NOT NULL,
      timestamp_wib TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
    );
  `);
  await client.execute(`
    CREATE TRIGGER IF NOT EXISTS trg_analitik_audit_log_no_update
    BEFORE UPDATE ON analitik_audit_log
    BEGIN
      SELECT RAISE(ABORT, 'analitik_audit_log bersifat append-only');
    END;
  `);
  await client.execute(`
    CREATE TRIGGER IF NOT EXISTS trg_analitik_audit_log_no_delete
    BEFORE DELETE ON analitik_audit_log
    BEGIN
      SELECT RAISE(ABORT, 'analitik_audit_log bersifat append-only');
    END;
  `);
  for (const idxSql of [
    "CREATE INDEX IF NOT EXISTS idx_absensi_harian_tgl_status_karyawan ON absensi_harian (tanggal, status_kehadiran, id_karyawan);",
    "CREATE INDEX IF NOT EXISTS idx_presensi_mapel_tgl_rombel ON presensi_mapel (tanggal, id_rombel, id_tahun_ajaran);",
    "CREATE INDEX IF NOT EXISTS idx_keu_jurnal_tgl_sumber_batal ON keu_jurnal (tanggal, sumber, id_jurnal_batal);",
    "CREATE INDEX IF NOT EXISTS idx_keu_jurnal_baris_akun_jurnal ON keu_jurnal_baris (id_akun, id_jurnal);",
    "CREATE INDEX IF NOT EXISTS idx_keu_tagihan_jatuh_tempo_siswa ON keu_tagihan (jatuh_tempo, id_siswa);",
    "CREATE INDEX IF NOT EXISTS idx_inventory_mutasi_barang_tgl_jenis ON inventory_mutasi (id_barang, tanggal, jenis, reason_code);",
    "CREATE INDEX IF NOT EXISTS idx_inventory_pengajuan_tgl_reason ON inventory_pengajuan (tanggal, reason_code);",
    "CREATE INDEX IF NOT EXISTS idx_analitik_audit_log_waktu ON analitik_audit_log (timestamp_wib DESC, operator_id);",
  ]) {
    await client.execute(idxSql);
  }
  await client.execute({
    sql: "INSERT OR IGNORE INTO setting_gex_system (key, value) VALUES ('analytics_target_kehadiran_persen', '90');",
    args: [],
  });
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'executive-analytics-dashboard', ?);`,
    args: [EXECUTIVE_ANALYTICS_MIGRATION_VERSION, now],
  });

  // ── v93: Transisi Tahun Ajaran, Kenaikan Kelas & Riwayat Rombel ──
  await client.execute(`
    CREATE TABLE IF NOT EXISTS siswa_riwayat_rombel (
      id_riwayat TEXT PRIMARY KEY,
      id_siswa TEXT NOT NULL,
      id_tahun_ajaran TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      nama_rombel_snapshot TEXT NOT NULL,
      tingkat INTEGER NOT NULL,
      status_akhir TEXT NOT NULL DEFAULT 'Aktif'
        CHECK (status_akhir IN ('Aktif', 'Naik Kelas', 'Tinggal Kelas', 'Lulus', 'Pindah', 'Keluar', 'Drop Out')),
      tanggal_mulai TEXT,
      tanggal_selesai TEXT,
      alasan TEXT,
      id_batch_transisi TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS akademik_transisi_batch (
      id_batch TEXT PRIMARY KEY,
      mode TEXT NOT NULL CHECK (mode IN ('lanjut_semester', 'ganti_tahun')),
      id_tahun_asal TEXT NOT NULL,
      id_tahun_tujuan TEXT NOT NULL,
      ringkasan_json TEXT NOT NULL,
      detail_snapshot_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Selesai' CHECK (status IN ('Selesai', 'Dibatalkan')),
      dieksekusi_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      dibatalkan_oleh TEXT,
      dibatalkan_at TEXT,
      alasan_batal TEXT
    );
  `);
  for (const idxSql of [
    "CREATE INDEX IF NOT EXISTS idx_riwayat_rombel_siswa ON siswa_riwayat_rombel(id_siswa, id_tahun_ajaran);",
    "CREATE INDEX IF NOT EXISTS idx_riwayat_rombel_ta ON siswa_riwayat_rombel(id_tahun_ajaran, id_rombel);",
    "CREATE INDEX IF NOT EXISTS idx_riwayat_rombel_batch ON siswa_riwayat_rombel(id_batch_transisi);",
    "CREATE INDEX IF NOT EXISTS idx_transisi_batch_ta ON akademik_transisi_batch(id_tahun_asal, id_tahun_tujuan, created_at DESC);",
  ]) {
    await client.execute(idxSql);
  }
  await client.execute(`
    INSERT OR IGNORE INTO siswa_riwayat_rombel (
      id_riwayat, id_siswa, id_tahun_ajaran, id_rombel,
      nama_rombel_snapshot, tingkat, status_akhir,
      tanggal_mulai, created_at, updated_at
    )
    SELECT
      'rwy_' || r.id_tahun_ajaran || '_' || s.id_siswa,
      s.id_siswa, r.id_tahun_ajaran, s.id_rombel,
      r.nama_rombel, r.tingkat, s.status,
      COALESCE(t.tanggal_mulai, date('now', '+7 hours')),
      datetime('now'), datetime('now')
    FROM siswa_data s
    JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
    LEFT JOIN akademik_tahun_ajaran t ON t.id_tahun_ajaran = r.id_tahun_ajaran;
  `);
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'academic-transition-v1', ?);`,
    args: [ACADEMIC_TRANSITION_MIGRATION_VERSION, now],
  });

  // v94: Kalender, Agenda Kegiatan, Checklist Persiapan & Rencana Belanja
  await client.execute(`
    CREATE TABLE IF NOT EXISTS agenda_kegiatan (
      id_agenda TEXT PRIMARY KEY,
      id_seri TEXT,
      judul TEXT NOT NULL,
      kategori TEXT NOT NULL CHECK (kategori IN ('Kegiatan', 'Akademik', 'Rapat', 'Keuangan', 'Sarpras', 'Administrasi')),
      tanggal_mulai TEXT NOT NULL,
      tanggal_selesai TEXT NOT NULL,
      jam_mulai TEXT,
      jam_selesai TEXT,
      prioritas TEXT NOT NULL DEFAULT 'Normal' CHECK (prioritas IN ('Rendah', 'Normal', 'Tinggi')),
      ingatkan_hari TEXT NOT NULL DEFAULT '7,3,1,0',
      id_penanggung_jawab TEXT,
      id_unit TEXT,
      id_rombel TEXT,
      lokasi TEXT,
      catatan TEXT,
      dibuat_oleh TEXT NOT NULL,
      diubah_oleh TEXT,
      dibatalkan_pada TEXT,
      dibatalkan_oleh TEXT,
      alasan_batal TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (tanggal_selesai >= tanggal_mulai)
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS agenda_persiapan (
      id_persiapan TEXT PRIMARY KEY,
      id_agenda TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan >= 1),
      judul TEXT NOT NULL,
      target_tanggal TEXT NOT NULL,
      id_penanggung_jawab TEXT,
      selesai_pada TEXT,
      selesai_oleh TEXT,
      catatan TEXT,
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_rencana_belanja (
      id_rencana TEXT PRIMARY KEY,
      judul TEXT NOT NULL,
      target_tanggal TEXT NOT NULL,
      prioritas TEXT NOT NULL DEFAULT 'Normal' CHECK (prioritas IN ('Rendah', 'Normal', 'Tinggi')),
      sumber_dana TEXT,
      catatan TEXT,
      id_pengajuan TEXT,
      dibuat_oleh TEXT NOT NULL,
      diubah_oleh TEXT,
      dibatalkan_pada TEXT,
      dibatalkan_oleh TEXT,
      alasan_batal TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS inventory_rencana_baris (
      id_baris TEXT PRIMARY KEY,
      id_rencana TEXT NOT NULL,
      urutan INTEGER NOT NULL CHECK (urutan >= 1),
      id_barang TEXT,
      nama_barang TEXT NOT NULL,
      satuan TEXT NOT NULL,
      jumlah INTEGER NOT NULL CHECK (jumlah > 0),
      estimasi_harga INTEGER NOT NULL DEFAULT 0 CHECK (estimasi_harga >= 0)
    );
  `);
  for (const idxSql of [
    "CREATE INDEX IF NOT EXISTS idx_agenda_kegiatan_tanggal ON agenda_kegiatan(tanggal_mulai, tanggal_selesai);",
    "CREATE INDEX IF NOT EXISTS idx_agenda_kegiatan_seri ON agenda_kegiatan(id_seri);",
    "CREATE INDEX IF NOT EXISTS idx_agenda_persiapan_agenda ON agenda_persiapan(id_agenda, urutan);",
    "CREATE INDEX IF NOT EXISTS idx_agenda_persiapan_target ON agenda_persiapan(target_tanggal);",
    "CREATE INDEX IF NOT EXISTS idx_inv_rencana_target ON inventory_rencana_belanja(target_tanggal);",
    "CREATE INDEX IF NOT EXISTS idx_inv_rencana_pengajuan ON inventory_rencana_belanja(id_pengajuan);",
    "CREATE INDEX IF NOT EXISTS idx_inv_rencana_baris_induk ON inventory_rencana_baris(id_rencana);",
  ]) {
    await client.execute(idxSql);
  }
  if (
    !(await hasColumn(client, "inventory_pengajuan", "target_tanggal_butuh"))
  ) {
    await client.execute(
      "ALTER TABLE inventory_pengajuan ADD COLUMN target_tanggal_butuh TEXT;",
    );
  }
  if (!(await hasColumn(client, "hr_reimburse_keputusan", "batas_bayar"))) {
    await client.execute(
      "ALTER TABLE hr_reimburse_keputusan ADD COLUMN batas_bayar TEXT;",
    );
  }
  await client.execute(
    `INSERT OR IGNORE INTO setting_gex_system (key, value) VALUES
      ('radar_reimburse_sla_hari', '7'),
      ('radar_reimburse_tunggu_hari', '3'),
      ('radar_keuangan_h_minus', '7'),
      ('radar_inventaris_h_minus', '14');`,
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'agenda-radar-v1', ?);`,
    args: [AGENDA_RADAR_MIGRATION_VERSION, now],
  });

  // v95: penguatan keamanan lanjutan (cloud-only) — daftar akun jebakan Canary
  // dan log kejadian keamanan append-only. DDL WAJIB identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS app_security_canary (
      username_norm TEXT PRIMARY KEY,
      catatan TEXT NOT NULL DEFAULT '',
      aktif INTEGER NOT NULL DEFAULT 1,
      dibuat_oleh TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS keamanan_log_kejadian (
      id_kejadian TEXT PRIMARY KEY,
      jenis TEXT NOT NULL,
      tingkat TEXT NOT NULL,
      username_target TEXT NOT NULL DEFAULT '',
      pelaku TEXT NOT NULL DEFAULT '',
      ip_klien TEXT NOT NULL DEFAULT '',
      perangkat TEXT NOT NULL DEFAULT '',
      jalur TEXT NOT NULL DEFAULT '',
      ringkasan TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keamanan_log_created_at ON keamanan_log_kejadian(created_at DESC);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_keamanan_log_jenis_waktu ON keamanan_log_kejadian(jenis, created_at DESC);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'security-hardening-v1', ?);`,
    args: [SECURITY_HARDENING_V1_MIGRATION_VERSION, now],
  });

  // v96: sync server 3-tier (cloud-only). DDL WAJIB identik dengan `turso.rs`.
  await client.execute(`
    CREATE TABLE IF NOT EXISTS sync_device_session (
      session_id TEXT PRIMARY KEY,
      kode_perangkat TEXT NOT NULL,
      operator_id INTEGER NOT NULL,
      refresh_token_hash TEXT NOT NULL UNIQUE,
      permission_revision INTEGER NOT NULL,
      root_terdeteksi INTEGER NOT NULL DEFAULT 0 CHECK (root_terdeteksi IN (0, 1)),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT,
      FOREIGN KEY (kode_perangkat) REFERENCES perangkat_terdaftar(kode_perangkat) ON DELETE CASCADE,
      FOREIGN KEY (operator_id) REFERENCES master_operator(id) ON DELETE CASCADE
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_sync_device_session_device ON sync_device_session(kode_perangkat);",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_sync_device_session_operator ON sync_device_session(operator_id);",
  );
  await client.execute(`
    CREATE TABLE IF NOT EXISTS pairing_enrollment_token (
      token_hash TEXT PRIMARY KEY,
      dibuat_oleh TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at TEXT,
      used_by_device TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  await client.execute(
    "CREATE INDEX IF NOT EXISTS idx_pairing_enrollment_expires ON pairing_enrollment_token(expires_at);",
  );
  await client.execute({
    sql: `INSERT OR IGNORE INTO schema_migration (version, name, applied_at)
          VALUES (?, 'sync-server-v1', ?);`,
    args: [SYNC_SERVER_V1_MIGRATION_VERSION, now],
  });

  // A2-19: pastikan role non-Superadmin tidak lagi memegang izin khusus
  // Superadmin yang sempat tersimpan lewat `turso.rs::create_role` versi lama.
  const superadminKeys = [...SUPERADMIN_ONLY_PERMISSIONS];
  await client.execute({
    sql: `UPDATE role_permission
          SET is_allowed = 0, updated_at = datetime('now'), updated_by = 'migration'
          WHERE role_id IN (SELECT id FROM app_role WHERE is_superadmin = 0)
            AND permission_key IN (${superadminKeys.map(() => "?").join(", ")});`,
    args: superadminKeys,
  });

  // A2-32: pasang trigger pelindung `jejak_mutasi` (append-only) dan trigger
  // pencatat `jejak_mutasi` pada tabel keamanan/HRIS inti di jalur Web juga,
  // sehingga deployment Web-only tetap memiliki jejak audit & proteksi log.
  await ensureWebSecurityTriggers(client);
}

const WEB_JEJAK_SPECS: readonly (readonly [
  table: string,
  entity: string,
  salin: readonly string[],
  pemicu: readonly string[],
])[] = [
  ["setting_gex_system", "key", ["key", "value"], []],
  [
    "master_operator",
    "id",
    [
      "id",
      "kode_operator",
      "nama_operator",
      "username",
      "role",
      "role_id",
      "email",
      "no_hp",
      "totp_enabled",
      "status",
    ],
    ["password_hash", "totp_secret", "totp_recovery_codes"],
  ],
  [
    "app_role",
    "id",
    [
      "id",
      "role_key",
      "nama_role",
      "is_superadmin",
      "status",
      "require_totp",
      "require_scan_photo",
      "require_scan_ip_allowlist",
    ],
    [],
  ],
  [
    "role_permission",
    "permission_key",
    ["role_id", "permission_key", "is_allowed", "updated_at", "updated_by"],
    [],
  ],
  [
    "perangkat_terdaftar",
    "kode_perangkat",
    [
      "kode_perangkat",
      "nama",
      "platform",
      "dicabut_pada",
      "dicabut_oleh",
      "alasan_cabut",
    ],
    [],
  ],
  [
    "hr_sp",
    "id_sp",
    [
      "id_sp",
      "id_karyawan",
      "tingkat",
      "tanggal",
      "berlaku_sampai",
      "nomor",
      "dicatat_oleh",
      "diubah_oleh",
      "dicabut_oleh",
      "dicabut_pada",
      "alasan_cabut",
    ],
    [],
  ],
  [
    "hr_keluar",
    "id_keluar",
    [
      "id_keluar",
      "id_karyawan",
      "id_alasan",
      "tanggal_terakhir",
      "upah_pokok",
      "tunjangan_tetap",
      "dicatat_oleh",
      "berlaku_oleh",
      "berlaku_pada",
      "dibatalkan_oleh",
      "dibatalkan_pada",
      "alasan_batal",
    ],
    [],
  ],
  [
    "hr_kinerja_penilaian",
    "id_penilaian",
    [
      "id_penilaian",
      "id_karyawan",
      "periode_kunci",
      "id_template",
      "kelompok",
      "penilai_oleh",
      "dibuat_oleh",
      "updated_at",
    ],
    [],
  ],
  [
    "hr_kinerja_keputusan",
    "id_keputusan",
    [
      "id_keputusan",
      "id_penilaian",
      "urut",
      "jenis",
      "nilai_akhir",
      "predikat",
      "oleh",
      "alasan",
    ],
    [],
  ],
  [
    "hr_reimburse",
    "id_klaim",
    [
      "id_klaim",
      "id_karyawan",
      "id_jenis",
      "tanggal",
      "nominal",
      "keperluan",
      "diajukan_oleh",
    ],
    [],
  ],
  [
    "hr_reimburse_keputusan",
    "id_keputusan",
    [
      "id_keputusan",
      "id_klaim",
      "aksi",
      "nominal_disetujui",
      "alasan",
      "diputus_oleh",
    ],
    [],
  ],
  [
    "hr_reimburse_bayar",
    "id_bayar",
    [
      "id_bayar",
      "jenis",
      "id_ref",
      "id_karyawan",
      "tanggal",
      "total",
      "dicatat_oleh",
    ],
    [],
  ],
  [
    "pmb_pendaftar",
    "id_pendaftar",
    [
      "id_pendaftar",
      "nomor_pendaftaran",
      "status",
      "diverifikasi_oleh",
      "id_siswa",
      "biaya_tagihan",
      "batas_bayar",
      "dibayar_jumlah",
      "dibayar_tanggal",
      "dibayar_metode",
      "dibayar_dicatat_oleh",
      "dibayar_dicatat_at",
      "pembayaran_batal_catatan",
    ],
    [],
  ],
  [
    "payroll_audit_logs",
    "id",
    [
      "id",
      "payroll_run_id",
      "action",
      "old_status",
      "new_status",
      "performed_by",
      "notes",
      "created_at",
    ],
    [],
  ],
  [
    "app_payroll_slip_setting",
    "kunci",
    ["kunci", "nilai", "diubah_oleh", "updated_at"],
    [],
  ],
  [
    "payroll_slip_email",
    "id_kirim",
    [
      "id_kirim",
      "payroll_run_id",
      "payroll_item_id",
      "id_karyawan",
      "email_tujuan",
      "jenis",
      "status",
      "attempt_count",
      "dipicu_oleh",
      "sent_at",
    ],
    [],
  ],
  [
    "keu_akun",
    "id_akun",
    [
      "id_akun",
      "kode",
      "nama",
      "kelompok",
      "saldo_normal",
      "is_aktif",
      "dihapus_pada",
    ],
    [],
  ],
  [
    "keu_tutup_buku",
    "id_tutup",
    [
      "id_tutup",
      "sampai_tanggal",
      "dibuat_oleh",
      "status",
      "alasan_buka",
      "dibuka_oleh",
      "dibuka_pada",
      "diputuskan_oleh",
      "diputuskan_pada",
      "catatan_keputusan",
    ],
    [],
  ],
  [
    "keu_pinjaman",
    "id_pinjaman",
    [
      "id_pinjaman",
      "id_karyawan",
      "pokok",
      "cicilan",
      "mulai_potong",
      "status",
      "diajukan_oleh",
      "diputuskan_oleh",
      "tanggal_cair",
      "id_akun_kas",
    ],
    [],
  ],
  [
    "keu_pinjaman_tunda",
    "id_tunda",
    ["id_tunda", "id_pinjaman", "periode", "alasan", "dibuat_oleh"],
    [],
  ],
  [
    "keu_cicilan",
    "id_cicilan",
    [
      "id_cicilan",
      "id_pengajuan",
      "kreditur",
      "nomor_kontrak",
      "uang_muka",
      "sidik_syarat",
      "total_disetujui",
      "diaktifkan_pada",
      "disetujui_ulang_pada",
      "disetujui_ulang_oleh",
      "ditutup_pada",
      "ditutup_oleh",
      "alasan_tutup",
    ],
    [],
  ],
  [
    "keu_cicilan_jadwal",
    "id_jadwal",
    ["id_jadwal", "id_cicilan", "ke", "jatuh_tempo", "nominal"],
    [],
  ],
  [
    "keu_jenis_tagihan",
    "id_jenis_tagihan",
    [
      "id_jenis_tagihan",
      "nama",
      "periodik",
      "nominal_bawaan",
      "id_akun_pendapatan",
      "is_aktif",
    ],
    [],
  ],
  [
    "keu_tarif_tagihan",
    "id_tarif",
    ["id_tarif", "id_jenis_tagihan", "nama_unit", "tingkat", "nominal"],
    [],
  ],
  [
    "keu_keringanan",
    "id_keringanan",
    [
      "id_keringanan",
      "id_siswa",
      "id_jenis_tagihan",
      "jenis",
      "nilai",
      "periode_mulai",
      "periode_selesai",
      "is_aktif",
    ],
    [],
  ],
  [
    "keu_seri_perangkat",
    "device_code",
    ["device_code", "seri", "nama_perangkat"],
    [],
  ],
  [
    "hr_profil",
    "id_karyawan",
    [
      "id_karyawan",
      "bank",
      "pribadi_diubah_oleh",
      "pribadi_diubah_pada",
      "keuangan_diubah_oleh",
      "keuangan_diubah_pada",
    ],
    [
      "nik",
      "no_kk",
      "no_rekening",
      "nama_rekening",
      "npwp",
      "bpjs_kesehatan",
      "bpjs_ketenagakerjaan",
    ],
  ],
  [
    "hr_keluar_rincian",
    "id_rincian",
    [
      "id_rincian",
      "id_keluar",
      "komponen",
      "usulan",
      "nominal",
      "alasan_ubah",
      "urutan",
    ],
    [],
  ],
  [
    "hr_kinerja_nilai",
    "id_nilai",
    [
      "id_nilai",
      "id_penilaian",
      "id_aspek",
      "aspek_nama",
      "tipe",
      "bobot",
      "skor",
      "skor_hitung",
      "catatan",
      "rincian",
    ],
    [],
  ],
  [
    "hr_kontrak",
    "id_kontrak",
    [
      "id_kontrak",
      "id_karyawan",
      "status",
      "id_ref",
      "nomor",
      "tanggal_mulai",
      "tanggal_selesai",
      "percobaan_selesai",
      "dicatat_oleh",
    ],
    [],
  ],
  [
    "hr_tugas_tambahan",
    "id_tugas",
    [
      "id_tugas",
      "id_karyawan",
      "id_jenis",
      "unit",
      "tahun_ajaran",
      "id_rombel",
      "nomor_sk",
      "ekuivalen_jp",
      "tanggal_mulai",
      "tanggal_selesai",
      "dicatat_oleh",
      "dibatalkan_pada",
      "dibatalkan_oleh",
      "alasan_batal",
    ],
    [],
  ],
  [
    "hr_pengajuan",
    "id_pengajuan",
    [
      "id_pengajuan",
      "id_karyawan",
      "id_jenis",
      "kelompok",
      "potong_jatah",
      "dampak_gaji",
      "izin_pemutus",
      "tanggal_mulai",
      "tanggal_selesai",
      "jam_mulai_ke",
      "jam_sampai_ke",
      "setengah_hari",
      "sidik",
      "diajukan_oleh",
    ],
    [],
  ],
  [
    "hr_pengajuan_keputusan",
    "id_keputusan",
    [
      "id_keputusan",
      "id_pengajuan",
      "jenis",
      "sidik",
      "alasan",
      "oleh",
      "id_karyawan_oleh",
      "waktu_perangkat",
      "diterima_cloud",
    ],
    [],
  ],
  [
    "hr_cuti_penyesuaian",
    "id_penyesuaian",
    [
      "id_penyesuaian",
      "id_karyawan",
      "periode",
      "jenis",
      "id_ref",
      "hari",
      "alasan",
      "dicatat_oleh",
    ],
    [],
  ],
  [
    "hr_jp_penanganan",
    "id_penanganan",
    [
      "id_penanganan",
      "id_pengajuan",
      "tanggal",
      "id_jadwal",
      "id_rombel",
      "id_mapel",
      "jam_ke",
      "status",
      "id_guru_pengganti",
      "dicatat_oleh",
    ],
    [],
  ],
];

async function ensureWebSecurityTriggers(client: Client) {
  const statements: string[] = [
    "DROP TRIGGER IF EXISTS trg_append_only_jejak_mutasi_upd;",
    `CREATE TRIGGER trg_append_only_jejak_mutasi_upd
     BEFORE UPDATE ON jejak_mutasi
     BEGIN
       SELECT RAISE(ABORT, 'APPEND_ONLY: baris jejak_mutasi tidak boleh diubah.');
     END;`,
    "DROP TRIGGER IF EXISTS trg_append_only_jejak_mutasi_del;",
    `CREATE TRIGGER trg_append_only_jejak_mutasi_del
     BEFORE DELETE ON jejak_mutasi
     BEGIN
       SELECT RAISE(ABORT, 'APPEND_ONLY: baris jejak_mutasi tidak boleh dihapus.');
     END;`,
  ];
  for (const [table, entity, salin, pemicu] of WEB_JEJAK_SPECS) {
    const semua = [...salin, ...pemicu];
    const berubah = semua.map((c) => `OLD.${c} IS NOT NEW.${c}`).join(" OR ");
    const lama = `json_object(${salin.map((c) => `'${c}', OLD.${c}`).join(", ")})`;
    statements.push(
      `DROP TRIGGER IF EXISTS trg_jejak_${table}_upd;`,
      `CREATE TRIGGER trg_jejak_${table}_upd
       AFTER UPDATE ON ${table}
       WHEN (${berubah})
       BEGIN
         INSERT INTO jejak_mutasi (table_name, entity_key, aksi, nilai_lama, dicatat_pada)
         VALUES ('${table}', CAST(OLD.${entity} AS TEXT), 'UPDATE', ${lama}, datetime('now'));
       END;`,
      `DROP TRIGGER IF EXISTS trg_jejak_${table}_del;`,
      `CREATE TRIGGER trg_jejak_${table}_del
       AFTER DELETE ON ${table}
       BEGIN
         INSERT INTO jejak_mutasi (table_name, entity_key, aksi, nilai_lama, dicatat_pada)
         VALUES ('${table}', CAST(OLD.${entity} AS TEXT), 'DELETE', ${lama}, datetime('now'));
       END;`,
    );
  }
  await client.batch(statements, "write");
}

/** Cermin `KOREKSI_PAJAK_SQL` di `payroll_seed.rs` (v67). */
export const KOREKSI_PAJAK_SQL =
  "UPDATE tax_rules SET bracket_min = ?1, bracket_max = ?2, rate_percentage = ?3 WHERE id = ?4 AND bracket_min = ?5 AND bracket_max IS ?6 AND rate_percentage = ?7;";

/** Cermin `KOREKSI_JP_SQL` di `payroll_seed.rs` (v67). */
export const KOREKSI_JP_SQL =
  "UPDATE bpjs_rules SET wage_cap = ?1, effective_date = ?2 WHERE component_code = ?3 AND wage_cap = ?4;";

type NilaiSeed = string | number | null;

function barisSeed(nama: string, id: string): NilaiSeed[] {
  const baris = TARIF_PAYROLL_BAWAAN.tabel
    .find((tabel) => tabel.nama === nama)
    ?.baris.find((b) => b[0] === id);
  if (!baris) throw new Error(`koreksi tanpa seed baru: ${id}`);
  return baris as NilaiSeed[];
}

/** Cermin `koreksi_pajak_args`: nilai baru dari seed, nilai lama dari JSON. */
export function koreksiPajakArgs(): NilaiSeed[][] {
  return TARIF_PAYROLL_BAWAAN.koreksi_v67.pajak_lama.map((lama) => {
    const baru = barisSeed("tax_rules", lama.id);
    return [
      baru[2],
      baru[3],
      baru[4],
      lama.id,
      lama.bracket_min,
      lama.bracket_max,
      lama.rate_percentage,
    ];
  });
}

/** Cermin `koreksi_jp_args` untuk `JP_EMP` dan `JP_CO`. */
export function koreksiJpArgs(): NilaiSeed[][] {
  return ["bpjs_jp_emp", "bpjs_jp_co"].map((id) => {
    const baru = barisSeed("bpjs_rules", id);
    return [
      baru[4],
      baru[5],
      baru[1],
      TARIF_PAYROLL_BAWAAN.koreksi_v67.jp_wage_cap_lama,
    ];
  });
}
