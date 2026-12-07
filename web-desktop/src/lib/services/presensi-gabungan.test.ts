import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import { initDatabaseSchema } from "@/lib/db-schema";

mock.module("server-only", () => ({}));

// Satu klien untuk seluruh berkas (pola `attendance-dashboard.test.ts`): di Bun
// Windows, klien libsql kedua setelah yang pertama ditutup bisa segfault.
const client: Client = createClient({ url: "file::memory:" });

mock.module("@/lib/db", () => ({
  db: client,
  ensureDbInitialized: async () => {},
}));

const {
  getClassAttendanceDetail,
  getRosterForAttendance,
  saveClassAttendance,
  saveClassAttendanceGabungan,
} = await import("@/lib/services/class-attendance");
const { generateTokenMassal } = await import("@/lib/services/employee");
const { deleteTeachingJournal, saveTeachingJournal } = await import(
  "@/lib/services/teaching-journal"
);

const TANGGAL = "2026-11-18";

const draft = (idRombel: string, idSiswa: string, jamKe = "1-2") => ({
  id_tahun_ajaran: "ta_2026",
  id_rombel: idRombel,
  id_mapel: "mp_psi",
  id_guru: "gur_01",
  tanggal: TANGGAL,
  jam_ke: jamKe,
  materi_pokok: "Psikotes",
  items: [{ id_siswa: idSiswa, status: "Hadir" as const }],
});

const jumlah = async (sql: string, args: string[] = []) =>
  Number((await client.execute({ sql, args })).rows[0]?.n ?? 0);

beforeAll(async () => {
  await initDatabaseSchema(client);
  await client.batch(
    [
      `INSERT INTO akademik_tahun_ajaran (
         id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai,
         is_aktif, created_at, updated_at
       ) VALUES ('ta_2026', '2026/2027', 'Ganjil', '2026-07-01', '2026-12-31', 1,
                 '2026-07-01', '2026-07-01');`,
      `INSERT INTO akademik_rombel (
         id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif
       ) VALUES ('r_tsm', 'ta_2026', 10, 'X TSM', 36, 1),
                ('r_otkp', 'ta_2026', 10, 'X OTKP', 36, 1),
                ('r_akl', 'ta_2026', 10, 'X AKL', 36, 1);`,
      `INSERT INTO akademik_mapel (
         id_mapel, kode_mapel, nama_mapel, beban_jam, kkm, is_aktif
       ) VALUES ('mp_psi', 'PSI', 'Psikotes', 1, 75, 1);`,
    ],
    "write",
  );
});

afterAll(() => {
  client.close();
});

describe("presensi kelas gabungan (Web)", () => {
  test("satu presensi per rombel, siswa di rombelnya masing-masing", async () => {
    const hasil = await saveClassAttendanceGabungan([
      draft("r_tsm", "sis_tsm"),
      draft("r_otkp", "sis_otkp"),
    ]);
    expect(hasil.id_presensi_mapel).toHaveLength(2);
    expect(
      await jumlah(
        "SELECT COUNT(*) AS n FROM presensi_mapel WHERE tanggal = ? AND id_guru = 'gur_01';",
        [TANGGAL],
      ),
    ).toBe(2);
    expect(
      await jumlah(
        `SELECT COUNT(*) AS n FROM presensi_mapel_detail d
         JOIN presensi_mapel p ON p.id_presensi_mapel = d.id_presensi_mapel
         WHERE p.id_rombel = 'r_tsm' AND d.id_siswa = 'sis_tsm';`,
      ),
    ).toBe(1);
  });

  test("satu rombel bentrok membatalkan semuanya, pesannya menyebut rombel", async () => {
    // r_otkp sudah punya sesi Psikotes jam 1-2 dari tes sebelumnya.
    await expect(
      saveClassAttendanceGabungan([
        draft("r_akl", "sis_akl"),
        draft("r_otkp", "sis_otkp_2"),
      ]),
    ).rejects.toThrow("Rombel X OTKP:");
    expect(
      await jumlah(
        "SELECT COUNT(*) AS n FROM presensi_mapel WHERE id_rombel = 'r_akl';",
      ),
    ).toBe(0);
  });

  test("aturan gabungan ditolak sebelum menulis", async () => {
    await expect(
      saveClassAttendanceGabungan([
        draft("r_akl", "sis_akl", "3"),
        draft("r_akl", "sis_akl", "3"),
      ]),
    ).rejects.toThrow("Ada rombel yang dipilih dua kali.");
  });
});

