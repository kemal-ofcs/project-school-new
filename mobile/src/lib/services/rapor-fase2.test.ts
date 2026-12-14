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

mock.module("server-only", () => ({}));

const { initDatabaseSchema } = await import("@/lib/db-schema");
const {
  listKokurikulerProjects,
  saveKokurikulerProject,
  saveKokurikulerProjectScores,
  getKokurikulerProjectScores,
} = await import("@/lib/services/kokurikuler");
const {
  saveEkskulMaster,
  saveEkskulScores,
  savePrestasi,
  savePklSmk,
  saveFisikSd,
  pullFisikDariUks,
  listFisikSd,
} = await import("@/lib/services/non-intrakurikuler");
const {
  getHomeroomWorkspace,
  saveHomeroomNotes,
  getBkReferenceSummary,
  freezeRaporRombel,
  publishRaporRombel,
  unfreezeRaporRombel,
} = await import("@/lib/services/rapor-beku");

import type { OperatorUser } from "@/lib/auth/operator-user";

let client: Client;

const superadminActor: OperatorUser = {
  id: 1,
  kode_operator: "OP001",
  nama_operator: "Superadmin",
  username: "superadmin",
  role: "Admin",
  roleId: 1,
  roleKey: "superadmin",
  isSuperadmin: true,
  permissionRevision: 1,
  permissions: [],
  idKaryawan: "guru-1",
};

