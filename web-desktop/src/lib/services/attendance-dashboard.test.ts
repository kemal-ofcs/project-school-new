import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { initDatabaseSchema } from "@/lib/db-schema";

mock.module("server-only", () => ({}));

const client: Client = createClient({ url: "file::memory:" });

mock.module("@/lib/db", () => ({
  db: client,
  ensureDbInitialized: async () => {},
}));

const { getAttendanceDashboardMetrics } = await import(
  "@/lib/services/attendance-dashboard"
);

const TANGGAL_UJI = "2026-09-07";

async function seedDataUji() {
  await client.batch(
    [
      `INSERT INTO akademik_tahun_ajaran (
         id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai,
         is_aktif, created_at, updated_at
       ) VALUES ('ta_2026', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1,
                 '2026-07-01', '2026-07-01');`,

      `INSERT INTO akademik_rombel (
         id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif
       ) VALUES ('rombel_10a', 'ta_2026', 10, 'X-A', 36, 1);`,

      `INSERT INTO akademik_mapel (
         id_mapel, kode_mapel, nama_mapel, kelompok, beban_jam, kkm, is_aktif
       ) VALUES ('mapel_mtk', 'MTK', 'Matematika', 'Wajib', 4, 75, 1);`,

      `INSERT INTO master_data (
         id_unik, kode_karyawan, nama, divisi, jabatan_status, jenis_personil,
         id_shift, status_aktif, tanggal_daftar
       ) VALUES
         ('sis_01', 'S-01', 'Siti Rahma', 'Peserta Didik', NULL, 'Siswa',
          1, 'Aktif', '2026-07-01'),
         ('sis_02', 'S-02', 'Ahmad Fadil', 'Peserta Didik', 'Siswa', NULL,
          1, 'Aktif', '2026-07-01'),
         ('gur_01', 'G-01', 'Budi Santoso', 'Kurikulum', 'Guru Mapel', 'Guru',
          1, 'Aktif', '2026-07-01'),
         ('gur_02', 'G-02', 'Rina Lestari', 'Kurikulum', 'Guru Mapel', 'Guru',
          1, 'Nonaktif', '2026-07-01'),
         ('kar_01', 'K-01', 'Dedi Kurniawan', 'Tata Usaha', 'Staf TU', 'Pegawai',
          1, 'Aktif', '2026-07-01');`,

      `INSERT INTO siswa_data (
         id_siswa, nis, nisn, nama_lengkap, jenis_kelamin, id_rombel, angkatan,
         status, created_at, updated_at
       ) VALUES
         ('sis_01', '1001', '00123', 'Siti Rahma', 'P', 'rombel_10a', 2026,
          'Aktif', '2026-07-01', '2026-07-01'),
         ('sis_02', '1002', '00124', 'Ahmad Fadil', 'L', 'rombel_10a', 2026,
          'Aktif', '2026-07-01', '2026-07-01');`,

      `INSERT INTO absensi_harian (
         tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
         status_kehadiran, status_absen, sumber, update_terakhir,
         menit_terlambat, id_shift, bulan, tahun, id_sesi
       ) VALUES
         ('2026-09-07', 'sis_01', 'Siti Rahma', 'X-A', '07:05', '',
          'Hadir', 'Masuk', 'Scanner', '2026-09-07 07:05:00',
          5, 1, '09', 2026, 'sesi_sis01_a'),
         ('2026-09-07', 'sis_01', 'Siti Rahma', 'X-A', '', '15:00',
          'Hadir', 'Pulang', 'Scanner', '2026-09-07 15:00:00',
          0, 1, '09', 2026, 'sesi_sis01_b'),
         ('2026-09-07', 'gur_01', 'Budi Santoso', 'Kurikulum', '06:50', '16:00',
          'Hadir', 'Masuk', 'Scanner', '2026-09-07 06:50:00',
          0, 1, '09', 2026, 'sesi_gur01_a'),
         ('2026-09-08', 'gur_01', 'Budi Santoso', 'Kurikulum', '07:10', '16:00',
          'Hadir', 'Masuk', 'Scanner', '2026-09-08 07:10:00',
          10, 1, '09', 2026, 'sesi_gur01_b');`,

      `INSERT INTO tbl_hari_libur (tanggal, nama_libur, status_aktif)
       VALUES ('2026-09-09', 'Libur Nasional Uji', 1);`,

      `INSERT INTO presensi_mapel (
         id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
         tanggal, jam_ke, total_hadir, total_alfa, created_at, updated_at
       ) VALUES ('pm_01', 'ta_2026', 'rombel_10a', 'mapel_mtk', 'gur_01',
                 '2026-09-07', '3', 0, 1, '2026-09-07', '2026-09-07');`,

      `INSERT INTO presensi_mapel_detail (
         id_detail, id_presensi_mapel, id_siswa, status, created_at, updated_at
       ) VALUES ('pmd_01', 'pm_01', 'sis_01', 'Alfa', '2026-09-07', '2026-09-07');`,
    ],
    "write",
  );
}