describe("jurnal kelas gabungan (Web)", () => {
  test("jurnal 100% atomik: buat, sunting, dan hapus berlaku serempak ke semua rombel grup", async () => {
    // Sesi ketiga (AKL) jam yang sama — ikut tersinkronisasi saat buat & sunting.
    await saveClassAttendance(draft("r_akl", "sis_akl"));
    // Sesi lain jam berbeda: bukan bagian kelas gabungan.
    await saveClassAttendance({ ...draft("r_tsm", "sis_tsm", "3") });

    const tsm = String(
      (
        await client.execute(
          "SELECT id_presensi_mapel FROM presensi_mapel WHERE id_rombel = 'r_tsm' AND jam_ke = '1-2';",
        )
      ).rows[0]?.id_presensi_mapel,
    );
    const hasil = await saveTeachingJournal("guru_psi", {
      id_presensi_mapel: tsm,
      materi_disampaikan: "Tes bakat minat",
    });

    expect(hasil.jumlah_gabungan).toBe(2);
    const jurnal = await client.execute(
      `SELECT p.id_rombel, p.jam_ke, j.id_jurnal, j.materi_disampaikan FROM jurnal_mengajar j
       JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
       ORDER BY p.id_rombel, p.jam_ke;`,
    );
    expect(
      jurnal.rows.map(
        (r) => `${r.id_rombel} ${r.jam_ke} ${r.materi_disampaikan}`,
      ),
    ).toEqual([
      "r_akl 1-2 Tes bakat minat",
      "r_otkp 1-2 Tes bakat minat",
      "r_tsm 1-2 Tes bakat minat",
    ]);

    const idAklAwal = String(jurnal.rows[0]?.id_jurnal ?? "");
    // Sunting dari sesi TSM -> seluruh rombel grup ikut terupdate tanpa duplikasi id_jurnal
    await saveTeachingJournal("guru_psi", {
      id_jurnal: hasil.id_jurnal,
      id_presensi_mapel: tsm,
      materi_disampaikan: "Tes bakat minat (Revisi)",
    });
    const jurnalRevisi = await client.execute(
      `SELECT p.id_rombel, j.id_jurnal, j.materi_disampaikan FROM jurnal_mengajar j
       JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
       ORDER BY p.id_rombel;`,
    );
    expect(jurnalRevisi.rows).toHaveLength(3);
    expect(String(jurnalRevisi.rows[0]?.id_jurnal)).toBe(idAklAwal);
    expect(String(jurnalRevisi.rows[0]?.materi_disampaikan)).toBe(
      "Tes bakat minat (Revisi)",
    );

    // Hapus dari salah satu jurnal -> seluruh grup terhapus serempak
    const hapus = await deleteTeachingJournal(hasil.id_jurnal);
    expect(hapus.jumlah_dihapus).toBe(3);
    expect(await jumlah("SELECT COUNT(*) AS n FROM jurnal_mengajar;")).toBe(0);
  });

  test("sesi tunggal jam berbeda tidak ikut tersentuh", async () => {
    const hasil = await saveTeachingJournal("guru_psi", {
      id_presensi_mapel: String(
        (
          await client.execute(
            "SELECT id_presensi_mapel FROM presensi_mapel WHERE id_rombel = 'r_tsm' AND jam_ke = '3';",
          )
        ).rows[0]?.id_presensi_mapel,
      ),
      materi_disampaikan: "Jam 3",
    });
    expect(hasil.jumlah_gabungan).toBe(0);
  });
});

