import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";

mock.module("server-only", () => ({}));

import { runDatabaseMigrations } from "@/lib/db-migrations";
import {
  CURRENT_SCHEMA_VERSION,
  initDatabaseSchema,
  isDatabaseSchemaReady,
  REQUIRED_TABLE_COUNT,
} from "@/lib/db-schema";

let client: Client;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
});

afterAll(() => client.close());

describe("Schema Consistency & Zero-Drift Guard", () => {
  test("inisialisasi skema lengkap menghasilkan seluruh tabel dan migrasi tanpa drift", async () => {
    await initDatabaseSchema(client);

    // 1. Cek jumlah tabel terdaftar
    const tablesRes = await client.execute(`
      SELECT COUNT(*) AS count FROM sqlite_master
      WHERE type = 'table' AND name IN (
        'master_data', 'id_card', 'master_operator', 'tbl_shift',
        'setting_gex_system', 'log_scan', 'absensi_harian',
        'backup_karyawan', 'koreksi_admin', 'audit_absensi', 'app_role',
        'app_permission', 'role_permission', 'app_session',
        'auth_login_rate_limit', 'sync_operation_receipt',
        'sync_change_log', 'sync_changelog', 'app_bootstrap_state',
        'import_offline', 'tbl_hari_libur',
        'company_profile', 'id_card_template',
        'salary_configs', 'overtime_tier_rules', 'payroll_components',
        'tax_rules', 'bpjs_rules', 'payroll_runs', 'payroll_items', 'payroll_audit_logs',
        'tarif_jp',
        'password_reset_request', 'app_mail_config', 'absensi_foto',
        'hari_libur_whitelist',
        'akademik_tahun_ajaran', 'akademik_unit', 'akademik_jurusan', 'akademik_rombel',
        'akademik_mapel', 'akademik_guru_mapel', 'akademik_jam_pelajaran',
        'jadwal_mengajar', 'guru_data', 'siswa_data',
        'presensi_mapel', 'presensi_mapel_detail',
        'jurnal_mengajar', 'leger_kehadiran', 'personil_foto',
        'notifikasi_wa', 'app_wa_config', 'bk_kasus', 'bk_sesi',
        'pmb_gelombang', 'pmb_pendaftar', 'pmb_berkas',
        'wali_otp', 'wali_session', 'wali_kredensial',
        'nilai_penilaian', 'nilai_siswa',
        'berita', 'konten_publik', 'riwayat_identitas_karyawan',
        'inventory_barang', 'inventory_mutasi', 'uks_kunjungan',
        'inventory_unit', 'inventory_servis', 'personil_wajah',
        'inventory_pengajuan', 'inventory_pengajuan_baris', 'inventory_penerimaan', 'inventory_penerimaan_foto',
        'keu_cicilan', 'keu_cicilan_jadwal', 'keu_cicilan_bayar', 'keu_cicilan_bayar_batal',
        'keu_akun', 'keu_jurnal', 'keu_jurnal_baris',
        'keu_pinjaman', 'keu_pinjaman_mutasi', 'keu_pinjaman_tunda',
        'keu_jenis_tagihan', 'keu_tarif_tagihan', 'keu_keringanan',
        'keu_tagihan', 'keu_tagihan_batal',
        'keu_seri_perangkat', 'keu_pembayaran', 'keu_pembayaran_alokasi', 'keu_pembayaran_batal',
        'nilai_jenis', 'keu_tutup_buku', 'konten_gambar', 'payroll_rapel',
        'inventory_kolom', 'siswa_dapodik', 'siswa_berkas',
        'app_telegram_setting', 'notifikasi_telegram',
        'hr_bagian', 'hr_bagian_nama', 'hr_jabatan', 'hr_tugas_jenis', 'hr_tugas_tambahan', 'hr_kontrak',
        'hr_profil', 'hr_pendidikan', 'hr_sertifikasi', 'hr_dokumen_jenis', 'hr_dokumen', 'hr_dokumen_berkas',
        'hr_jenis_pengajuan', 'hr_pengajuan', 'hr_pengajuan_keputusan', 'hr_cuti_penyesuaian', 'hr_jp_penanganan', 'hr_pengajuan_berkas',
        'hr_sp', 'hr_keluar_alasan', 'hr_keluar', 'hr_keluar_rincian',
        'hr_kinerja_template', 'hr_kinerja_aspek', 'hr_kinerja_penilaian', 'hr_kinerja_nilai', 'hr_kinerja_keputusan',
        'hr_lowongan', 'hr_pelamar', 'hr_pelamar_tahap', 'hr_pelamar_berkas', 'hr_pelatihan', 'hr_pelatihan_peserta',
        'app_bank', 'app_bank_rekening', 'app_bank_format', 'app_lapor_setting',
        'hr_reimburse_jenis', 'hr_reimburse', 'hr_reimburse_keputusan', 'hr_reimburse_berkas', 'hr_reimburse_bayar', 'hr_reimburse_bayar_baris',
        'jejak_mutasi', 'perangkat_terdaftar',
        'app_payroll_slip_setting', 'payroll_slip_email',
        'guru_portal_session', 'siswa_kredensial', 'siswa_portal_session',
        'ujian_gambar', 'ujian_video', 'ujian_video_chunk', 'ujian_paket', 'ujian_butir',
        'ujian_jadwal', 'ujian_peserta', 'ujian_jawaban', 'ujian_pelanggaran',
        'penilaian_config', 'master_tp', 'nilai_penilaian_tp',
        'nilai_formatif_tp', 'nilai_deskripsi_mapel',
        'kokurikuler_projek', 'kokurikuler_nilai',
        'ekskul_master', 'ekskul_anggota_nilai',
        'prestasi_siswa', 'pkl_nilai_smk',
        'fisik_kesehatan_sd', 'catatan_wali_kelas',
        'rapor_snapshot', 'rapor_audit_log',
        'erapor_export_profile',
        'analitik_audit_log',
        'siswa_riwayat_rombel',
        'akademik_transisi_batch',
        'agenda_kegiatan', 'agenda_persiapan',
        'inventory_rencana_belanja', 'inventory_rencana_baris',
        'app_security_canary', 'keamanan_log_kejadian',
        'sync_device_session', 'pairing_enrollment_token'
      );
    `);
    const tableCount = Number(tablesRes.rows[0]?.count ?? 0);
    expect(tableCount).toBe(REQUIRED_TABLE_COUNT);

    // 2. Cek schema_migration
    const migrationsRes = await client.execute(`
      SELECT MAX(version) AS max_version, COUNT(*) AS count FROM schema_migration;
    `);
    const maxMigrationVersion = Number(migrationsRes.rows[0]?.max_version ?? 0);

    // Assert: versi dan table count tidak boleh drift
    expect(CURRENT_SCHEMA_VERSION).toBe(maxMigrationVersion);
    expect(await isDatabaseSchemaReady(client)).toBe(true);
  });

  test("migrasi v84 memperluas ujian_jadwal dan ujian_peserta serta membuat ujian_pelanggaran secara idempoten", async () => {
    const dbV83 = createClient({ url: "file::memory:" });
    try {
      await initDatabaseSchema(dbV83);
      await dbV83.executeMultiple(`
        DROP TABLE ujian_pelanggaran;
        DROP TABLE ujian_jadwal;
        DROP TABLE ujian_peserta;
        CREATE TABLE ujian_jadwal (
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
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE ujian_peserta (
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
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        DELETE FROM schema_migration WHERE version >= 84;
      `);

      await runDatabaseMigrations(dbV83);
      await runDatabaseMigrations(dbV83);

      const jadwalCols = await dbV83.execute(
        "PRAGMA table_info(ujian_jadwal);",
      );
      expect(jadwalCols.rows.map((r) => String(r.name))).toEqual(
        expect.arrayContaining([
          "mode_keamanan",
          "batas_pelanggaran",
          "aksi_pelanggaran",
          "wajib_fullscreen",
          "kunci_perangkat",
          "blokir_salin_tempel",
          "watermark_layar",
        ]),
      );

      const pesertaCols = await dbV83.execute(
        "PRAGMA table_info(ujian_peserta);",
      );
      expect(pesertaCols.rows.map((r) => String(r.name))).toEqual(
        expect.arrayContaining([
          "pelanggaran_efektif",
          "is_terkunci",
          "terkunci_at",
          "alasan_terkunci",
          "jumlah_buka_kunci",
          "token_perangkat_hash",
          "jumlah_reset_perangkat",
        ]),
      );

      const pelanggaranTable = await dbV83.execute(
        "SELECT COUNT(*) AS total FROM sqlite_master WHERE type = 'table' AND name = 'ujian_pelanggaran';",
      );
      expect(Number(pelanggaranTable.rows[0]?.total ?? 0)).toBe(1);
      expect(await isDatabaseSchemaReady(dbV83)).toBe(true);
    } finally {
      dbV83.close();
    }
  });

  test("migrasi v86 menambah id_video_soal pada ujian_butir serta tabel ujian_video dan ujian_video_chunk secara idempoten", async () => {
    const dbV85 = createClient({ url: "file::memory:" });
    try {
      await initDatabaseSchema(dbV85);
      await dbV85.executeMultiple(`
        DROP TABLE ujian_video_chunk;
        DROP TABLE ujian_video;
        DROP TABLE ujian_butir;
        CREATE TABLE ujian_butir (
          id_butir TEXT PRIMARY KEY,
          id_paket TEXT NOT NULL,
          urutan INTEGER NOT NULL DEFAULT 1,
          tipe TEXT NOT NULL CHECK (tipe IN ('pg', 'isian_angka', 'isian_singkat', 'uraian')),
          pertanyaan_teks TEXT NOT NULL,
          id_gambar_soal TEXT,
          opsi_json TEXT,
          kunci_json TEXT,
          pembahasan_teks TEXT,
          bobot_poin REAL NOT NULL DEFAULT 1 CHECK (bobot_poin > 0),
          izinkan_foto_jawaban INTEGER NOT NULL DEFAULT 0 CHECK (izinkan_foto_jawaban IN (0, 1)),
          is_anulir INTEGER NOT NULL DEFAULT 0 CHECK (is_anulir IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        DELETE FROM schema_migration WHERE version >= 86;
      `);

      await initDatabaseSchema(dbV85);
      await initDatabaseSchema(dbV85);

      const butirCols = await dbV85.execute("PRAGMA table_info(ujian_butir);");
      expect(butirCols.rows.map((r) => String(r.name))).toContain(
        "id_video_soal",
      );

      const videoTables = await dbV85.execute(
        "SELECT COUNT(*) AS total FROM sqlite_master WHERE type = 'table' AND name IN ('ujian_video', 'ujian_video_chunk');",
      );
      expect(Number(videoTables.rows[0]?.total ?? 0)).toBe(2);
      expect(await isDatabaseSchemaReady(dbV85)).toBe(true);
    } finally {
      dbV85.close();
    }
  });

  test("migrasi v87 menambah kolom multi-jenjang & 5 tabel fondasi penilaian secara idempoten", async () => {
    const dbV86 = createClient({ url: "file::memory:" });
    try {
      await initDatabaseSchema(dbV86);
      await dbV86.executeMultiple(`
        DROP TABLE penilaian_config;
        DROP TABLE master_tp;
        DROP TABLE nilai_penilaian_tp;
        DROP TABLE nilai_formatif_tp;
        DROP TABLE nilai_deskripsi_mapel;
        DELETE FROM schema_migration WHERE version >= 87;
      `);

      await initDatabaseSchema(dbV86);
      await initDatabaseSchema(dbV86);

      const newTables = await dbV86.execute(
        "SELECT COUNT(*) AS total FROM sqlite_master WHERE type = 'table' AND name IN ('penilaian_config', 'master_tp', 'nilai_penilaian_tp', 'nilai_formatif_tp', 'nilai_deskripsi_mapel');",
      );
      expect(Number(newTables.rows[0]?.total ?? 0)).toBe(5);
      expect(await isDatabaseSchemaReady(dbV86)).toBe(true);
    } finally {
      dbV86.close();
    }
  });

  test("migrasi v88 menambah kolom UKS serta 10 tabel komponen rapor & rapor beku secara idempoten", async () => {
    const dbV87 = createClient({ url: "file::memory:" });
    try {
      await initDatabaseSchema(dbV87);
      await dbV87.executeMultiple(`
        DROP TABLE kokurikuler_projek;
        DROP TABLE kokurikuler_nilai;
        DROP TABLE ekskul_master;
        DROP TABLE ekskul_anggota_nilai;
        DROP TABLE prestasi_siswa;
        DROP TABLE pkl_nilai_smk;
        DROP TABLE fisik_kesehatan_sd;
        DROP TABLE catatan_wali_kelas;
        DROP TABLE rapor_snapshot;
        DROP TABLE rapor_audit_log;
        DROP TABLE erapor_export_profile;
        DELETE FROM schema_migration WHERE version >= 88;
      `);

      await initDatabaseSchema(dbV87);
      await initDatabaseSchema(dbV87);

      const uksCols = await dbV87.execute("PRAGMA table_info(uks_kunjungan);");
      expect(uksCols.rows.map((r) => String(r.name))).toEqual(
        expect.arrayContaining(["tinggi_cm", "berat_kg"]),
      );

      const newTables = await dbV87.execute(
        `SELECT COUNT(*) AS total FROM sqlite_master WHERE type = 'table' AND name IN (
          'kokurikuler_projek', 'kokurikuler_nilai',
          'ekskul_master', 'ekskul_anggota_nilai',
          'prestasi_siswa', 'pkl_nilai_smk',
          'fisik_kesehatan_sd', 'catatan_wali_kelas',
          'rapor_snapshot', 'rapor_audit_log',
          'erapor_export_profile'
        );`,
      );
      expect(Number(newTables.rows[0]?.total ?? 0)).toBe(11);
      expect(await isDatabaseSchemaReady(dbV87)).toBe(true);
    } finally {
      dbV87.close();
    }
  });
});
