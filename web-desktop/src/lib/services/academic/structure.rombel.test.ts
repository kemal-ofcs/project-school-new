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
const { saveAcademicClass, saveAcademicClassesBatch } = await import(
  "./structure"
);

const client: Client = createClient({ url: "file::memory:" });

/**
 * Vektor integrasi kembar dengan `rombel_satuan_menolak_duplikat_dan_batch_melewati_duplikat`
 * di `web-desktop/src-tauri/src/desktop/academic.rs`.
 */
beforeAll(async () => {
  await initDatabaseSchema(client);
  await client.batch(
    [
      `INSERT INTO akademik_unit (id_unit, nama_unit, urutan, status_aktif, created_at, updated_at)
       VALUES ('u-sd', 'SD', 1, 1, '2026-07-01', '2026-07-01');`,
      `INSERT INTO akademik_tahun_ajaran
         (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
       VALUES
         ('ta-1', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1, '2026-07-01', '2026-07-01'),
         ('ta-2', '2026/2027', 'Genap', '2027-01-01', '2027-06-30', 0, '2027-01-01', '2027-01-01');`,
    ],
    "write",
  );
});

beforeEach(async () => {
  await client.execute("DELETE FROM akademik_rombel;");
});

afterAll(() => client.close());

describe("saveAcademicClass & saveAcademicClassesBatch", () => {
  test("satuan menolak duplikat di tahun ajaran sama, mengizinkan ubah diri sendiri dan tahun ajaran berbeda", async () => {
    const pertama = await saveAcademicClass(
      {
        id_tahun_ajaran: "ta-1",
        tingkat: 1,
        nama_rombel: "  1   A ",
        id_unit: "u-sd",
      },
      client,
    );
    expect(pertama.sukses).toBe(true);

    // Duplikat beda huruf besar/spasi pada tahun ajaran sama ditolak.
    await expect(
      saveAcademicClass(
        {
          id_tahun_ajaran: "ta-1",
          tingkat: 1,
          nama_rombel: "1 a",
          id_unit: "u-sd",
        },
        client,
      ),
    ).rejects.toThrow('Rombel "1 a" sudah ada pada tahun ajaran ini.');

    // Ubah baris milik sendiri tetap diperbolehkan.
    const ubah = await saveAcademicClass(
      {
        id_rombel: pertama.id_rombel,
        id_tahun_ajaran: "ta-1",
        tingkat: 1,
        nama_rombel: "1 A",
        kapasitas: 32,
        id_unit: "u-sd",
      },
      client,
    );
    expect(ubah.id_rombel).toBe(pertama.id_rombel);

    // Nama sama pada tahun ajaran berbeda tetap diperbolehkan.
    const taLain = await saveAcademicClass(
      {
        id_tahun_ajaran: "ta-2",
        tingkat: 1,
        nama_rombel: "1 A",
        id_unit: "u-sd",
      },
      client,
    );
    expect(taLain.sukses).toBe(true);
  });

  test("batch melewati duplikat DB dan duplikat dalam batch secara atomik", async () => {
    await saveAcademicClass(
      {
        id_tahun_ajaran: "ta-1",
        tingkat: 1,
        nama_rombel: "1 A",
        id_unit: "u-sd",
      },
      client,
    );

    const hasil = await saveAcademicClassesBatch(
      [
        {
          id_tahun_ajaran: "ta-1",
          tingkat: 1,
          nama_rombel: "1 a",
          id_unit: "u-sd",
        },
        {
          id_tahun_ajaran: "ta-1",
          tingkat: 1,
          nama_rombel: "1 B",
          id_unit: "u-sd",
        },
        {
          id_tahun_ajaran: "ta-1",
          tingkat: 1,
          nama_rombel: "1  b",
          id_unit: "u-sd",
        },
        {
          id_tahun_ajaran: "ta-1",
          tingkat: 2,
          nama_rombel: "2 A",
          id_unit: "u-sd",
        },
      ],
      client,
    );

    expect(hasil.sukses).toBe(true);
    expect(hasil.dibuat).toBe(2);
    expect(hasil.dilewati).toBe(2);
    expect(hasil.ids).toHaveLength(2);
    expect(hasil.nama_dilewati).toEqual(["1 a", "1 b"]);

    const rows = await client.execute(
      "SELECT nama_rombel FROM akademik_rombel WHERE id_tahun_ajaran = 'ta-1' ORDER BY nama_rombel;",
    );
    expect(rows.rows.map((r) => String(r.nama_rombel))).toEqual([
      "1 A",
      "1 B",
      "2 A",
    ]);
  });

  test("batch menolak daftar kosong dan unit asing", async () => {
    await expect(saveAcademicClassesBatch([], client)).rejects.toThrow(
      "Minimal satu rombel wajib disertakan.",
    );
    await expect(
      saveAcademicClassesBatch(
        [
          {
            id_tahun_ajaran: "ta-1",
            tingkat: 1,
            nama_rombel: "1 C",
            id_unit: "unit-tidak-ada",
          },
        ],
        client,
      ),
    ).rejects.toThrow("Unit tidak ditemukan");
  });
});
