import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { type Client, createClient } from "@libsql/client";

mock.module("server-only", () => ({}));

const { initDatabaseSchema } = await import("@/lib/db-schema");
const { runDatabaseMigrations } = await import("@/lib/db-migrations");
const { SESI_LUAR_JADWAL_SQL } = await import("@/lib/validations/cakupan-guru");

const client: Client = createClient({ url: "file::memory:" });

/** Tiga Senin berturut-turut (hari = 1). */
const SENIN = "2026-11-02";
const SENIN_LIBUR = "2026-11-09";
const SENIN_TANPA_SCAN = "2026-11-16";

async function sesi(
  id: string,
  guru: string,
  jam: string,
  tanggal = SENIN,
  paraf = true,
) {
  await client.execute({
    sql: "INSERT INTO presensi_mapel (id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru, tanggal, jam_ke, created_at, updated_at) VALUES (?, 'TA1', 'R1', 'M1', ?, ?, ?, 'x', 'x');",
    args: [id, guru, tanggal, jam],
  });
  await client.execute({
    sql: "INSERT INTO jurnal_mengajar (id_jurnal, id_presensi_mapel, paraf_at, created_at, updated_at) VALUES (?, ?, ?, 'x', 'x');",
    args: [`j-${id}`, id, paraf ? `${tanggal} 10:00:00` : null],
  });
}

async function scanMasuk(guru: string, tanggal: string) {
  await client.execute({
    sql: "INSERT INTO absensi_harian (tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, status_kehadiran, status_absen, sumber, update_terakhir, id_shift, bulan, tahun, id_sesi) VALUES (?, ?, ?, 'Guru', '07:00:00', 'Hadir', 'Tepat Waktu', 'Scanner', 'x', 1, '11', 2026, ?);",
    args: [tanggal, guru, guru, `${guru}-${tanggal}`],
  });
}

beforeAll(async () => {
  await initDatabaseSchema(client);
  await runDatabaseMigrations(client);
  await client.execute(
    "INSERT INTO jadwal_mengajar (id_jadwal, id_tahun_ajaran, id_rombel, id_mapel, id_guru, hari, jam_ke) VALUES ('JD1', 'TA1', 'R1', 'M1', 'G1', 1, '1');",
  );
  await scanMasuk("G1", SENIN);
  await scanMasuk("G2", SENIN);
  await scanMasuk("G1", SENIN_LIBUR);
  await sesi("S-jadwal", "G1", "1");
  await sesi("S-luar", "G1", "3");
  await sesi("S-tanpa-paraf", "G1", "4", SENIN, false);
  await sesi("S-pengganti", "G2", "1");
  await sesi("S-libur", "G1", "1", SENIN_LIBUR);
  await sesi("S-tanpa-scan", "G1", "1", SENIN_TANPA_SCAN);
  await client.execute({
    sql: "INSERT INTO hr_pengajuan (id_pengajuan, id_karyawan, id_jenis, kelompok, dampak_gaji, izin_pemutus, tanggal_mulai, tanggal_selesai, alasan, sidik, diajukan_oleh, waktu_perangkat) VALUES ('AJ1', 'G1', 'j-izin', 'Izin', 'Dibayar', 'hr.request.decide', ?, ?, 'Izin uji', 's1', 'G1', 'x');",
    args: [SENIN, SENIN],
  });
  await client.execute(
    "INSERT INTO hr_jp_penanganan (id_penanganan, id_pengajuan, tanggal, id_jadwal, id_rombel, jam_ke, id_guru_pengganti, status, dicatat_oleh, waktu_perangkat) VALUES ('P1', 'AJ1', ?, 'JD1', 'R1', '1', 'G2', 'Diganti', 'kepala', 'x');",
    [SENIN],
  );
  await client.execute(
    "INSERT INTO tbl_hari_libur (tanggal, nama_libur, status_aktif) VALUES (?, 'Libur uji', 1);",
    [SENIN_LIBUR],
  );
});

afterAll(() => client.close());

describe("sesi mengajar perlu ditinjau (T-32, T-36)", () => {
  test("di luar jadwal, hari libur, dan tanpa scan masuk; sisanya bersih", async () => {
    const hasil = await client.execute({
      sql: SESI_LUAR_JADWAL_SQL,
      args: ["2026-11-01", "2026-11-30"],
    });
    expect(
      hasil.rows.map((baris) => [
        String(baris.id_presensi_mapel),
        Number(baris.luar_jadwal),
        Number(baris.hari_libur),
        Number(baris.tanpa_scan_masuk),
      ]),
    ).toEqual([
      ["S-luar", 1, 0, 0],
      ["S-libur", 0, 1, 0],
      ["S-tanpa-scan", 0, 0, 1],
    ]);
  });
});
