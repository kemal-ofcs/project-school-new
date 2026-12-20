import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import {
  PESAN_BUKAN_WALI_KELAS,
  PESAN_GURU_BELUM_TERTAUT,
  PESAN_HAPUS_JURNAL_SENDIRI,
  PESAN_HAPUS_PRESENSI_SENDIRI,
  PESAN_JURNAL_SENDIRI,
  PESAN_JURNAL_SESI_TIDAK_COCOK,
  PESAN_NILAI_DI_LUAR_TUGAS,
  PESAN_SUNTING_PRESENSI_SENDIRI,
  PESAN_TANGGAL_JURNAL_TERLALU_LAMA,
  PESAN_TANGGAL_TERLALU_LAMA,
  waliKelasDitolak,
} from "@/lib/validations/cakupan-guru";

mock.module("server-only", () => ({}));

const {
  idGuruCakupanBacaNilai,
  periksaCakupanBacaNilai,
  periksaCakupanNilai,
  periksaCakupanWaliKelas,
  periksaHapusJurnal,
  periksaHapusPresensi,
  periksaSimpanJurnal,
  periksaSuntingPresensi,
} = await import("@/lib/services/cakupan-guru");
const { listAssessments } = await import("@/lib/services/grades");

function aktor(overrides: Partial<OperatorUser> = {}): OperatorUser {
  return {
    id: 10,
    kode_operator: "OP010",
    nama_operator: "Guru Andi",
    username: "andi",
    role: "Guru",
    roleId: 5,
    roleKey: "guru",
    isSuperadmin: false,
    permissions: [
      "class_attendance.view",
      "class_attendance.manage",
      "class_attendance.delete",
      "teaching_journal.view",
      "teaching_journal.manage",
      "teaching_journal.delete",
    ],
    permissionRevision: 1,
    idKaryawan: "guru_andi",
    ...overrides,
  };
}