beforeAll(async () => {
  await initDatabaseSchema(client);
  await seedDataUji();
});

afterAll(() => client.close());

describe("Dasbor Audit Kehadiran (jalur Web)", () => {
  test("metrik 1 tanggal dihitung sama persis dengan implementasi Rust", async () => {
    const hasil = await getAttendanceDashboardMetrics({
      tanggal: TANGGAL_UJI,
    });

    expect(hasil.tanggal).toBe(TANGGAL_UJI);
    expect(hasil.is_rentang).toBe(false);

    expect(hasil.siswa.total).toBe(2);
    expect(hasil.siswa.hadir).toBe(1);
    expect(hasil.siswa.terlambat).toBe(1);
    expect(hasil.siswa.persentase).toBe(50);

    expect(hasil.guru.total).toBe(1);
    expect(hasil.guru.hadir).toBe(1);
    expect(hasil.guru.persentase).toBe(100);

    expect(hasil.karyawan.total).toBe(1);
    expect(hasil.karyawan.hadir).toBe(0);
    expect(hasil.karyawan.persentase).toBe(0);

    expect(hasil.rekapRombel).toHaveLength(1);
    expect(hasil.rekapRombel[0]?.nama_rombel).toBe("X-A");
    expect(hasil.rekapRombel[0]?.total_siswa).toBe(2);
    expect(hasil.rekapRombel[0]?.hadir).toBe(1);

    expect(hasil.rekapGuru).toHaveLength(2);
    const budi = hasil.rekapGuru.find((g) => g.id_karyawan === "gur_01");
    expect(budi?.nama_lengkap).toBe("Budi Santoso");
    expect(budi?.jenis_personil).toBe("Guru");
    expect(budi?.jam_masuk).toBe("06:50");
    const dedi = hasil.rekapGuru.find((g) => g.id_karyawan === "kar_01");
    expect(dedi?.jenis_personil).toBe("Karyawan");

    expect(hasil.anomaliBolos).toBe(1);
    expect(hasil.anomaliBolosSiswaUnik).toBe(1);
    expect(hasil.daftarAnomaliBolos).toHaveLength(1);
    expect(hasil.daftarAnomaliBolos[0]?.mapel_alfa).toBe("Matematika");
  });

  test("metrik rentang mengecualikan libur dan menghitung hari wajib", async () => {
    const hasil = await getAttendanceDashboardMetrics({
      tanggal_mulai: "2026-09-07",
      tanggal_selesai: "2026-09-09",
    });
    expect(hasil.is_rentang).toBe(true);
    expect(hasil.jumlah_hari).toBe(3);
    expect(hasil.guru.hari_wajib).toBe(2);
    expect(hasil.guru.hadir).toBe(2);
    expect(hasil.guru.terlambat).toBe(1);
    expect(hasil.guru.persentase).toBe(100);
    expect(hasil.karyawan.hari_wajib).toBe(2);
    expect(hasil.karyawan.hadir).toBe(0);
    expect(hasil.siswa.hari_wajib).toBe(4);
    expect(hasil.siswa.hadir).toBe(1);
    expect(hasil.siswa.persentase).toBe(25);
  });

  test("rentang tidak valid ditolak", async () => {
    await expect(
      getAttendanceDashboardMetrics({
        tanggal_mulai: "2026-09-09",
        tanggal_selesai: "2026-09-07",
      }),
    ).rejects.toThrow("Tanggal selesai tidak boleh sebelum tanggal mulai.");
    await expect(
      getAttendanceDashboardMetrics({
        tanggal_mulai: "2026-01-01",
        tanggal_selesai: "2026-06-01",
      }),
    ).rejects.toThrow("Rentang laporan paling panjang 92 hari.");
  });

  test("tanggal tanpa data menghasilkan nol, bukan error", async () => {
    const hasil = await getAttendanceDashboardMetrics({
      tanggal: "2026-09-06",
    });
    expect(hasil.siswa.hadir).toBe(0);
    expect(hasil.siswa.persentase).toBe(0);
    expect(hasil.anomaliBolos).toBe(0);
    expect(hasil.anomaliBolosSiswaUnik).toBe(0);
    expect(hasil.daftarAnomaliBolos).toEqual([]);
    expect(hasil.siswa.total).toBe(2);
    expect(hasil.guru.total).toBe(1);
    expect(hasil.karyawan.total).toBe(1);
  });
});
