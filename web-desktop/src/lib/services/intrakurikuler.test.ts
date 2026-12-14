import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { initDatabaseSchema } from "@/lib/db-schema";

mock.module("server-only", () => ({}));

const { saveAssessment, saveScores } = await import("@/lib/services/grades");
const { classWorkspace, listFormative, saveDescription, saveFormative } =
  await import("@/lib/services/intrakurikuler");

const GURU: OperatorUser = {
  id: 2,
  kode_operator: "GRU1",
  nama_operator: "Guru Satu",
  username: "guru1",
  role: "GURU",
  roleId: 2,
  roleKey: "GURU",
  isSuperadmin: false,
  permissions: ["grades.view", "grades.manage"],
  permissionRevision: 1,
  idKaryawan: "g1",
};

let client: Client;
let testDir: string;

beforeAll(async () => {
  testDir = mkdtempSync(join(tmpdir(), "kos-intrakurikuler-web-"));
  client = createClient({ url: `file:${join(testDir, "test.db")}` });
  await initDatabaseSchema(client);
  await client.executeMultiple(`
    INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
      VALUES ('ta1', '2026/2027', 'Ganjil', '2026-07-13', '2026-12-20', 1, 'x', 'x');
    INSERT INTO akademik_unit (id_unit, nama_unit, jenjang, created_at, updated_at) VALUES ('u1', 'SMP', 'SMP', 'x', 'x');
    INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, id_unit, tingkat, fase, nama_rombel) VALUES ('r7', 'ta1', 'u1', 7, 'D', 'VII A');
    INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel) VALUES ('mtk', 'MTK', 'Matematika');
    INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
      VALUES ('g1', 'G1', 'Guru Satu', 'Guru', 1, 'GURU', 'Aktif'),
             ('s1', 'S1', 'Ani', 'Siswa', 1, 'Siswa', 'Aktif');
    INSERT INTO siswa_data (id_siswa, nama_lengkap, nis, id_rombel, angkatan, status, created_at, updated_at)
      VALUES ('s1', 'Ani', '1001', 'r7', 2026, 'Aktif', 'x', 'x');
    INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
      VALUES ('pgm1', 'ta1', 'r7', 'mtk', 'g1');
    INSERT INTO penilaian_config (
      id_config, id_unit, mode_hitung, kurikulum_mode_agregasi, bobot_lm, bobot_sts,
      bobot_sas, bobot_kehadiran, sertakan_sts, kktp_ambang, kktp_interval_json,
      maks_karakter_deskripsi, created_at, updated_at
    ) VALUES (
      'cfg-u1', 'u1', 'kurikulum_nasional', 'bobot_rasio', 60, 15, 25, 0, 1, 75,
      '[{"min":0,"max":60,"label":"Perlu Bimbingan"},{"min":61,"max":75,"label":"Cukup"},{"min":76,"max":88,"label":"Baik"},{"min":89,"max":100,"label":"Sangat Baik"}]',
      200, 'x', 'x'
    );
    INSERT INTO master_tp (id_tp, id_tahun_ajaran, semester, id_unit, fase, id_mapel, kode_tp, rumusan, urutan, is_aktif, created_at, updated_at) VALUES
      ('tp1', 'ta1', 'Ganjil', 'u1', 'D', 'mtk', 'TP-01', 'menyelesaikan persamaan linear', 1, 1, 'x', 'x'),
      ('tp2', 'ta1', 'Ganjil', 'u1', 'D', 'mtk', 'TP-02', 'menggambar grafik fungsi', 2, 1, 'x', 'x');
  `);
}, 30_000);

afterAll(async () => {
  client.close();
  await Bun.sleep(50);
  try {
    rmSync(testDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "EBUSY"
    ) {
      throw error;
    }
  }
});

// Cermin `formatif_sumatif_workspace_dan_deskripsi_outbox` di `desktop/intrakurikuler.rs`.
describe("intrakurikuler Web terhadap skema cloud asli", () => {
  test("formatif, sumatif tertaut TP, workspace nilai akhir, dan deskripsi", async () => {
    const p1 = await saveAssessment(client, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r7",
      id_mapel: "mtk",
      id_guru: "g1",
      id_jenis: "jns-uh",
      peran_kurikulum: "sumatif_lm",
      tp_ids: ["tp1"],
      nama_penilaian: "LM 1",
      tanggal: "2026-08-01",
      bobot: 50,
      nilai_maks: 100,
    });
    const p2 = await saveAssessment(client, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r7",
      id_mapel: "mtk",
      id_guru: "g1",
      id_jenis: "jns-uas",
      peran_kurikulum: "sas",
      tp_ids: ["tp2"],
      nama_penilaian: "SAS",
      tanggal: "2026-12-01",
      bobot: 100,
      nilai_maks: 100,
    });

    await saveScores(client, {
      id_penilaian: p1.idPenilaian,
      items: [{ id_siswa: "s1", skor: 90 }],
    });
    await saveScores(client, {
      id_penilaian: p2.idPenilaian,
      items: [{ id_siswa: "s1", skor: 65 }],
    });

    await saveFormative(client, GURU, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r7",
      id_mapel: "mtk",
      items: [
        {
          id_tp: "tp1",
          id_siswa: "s1",
          status: "tercapai",
          catatan: "Mandiri",
        },
      ],
    });
    const fmt = await listFormative(client, GURU, "ta1", "Ganjil", "r7", "mtk");
    expect(fmt.items.length).toBe(1);

    const ws = await classWorkspace(client, GURU, "ta1", "Ganjil", "r7", "mtk");
    const ani = ws.siswa[0];
    expect(ani?.nilai_akhir).toBe(83);
    expect(ani?.predikat).toBe("Baik");
    expect(ani?.auto_tertinggi).toBe(
      "Menunjukkan penguasaan sangat baik dalam menyelesaikan persamaan linear.",
    );
    expect(ani?.auto_terendah).toBe(
      "Perlu bimbingan dalam menggambar grafik fungsi.",
    );

    await expect(
      saveDescription(client, GURU, {
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_rombel: "r7",
        id_mapel: "mtk",
        items: [
          {
            id_siswa: "s1",
            deskripsi_tertinggi: "a".repeat(201),
            is_manual_tertinggi: true,
            status_verifikasi: "draft",
          },
        ],
      }),
    ).rejects.toThrow("Deskripsi capaian melebihi batas unit (200 karakter).");

    await saveDescription(client, GURU, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r7",
      id_mapel: "mtk",
      items: [
        {
          id_siswa: "s1",
          deskripsi_tertinggi: "Sangat menguasai aljabar.",
          deskripsi_terendah: "Perlu latihan grafik.",
          is_manual_tertinggi: true,
          is_manual_terendah: false,
          status_verifikasi: "siap_verifikasi",
        },
      ],
    });
  });
});
