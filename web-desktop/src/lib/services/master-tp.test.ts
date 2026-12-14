import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { initDatabaseSchema } from "@/lib/db-schema";
import { PESAN_CAKUPAN_TP_MAPEL } from "@/lib/validations/master-tp";

mock.module("server-only", () => ({}));

const {
  copyMasterTp,
  deleteMasterTp,
  importMasterTp,
  listMasterTp,
  saveMasterTp,
} = await import("@/lib/services/master-tp");

const ADMIN: OperatorUser = {
  id: 1,
  kode_operator: "ADM1",
  nama_operator: "Admin",
  username: "admin",
  role: "ADMIN",
  roleId: 1,
  roleKey: "ADMIN",
  isSuperadmin: true,
  permissions: [],
  permissionRevision: 1,
  idKaryawan: null,
};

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
  testDir = mkdtempSync(join(tmpdir(), "kos-master-tp-web-"));
  client = createClient({ url: `file:${join(testDir, "test.db")}` });
  await initDatabaseSchema(client);
  await client.executeMultiple(`
    INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
      VALUES ('ta1', '2026/2027', 'Ganjil', '2026-07-13', '2026-12-20', 1, 'x', 'x');
    INSERT INTO akademik_unit (id_unit, nama_unit, jenjang, created_at, updated_at) VALUES ('u1', 'SMP', 'SMP', 'x', 'x');
    INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, id_unit, tingkat, nama_rombel) VALUES ('r7', 'ta1', 'u1', 7, 'VII A');
    INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel) VALUES ('mtk', 'MTK', 'Matematika'), ('ipa', 'IPA', 'IPA');
    INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, id_shift, jenis_personil, status_aktif)
      VALUES ('g1', 'G1', 'Guru Satu', 'Guru', 1, 'GURU', 'Aktif');
    INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
      VALUES ('p1', 'ta1', 'r7', 'mtk', 'g1');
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

// Cermin `crud_salin_impor_master_tp_dan_outbox` di `desktop/master_tp.rs`.
describe("Master TP Web terhadap skema cloud asli", () => {
  test("CRUD, cakupan guru, impor batch, salin semester, dan larangan hapus saat dipakai", async () => {
    await expect(
      saveMasterTp(client, GURU, {
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_mapel: "ipa",
        kode_tp: "TP-01",
        rumusan: "Mengamati sel",
      }),
    ).rejects.toThrow(PESAN_CAKUPAN_TP_MAPEL);

    const saved = await saveMasterTp(client, GURU, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_unit: "u1",
      fase: "D",
      tingkat: 7,
      id_mapel: "mtk",
      kode_tp: "TP-01",
      rumusan: "Menyelesaikan persamaan linear satu variabel",
      urutan: 1,
    });

    await expect(
      saveMasterTp(client, GURU, {
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_unit: "u1",
        fase: "D",
        id_mapel: "mtk",
        kode_tp: "tp-01",
        rumusan: "Rumusan lain",
      }),
    ).rejects.toThrow("Kode TP sudah dipakai pada mapel dan periode ini.");

    const impor = await importMasterTp(client, GURU, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_unit: "u1",
      fase: "D",
      tingkat: 7,
      id_mapel: "mtk",
      items: [
        { kode_tp: "TP-01", rumusan: "Duplikat" },
        {
          kode_tp: "TP-02",
          rumusan: "Menghitung keliling dan luas bangun datar",
          urutan: 2,
        },
      ],
    });
    expect(impor).toEqual({ sukses: true, tersimpan: 1, dilewati: 1 });

    const salin = await copyMasterTp(client, GURU, {
      sumber_id_tahun_ajaran: "ta1",
      sumber_semester: "Ganjil",
      target_id_tahun_ajaran: "ta1",
      target_semester: "Genap",
      id_mapel: "mtk",
    });
    expect(salin).toEqual({ sukses: true, disalin: 2, dilewati: 0 });

    const genap = await listMasterTp(client, {
      id_tahun_ajaran: "ta1",
      semester: "Genap",
      id_mapel: "mtk",
    });
    expect(genap.items.length).toBe(2);

    await client.execute({
      sql: "INSERT INTO nilai_penilaian_tp (id_tautan, id_penilaian, id_tp, created_at) VALUES ('rel1', 'p1', ?, 'x');",
      args: [saved.id_tp],
    });
    await expect(deleteMasterTp(client, ADMIN, saved.id_tp)).rejects.toThrow(
      "TP sudah dipakai pada penilaian; nonaktifkan saja agar riwayat tetap utuh.",
    );

    await client.execute(
      "DELETE FROM nilai_penilaian_tp WHERE id_tautan = 'rel1';",
    );
    await deleteMasterTp(client, ADMIN, saved.id_tp);
  });
});
