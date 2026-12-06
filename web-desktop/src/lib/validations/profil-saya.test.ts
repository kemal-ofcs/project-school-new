import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { type Client, createClient } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { initDatabaseSchema } from "@/lib/db-schema";
import {
  formatNamaTampil,
  klasifikasiTautanProfil,
  normalisasiJenisPersonil,
  PROFIL_ABSENSI_HARI_INI_SQL,
  PROFIL_MENGAJAR_SQL,
  PROFIL_PERSONIL_SQL,
  PROFIL_TUGAS_SQL,
  PROFIL_WAJAH_SQL,
  rakitBagianPersonil,
} from "./profil-saya";
import vektor from "./profil-saya.vektor.json";

mock.module("server-only", () => ({}));

const { muatProfilSaya } = await import("../services/profil-saya");

const ROOT_DIR = path.resolve(import.meta.dir, "../../../..");
const RUST_DESKTOP = path.join(
  ROOT_DIR,
  "web-desktop/src-tauri/src/desktop/profil_saya.rs",
);
const RUST_MOBILE = path.join(
  ROOT_DIR,
  "mobile/src-tauri/src/mobile/profil_saya.rs",
);

function bacaKonstantaRust(sumber: string, nama: string): string {
  const pola = new RegExp(
    `pub const ${nama}:\\s*&str\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)";`,
  );
  const cocok = sumber.match(pola);
  if (!cocok?.[1]) {
    throw new Error(`Konstanta ${nama} tidak ditemukan di Rust.`);
  }
  return JSON.parse(`"${cocok[1]}"`) as string;
}

function buatAktor(idKaryawan: string | null): OperatorUser {
  return {
    id: 7,
    kode_operator: "OP-07",
    nama_operator: "Operator Uji",
    username: "uji",
    role: "Guru",
    roleId: 2,
    roleKey: "operator",
    isSuperadmin: false,
    permissions: ["home.view"],
    permissionRevision: 1,
    idKaryawan,
    loginAt: "2026-12-06T08:00:00Z",
  };
}

describe("profil-saya vektor kembar", () => {
  test("klasifikasiTautanProfil cocok semua vektor", () => {
    for (const k of vektor.klasifikasiTautan) {
      expect(klasifikasiTautanProfil(k.idKaryawan, k.personilAda)).toBe(
        k.hasil as "tertaut" | "belum_tertaut" | "belum_tersinkron",
      );
    }
  });

  test("formatNamaTampil cocok semua vektor", () => {
    for (const k of vektor.formatNamaTampil) {
      expect(formatNamaTampil(k.nama, k.gelar)).toBe(k.hasil);
    }
  });

  test("normalisasiJenisPersonil cocok semua vektor", () => {
    for (const k of vektor.normalisasiJenisPersonil) {
      expect(normalisasiJenisPersonil(k.raw, k.adaGuruData)).toBe(k.hasil);
    }
  });

  test("rakitBagianPersonil cocok semua vektor", () => {
    for (const k of vektor.rakitBagianPersonil) {
      const hasil = rakitBagianPersonil(
        k.row as Record<string, unknown> | null,
      );
      expect(hasil.personil).toEqual(k.personil);
      expect(hasil.shift).toEqual(k.shift);
      expect(hasil.guru).toEqual(k.guru);
    }
  });

  test("SQL TS identik harfiah dengan Desktop dan Mobile Rust", () => {
    const desk = fs.readFileSync(RUST_DESKTOP, "utf8");
    const mob = fs.readFileSync(RUST_MOBILE, "utf8");
    for (const [nama, sql] of [
      ["PROFIL_PERSONIL_SQL", PROFIL_PERSONIL_SQL],
      ["PROFIL_TUGAS_SQL", PROFIL_TUGAS_SQL],
      ["PROFIL_MENGAJAR_SQL", PROFIL_MENGAJAR_SQL],
      ["PROFIL_WAJAH_SQL", PROFIL_WAJAH_SQL],
      ["PROFIL_ABSENSI_HARI_INI_SQL", PROFIL_ABSENSI_HARI_INI_SQL],
    ] as const) {
      expect(bacaKonstantaRust(desk, nama)).toBe(sql);
      expect(bacaKonstantaRust(mob, nama)).toBe(sql);
    }
  });
});