const adminBiasaActor: OperatorUser = {
  id: 2,
  kode_operator: "OP002",
  nama_operator: "Waka Kurikulum",
  username: "kurikulum",
  role: "Admin",
  roleId: 2,
  roleKey: "admin",
  isSuperadmin: false,
  permissionRevision: 1,
  permissions: [
    "grades.view",
    "grades.manage",
    "grades.manage_all",
    "grades.cocurricular",
    "grades.extracurricular",
    "grades.pkl",
    "grades.homeroom",
    "grades.freeze",
    "grades.publish",
    "uks.view",
    "counseling.view",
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
    DELETE FROM rapor_audit_log;
    DELETE FROM rapor_snapshot;
    DELETE FROM catatan_wali_kelas;
    DELETE FROM fisik_kesehatan_sd;
    DELETE FROM pkl_nilai_smk;
    DELETE FROM prestasi_siswa;
    DELETE FROM ekskul_anggota_nilai;
    DELETE FROM ekskul_master;
    DELETE FROM kokurikuler_nilai;
    DELETE FROM kokurikuler_projek;
    DELETE FROM leger_kehadiran;
    DELETE FROM bk_kasus;
    DELETE FROM uks_kunjungan;
    DELETE FROM siswa_data;
    DELETE FROM akademik_rombel;
    DELETE FROM akademik_unit;
    DELETE FROM akademik_tahun_ajaran;
    DELETE FROM master_data;

    INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif)
    VALUES ('guru-1', 'G01', 'Budi Santoso', 'Guru', 1, 'Aktif');

    INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
    VALUES ('ta-2026', '2026/2027', 'Genap', '2026-07-01', '2027-06-30', 1, datetime('now'), datetime('now'));

    INSERT INTO akademik_unit (id_unit, nama_unit, jenjang, urutan, status_aktif, created_at, updated_at)
    VALUES
      ('unit-sd', 'SD Kemal', 'SD', 1, 1, datetime('now'), datetime('now')),
      ('unit-smk', 'SMK Kemal', 'SMK', 2, 1, datetime('now'), datetime('now'));

    INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel, id_wali_kelas, id_unit, fase, is_aktif)
    VALUES
      ('rmb-sd1', 'ta-2026', 4, 'IV-A', 'guru-1', 'unit-sd', 'B', 1),
      ('rmb-smk1', 'ta-2026', 11, 'XI-RPL', 'guru-1', 'unit-smk', 'F', 1);

    INSERT INTO siswa_data (id_siswa, nis, nisn, nama_lengkap, jenis_kelamin, id_rombel, angkatan, status, created_at, updated_at)
    VALUES
      ('sis-sd1', '1001', '0123456789', 'Ani SD', 'P', 'rmb-sd1', 2023, 'Aktif', datetime('now'), datetime('now')),
      ('sis-smk1', '2001', '0987654321', 'Budi SMK', 'L', 'rmb-smk1', 2025, 'Aktif', datetime('now'), datetime('now'));
  `);
});

describe("Rapor Fase 2 integration (Kokurikuler, Non-Intra, Rekap Wali & Rapor Beku)", () => {
  test("Kokurikuler, Ekskul, Prestasi, PKL SMK (tolak non-SMK), Fisik SD & Tarik UKS tidak menimpa manual", async () => {
    // Kokurikuler
    const proj = await saveKokurikulerProject(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_unit: "unit-sd",
      id_rombel: "rmb-sd1",
      fase: "B",
      tema: "Gaya Hidup Berkelanjutan",
      judul: "Kebun Sekolah",
      sub_elemen: ["D1.E3.S1", "D3.E1.S1"],
    });
    const listP = await listKokurikulerProjects(client, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
    });
    expect(listP.items).toHaveLength(1);

    await saveKokurikulerProjectScores(client, adminBiasaActor, {
      id_projek: proj.id_projek,
      items: [
        {
          id_siswa: "sis-sd1",
          capaian: { "D1.E3.S1": "BSH", "D3.E1.S1": "SAB" },
          catatan_proses: "Aktif merawat tanaman.",
        },
      ],
    });
    const scores = await getKokurikulerProjectScores(client, {
      id_projek: proj.id_projek,
    });
    expect(scores.items[0]?.capaian).toEqual({
      "D1.E3.S1": "BSH",
      "D3.E1.S1": "SAB",
    });

    // Ekskul & Prestasi
    const eks = await saveEkskulMaster(client, {
      id_unit: "unit-sd",
      nama_ekskul: "Pramuka",
      is_aktif: true,
    });
    await saveEkskulScores(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_ekskul: eks.id_ekskul,
      id_rombel: "rmb-sd1",
      items: [
        { id_siswa: "sis-sd1", predikat: "Sangat Baik", keterangan: "Aktif" },
      ],
    });
    await savePrestasi(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
      id_siswa: "sis-sd1",
      kategori: "Akademik",
      tingkat: "Kabupaten/Kota",
      nama_prestasi: "Juara 1 OSN IPA",
    });

    // PKL SMK: tolak rombel SD, terima rombel SMK
    await expect(
      savePklSmk(client, adminBiasaActor, {
        id_tahun_ajaran: "ta-2026",
        semester: "Genap",
        id_rombel: "rmb-sd1",
        id_siswa: "sis-sd1",
        mitra_dudi: "PT Maju",
        tanggal_mulai: "2026-01-01",
        tanggal_selesai: "2026-03-31",
      }),
    ).rejects.toThrow();

    const pklOk = await savePklSmk(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-smk1",
      id_siswa: "sis-smk1",
      mitra_dudi: "PT Teknologi Nusantara",
      tanggal_mulai: "2026-01-01",
      tanggal_selesai: "2026-03-31",
      nilai_angka: 90,
      predikat: "Sangat Baik",
    });
    expect(pklOk.durasi_bulan).toBe(3.0);

    // Fisik SD + Tarik UKS: isi manual tinggi_cm = 140, biarkan berat_kg kosong; UKS punya tinggi 135 & berat 35
    await saveFisikSd(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
      items: [{ id_siswa: "sis-sd1", tinggi_cm: 140, berat_kg: null }],
    });
    await client.execute(`
      INSERT INTO uks_kunjungan (id_kunjungan, id_personil, nama_personil, tanggal, jam_masuk, keluhan, tinggi_cm, berat_kg, dicatat_oleh)
      VALUES ('uks-1', 'sis-sd1', 'Ani SD', '2026-04-01', '09:00', 'Pusing', 135, 35, 'admin');
    `);

    const tarik = await pullFisikDariUks(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
    });
    expect(tarik.diperbarui).toBe(1);
    const fisikAfter = await listFisikSd(client, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
    });
    // Tinggi manual 140 TIDAK tertimpa 135, berat kosong terisi 35
    expect(fisikAfter.items[0]?.tinggi_cm).toBe(140);
    expect(fisikAfter.items[0]?.berat_kg).toBe(35);
  });

  test("Referensi BK tanpa kronologi, Rapor Beku blokir mutasi, Unfreeze Superadmin-only & re-freeze v2", async () => {
    await client.executeMultiple(`
      INSERT INTO bk_kasus (id_kasus, id_siswa, id_tahun_ajaran, kategori, ringkasan, kronologi, status, dibuat_oleh, created_at, updated_at)
      VALUES ('bk-1', 'sis-sd1', 'ta-2026', 'akademik', 'Rahasia ringkasan', 'Kronologi sensitif', 'Terbuka', 'bk', datetime('now'), datetime('now'));

      INSERT INTO leger_kehadiran (id_leger, id_tahun_ajaran, semester, id_siswa, id_rombel, total_hari_efektif, hadir, izin, sakit, alfa, dispensasi, persen_kehadiran, dibekukan_at, dibekukan_oleh, created_at, updated_at)
      VALUES ('lgr-1', 'ta-2026', 'Genap', 'sis-sd1', 'rmb-sd1', 100, 95, 2, 2, 1, 0, 95, '2026-06-20 10:00:00', 'admin', datetime('now'), datetime('now'));
    `);

    // BK hanya agregat tanpa kronologi/ringkasan
    const bkSummary = await getBkReferenceSummary(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      id_rombel: "rmb-sd1",
    });
    expect(bkSummary.items).toHaveLength(1);
    expect(bkSummary.items[0]).toEqual({
      id_siswa: "sis-sd1",
      total: 1,
      terbuka: 1,
      dalam_bimbingan: 0,
      selesai: 0,
      per_kategori: { akademik: 1 },
    });
    expect(JSON.stringify(bkSummary)).not.toContain("Kronologi sensitif");
    expect(JSON.stringify(bkSummary)).not.toContain("Rahasia ringkasan");

    // Simpan catatan wali + keputusan Genap
    await saveHomeroomNotes(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
      tandai_terverifikasi: true,
      items: [
        {
          id_siswa: "sis-sd1",
          catatan_wali: "Pertahankan prestasimu.",
          keputusan: "Naik Kelas",
          tujuan_kelas: "Kelas V",
        },
      ],
    });

    // Freeze v1
    const f1 = await freezeRaporRombel(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
    });
    expect(f1.versi).toBe(1);
    expect(f1.sha256_hash).toHaveLength(64);

    // Publish
    const pub = await publishRaporRombel(
      client,
      adminBiasaActor,
      { id_tahun_ajaran: "ta-2026", semester: "Genap", id_rombel: "rmb-sd1" },
      true,
    );
    expect(pub.status).toBe("Dipublikasikan");

    // Mutasi saat beku harus ditolak
    await expect(
      saveHomeroomNotes(client, adminBiasaActor, {
        id_tahun_ajaran: "ta-2026",
        semester: "Genap",
        id_rombel: "rmb-sd1",
        items: [{ id_siswa: "sis-sd1", catatan_wali: "Ubah paksa" }],
      }),
    ).rejects.toThrow();

    // Non-Superadmin tidak boleh unfreeze
    await expect(
      unfreezeRaporRombel(client, adminBiasaActor, {
        id_tahun_ajaran: "ta-2026",
        semester: "Genap",
        id_rombel: "rmb-sd1",
        alasan: "Alasan revisi nilai siswa",
      }),
    ).rejects.toThrow();

    // Superadmin unfreeze -> re-freeze naik ke v2
    await unfreezeRaporRombel(client, superadminActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
      alasan: "Revisi catatan wali kelas sesuai rapat dewan guru",
    });
    const f2 = await freezeRaporRombel(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
    });
    expect(f2.versi).toBe(2);

    const ws = await getHomeroomWorkspace(client, adminBiasaActor, {
      id_tahun_ajaran: "ta-2026",
      semester: "Genap",
      id_rombel: "rmb-sd1",
    });
    expect(ws.status_siklus).toBe("Dibekukan");
    expect(ws.riwayat_snapshot).toHaveLength(2);
    expect(ws.audit_log.length).toBeGreaterThanOrEqual(4);
  });
});
