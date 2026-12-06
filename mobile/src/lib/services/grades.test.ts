import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { initDatabaseSchema } from "@/lib/db-schema";
import type { JenisPenilaian } from "@/types/grades";

mock.module("server-only", () => ({}));

const { listAssessments, saveAssessment, saveScores } = await import(
  "@/lib/services/grades"
);

const client: Client = createClient({ url: "file::memory:" });

/**
 * Vektor kembar `daftar_penilaian_semua_rombel_dan_filter_jenis` di
 * `src-tauri/src/desktop/grades.rs`: data dan harapan yang sama persis.
 */
beforeAll(async () => {
  await initDatabaseSchema(client);
  await client.batch(
    [
      `INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel)
       VALUES ('r7a', 'ta1', 7, 'VII A'), ('r7b', 'ta1', 7, 'VII B');`,
      `INSERT INTO nilai_penilaian (id_penilaian, id_tahun_ajaran, semester, id_rombel,
         id_mapel, id_guru, jenis, nama_penilaian, tanggal, created_at, updated_at)
       VALUES
         ('p1', 'ta1', 'Ganjil', 'r7a', 'mtk', 'g', 'UTS', 'UTS MTK', '2026-09-01', 'x', 'x'),
         ('p2', 'ta1', 'Ganjil', 'r7b', 'mtk', 'g', 'Tugas', 'Tugas 1', '2026-09-02', 'x', 'x'),
         ('p3', 'ta1', 'Ganjil', 'r7b', 'ipa', 'g', 'UTS', 'UTS IPA', '2026-09-03', 'x', 'x'),
         ('p4', 'ta1', 'Genap', 'r7a', 'mtk', 'g', 'UTS', 'UTS Genap', '2026-09-04', 'x', 'x');`,
    ],
    "write",
  );
});

afterAll(() => client.close());

async function ids(
  id_rombel: string | null,
  id_mapel: string | null,
  jenis: string | null,
) {
  const { items } = await listAssessments(client, {
    id_tahun_ajaran: "ta1",
    semester: "Ganjil",
    id_rombel,
    id_mapel,
    jenis: jenis as JenisPenilaian | null,
  });
  return items.map((item) => `${item.id_penilaian}:${item.nama_rombel}`);
}

describe("listAssessments", () => {
  test("rombel kosong = semua rombel, dengan nama rombel", async () => {
    expect(await ids(null, null, null)).toEqual([
      "p3:VII B",
      "p2:VII B",
      "p1:VII A",
    ]);
    expect(await ids(" ", "", "")).toEqual(await ids(null, null, null));
  });

  test("filter rombel, jenis, dan gabungan", async () => {
    expect(await ids("r7b", null, null)).toEqual(["p3:VII B", "p2:VII B"]);
    expect(await ids(null, null, "UTS")).toEqual(["p3:VII B", "p1:VII A"]);
    expect(await ids("r7b", "mtk", "Tugas")).toEqual(["p2:VII B"]);
  });

  test("jenis asing ditolak, bukan diabaikan", async () => {
    await expect(ids(null, null, "Kuis")).rejects.toThrow("tidak dikenal");
  });

  test("kuota bobot 100% per jenis ditegakkan saat buat & ubah (vektor kembar grades.rs)", async () => {
    await client.batch(
      [
        `INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel)
         VALUES ('r8a', 'ta1', 8, 'VIII A');`,
        `INSERT INTO siswa_data (id_siswa, nama_lengkap, id_rombel, angkatan, status, created_at, updated_at)
         VALUES ('s-uji', 'Cici', 'r8a', 2026, 'Aktif', 'x', 'x');`,
      ],
      "write",
    );

    const t1 = await saveAssessment(client, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r8a",
      id_mapel: "mtk",
      id_guru: "g",
      id_jenis: "jns-tugas",
      nama_penilaian: "Tugas 1",
      tanggal: "2026-09-01",
      bobot: 20,
      nilai_maks: 100,
    });

    // Jenis lain (UTS) punya kuota 100% terpisah.
    await saveAssessment(client, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r8a",
      id_mapel: "mtk",
      id_guru: "g",
      id_jenis: "jns-uts",
      nama_penilaian: "UTS",
      tanggal: "2026-09-10",
      bobot: 100,
      nilai_maks: 100,
    });

    // Tugas 2 = 90% melebihi sisa 80% -> ditolak.
    await expect(
      saveAssessment(client, {
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_rombel: "r8a",
        id_mapel: "mtk",
        id_guru: "g",
        id_jenis: "jns-tugas",
        nama_penilaian: "Tugas 2",
        tanggal: "2026-09-02",
        bobot: 90,
        nilai_maks: 100,
      }),
    ).rejects.toThrow("sisa 80%");

    // Tugas 2 = 80% pas sisa -> berhasil (total 100%).
    const t2 = await saveAssessment(client, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r8a",
      id_mapel: "mtk",
      id_guru: "g",
      id_jenis: "jns-tugas",
      nama_penilaian: "Tugas 2",
      tanggal: "2026-09-02",
      bobot: 80,
      nilai_maks: 100,
    });

    // Kuota penuh -> tambah Tugas 3 ditolak.
    await expect(
      saveAssessment(client, {
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_rombel: "r8a",
        id_mapel: "mtk",
        id_guru: "g",
        id_jenis: "jns-tugas",
        nama_penilaian: "Tugas 3",
        tanggal: "2026-09-03",
        bobot: 10,
        nilai_maks: 100,
      }),
    ).rejects.toThrow("sudah penuh (100%)");

    // Edit Tugas 2 turun ke 50% membuka sisa 30% untuk Tugas 3.
    await saveAssessment(client, {
      id_penilaian: t2.idPenilaian,
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r8a",
      id_mapel: "mtk",
      id_guru: "g",
      id_jenis: "jns-tugas",
      nama_penilaian: "Tugas 2",
      tanggal: "2026-09-02",
      bobot: 50,
      nilai_maks: 100,
    });

    await saveAssessment(client, {
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_rombel: "r8a",
      id_mapel: "mtk",
      id_guru: "g",
      id_jenis: "jns-tugas",
      nama_penilaian: "Tugas 3",
      tanggal: "2026-09-03",
      bobot: 30,
      nilai_maks: 100,
    });

    // Simpan skor 95 pada Tugas 1 -> tidak boleh turunkan nilai_maks ke 50.
    await saveScores(client, {
      id_penilaian: t1.idPenilaian,
      items: [{ id_siswa: "s-uji", skor: 95 }],
    });
    await expect(
      saveAssessment(client, {
        id_penilaian: t1.idPenilaian,
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_rombel: "r8a",
        id_mapel: "mtk",
        id_guru: "g",
        id_jenis: "jns-tugas",
        nama_penilaian: "Tugas 1",
        tanggal: "2026-09-01",
        bobot: 20,
        nilai_maks: 50,
      }),
    ).rejects.toThrow("skor siswa yang sudah tercatat (95)");
  });
});