let client: Client;
let hariIni: string;
let sepuluhHariLalu: string;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    CREATE TABLE master_data (
      id_unik TEXT PRIMARY KEY,
      nama TEXT NOT NULL
    );
    CREATE TABLE presensi_mapel (
      id_presensi_mapel TEXT PRIMARY KEY,
      id_guru TEXT NOT NULL,
      tanggal TEXT NOT NULL
    );
    CREATE TABLE jurnal_mengajar (
      id_jurnal TEXT PRIMARY KEY,
      id_presensi_mapel TEXT NOT NULL
    );
  `);
  const tgl = await client.execute(
    "SELECT date('now', '+7 hours') AS kini, date('now', '+7 hours', '-10 days') AS lama;",
  );
  hariIni = String(tgl.rows[0]?.kini);
  sepuluhHariLalu = String(tgl.rows[0]?.lama);

  await client.batch(
    [
      {
        sql: "INSERT INTO master_data VALUES ('guru_andi', 'Andi Pratama'), ('guru_budi', 'Budi Santoso');",
        args: [],
      },
      {
        sql: "INSERT INTO presensi_mapel VALUES ('pm_andi_kini', 'guru_andi', ?), ('pm_andi_lama', 'guru_andi', ?), ('pm_budi_kini', 'guru_budi', ?);",
        args: [hariIni, sepuluhHariLalu, hariIni],
      },
      {
        sql: "INSERT INTO jurnal_mengajar VALUES ('jrn_andi', 'pm_andi_kini'), ('jrn_budi', 'pm_budi_kini');",
        args: [],
      },
    ],
    "write",
  );
});

afterAll(() => client.close());

describe("cakupan guru untuk sunting/hapus presensi & jurnal (T-62, T-63, T-64)", () => {
  test("menolak pembajakan sesi milik guru lain dan sesi >7 hari saat sunting", async () => {
    const andi = aktor();
    await expect(
      periksaSuntingPresensi(client, andi, "pm_andi_kini"),
    ).resolves.toBeUndefined();
    await expect(
      periksaSuntingPresensi(client, andi, "pm_budi_kini"),
    ).rejects.toThrow(PESAN_SUNTING_PRESENSI_SENDIRI);
    await expect(
      periksaSuntingPresensi(client, andi, "pm_andi_lama"),
    ).rejects.toThrow(PESAN_TANGGAL_TERLALU_LAMA);

    const wakasek = aktor({
      permissions: ["class_attendance.manage", "class_attendance.manage_all"],
      idKaryawan: null,
    });
    await expect(
      periksaSuntingPresensi(client, wakasek, "pm_budi_kini"),
    ).resolves.toBeUndefined();
    await expect(
      periksaSuntingPresensi(client, wakasek, "pm_andi_lama"),
    ).resolves.toBeUndefined();
  });

  test("menolak hapus presensi & jurnal milik guru lain tanpa izin semua guru", async () => {
    const andi = aktor();
    await expect(
      periksaHapusPresensi(client, andi, "pm_andi_kini"),
    ).resolves.toBeUndefined();
    await expect(
      periksaHapusPresensi(client, andi, "pm_budi_kini"),
    ).rejects.toThrow(PESAN_HAPUS_PRESENSI_SENDIRI);
    await expect(
      periksaHapusJurnal(client, andi, "jrn_andi"),
    ).resolves.toBeUndefined();
    await expect(periksaHapusJurnal(client, andi, "jrn_budi")).rejects.toThrow(
      PESAN_HAPUS_JURNAL_SENDIRI,
    );

    const takTertaut = aktor({ idKaryawan: null });
    await expect(
      periksaHapusPresensi(client, takTertaut, "pm_andi_kini"),
    ).rejects.toThrow(PESAN_GURU_BELUM_TERTAUT);
    await expect(
      periksaHapusJurnal(client, takTertaut, "jrn_andi"),
    ).rejects.toThrow(PESAN_GURU_BELUM_TERTAUT);

    const wakasek = aktor({
      permissions: [
        "class_attendance.delete",
        "class_attendance.manage_all",
        "teaching_journal.delete",
        "teaching_journal.manage_all",
      ],
      idKaryawan: null,
    });
    await expect(
      periksaHapusPresensi(client, wakasek, "pm_budi_kini"),
    ).resolves.toBeUndefined();
    await expect(
      periksaHapusJurnal(client, wakasek, "jrn_budi"),
    ).resolves.toBeUndefined();
  });

  test("jurnal hanya boleh diisi pemilik sesi <=7 hari, mengunci paraf_nama, dan menolak pindah id_jurnal", async () => {
    const andi = aktor();

    // Sesi milik sendiri hari ini: lolos, paraf_nama dikunci ke nama guru sesi.
    const hasilSendiri = await periksaSimpanJurnal(client, andi, {
      id_presensi_mapel: "pm_andi_kini",
      paraf_nama: "Nama Palsu",
    });
    expect(hasilSendiri.parafNama).toBe("Andi Pratama");

    // Sesi guru lain: ditolak.
    await expect(
      periksaSimpanJurnal(client, andi, {
        id_presensi_mapel: "pm_budi_kini",
        paraf_nama: "Budi Santoso",
      }),
    ).rejects.toThrow(PESAN_JURNAL_SENDIRI);

    // Sesi milik sendiri >7 hari lalu: ditolak tanpa manage_all.
    await expect(
      periksaSimpanJurnal(client, andi, {
        id_presensi_mapel: "pm_andi_lama",
        paraf_nama: "Andi Pratama",
      }),
    ).rejects.toThrow(PESAN_TANGGAL_JURNAL_TERLALU_LAMA);

    // Pemegang teaching_journal.manage_all: boleh isi sesi guru lain & lama,
    // serta nama penandatangan tetap mengikuti isiannya.
    const wakasek = aktor({
      permissions: ["teaching_journal.manage", "teaching_journal.manage_all"],
      idKaryawan: null,
    });
    const hasilSemua = await periksaSimpanJurnal(client, wakasek, {
      id_presensi_mapel: "pm_budi_kini",
      paraf_nama: "Wakasek Kurikulum",
    });
    expect(hasilSemua.parafNama).toBe("Wakasek Kurikulum");
    await expect(
      periksaSimpanJurnal(client, wakasek, {
        id_presensi_mapel: "pm_andi_lama",
        paraf_nama: "Wakasek Kurikulum",
      }),
    ).resolves.toEqual({ parafNama: "Wakasek Kurikulum" });

    // Rebinding id_jurnal ke sesi lain ditolak untuk SEMUA role termasuk Superadmin.
    const superadmin = aktor({ isSuperadmin: true });
    await expect(
      periksaSimpanJurnal(client, superadmin, {
        id_jurnal: "jrn_budi",
        id_presensi_mapel: "pm_andi_kini",
        paraf_nama: "Superadmin",
      }),
    ).rejects.toThrow(PESAN_JURNAL_SESI_TIDAK_COCOK);
  });

  test("cakupan baca, hapus, dan daftar penilaian sesuai penugasan guru", async () => {
    await client.executeMultiple(`
      CREATE TABLE IF NOT EXISTS akademik_guru_mapel (
        id_penugasan TEXT PRIMARY KEY,
        id_tahun_ajaran TEXT NOT NULL,
        id_rombel TEXT NOT NULL,
        id_mapel TEXT NOT NULL,
        id_guru TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS akademik_mapel (
        id_mapel TEXT PRIMARY KEY,
        nama_mapel TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS akademik_rombel (
        id_rombel TEXT PRIMARY KEY,
        nama_rombel TEXT NOT NULL,
        id_wali_kelas TEXT
      );
      CREATE TABLE IF NOT EXISTS nilai_jenis (
        id_jenis TEXT PRIMARY KEY,
        nama TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS nilai_penilaian (
        id_penilaian TEXT PRIMARY KEY,
        id_tahun_ajaran TEXT NOT NULL,
        semester TEXT NOT NULL,
        id_rombel TEXT NOT NULL,
        id_mapel TEXT NOT NULL,
        id_guru TEXT NOT NULL,
        jenis TEXT NOT NULL,
        id_jenis TEXT,
        peran_kurikulum TEXT,
        nama_penilaian TEXT NOT NULL,
        tanggal TEXT NOT NULL,
        bobot INTEGER NOT NULL,
        kkm INTEGER NOT NULL,
        nilai_maks INTEGER NOT NULL,
        catatan TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS nilai_siswa (
        id_nilai TEXT PRIMARY KEY,
        id_penilaian TEXT NOT NULL,
        id_siswa TEXT NOT NULL,
        skor REAL
      );
      CREATE TABLE IF NOT EXISTS nilai_penilaian_tp (
        id_tautan TEXT PRIMARY KEY,
        id_penilaian TEXT NOT NULL,
        id_tp TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO akademik_guru_mapel VALUES
        ('gm1', 'ta1', 'r7a', 'mtk', 'guru_andi'),
        ('gm2', 'ta1', 'r8a', 'ipa', 'guru_budi');
      INSERT INTO nilai_penilaian VALUES
        ('pn_andi', 'ta1', 'Ganjil', 'r7a', 'mtk', 'guru_andi', 'tugas', 'jns-tugas', NULL, 'Tugas 1', '2026-09-01', 20, 75, 100, NULL, '2026-09-01', '2026-09-01'),
        ('pn_budi', 'ta1', 'Ganjil', 'r8a', 'ipa', 'guru_budi', 'tugas', 'jns-tugas', NULL, 'Tugas 2', '2026-09-01', 20, 75, 100, NULL, '2026-09-01', '2026-09-01');
    `);

    const guruAndi = aktor({
      permissions: ["grades.view", "grades.manage", "grades.delete"],
      idKaryawan: "guru_andi",
    });
    const pemantau = aktor({
      permissions: ["grades.view"],
      idKaryawan: null,
    });
    const kurator = aktor({
      permissions: ["grades.view", "grades.manage", "grades.manage_all"],
      idKaryawan: null,
    });

    expect(idGuruCakupanBacaNilai(guruAndi)).toEqual({
      dibatasi: true,
      idGuru: "guru_andi",
    });
    expect(idGuruCakupanBacaNilai(pemantau)).toEqual({ dibatasi: false });
    expect(idGuruCakupanBacaNilai(kurator)).toEqual({ dibatasi: false });

    const daftarAndi = await listAssessments(
      client,
      { id_tahun_ajaran: "ta1", semester: "Ganjil" },
      { idGuruCakupan: "guru_andi" },
    );
    expect(daftarAndi.items.map((i) => i.id_penilaian)).toEqual(["pn_andi"]);

    await expect(
      periksaCakupanBacaNilai(client, guruAndi, "pn_andi"),
    ).resolves.toBeUndefined();
    await expect(
      periksaCakupanBacaNilai(client, guruAndi, "pn_budi"),
    ).rejects.toThrow(PESAN_NILAI_DI_LUAR_TUGAS);
    await expect(
      periksaCakupanNilai(client, guruAndi, "pn_budi"),
    ).rejects.toThrow(PESAN_NILAI_DI_LUAR_TUGAS);
    await expect(
      periksaCakupanBacaNilai(client, pemantau, "pn_budi"),
    ).resolves.toBeUndefined();
  });

  test("cakupan wali kelas: vektor waliKelasDitolak dan isolasi baca/tulis rombel", async () => {
    expect(
      waliKelasDitolak({
        idWaliRombel: "guru_andi",
        semuaGuru: false,
        idKaryawanSesi: "guru_andi",
      }),
    ).toBeNull();
    expect(
      waliKelasDitolak({
        idWaliRombel: "guru_budi",
        semuaGuru: false,
        idKaryawanSesi: "guru_andi",
      }),
    ).toBe(PESAN_BUKAN_WALI_KELAS);
    expect(
      waliKelasDitolak({
        idWaliRombel: "guru_budi",
        semuaGuru: false,
        idKaryawanSesi: null,
      }),
    ).toBe(PESAN_GURU_BELUM_TERTAUT);
    expect(
      waliKelasDitolak({
        idWaliRombel: "guru_budi",
        semuaGuru: true,
        idKaryawanSesi: null,
      }),
    ).toBeNull();

    await client.executeMultiple(`
      INSERT OR REPLACE INTO akademik_rombel (id_rombel, nama_rombel, id_wali_kelas)
      VALUES ('r7a', 'VII A', 'guru_andi'), ('r8a', 'VIII A', 'guru_budi');
      INSERT OR REPLACE INTO nilai_penilaian
        VALUES ('pn_r8a_mtk', 'ta1', 'Ganjil', 'r8a', 'mtk', 'guru_budi', 'tugas', 'jns-tugas', NULL, 'Tugas R8A', '2026-09-02', 20, 75, 100, NULL, '2026-09-02', '2026-09-02');
    `);

    const waliBudi = aktor({
      permissions: ["grades.view", "grades.homeroom"],
      idKaryawan: "guru_budi",
    });

    // Wali kelas Budi boleh mengakses konsolidasi r8a dan membaca penilaian mapel di r8a
    await expect(
      periksaCakupanWaliKelas(client, waliBudi, "r8a"),
    ).resolves.toBeUndefined();
    await expect(
      periksaCakupanWaliKelas(client, waliBudi, "r7a"),
    ).rejects.toThrow(PESAN_BUKAN_WALI_KELAS);

    const daftarBudi = await listAssessments(
      client,
      { id_tahun_ajaran: "ta1", semester: "Ganjil" },
      { idGuruCakupan: "guru_budi" },
    );
    expect(daftarBudi.items.map((i) => i.id_penilaian)).toEqual(
      expect.arrayContaining(["pn_budi", "pn_r8a_mtk"]),
    );
    expect(daftarBudi.items.map((i) => i.id_penilaian)).not.toContain(
      "pn_andi",
    );

    // Wali kelas tetap boleh BACA pn_r8a_mtk (di rombel perwaliannya), namun TIDAK boleh MUTASI nilai tanpa penugasan mapel.
    await expect(
      periksaCakupanBacaNilai(client, waliBudi, "pn_r8a_mtk"),
    ).resolves.toBeUndefined();
    await expect(
      periksaCakupanNilai(client, waliBudi, "pn_r8a_mtk"),
    ).rejects.toThrow(PESAN_NILAI_DI_LUAR_TUGAS);
  });
});
