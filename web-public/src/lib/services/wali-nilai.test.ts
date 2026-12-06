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
    expect(hasil[0]?.item[0]?.adalahUjianOnline).toBe(false);
    expect(hasil[0]?.item[0]?.ujianPembahasan).toBeNull();
  });

  test("menandai nilai dari Ujian Online serta status akses pembahasan untuk wali", async () => {
    const client = await siapkanDatabaseModern();
    await client.executeMultiple(`
      ALTER TABLE nilai_penilaian ADD COLUMN catatan TEXT;
      CREATE TABLE ujian_jadwal (
        id_jadwal TEXT PRIMARY KEY,
        id_penilaian TEXT,
        mode_hasil TEXT NOT NULL,
        status TEXT NOT NULL,
        selesai_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE ujian_peserta (
        id_peserta TEXT PRIMARY KEY,
        id_jadwal TEXT NOT NULL,
        id_siswa TEXT NOT NULL,
        status_koreksi TEXT NOT NULL,
        kumpul_at TEXT
      );

      INSERT INTO akademik_mapel VALUES ('m1', 'Matematika');
      INSERT INTO nilai_jenis (id_jenis, nama, bobot, urutan, is_aktif) VALUES
        ('jns-uh', 'Ulangan Harian', 40, 2, 1);

      INSERT INTO nilai_penilaian VALUES
        ('pnl-ujn-j1', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Ulangan Harian', 'jns-uh', 'UH 1 Online', '2026-10-01', 10, 75, 100, '[Ujian Online]'),
        ('pnl-ujn-j2', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Ulangan Harian', 'jns-uh', 'UH 2 Online', '2026-10-05', 10, 75, 100, '[Ujian Online]'),
        ('pnl-ujn-j3', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Ulangan Harian', 'jns-uh', 'UH 3 Online', '2026-10-10', 10, 75, 100, '[Ujian Online]');

      INSERT INTO nilai_siswa VALUES
        ('n1', 'pnl-ujn-j1', 'S-01', 92, NULL),
        ('n2', 'pnl-ujn-j2', 'S-01', 84, NULL),
        ('n3', 'pnl-ujn-j3', 'S-01', 88, NULL);

      INSERT INTO ujian_jadwal VALUES
        ('j1', 'pnl-ujn-j1', 'skor_pembahasan', 'Ditutup', '2026-10-01 03:00:00', '2026-10-01 00:00:00'),
        ('j2', 'pnl-ujn-j2', 'skor_pembahasan', 'Terbit', '2099-12-31 23:59:59', '2026-10-05 00:00:00'),
        ('j3', 'pnl-ujn-j3', 'skor_saja', 'Ditutup', '2026-10-10 03:00:00', '2026-10-10 00:00:00');

      INSERT INTO ujian_peserta VALUES
        ('ups-1', 'j1', 'S-01', 'Selesai', '2026-10-01 01:40:00'),
        ('ups-2', 'j2', 'S-01', 'Selesai', '2026-10-05 01:40:00'),
        ('ups-3', 'j3', 'S-01', 'Selesai', '2026-10-10 01:40:00');
    `);

    const hasil = await bacaNilaiAnak(client, "S-01");
    const byId = new Map(hasil[0]?.item.map((i) => [i.idPenilaian, i]));

    expect(byId.get("pnl-ujn-j1")?.adalahUjianOnline).toBe(true);
    expect(byId.get("pnl-ujn-j1")?.ujianPembahasan).toEqual({
      idJadwal: "j1",
      bisaLihatPembahasan: true,
      menungguTutup: false,
    });

    expect(byId.get("pnl-ujn-j2")?.ujianPembahasan).toEqual({
      idJadwal: "j2",
      bisaLihatPembahasan: false,
      menungguTutup: true,
    });

    expect(byId.get("pnl-ujn-j3")?.ujianPembahasan).toEqual({
      idJadwal: "j3",
      bisaLihatPembahasan: false,
      menungguTutup: false,
    });
  });

  test("mode_hasil = sembunyikan menyembunyikan skor ujian dari layar wali", async () => {
    const client = await siapkanDatabaseModern();
    await client.executeMultiple(`
      ALTER TABLE nilai_penilaian ADD COLUMN catatan TEXT;
      CREATE TABLE ujian_jadwal (
        id_jadwal TEXT PRIMARY KEY,
        id_penilaian TEXT,
        mode_hasil TEXT NOT NULL,
        status TEXT NOT NULL,
        selesai_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE ujian_peserta (
        id_peserta TEXT PRIMARY KEY,
        id_jadwal TEXT NOT NULL,
        id_siswa TEXT NOT NULL,
        status_koreksi TEXT NOT NULL,
        kumpul_at TEXT
      );

      INSERT INTO akademik_mapel VALUES ('m1', 'Matematika');
      INSERT INTO nilai_jenis (id_jenis, nama, bobot, urutan, is_aktif) VALUES
        ('jns-uh', 'Ulangan Harian', 40, 2, 1);

      INSERT INTO nilai_penilaian VALUES
        ('pnl-ujn-hide', 'ta1', 'Ganjil', 'r1', 'm1', 'g1', 'Ulangan Harian', 'jns-uh', 'UH Rahasia', '2026-10-12', 10, 75, 100, '[Ujian Online]');
      INSERT INTO nilai_siswa VALUES
        ('n-hide', 'pnl-ujn-hide', 'S-01', 95, NULL);
      INSERT INTO ujian_jadwal VALUES
        ('j-hide', 'pnl-ujn-hide', 'sembunyikan', 'Ditutup', '2026-10-12 03:00:00', '2026-10-12 00:00:00');
      INSERT INTO ujian_peserta VALUES
        ('ups-hide', 'j-hide', 'S-01', 'Selesai', '2026-10-12 01:40:00');
    `);

    const hasil = await bacaNilaiAnak(client, "S-01");
    const item = hasil[0]?.item[0];
    expect(item?.adalahUjianOnline).toBe(true);
    expect(item?.ujianDisembunyikan).toBe(true);
    expect(item?.skor).toBeNull();
    expect(item?.ujianPembahasan).toBeNull();
  });
});
