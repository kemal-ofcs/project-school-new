import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { type Client, createClient } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { initDatabaseSchema } from "@/lib/db-schema";

mock.module("server-only", () => ({}));

const { saveWeights } = await import("./nilai-akhir");
const { deleteEraporProfile, listEraporProfiles, saveEraporProfile } =
  await import("./erapor-profile");
const {
  freezeRaporRombel,
  getPreflightRapor,
  getRaporBundle,
  notifyWaRaporRombel,
  publishRaporRombel,
} = await import("./rapor-beku");

let client: Client;

const superadminActor: OperatorUser = {
  id: 1,
  kode_operator: "OP00",
  nama_operator: "Superadmin",
  username: "superadmin",
  role: "Admin",
  roleId: 1,
  roleKey: "superadmin",
  isSuperadmin: true,
  permissionRevision: 1,
  permissions: [
    "grades.view",
    "grades.manage",
    "grades.manage_all",
    "grades.homeroom",
    "grades.freeze",
    "grades.publish",
    "grades.erapor_mapper",
  ],
  idKaryawan: "guru-1",
};

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await initDatabaseSchema(client);
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  await client.executeMultiple(`
    DELETE FROM notifikasi_wa;
    DELETE FROM app_wa_config;
    DELETE FROM erapor_export_profile;
    DELETE FROM rapor_audit_log;
    DELETE FROM rapor_snapshot;
    DELETE FROM catatan_wali_kelas;
    DELETE FROM leger_kehadiran;
    DELETE FROM nilai_deskripsi_mapel;
    DELETE FROM nilai_siswa;
    DELETE FROM nilai_penilaian;
    DELETE FROM akademik_guru_mapel;
    DELETE FROM akademik_mapel;
    DELETE FROM siswa_data;
    DELETE FROM akademik_rombel;
    DELETE FROM akademik_unit;
    DELETE FROM akademik_tahun_ajaran;
    DELETE FROM master_data;

    INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, no_hp, id_shift, status_aktif)
    VALUES
      ('guru-1', 'G01', 'Budi Santoso', 'Guru', '+628111111111', 1, 'Aktif'),
      ('sis-1', 'S01', 'Ani SD', 'Siswa', '+6281234567890', 1, 'Aktif');

    INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
    VALUES ('ta-2026', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1, datetime('now'), datetime('now'));

    INSERT INTO akademik_unit (id_unit, nama_unit, jenjang, urutan, status_aktif, created_at, updated_at)
    VALUES ('unit-sd', 'SD Kemal', 'SD', 1, 1, datetime('now'), datetime('now'));

    INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel, id_wali_kelas, id_unit, fase, is_aktif)
    VALUES ('rmb-sd1', 'ta-2026', 4, 'IV-A', 'guru-1', 'unit-sd', 'B', 1);

    INSERT INTO siswa_data (id_siswa, nis, nisn, nama_lengkap, jenis_kelamin, no_whatsapp_wali, id_rombel, angkatan, status, created_at, updated_at)
    VALUES ('sis-1', '1001', '12345', 'Ani SD', 'P', '081234567890', 'rmb-sd1', 2023, 'Aktif', datetime('now'), datetime('now'));

    INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel, kelompok)
    VALUES ('mpl-mtk', 'MTK', 'Matematika', 'Wajib');

    INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_guru, id_mapel, id_rombel)
    VALUES ('gm-1', 'ta-2026', 'guru-1', 'mpl-mtk', 'rmb-sd1');

    INSERT INTO leger_kehadiran (id_leger, id_tahun_ajaran, semester, id_siswa, id_rombel, total_hari_efektif, hadir, izin, sakit, alfa, dispensasi, persen_kehadiran, dibekukan_oleh, dibekukan_at, created_at, updated_at)
    VALUES ('leg-1', 'ta-2026', 'Ganjil', 'sis-1', 'rmb-sd1', 100, 98, 1, 1, 0, 0, 98, 'admin', '2026-12-10 10:00:00', datetime('now'), datetime('now'));
  `);
});