describe("anti-bentrok guru, kunci jadwal, dan mode ujian (Web)", () => {
  test("tolak bentrok jam guru antar-mapel atau irisan parsial", async () => {
    await client.execute(
      `INSERT OR IGNORE INTO akademik_mapel (
         id_mapel, kode_mapel, nama_mapel, beban_jam, kkm, is_aktif
       ) VALUES ('mp_mtk', 'MTK', 'Matematika', 2, 75, 1);`,
    );
    // gur_01 sudah punya sesi mp_psi jam 1-2 dan jam 3 di TANGGAL.
    await expect(
      saveClassAttendance({
        ...draft("r_akl", "sis_akl", "1-2"),
        id_mapel: "mp_mtk",
      }),
    ).rejects.toThrow("Guru sudah memiliki sesi pada jam ke-1-2");

    await client.execute(
      `INSERT OR IGNORE INTO akademik_rombel (
         id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif
       ) VALUES ('r_tkr', 'ta_2026', 10, 'X TKR', 36, 1);`,
    );
    await expect(
      saveClassAttendance({
        ...draft("r_tkr", "sis_tkr", "2-3"),
      }),
    ).rejects.toThrow("Guru sudah memiliki sesi pada jam ke-");
  });

  test("kunci jadwal aktif menolak luar jadwal di hari biasa, melonggarkan di hari ujian dengan batas maks_jam_ke", async () => {
    // 2026-11-19 = Kamis (hari = 4). Aktifkan kunci jadwal.
    await client.execute({
      sql: "INSERT INTO setting_gex_system (key, value) VALUES ('kbm_kunci_jadwal', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value;",
      args: [],
    });

    // Tanpa jadwal -> ditolak untuk guru biasa
    await expect(
      saveClassAttendance({
        ...draft("r_tsm", "sis_tsm", "1-2"),
        tanggal: "2026-11-19",
      }),
    ).rejects.toThrow("Presensi KBM dikunci ke jadwal mengajar");

    // Pemegang izin semuaGuru tetap lolos
    const adminBypass = await saveClassAttendance(
      {
        ...draft("r_tsm", "sis_tsm", "1-2"),
        tanggal: "2026-11-19",
      },
      { semuaGuru: true },
    );
    expect(adminBypass.sukses).toBe(true);

    // Tambah jadwal resmi untuk r_otkp pada Kamis jam 1-2 -> lolos
    await client.execute({
      sql: `INSERT INTO jadwal_mengajar (
              id_jadwal, id_tahun_ajaran, id_rombel, id_mapel, id_guru, hari, jam_ke, is_aktif, created_at, updated_at
            ) VALUES ('jd_1', 'ta_2026', 'r_otkp', 'mp_psi', 'gur_01', 4, '1-2', 1, '2026-11-01', '2026-11-01');`,
      args: [],
    });
    const sesuaiJadwal = await saveClassAttendance({
      ...draft("r_otkp", "sis_otkp", "1-2"),
      tanggal: "2026-11-19",
    });
    expect(sesuaiJadwal.sukses).toBe(true);

    // Tambah hari khusus mode ujian pada 2026-12-01..2026-12-05 dengan maks_jam_ke = 4
    await client.execute({
      sql: `INSERT INTO setting_gex_system (key, value) VALUES ('kalender_hari_khusus', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
      args: [
        JSON.stringify([
          {
            id: "hk_pas",
            nama: "PAS Ganjil",
            tanggal_mulai: "2026-12-01",
            tanggal_selesai: "2026-12-05",
            mode_kbm: "ujian",
            maks_jam_ke: 4,
            jam_pulang_khusus: "12:00",
            target_pulang: "semua",
          },
        ]),
      ],
    });

    // Di masa ujian, guru bisa menginput mapel/rombel di luar jadwal pada jam 1-2
    const ujianSah = await saveClassAttendance({
      ...draft("r_akl", "sis_akl", "1-2"),
      id_mapel: "mp_mtk",
      tanggal: "2026-12-01",
    });
    expect(ujianSah.sukses).toBe(true);

    // Tetapi melebihi maks_jam_ke (jam 5) tetap ditolak
    await expect(
      saveClassAttendance({
        ...draft("r_akl", "sis_akl", "5"),
        id_mapel: "mp_mtk",
        tanggal: "2026-12-01",
      }),
    ).rejects.toThrow("dibatasi maksimal sampai jam ke-4");
  });

  test("getRosterForAttendance dan getSessionDetail tetap mengembalikan siswa aktif tanpa baris master_data", async () => {
    await client.batch(
      [
        `INSERT INTO akademik_rombel (
           id_rombel, id_tahun_ajaran, tingkat, nama_rombel, kapasitas, is_aktif
         ) VALUES ('r_yatim', 'ta_2026', 10, 'X Yatim', 36, 1);`,
        `INSERT INTO siswa_data (
           id_siswa, nis, nama_lengkap, jenis_kelamin, id_rombel, angkatan, status, created_at, updated_at
         ) VALUES
           ('sis_yatim_1', '224478', 'Siswa Tanpa Master', 'L', 'r_yatim', 2026, 'Aktif', '2026-12-07', '2026-12-07'),
           ('sis_yatim_2', '224479', 'Siswa Kedua Aktif', 'P', 'r_yatim', 2026, 'Aktif', '2026-12-07', '2026-12-07'),
           ('sis_lulus', '224480', 'Siswa Lulus', 'L', 'r_yatim', 2026, 'Lulus', '2026-12-07', '2026-12-07');`,
      ],
      "write",
    );

    const roster = await getRosterForAttendance("r_yatim", TANGGAL);
    expect(roster.map((r) => r.id_siswa)).toEqual([
      "sis_yatim_2",
      "sis_yatim_1",
    ]);

    const saved = await saveClassAttendance(
      {
        ...draft("r_yatim", "sis_yatim_1", "1-2"),
        tanggal: "2026-11-20",
      },
      { semuaGuru: true },
    );
    const detail = await getClassAttendanceDetail(saved.id_presensi_mapel);
    expect(
      detail.details.map((d: Record<string, unknown>) => String(d.id_siswa)),
    ).toEqual(["sis_yatim_2", "sis_yatim_1"]);
  });

  test("generateTokenMassal memulihkan siswa yatim ke master_data dan id_card dengan fallback kode_karyawan", async () => {
    await client.batch(
      [
        `INSERT INTO master_data (
           id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif, token_absensi, qr_code, status_qr, jenis_personil
         ) VALUES ('emp_bentrok', '224478', 'Karyawan Bentrok', 'TU', 1, 'Aktif', 'TOK_EMP_1', 'emp_bentrok|TOK_EMP_1', 'Generated', 'Pegawai');`,
      ],
      "write",
    );

    const hasil = await generateTokenMassal();
    expect(hasil.sukses).toBe(true);
    expect(hasil.total_generated).toBeGreaterThanOrEqual(2);

    const rows = await client.execute({
      sql: "SELECT id_unik, kode_karyawan, token_absensi, qr_code, status_qr, jenis_personil FROM master_data WHERE id_unik IN ('sis_yatim_1', 'sis_yatim_2') ORDER BY id_unik ASC;",
      args: [],
    });
    expect(rows.rows.length).toBe(2);
    const s1 = rows.rows[0];
    const s2 = rows.rows[1];
    // NIS '224478' sudah dipakai emp_bentrok, jadi sis_yatim_1 fallback ke id_siswa.
    expect(String(s1.id_unik)).toBe("sis_yatim_1");
    expect(String(s1.kode_karyawan)).toBe("sis_yatim_1");
    expect(String(s1.status_qr)).toBe("Generated");
    expect(String(s1.jenis_personil)).toBe("SISWA");
    expect(String(s1.qr_code)).toBe(`sis_yatim_1|${String(s1.token_absensi)}`);

    // NIS '224479' belum dipakai, jadi sis_yatim_2 memakai NIS sebagai kode_karyawan.
    expect(String(s2.id_unik)).toBe("sis_yatim_2");
    expect(String(s2.kode_karyawan)).toBe("224479");
    expect(String(s2.qr_code)).toBe(`sis_yatim_2|${String(s2.token_absensi)}`);

    const cardCount = await jumlah(
      "SELECT COUNT(*) AS n FROM id_card WHERE id_unik IN ('sis_yatim_1', 'sis_yatim_2');",
    );
    expect(cardCount).toBe(2);
  });
});
