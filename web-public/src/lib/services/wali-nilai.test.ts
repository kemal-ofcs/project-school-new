import { describe, expect, test } from "bun:test";
import { createClient } from "@libsql/client";
import { bacaNilaiAnak } from "./wali-nilai";

async function siapkanDatabaseModern() {
  const client = createClient({ url: ":memory:" });
  await client.executeMultiple(`
    CREATE TABLE akademik_mapel (
      id_mapel TEXT PRIMARY KEY,
      nama_mapel TEXT NOT NULL
    );
    CREATE TABLE nilai_jenis (
      id_jenis TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 0,
      urutan INTEGER NOT NULL DEFAULT 0,
      is_aktif INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE nilai_penilaian (
      id_penilaian TEXT PRIMARY KEY,
      id_tahun_ajaran TEXT NOT NULL,
      semester TEXT NOT NULL,
      id_rombel TEXT NOT NULL,
      id_mapel TEXT NOT NULL,
      id_guru TEXT NOT NULL,
      jenis TEXT NOT NULL,
      id_jenis TEXT,
      nama_penilaian TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      bobot INTEGER NOT NULL DEFAULT 1,
      kkm INTEGER NOT NULL DEFAULT 75,
      nilai_maks INTEGER NOT NULL DEFAULT 100
    );
    CREATE TABLE nilai_siswa (
      id_nilai TEXT PRIMARY KEY,
      id_penilaian TEXT NOT NULL,
      id_siswa TEXT NOT NULL,
      skor REAL,
      keterangan TEXT
    );
  `);
  return client;
}

describe("portal wali: nilai dengan nilai_jenis", () => {
  test("menampilkan nama jenis kustom, alias bawaan, dan fallback aman", async () => {
    const client = await siapkanDatabaseModern();
    await client.executeMultiple(`
      INSERT INTO akademik_mapel VALUES ('m1', 'Matematika');
      INSERT INTO nilai_jenis (id_jenis, nama, bobot, urutan, is_aktif) VALUES
        ('jns-uh', 'Sumatif', 40, 2, 1),
        ('jns-kuis', 'Kuis', 20, 6, 1);
      INSERT INTO nilai_penilaian VALUES
        ('p1', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Tugas', 'jns-kuis', 'Kuis Bab 1', '2026-09-01', 1, 75, 100),
        ('p2', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Ulangan Harian', NULL, 'UH 1', '2026-09-05', 1, 75, 100),
        ('p3', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Praktik', 'jns-hilang', 'Praktik Lab', '2026-09-10', 1, 75, 100),
        ('p4', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Tugas', NULL, 'Belum Dinilai', '2026-09-12', 1, 75, 100);
      INSERT INTO nilai_siswa VALUES
        ('n1', 'p1', 'S-01', 90, NULL),
        ('n2', 'p2', 'S-01', 85, 'Bagus'),
        ('n3', 'p3', 'S-01', 88, NULL),
        ('n4', 'p4', 'S-01', NULL, NULL),
        ('n9', 'p1', 'S-02', 50, NULL);
    `);

    const hasil = await bacaNilaiAnak(client, "S-01");
    expect(hasil).toHaveLength(1);
    expect(hasil[0]?.namaMapel).toBe("Matematika");
    const byId = new Map(hasil[0]?.item.map((i) => [i.idPenilaian, i]));

    expect(byId.get("p1")?.jenis).toBe("Kuis");
    expect(byId.get("p2")?.jenis).toBe("Sumatif");
    expect(byId.get("p3")?.jenis).toBe("Praktik");
    expect(byId.get("p4")?.skor).toBeNull();
    expect(byId.get("p1")?.skor).toBe(90);
    expect(hasil[0]?.item.every((i) => i.skor !== 50)).toBe(true);
  });

  test("tetap kompatibel pada database lama tanpa nilai_jenis dan id_jenis", async () => {
    const client = createClient({ url: ":memory:" });
    await client.executeMultiple(`
      CREATE TABLE akademik_mapel (id_mapel TEXT PRIMARY KEY, nama_mapel TEXT NOT NULL);
      CREATE TABLE nilai_penilaian (
        id_penilaian TEXT PRIMARY KEY,
        id_mapel TEXT NOT NULL,
        jenis TEXT NOT NULL,
        nama_penilaian TEXT NOT NULL,
        tanggal TEXT NOT NULL,
        kkm INTEGER NOT NULL,
        nilai_maks INTEGER NOT NULL
      );
      CREATE TABLE nilai_siswa (
        id_nilai TEXT PRIMARY KEY,
        id_penilaian TEXT NOT NULL,
        id_siswa TEXT NOT NULL,
        skor REAL,
        keterangan TEXT
      );
      INSERT INTO akademik_mapel VALUES ('m1', 'IPA');
      INSERT INTO nilai_penilaian VALUES ('p1', 'm1', 'Ulangan Harian', 'UH 1', '2026-09-01', 75, 100);
      INSERT INTO nilai_siswa VALUES ('n1', 'p1', 'S-01', 82, NULL);
    `);

    const hasil = await bacaNilaiAnak(client, "S-01");
    expect(hasil[0]?.item[0]?.jenis).toBe("Ulangan Harian");
    expect(hasil[0]?.item[0]?.skor).toBe(82);
  });
});
