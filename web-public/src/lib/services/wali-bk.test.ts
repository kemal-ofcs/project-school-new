import { describe, expect, test } from "bun:test";
import { createClient } from "@libsql/client";
import {
  bacaBkAnak,
  bacaRingkasanBkSingkat,
  labelKategoriBk,
  portalBkAktif,
} from "./wali-bk";

async function siapkanDatabase() {
  const client = createClient({ url: ":memory:" });
  await client.executeMultiple(`
    CREATE TABLE setting_gex_system (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE akademik_tahun_ajaran (
      id_tahun_ajaran TEXT PRIMARY KEY,
      nama_tahun TEXT NOT NULL,
      semester TEXT NOT NULL DEFAULT 'Ganjil',
      is_aktif INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE bk_kasus (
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
    CREATE TABLE bk_sesi (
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
  return client;
}

describe("portal wali: bimbingan konseling", () => {
  test("tampil hanya bila tabel BK ada dan sakelar portal_wali_bk menyala", async () => {
    const client = await siapkanDatabase();
    expect(await portalBkAktif(client)).toBe(false);

    await client.execute(
      "INSERT INTO setting_gex_system VALUES ('portal_wali_bk', 'true');",
    );
    expect(await portalBkAktif(client)).toBe(true);

    await client.execute("DROP TABLE bk_sesi;");
    expect(await portalBkAktif(client)).toBe(false);
  });

  test("menyembunyikan kronologi dan catatan_konseling serta mengisolasi siswa sesi", async () => {
    const client = await siapkanDatabase();
    await client.executeMultiple(`
      INSERT INTO akademik_tahun_ajaran VALUES
        ('ta-lama', '2025/2026', 'Genap', 0),
        ('ta-aktif', '2026/2027', 'Ganjil', 1);
      INSERT INTO bk_kasus VALUES
        ('k1', 'S-01', 'ta-aktif', 'kedisiplinan', 'Terlambat berulang kali', 'RAHASIA_KRONOLOGI_INTERNAL', 'Dalam Bimbingan', 'bk', '2026-09-10 08:00:00', '2026-09-10 08:00:00'),
        ('k2', 'S-01', 'ta-aktif', 'akademik', 'Penurunan nilai matematika', 'RAHASIA_AKADEMIK', 'Selesai', 'bk', '2026-09-01 08:00:00', '2026-09-05 08:00:00'),
        ('k3', 'S-01', 'ta-lama', 'sosial', 'Adaptasi kelas baru', 'RAHASIA_LAMA', 'Selesai', 'bk', '2025-10-01 08:00:00', '2025-10-05 08:00:00'),
        ('k9', 'S-02', 'ta-aktif', 'kehadiran', 'Kasus siswa lain', 'RAHASIA_S02', 'Terbuka', 'bk', '2026-09-11 08:00:00', '2026-09-11 08:00:00');
      INSERT INTO bk_sesi VALUES
        ('s1', 'k1', '2026-09-10', 'RAHASIA_CURHAT_SISWA_1', 'Orang tua mendampingi jadwal tidur malam.', 'Ibu Sari', '2026-09-10 09:00:00', '2026-09-10 09:00:00'),
        ('s2', 'k1', '2026-09-15', 'RAHASIA_CURHAT_SISWA_2', 'Evaluasi kehadiran pagi selama 2 pekan.', 'Ibu Sari', '2026-09-15 09:00:00', '2026-09-15 09:00:00'),
        ('s3', 'k2', '2026-09-02', 'RAHASIA_CURHAT_SISWA_3', 'Ikut klinik belajar sore.', 'Pak Budi', '2026-09-02 10:00:00', '2026-09-02 10:00:00'),
        ('s9', 'k9', '2026-09-11', 'RAHASIA_CURHAT_S02', 'Tindak lanjut S-02', 'Pak Budi', '2026-09-11 10:00:00', '2026-09-11 10:00:00');
    `);

    const data = await bacaBkAnak(client, "S-01");
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain("RAHASIA_");
    expect(serialized).not.toContain("S-02");
    expect(serialized).not.toContain("Kasus siswa lain");

    expect(data.ringkasan).toEqual({
      namaTahunAktif: "2026/2027",
      totalKasus: 2,
      totalSesi: 3,
      kasusBerjalan: 1,
      perKategori: {
        kedisiplinan: 1,
        akademik: 1,
        kehadiran: 0,
        sosial: 0,
      },
      perStatus: {
        terbuka: 0,
        dalamBimbingan: 1,
        selesai: 1,
      },
    });

    expect(data.kasusAktif).toHaveLength(2);
    expect(data.kasusAktif[0]?.idKasus).toBe("k1");
    expect(data.kasusAktif[0]?.konselor).toEqual(["Ibu Sari"]);
    expect(data.kasusAktif[0]?.sesi).toHaveLength(2);
    expect(data.kasusAktif[0]?.sesi[0]?.tindakLanjut).toBe(
      "Orang tua mendampingi jadwal tidur malam.",
    );

    expect(data.kasusRiwayat).toHaveLength(1);
    expect(data.kasusRiwayat[0]?.idKasus).toBe("k3");

    const singkat = await bacaRingkasanBkSingkat(client, "S-01");
    expect(singkat).toEqual({
      namaTahunAktif: "2026/2027",
      totalKasus: 2,
      totalSesi: 3,
      kasusBerjalan: 1,
    });

    const kosong = await bacaRingkasanBkSingkat(client, "S-99");
    expect(kosong).toEqual({
      namaTahunAktif: "2026/2027",
      totalKasus: 0,
      totalSesi: 0,
      kasusBerjalan: 0,
    });
  });

  test("labelKategoriBk memetakan label ramah", () => {
    expect(labelKategoriBk("kedisiplinan")).toBe("Kedisiplinan");
    expect(labelKategoriBk("akademik")).toBe("Akademik");
    expect(labelKategoriBk("kehadiran")).toBe("Kehadiran");
    expect(labelKategoriBk("sosial")).toBe("Sosial");
  });

  test("menggabungkan semester Ganjil+Genap pada nama_tahun aktif dan menggeser tanggal ke WIB", async () => {
    const client = createClient({ url: ":memory:" });
    await client.executeMultiple(`
      CREATE TABLE akademik_tahun_ajaran (
        id_tahun_ajaran TEXT PRIMARY KEY,
        nama_tahun TEXT NOT NULL,
        semester TEXT NOT NULL,
        is_aktif INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE bk_kasus (
        id_kasus TEXT PRIMARY KEY,
        id_siswa TEXT NOT NULL,
        id_tahun_ajaran TEXT NOT NULL,
        kategori TEXT NOT NULL,
        ringkasan TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE bk_sesi (
        id_sesi TEXT PRIMARY KEY,
        id_kasus TEXT NOT NULL,
        tanggal TEXT NOT NULL,
        tindak_lanjut TEXT,
        konselor TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO akademik_tahun_ajaran VALUES
        ('ta-ganjil', '2026/2027', 'Ganjil', 0),
        ('ta-genap', '2026/2027', 'Genap', 1);
      INSERT INTO bk_kasus VALUES
        ('k-ganjil', 'S-02', 'ta-ganjil', 'kedisiplinan', 'Kasus semester ganjil', 'Dalam Bimbingan', '2026-09-09 23:15:00');
    `);

    const data = await bacaBkAnak(client, "S-02");
    expect(data.kasusAktif).toHaveLength(1);
    expect(data.kasusRiwayat).toHaveLength(0);
    expect(data.kasusAktif[0]?.semester).toBe("Ganjil");
    // 2026-09-09 23:15:00 UTC = 2026-09-10 06:15:00 WIB
    expect(data.kasusAktif[0]?.tanggal).toBe("2026-09-10");

    const singkat = await bacaRingkasanBkSingkat(client, "S-02");
    expect(singkat.totalKasus).toBe(1);
    expect(singkat.kasusBerjalan).toBe(1);
  });
});