describe("muatProfilSaya integrasi SQLite memori", () => {
  let db: Client;

  beforeAll(async () => {
    db = createClient({ url: "file::memory:" });
    await initDatabaseSchema(db);
  });

  beforeEach(async () => {
    for (const tabel of [
      "absensi_harian",
      "personil_foto",
      "personil_wajah",
      "akademik_guru_mapel",
      "akademik_mapel",
      "akademik_rombel",
      "akademik_unit",
      "akademik_tahun_ajaran",
      "hr_kontrak",
      "guru_data",
      "hr_jabatan",
      "hr_bagian",
      "master_data",
      "tbl_shift",
      "master_operator",
    ]) {
      await db.execute(`DELETE FROM ${tabel};`);
    }
  });

  afterAll(() => {
    db.close();
  });

  test("mengembalikan belum_tertaut bila idKaryawan kosong", async () => {
    await db.execute({
      sql: `INSERT INTO master_operator (id, kode_operator, nama_operator, username, password_hash, role, totp_enabled)
            VALUES (7, 'OP-07', 'Operator Uji', 'uji', 'hash', 'Operator', 1);`,
      args: [],
    });

    const profil = await muatProfilSaya(db, buatAktor(null));
    expect(profil.statusTautan).toBe("belum_tertaut");
    expect(profil.akun.totpEnabled).toBe(true);
    expect(profil.personil).toBeNull();
    expect(profil.guru).toBeNull();
  });

  test("memuat profil guru lengkap, mengisolasi orang lain, dan menggabungkan absensi hari ini", async () => {
    await db.executeMultiple(`
      INSERT INTO master_operator (id, kode_operator, nama_operator, username, password_hash, role, totp_enabled, id_karyawan)
      VALUES (7, 'OP-07', 'Operator Uji', 'uji', 'hash', 'Operator', 0, 'G-1');
      INSERT INTO tbl_shift (id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang, jam_kerja_normal_menit, hari_kerja)
      VALUES (1, 1, 'Shift Pagi', '07:00', '15:00', 480, '1,2,3,4,5');
      INSERT INTO hr_bagian (id_bagian, nama) VALUES ('bag-1', 'Kurikulum');
      INSERT INTO hr_jabatan (id_jabatan, nama) VALUES ('jab-1', 'Guru Mapel');
      INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, jabatan_status, no_hp, lp, id_shift, status_aktif, tanggal_daftar, jenis_personil, unit, email, id_bagian, id_jabatan, id_atasan)
      VALUES
        ('AT-1', 'A01', 'Kepala Sekolah', 'Pimpinan', 'Kepala Sekolah', '', 'L', 1, 'Aktif', '2020-01-01', 'Guru', 'SMA', '', NULL, NULL, NULL),
        ('G-1', 'G01', 'Budi Santoso', 'Pendidik', 'Guru', '0811111111', 'L', 1, 'Aktif', '2021-07-01', 'guru', 'SMA', 'budi@sekolah.id', 'bag-1', 'jab-1', 'AT-1'),
        ('S-1', 'K01', 'Orang Lain', 'TU', 'Staf', '0899999999', 'P', 1, 'Aktif', '2023-01-01', 'Karyawan', '', 'lain@sekolah.id', NULL, NULL, NULL);
      INSERT INTO guru_data (id_guru, nip, nuptk, gelar, spesialisasi_mapel, status_kepegawaian, created_at, updated_at)
      VALUES ('G-1', '198501012010011001', '9988776655443322', 'S.Pd.', 'Fisika', 'Honorer', 'x', 'x');
      INSERT INTO hr_kontrak (id_kontrak, id_karyawan, status, tanggal_mulai)
      VALUES ('kon-1', 'G-1', 'GTY', '2022-01-01');
      INSERT INTO akademik_tahun_ajaran (id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif, created_at, updated_at)
      VALUES ('ta-1', '2026/2027', 'Ganjil', '2020-01-01', '2099-12-31', 1, 'x', 'x');
      INSERT INTO akademik_unit (id_unit, nama_unit, created_at, updated_at) VALUES ('u-1', 'SMA', 'x', 'x');
      INSERT INTO akademik_rombel (id_rombel, id_tahun_ajaran, tingkat, nama_rombel, id_wali_kelas, is_aktif, id_unit)
      VALUES ('r-1', 'ta-1', 10, 'X IPA 1', 'G-1', 1, 'u-1');
      INSERT INTO akademik_mapel (id_mapel, kode_mapel, nama_mapel, kelompok, beban_jam, kkm, is_aktif)
      VALUES ('m-1', 'FIS', 'Fisika', 'Peminatan', 4, 75, 1);
      INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
      VALUES ('gm-1', 'ta-1', 'r-1', 'm-1', 'G-1');
      INSERT INTO personil_wajah (id_unik, model, vektor, jumlah_sampel, sumber)
      VALUES ('G-1', 'face-v1', '[]', 3, 'kamera');
      INSERT INTO personil_foto (id_unik, foto_mime, foto_base64, updated_at)
      VALUES
        ('G-1', 'image/jpeg', 'AAAA', '2026-12-06T07:00:00Z'),
        ('S-1', 'image/jpeg', 'BBBB', '2026-12-06T07:00:00Z');
      INSERT INTO absensi_harian (tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang, status_kehadiran, status_absen, sumber, update_terakhir, menit_terlambat, id_shift, bulan, tahun, id_sesi)
      VALUES
        (date('now', '+7 hours'), 'G-1', 'Budi Santoso', 'Pendidik', '06:55', '12:00', 'Hadir', 'Hadir', 'Scanner', 'x', 0, 1, '12', 2026, 'sesi-1'),
        (date('now', '+7 hours'), 'G-1', 'Budi Santoso', 'Pendidik', '12:30', '15:05', 'Hadir', 'Hadir', 'Scanner', 'x', 0, 1, '12', 2026, 'sesi-2'),
        (date('now', '+7 hours'), 'S-1', 'Orang Lain', 'TU', '08:00', '16:00', 'Terlambat', 'Hadir', 'Scanner', 'x', 60, 1, '12', 2026, 'sesi-3');
    `);

    const profil = await muatProfilSaya(db, buatAktor("G-1"));
    expect(profil.statusTautan).toBe("tertaut");
    expect(profil.personil?.namaTampil).toBe("Budi Santoso, S.Pd.");
    expect(profil.personil?.statusKepegawaian).toBe("GTY");
    expect(profil.personil?.bagian).toBe("Kurikulum");
    expect(profil.personil?.jabatan).toBe("Guru Mapel");
    expect(profil.personil?.atasanNama).toBe("Kepala Sekolah");
    expect(profil.guru?.nip).toBe("198501012010011001");
    expect(profil.tugasTambahan).toEqual([
      { namaTugas: "Wali Kelas", unit: "SMA", keterangan: "X IPA 1" },
    ]);
    expect(profil.mengajar).toEqual([
      {
        idMapel: "m-1",
        namaMapel: "Fisika",
        kodeMapel: "FIS",
        bebanJam: 4,
        namaRombel: "X IPA 1",
        tingkat: 10,
        namaTahun: "2026/2027",
        semester: "Ganjil",
      },
    ]);
    expect(profil.wajah.terdaftar).toBe(true);
    expect(profil.wajah.jumlahSampel).toBe(3);
    expect(profil.foto?.fotoBase64).toBe("AAAA");
    expect(profil.absensiHariIni?.jamMasuk).toBe("06:55");
    expect(profil.absensiHariIni?.jamPulang).toBe("15:05");
  });

  test("memuat profil staff non-guru tanpa blok guru", async () => {
    await db.executeMultiple(`
      INSERT INTO master_operator (id, kode_operator, nama_operator, username, password_hash, role, totp_enabled, id_karyawan)
      VALUES (7, 'OP-07', 'Operator Uji', 'uji', 'hash', 'Operator', 0, 'S-1');
      INSERT INTO tbl_shift (id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang, jam_kerja_normal_menit, hari_kerja)
      VALUES (1, 1, 'Shift Pagi', '07:00', '15:00', 480, '1,2,3,4,5');
      INSERT INTO master_data (id_unik, kode_karyawan, nama, divisi, jabatan_status, no_hp, lp, id_shift, status_aktif, tanggal_daftar, jenis_personil)
      VALUES ('S-1', 'K01', 'Rina Wati', 'TU', 'Staf Administrasi', '0822222222', 'P', 1, 'Aktif', '2023-02-01', 'Karyawan');
    `);

    const profil = await muatProfilSaya(db, buatAktor("S-1"));
    expect(profil.statusTautan).toBe("tertaut");
    expect(profil.guru).toBeNull();
    expect(profil.tugasTambahan).toEqual([]);
    expect(profil.personil?.bagian).toBe("TU");
    expect(profil.personil?.jabatan).toBe("Staf Administrasi");
  });
});