describe("Rapor Fase 3 integration (Preflight, Freeze v2, Mapper & WA Rapor)", () => {
  test("Preflight memblokir NISN invalid & mapel wajib kosong, lalu Freeze v2 immutable", async () => {
    const pfAwal = await getPreflightRapor(client, superadminActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Ganjil",
      id_rombel: "rmb-sd1",
    });
    expect(pfAwal.lolos).toBe(false);
    expect(pfAwal.errors.map((e) => e.kode)).toContain("NISN_TIDAK_VALID");
    expect(pfAwal.errors.map((e) => e.kode)).toContain(
      "NILAI_MAPEL_WAJIB_KOSONG",
    );

    await expect(
      freezeRaporRombel(client, superadminActor, {
        id_tahun_ajaran: "ta-2026",
        semester: "Ganjil",
        id_rombel: "rmb-sd1",
      }),
    ).rejects.toThrow("diblokir oleh pra-validasi");

    // Lengkapi bobot penilaian, NISN & nilai mapel wajib
    await saveWeights(client, 0, [{ id_jenis: "jns-tugas", bobot: 100 }]);
    await client.executeMultiple(`
      UPDATE siswa_data SET nisn = '0123456789' WHERE id_siswa = 'sis-1';
      INSERT INTO nilai_penilaian (id_penilaian, id_tahun_ajaran, semester, id_rombel, id_mapel, id_guru, jenis, id_jenis, nama_penilaian, tanggal, bobot, kkm, nilai_maks, created_at, updated_at)
      VALUES ('pnl-1', 'ta-2026', 'Ganjil', 'rmb-sd1', 'mpl-mtk', 'guru-1', 'Tugas', 'jns-tugas', 'LM 1', '2026-09-01', 100, 75, 100, datetime('now'), datetime('now'));
      INSERT INTO nilai_siswa (id_nilai, id_penilaian, id_siswa, skor, created_at, updated_at)
      VALUES ('ns-1', 'pnl-1', 'sis-1', 88, datetime('now'), datetime('now'));
    `);

    const pfSiap = await getPreflightRapor(client, superadminActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Ganjil",
      id_rombel: "rmb-sd1",
    });
    expect(pfSiap.lolos).toBe(true);

    const freeze = await freezeRaporRombel(client, superadminActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Ganjil",
      id_rombel: "rmb-sd1",
    });
    expect(freeze.versi).toBe(1);

    // Ubah nama mapel setelah freeze -> Rapor Beku tetap menampilkan nama lama
    await client.execute(
      "UPDATE akademik_mapel SET nama_mapel = 'Matematika Lanjut' WHERE id_mapel = 'mpl-mtk';",
    );
    const bundle = await getRaporBundle(client, superadminActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Ganjil",
      id_rombel: "rmb-sd1",
    });
    expect(bundle.is_beku).toBe(true);
    expect(bundle.mapel[0]?.nama_mapel).toBe("Matematika");
    expect(bundle.nilai_mapel[0]?.nilai_akhir).toBe(88);

    // Publikasi & Antre WA Rapor
    await publishRaporRombel(
      client,
      superadminActor,
      { id_tahun_ajaran: "ta-2026", semester: "Ganjil", id_rombel: "rmb-sd1" },
      true,
    );

    await client.execute(`
      INSERT INTO app_wa_config (id, provider, is_active, rapor_enabled, created_at, updated_at)
      VALUES ('default', 'fonnte', 1, 0, datetime('now'), datetime('now'));
    `);
    await expect(
      notifyWaRaporRombel(client, {
        id_tahun_ajaran: "ta-2026",
        semester: "Ganjil",
        id_rombel: "rmb-sd1",
      }),
    ).rejects.toThrow("masih nonaktif");

    await client.execute(
      "UPDATE app_wa_config SET rapor_enabled = 1 WHERE id = 'default';",
    );
    const wa1 = await notifyWaRaporRombel(client, {
      id_tahun_ajaran: "ta-2026",
      semester: "Ganjil",
      id_rombel: "rmb-sd1",
    });
    expect(wa1.diantrekan).toBe(1);
    const wa2 = await notifyWaRaporRombel(client, {
      id_tahun_ajaran: "ta-2026",
      semester: "Ganjil",
      id_rombel: "rmb-sd1",
    });
    expect(wa2.diantrekan).toBe(0);
    expect(wa2.dilewati_duplikat).toBe(1);
  });

  test("CRUD profil mapper e-Rapor + jejak audit log", async () => {
    const awal = await listEraporProfiles(client);
    expect(awal.items.length).toBe(5);

    const saved = await saveEraporProfile(client, superadminActor, {
      kode_profile: "erapor_sd_kustom",
      nama_profile: "SD Kustom 2026",
      jenjang: "SD",
      versi_template: "2026",
      config: {
        nama_sheet: "Rapor SD",
        baris_header: 2,
        baris_mulai_data: 3,
        maks_karakter_deskripsi: 300,
        prefix_rows: [["Kustom"]],
        kolom: [{ judul: "NISN", sumber: "nisn", tipe: "teks", lebar: 14 }],
      },
    });
    expect(saved.id_profile).toBe("erp-erapor_sd_kustom");

    const sesudah = await listEraporProfiles(client);
    expect(sesudah.items.length).toBe(6);

    const logRes = await client.execute(
      "SELECT aksi FROM rapor_audit_log WHERE aksi = 'update_erapor_mapper';",
    );
    expect(logRes.rows).toHaveLength(1);

    await deleteEraporProfile(client, superadminActor, {
      id_profile: saved.id_profile,
    });
    const akhir = await listEraporProfiles(client);
    expect(akhir.items.length).toBe(5);
  });
});
