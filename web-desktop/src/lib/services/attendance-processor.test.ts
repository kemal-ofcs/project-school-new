import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";
import { initDatabaseSchema } from "@/lib/db-schema";
import {
  FACE_MODEL_ID,
  quantizeFaceVector,
} from "@/lib/validations/face-match";
import type { ScanPayload } from "./attendance-processor";

// Pemroses scan kini mengantre notifikasi wali lewat `wa-notification.ts`,
// modul yang bertanda `server-only`.
mock.module("server-only", () => ({}));
const { processWebAttendanceScan } = await import("./attendance-processor");

let client: Client;
let testDirectory: string;

const EMPLOYEE = {
  id: "EMP_WEB_001",
  code: "KW001",
  token: "TOKEN-WEB-001",
};

beforeAll(async () => {
  testDirectory = mkdtempSync(join(tmpdir(), "sppg-attendance-web-"));
  client = createClient({ url: `file:${join(testDirectory, "test.db")}` });
  await initDatabaseSchema(client);
});

beforeEach(async () => {
  await client.execute("DROP TRIGGER IF EXISTS test_fail_attendance;");
  await client.batch(
    [
      "DELETE FROM log_scan;",
      "DELETE FROM absensi_harian;",
      "DELETE FROM backup_karyawan;",
      "DELETE FROM master_data;",
      // Pastikan shift tersedia secara eksplisit — tidak bergantung pada seed default
      // yang telah dihapus. INSERT OR REPLACE memastikan konfigurasi selalu segar.
      {
        sql: `INSERT OR REPLACE INTO tbl_shift (
                id_shift, kode_shift, nama_shift, jam_masuk, jam_pulang,
                awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit,
                jam_kerja_normal_menit, istirahat_menit, batas_pulang_menit,
                offset_istirahat_mulai, offset_generate_alfa, buffer_shift_malam_menit,
                izinkan_multi_sesi
              ) VALUES
              (1, 1, 'Shift Pagi',      '07:00', '15:00', 60, 15, 30, 420, 60, 120, 240, 180, 120, 0),
              (2, 2, 'Shift Siang',     '15:00', '23:00', 60, 15, 30, 420, 60, 120, 240, 180, 120, 0),
              (3, 3, 'Shift Malam',     '23:00', '07:00', 60, 15, 30, 420, 60, 120, 240, 180, 120, 0),
              (4, 4, 'Shift Fleksibel', '08:00', '17:00', 60, 540,  0,   0, 60, 120, 240, 180, 120, 0);`,
        args: [],
      },
      {
        sql: "UPDATE setting_gex_system SET value = 'false' WHERE key = 'geofence_enabled';",
        args: [],
      },
      {
        sql: "UPDATE setting_gex_system SET value = '60' WHERE key = 'anti_double_scan_seconds';",
        args: [],
      },
      {
        sql: `INSERT INTO setting_gex_system (key, value)
              VALUES ('batas_multi_scan_menit', '5')
              ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
        args: [],
      },
    ],
    "write",
  );
  await insertEmployee();
});

afterAll(async () => {
  client.close();
  await Bun.sleep(50);
  try {
    rmSync(testDirectory, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "EBUSY"
    ) {
      throw error;
    }
  }
});

async function insertEmployee(
  input: {
    id?: string;
    code?: string;
    token?: string;
    shift?: number;
    status?: string;
    name?: string;
  } = {},
) {
  await client.execute({
    sql: `INSERT INTO master_data (
            id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif,
            token_absensi, status_backup
          ) VALUES (?, ?, ?, 'Produksi', ?, ?, ?, 'NORMAL');`,
    args: [
      input.id ?? EMPLOYEE.id,
      input.code ?? EMPLOYEE.code,
      input.name ?? "Karyawan Web",
      input.shift ?? 1,
      input.status ?? "Aktif",
      input.token ?? EMPLOYEE.token,
    ],
  });
}

function jakarta(date: string, time: string) {
  return `${date}T${time}:00+07:00`;
}

async function scanAt(waktuScan: string, payload: Partial<ScanPayload> = {}) {
  return processWebAttendanceScan(
    client,
    {
      qrText: `${EMPLOYEE.id}|${EMPLOYEE.token}`,
      sumberScan: "Scanner",
      kodeOperator: "OP_WEB",
      ...payload,
    },
    { waktuScan },
  );
}

async function tableCount(table: "log_scan" | "absensi_harian") {
  const result = await client.execute(
    `SELECT COUNT(*) AS count FROM ${table};`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

describe("integrasi Web mesin aturan scan", () => {
  test("scan masuk berhasil menulis LOG_SCAN dan ABSENSI_HARIAN dalam timezone Jakarta", async () => {
    const result = await scanAt(jakarta("2026-08-12", "06:30"));
    const attendance = await client.execute(
      "SELECT * FROM absensi_harian LIMIT 1;",
    );
    const log = await client.execute("SELECT * FROM log_scan LIMIT 1;");

    expect(result).toMatchObject({
      sukses: true,
      status: "Berhasil",
      jenisScan: "Masuk",
      keterangan: "Datang Lebih Awal",
      menitDatangAwal: 30,
    });
    expect(attendance.rows[0]).toMatchObject({
      tanggal: "2026-08-12",
      jam_masuk: "2026-08-12 06:30:00",
      status_absen: "Belum Pulang",
      sumber: "Scanner",
    });
    expect(log.rows[0]).toMatchObject({
      tanggal_kerja: "2026-08-12",
      jam_scan: "06:30:00",
      status_proses: "Berhasil",
    });
  });

  test("scan waktu ditolak hanya menulis LOG_SCAN", async () => {
    // Shift Pagi 07:00, batas tepat waktu 15, awal absen 60: dibuka 05:45.
    const result = await scanAt(jakarta("2026-08-12", "05:44"));

    expect(result).toMatchObject({ sukses: false, status: "Ditolak" });
    expect(await tableCount("log_scan")).toBe(1);
    expect(await tableCount("absensi_harian")).toBe(0);
    const log = await client.execute("SELECT * FROM log_scan LIMIT 1;");
    expect(log.rows[0]).toMatchObject({
      jenis_scan: "Masuk Ditolak - Terlalu Awal",
      status_proses: "Ditolak",
    });
  });

  test("identitas yang diketahui tetap dilog saat token ditolak", async () => {
    const result = await scanAt(jakarta("2026-08-12", "07:00"), {
      qrText: `${EMPLOYEE.id}|TOKEN-SALAH`,
    });

    expect(result.sukses).toBe(false);
    expect(await tableCount("log_scan")).toBe(1);
    expect(await tableCount("absensi_harian")).toBe(0);
    const log = await client.execute("SELECT * FROM log_scan LIMIT 1;");
    expect(log.rows[0]?.id_karyawan).toBe(EMPLOYEE.id);
  });

  test("status nonaktif tetap ditolak dan dicatat tanpa membuat absensi", async () => {
    await client.execute({
      sql: "UPDATE master_data SET status_aktif = 'Nonaktif' WHERE id_unik = ?;",
      args: [EMPLOYEE.id],
    });

    const result = await scanAt(jakarta("2026-08-12", "07:00"));
    expect(result).toMatchObject({ sukses: false, status: "Ditolak" });
    expect(result.catatanSistem).toBe("Karyawan berstatus nonaktif");
    expect(await tableCount("log_scan")).toBe(1);
    expect(await tableCount("absensi_harian")).toBe(0);
  });

  test("cooldown scanner ditolak sebelum menjadi multi-scan", async () => {
    await scanAt(jakarta("2026-08-12", "07:00"));
    const result = await scanAt("2026-08-12T07:00:30+07:00");
    const attendance = await client.execute(
      "SELECT jam_pulang FROM absensi_harian LIMIT 1;",
    );

    expect(result).toMatchObject({
      sukses: false,
      status: "Ditolak",
      jenisScan: "Scan Ditolak",
    });
    expect(result.catatanSistem).toContain("masa cooldown");
    expect(attendance.rows[0]?.jam_pulang).toBe("");
  });

  test("scan kedua dalam batas multi-scan tidak menjadi pulang", async () => {
    await scanAt(jakarta("2026-08-12", "07:00"));
    const result = await scanAt(jakarta("2026-08-12", "07:03"));
    const attendance = await client.execute(
      "SELECT jam_pulang, status_absen FROM absensi_harian LIMIT 1;",
    );

    expect(result).toMatchObject({
      sukses: false,
      status: "Ditolak",
      jenisScan: "Multi Scan Ditolak",
    });
    expect(attendance.rows[0]).toMatchObject({
      jam_pulang: "",
      status_absen: "Belum Pulang",
    });
    expect(await tableCount("log_scan")).toBe(2);
  });

  test("pulang normal memperbarui satu sesi dan menghitung menit kerja", async () => {
    await scanAt(jakarta("2026-08-12", "07:00"));
    const result = await scanAt(jakarta("2026-08-12", "15:00"));
    const attendance = await client.execute(
      "SELECT * FROM absensi_harian LIMIT 1;",
    );

    expect(result).toMatchObject({
      sukses: true,
      jenisScan: "Pulang",
      keterangan: "Pulang Normal",
      jamKerja: 420,
      lembur: 0,
      jamKerjaKurang: 0,
    });
    expect(await tableCount("absensi_harian")).toBe(1);
    expect(attendance.rows[0]).toMatchObject({
      jam_pulang: "2026-08-12 15:00:00",
      status_absen: "Lengkap",
      jam_kerja: 420,
    });
  });

  test("pulang tanpa masuk membuat Perlu Verifikasi", async () => {
    const result = await scanAt(jakarta("2026-08-12", "15:30"));
    const attendance = await client.execute(
      "SELECT * FROM absensi_harian LIMIT 1;",
    );

    expect(result).toMatchObject({
      sukses: true,
      status: "Perlu Verifikasi",
      jenisScan: "Pulang",
    });
    expect(attendance.rows[0]).toMatchObject({
      jam_masuk: "",
      jam_pulang: "2026-08-12 15:30:00",
      status_absen: "Perlu Verifikasi",
    });
  });

  test("shift malam sebelum dan setelah tengah malam memakai satu tanggal kerja", async () => {
    await client.execute({
      sql: "UPDATE master_data SET id_shift = 3 WHERE id_unik = ?;",
      args: [EMPLOYEE.id],
    });
    const masuk = await scanAt(jakarta("2026-08-12", "23:00"));
    const pulang = await scanAt(jakarta("2026-08-13", "07:00"));
    const attendance = await client.execute(
      "SELECT * FROM absensi_harian LIMIT 1;",
    );

    expect(masuk.idSesi).toBe(pulang.idSesi);
    expect(attendance.rows[0]).toMatchObject({
      tanggal: "2026-08-12",
      jam_masuk: "2026-08-12 23:00:00",
      jam_pulang: "2026-08-13 07:00:00",
      status_absen: "Lengkap",
    });
  });

  test("shift malam scan masuk setelah tengah malam (00:02) dalam toleransi keterlambatan diterima dan pulang normal menyatu ke sesi H-1", async () => {
    await client.execute({
      sql: "UPDATE master_data SET id_shift = 3 WHERE id_unik = ?;",
      args: [EMPLOYEE.id],
    });
    // Update shift 3 toleransi to 120 minutes (2 hours)
    await client.execute({
      sql: "UPDATE tbl_shift SET toleransi_masuk_menit = 120 WHERE id_shift = 3;",
      args: [],
    });

    const masuk = await scanAt(jakarta("2026-08-13", "00:02"));
    expect(masuk).toMatchObject({
      sukses: true,
      jenisScan: "Masuk",
      status: "Berhasil",
      keterangan: "Terlambat",
      // Terlambat diukur dari jam masuk 23:00, bukan dari 23:15.
      menitTerlambat: 62,
    });

    const pulang = await scanAt(jakarta("2026-08-13", "07:00"));
    expect(pulang).toMatchObject({
      sukses: true,
      jenisScan: "Pulang",
      status: "Berhasil",
    });
    expect(masuk.idSesi).toBe(pulang.idSesi);

    const attendance = await client.execute(
      "SELECT * FROM absensi_harian LIMIT 1;",
    );
    expect(attendance.rows[0]).toMatchObject({
      tanggal: "2026-08-12",
      jam_masuk: "2026-08-13 00:02:00",
      jam_pulang: "2026-08-13 07:00:00",
      status_absen: "Lengkap",
    });
  });

  test("shift fleksibel menerima satu masuk dan satu pulang tanpa keterlambatan reguler", async () => {
    await client.execute({
      sql: "UPDATE master_data SET id_shift = 4 WHERE id_unik = ?;",
      args: [EMPLOYEE.id],
    });

    const masuk = await scanAt(jakarta("2026-08-12", "13:00"));
    const pulang = await scanAt(jakarta("2026-08-12", "17:00"));
    const attendance = await client.execute(
      "SELECT * FROM absensi_harian LIMIT 1;",
    );

    expect(masuk).toMatchObject({
      sukses: true,
      jenisScan: "Masuk",
      keterangan: "Fleksibel",
      menitTerlambat: 0,
    });
    expect(pulang).toMatchObject({
      sukses: true,
      jenisScan: "Pulang",
      keterangan: "Fleksibel",
      jamKerja: 240,
      lembur: 0,
      jamKerjaKurang: 0,
    });
    expect(attendance.rows[0]).toMatchObject({
      status_absen: "Lengkap",
      jam_kerja: 240,
    });
  });
});

describe("notifikasi wali dari scanner Web", () => {
  const SISWA = { id: "SIS_WEB_001", token: "TOKEN-SIS-001" };

  async function siapkanSiswa(sakelarMasuk: "true" | "false") {
    await client.batch(
      [
        "DELETE FROM notifikasi_wa;",
        "DELETE FROM siswa_data;",
        {
          // Ejaan huruf besar dari alur akademik, yang dulu lolos dari
          // perbandingan mentah `= 'Siswa'`.
          sql: `INSERT INTO master_data (
                  id_unik, kode_karyawan, nama, divisi, id_shift, status_aktif,
                  token_absensi, status_backup, jenis_personil
                ) VALUES (?, 'NIS001', 'Siswa Web', 'X-1', 1, 'Aktif', ?, 'NORMAL', 'SISWA');`,
          args: [SISWA.id, SISWA.token],
        },
        {
          sql: `INSERT INTO siswa_data (
                  id_siswa, nama_lengkap, id_rombel, no_whatsapp_wali,
                  angkatan, created_at, updated_at
                ) VALUES (?, 'Siswa Web', 'R-X1', '081234567890', 2026, '', '');`,
          args: [SISWA.id],
        },
        {
          sql: `INSERT INTO setting_gex_system (key, value) VALUES ('wa_notify_scan_masuk', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
          args: [sakelarMasuk],
        },
      ],
      "write",
    );
  }

  async function antrean() {
    return (
      await client.execute(
        "SELECT jenis, dedupe_key, id_siswa, tujuan_nomor, status FROM notifikasi_wa;",
      )
    ).rows;
  }

  test("scan masuk siswa mengantre satu pesan ke nomor wali", async () => {
    await siapkanSiswa("true");
    const hasil = await scanAt(jakarta("2026-08-12", "06:30"), {
      qrText: `${SISWA.id}|${SISWA.token}`,
    });
    expect(hasil.sukses).toBe(true);
    expect(await antrean()).toEqual([
      expect.objectContaining({
        jenis: "scan_masuk",
        dedupe_key: `scan:${hasil.idSesi}:scan_masuk`,
        id_siswa: SISWA.id,
        tujuan_nomor: "+6281234567890",
        status: "Menunggu",
      }),
    ]);

    // Pegawai tidak punya wali, jadi scan-nya tidak pernah mengantre.
    await scanAt(jakarta("2026-08-12", "06:31"));
    expect(await antrean()).toHaveLength(1);
  });

  test("sakelar mati berarti tidak ada antrean", async () => {
    await siapkanSiswa("false");
    const hasil = await scanAt(jakarta("2026-08-12", "06:30"), {
      qrText: `${SISWA.id}|${SISWA.token}`,
    });
    expect(hasil.sukses).toBe(true);
    expect(await antrean()).toHaveLength(0);
  });

  test("pesan memakai NISN, bukan id; foto hanya untuk token yang cocok", async () => {
    await siapkanSiswa("false");
    await client.batch(
      [
        "DELETE FROM personil_foto;",
        {
          sql: "UPDATE siswa_data SET nisn = '0012345678' WHERE id_siswa = ?;",
          args: [SISWA.id],
        },
        {
          sql: `INSERT INTO personil_foto (id_unik, foto_mime, foto_base64, updated_at)
                VALUES (?, 'image/jpeg', 'QUJD', '');`,
          args: [SISWA.id],
        },
      ],
      "write",
    );

    const hasil = await scanAt(jakarta("2026-08-12", "06:30"), {
      qrText: `${SISWA.id}|${SISWA.token}`,
    });
    expect(hasil.pesan).toContain("Siswa Web (NISN 0012345678) berhasil");
    expect(hasil.pesan).not.toContain(SISWA.id);
    expect(hasil.fotoPersonil).toBe("data:image/jpeg;base64,QUJD");

    const palsu = await scanAt(jakarta("2026-08-12", "06:31"), {
      qrText: `${SISWA.id}|TOKEN-SALAH`,
    });
    expect(palsu.sukses).toBe(false);
    expect(palsu.fotoPersonil).toBeUndefined();

    // Pegawai tanpa NISN: nama saja, tanpa tanda kurung.
    const pegawai = await scanAt(jakarta("2026-08-12", "06:32"));
    expect(pegawai.pesan).not.toContain("(");

    await client.execute({
      sql: "UPDATE personil_foto SET foto_mime = 'text/html' WHERE id_unik = ?;",
      args: [SISWA.id],
    });
    const mimeAsing = await scanAt(jakarta("2026-08-12", "06:33"), {
      qrText: `${SISWA.id}|${SISWA.token}`,
    });
    expect(mimeAsing.fotoPersonil).toBeUndefined();
  });
});

describe("guard dan konsistensi integrasi Web", () => {
  test("geofence tetap menolak, melog, dan tidak membuat absensi", async () => {
    await client.batch(
      [
        `INSERT INTO setting_gex_system (key, value) VALUES ('geofence_enabled', 'true')
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
        `INSERT INTO setting_gex_system (key, value) VALUES ('lat_kantor', '-6.2')
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
        `INSERT INTO setting_gex_system (key, value) VALUES ('lng_kantor', '106.8')
         ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
      ],
      "write",
    );

    const result = await scanAt(jakarta("2026-08-12", "07:00"));
    expect(result.sukses).toBe(false);
    expect(result.catatanSistem).toBe("GPS Tidak Terdeteksi");
    expect(await tableCount("log_scan")).toBe(1);
    expect(await tableCount("absensi_harian")).toBe(0);
  });

  test("Koreksi Admin tidak ditimpa scanner (proteksi per kolom)", async () => {
    const first = await scanAt(jakarta("2026-08-12", "07:00"));
    await client.execute({
      sql: `UPDATE absensi_harian SET sumber = 'Koreksi Admin',
            jam_pulang = '2026-08-12 15:00:00',
            status_absen = 'Lengkap',
            keterangan = 'Koreksi manual' WHERE id_sesi = ?;`,
      args: [first.idSesi ?? ""],
    });

    const result = await scanAt(jakarta("2026-08-12", "16:00"));
    const attendance = await client.execute({
      sql: "SELECT * FROM absensi_harian WHERE id_sesi = ?;",
      args: [first.idSesi ?? ""],
    });

    expect(result).toMatchObject({ sukses: false, status: "Ditolak" });
    expect(attendance.rows[0]).toMatchObject({
      sumber: "Koreksi Admin",
      keterangan: "Koreksi manual",
      jam_pulang: "2026-08-12 15:00:00",
    });
    expect(await tableCount("log_scan")).toBe(2);
  });

  test("Koreksi Admin hanya pada jam masuk masih mengizinkan scan pulang", async () => {
    const first = await scanAt(jakarta("2026-08-12", "07:00"));
    await client.execute({
      sql: `UPDATE absensi_harian SET sumber = 'Koreksi Admin',
            keterangan = 'Lupa Absen Masuk' WHERE id_sesi = ?;`,
      args: [first.idSesi ?? ""],
    });

    const result = await scanAt(jakarta("2026-08-12", "15:00"));
    const attendance = await client.execute({
      sql: "SELECT * FROM absensi_harian WHERE id_sesi = ?;",
      args: [first.idSesi ?? ""],
    });

    expect(result).toMatchObject({ sukses: true, status: "Berhasil" });
    expect(attendance.rows[0]).toMatchObject({
      sumber: "Koreksi Admin",
      jam_masuk: "2026-08-12 07:00:00",
      jam_pulang: "2026-08-12 15:00:00",
    });
  });

  test("penugasan backup memakai shift efektif dan ID referensi", async () => {
    await insertEmployee({
      id: "EMP_ASAL",
      code: "KW_ASAL",
      token: "TOKEN-ASAL",
      name: "Karyawan Asal",
    });
    await client.execute({
      sql: `INSERT INTO backup_karyawan (
              id_backup, tanggal_tugas, id_karyawan_asal, nama_karyawan_asal,
              divisi_asal, id_shift_asal, id_karyawan_pengganti,
              nama_karyawan_pengganti, divisi_pengganti,
              id_shift_normal_pengganti, id_shift_backup, alasan_backup,
              status_tugas, kode_operator, waktu_input
            ) VALUES (
              'BKP-WEB-01', '2026-08-12', 'EMP_ASAL', 'Karyawan Asal',
              'Produksi', 1, ?, 'Karyawan Web', 'Produksi', 1, 2,
              'Pengganti tes', 'Aktif', 'OP_WEB', '2026-08-12 06:00:00'
            );`,
      args: [EMPLOYEE.id],
    });

    const result = await scanAt(jakarta("2026-08-12", "15:00"));
    const log = await client.execute("SELECT * FROM log_scan LIMIT 1;");
    const attendance = await client.execute(
      "SELECT * FROM absensi_harian LIMIT 1;",
    );

    expect(result).toMatchObject({
      sukses: true,
      shiftEfektif: 2,
      modeTugas: "PENGGANTI",
      idSesi: `BKP-WEB-01-PENGGANTI-${EMPLOYEE.id}`,
    });
    expect(log.rows[0]?.id_referensi).toBe("BKP-WEB-01");
    expect(attendance.rows[0]).toMatchObject({
      id_shift: 2,
      id_backup: "BKP-WEB-01",
      id_karyawan_asal: "EMP_ASAL",
    });
  });

  test("pengganti shift 2 yang mem-backup shift 1 bisa lanjut masuk shift 2 setelah pulang backup", async () => {
    await insertEmployee({
      id: "EMP_SHIFT1",
      code: "KW_S1",
      token: "TOKEN-S1",
      shift: 1,
      name: "Karyawan Shift 1",
    });
    await insertEmployee({
      id: "EMP_SHIFT2",
      code: "KW_S2",
      token: "TOKEN-S2",
      shift: 2,
      name: "Karyawan Shift 2",
    });
    await client.execute({
      sql: `INSERT INTO backup_karyawan (
              id_backup, tanggal_tugas, id_karyawan_asal, nama_karyawan_asal,
              divisi_asal, id_shift_asal, id_karyawan_pengganti,
              nama_karyawan_pengganti, divisi_pengganti,
              id_shift_normal_pengganti, id_shift_backup, alasan_backup,
              status_tugas, kode_operator, waktu_input
            ) VALUES (
              'BKP-S1-TO-S2', '2026-08-12', 'EMP_SHIFT1', 'Karyawan Shift 1',
              'Produksi', 1, 'EMP_SHIFT2', 'Karyawan Shift 2', 'Produksi', 2, 1,
              'Backup shift pagi', 'Aktif', 'OP_WEB', '2026-08-12 06:00:00'
            );`,
      args: [],
    });

    const scanB = (time: string) =>
      scanAt(jakarta("2026-08-12", time), { qrText: "EMP_SHIFT2|TOKEN-S2" });

    const inBackup = await scanB("07:00");
    expect(inBackup).toMatchObject({
      sukses: true,
      jenisScan: "Masuk",
      modeTugas: "PENGGANTI",
      shiftEfektif: 1,
      idSesi: "BKP-S1-TO-S2-PENGGANTI-EMP_SHIFT2",
    });

    const outBackup = await scanB("15:00");
    expect(outBackup).toMatchObject({
      sukses: true,
      jenisScan: "Pulang",
      modeTugas: "PENGGANTI",
      shiftEfektif: 1,
      idSesi: "BKP-S1-TO-S2-PENGGANTI-EMP_SHIFT2",
    });

    const inNormal = await scanB("15:02");
    expect(inNormal).toMatchObject({
      sukses: true,
      jenisScan: "Masuk",
      modeTugas: "NORMAL",
      shiftEfektif: 2,
      idSesi: "NORMAL-20260812-EMP_SHIFT2-2",
    });

    const outNormal = await scanB("23:00");
    expect(outNormal).toMatchObject({
      sukses: true,
      jenisScan: "Pulang",
      modeTugas: "NORMAL",
      shiftEfektif: 2,
      idSesi: "NORMAL-20260812-EMP_SHIFT2-2",
    });

    const afterDone = await scanB("23:02");
    expect(afterDone.sukses).toBe(false);
    expect(afterDone.pesan).toContain("Scan pulang sudah tercatat");

    const rows = await client.execute({
      sql: "SELECT id_sesi, mode_tugas, id_shift, status_absen FROM absensi_harian WHERE id_karyawan = 'EMP_SHIFT2' ORDER BY id_shift ASC;",
      args: [],
    });
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[0]).toMatchObject({
      mode_tugas: "PENGGANTI",
      id_shift: 1,
      status_absen: "Lengkap",
    });
    expect(rows.rows[1]).toMatchObject({
      mode_tugas: "NORMAL",
      id_shift: 2,
      status_absen: "Lengkap",
    });
  });

  test("karyawan shift 1 yang mem-backup shift 2 bisa jalani shift 1 dulu lalu lanjut backup shift 2", async () => {
    await insertEmployee({
      id: "EMP_ASAL_S2",
      code: "KW_AS2",
      token: "TOKEN-AS2",
      shift: 2,
      name: "Karyawan Asal S2",
    });
    await client.execute({
      sql: `INSERT INTO backup_karyawan (
              id_backup, tanggal_tugas, id_karyawan_asal, nama_karyawan_asal,
              divisi_asal, id_shift_asal, id_karyawan_pengganti,
              nama_karyawan_pengganti, divisi_pengganti,
              id_shift_normal_pengganti, id_shift_backup, alasan_backup,
              status_tugas, kode_operator, waktu_input
            ) VALUES (
              'BKP-S2-BY-S1', '2026-08-12', 'EMP_ASAL_S2', 'Karyawan Asal S2',
              'Produksi', 2, ?, 'Karyawan Web', 'Produksi', 1, 2,
              'Backup shift siang', 'Aktif', 'OP_WEB', '2026-08-12 06:00:00'
            );`,
      args: [EMPLOYEE.id],
    });

    const inNormal = await scanAt(jakarta("2026-08-12", "07:00"));
    expect(inNormal).toMatchObject({
      sukses: true,
      jenisScan: "Masuk",
      modeTugas: "NORMAL",
      shiftEfektif: 1,
      idSesi: `NORMAL-20260812-${EMPLOYEE.id}-1`,
    });

    const outNormal = await scanAt(jakarta("2026-08-12", "15:00"));
    expect(outNormal).toMatchObject({
      sukses: true,
      jenisScan: "Pulang",
      modeTugas: "NORMAL",
      shiftEfektif: 1,
      idSesi: `NORMAL-20260812-${EMPLOYEE.id}-1`,
    });

    const inBackup = await scanAt(jakarta("2026-08-12", "15:02"));
    expect(inBackup).toMatchObject({
      sukses: true,
      jenisScan: "Masuk",
      modeTugas: "PENGGANTI",
      shiftEfektif: 2,
      idSesi: `BKP-S2-BY-S1-PENGGANTI-${EMPLOYEE.id}`,
    });

    const outBackup = await scanAt(jakarta("2026-08-12", "23:00"));
    expect(outBackup).toMatchObject({
      sukses: true,
      jenisScan: "Pulang",
      modeTugas: "PENGGANTI",
      shiftEfektif: 2,
      idSesi: `BKP-S2-BY-S1-PENGGANTI-${EMPLOYEE.id}`,
    });

    const rows = await client.execute({
      sql: "SELECT mode_tugas, id_shift, status_absen FROM absensi_harian WHERE id_karyawan = ? ORDER BY id_shift ASC;",
      args: [EMPLOYEE.id],
    });
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[0]).toMatchObject({
      mode_tugas: "NORMAL",
      id_shift: 1,
      status_absen: "Lengkap",
    });
    expect(rows.rows[1]).toMatchObject({
      mode_tugas: "PENGGANTI",
      id_shift: 2,
      status_absen: "Lengkap",
    });
  });

  test("backup shift sama yang sudah pulang menolak scan ulang tanpa membuat baris normal hantu", async () => {
    await insertEmployee({
      id: "EMP_ASAL_S1",
      code: "KW_AS1",
      token: "TOKEN-AS1",
      shift: 1,
      name: "Karyawan Asal S1",
    });
    await client.execute({
      sql: `INSERT INTO backup_karyawan (
              id_backup, tanggal_tugas, id_karyawan_asal, nama_karyawan_asal,
              divisi_asal, id_shift_asal, id_karyawan_pengganti,
              nama_karyawan_pengganti, divisi_pengganti,
              id_shift_normal_pengganti, id_shift_backup, alasan_backup,
              status_tugas, kode_operator, waktu_input
            ) VALUES (
              'BKP-SAME-S1', '2026-08-12', 'EMP_ASAL_S1', 'Karyawan Asal S1',
              'Produksi', 1, ?, 'Karyawan Web', 'Produksi', 1, 1,
              'Backup shift sama', 'Aktif', 'OP_WEB', '2026-08-12 06:00:00'
            );`,
      args: [EMPLOYEE.id],
    });

    expect((await scanAt(jakarta("2026-08-12", "07:00"))).modeTugas).toBe(
      "PENGGANTI",
    );
    expect((await scanAt(jakarta("2026-08-12", "15:00"))).jenisScan).toBe(
      "Pulang",
    );

    const ulang = await scanAt(jakarta("2026-08-12", "15:02"));
    expect(ulang.sukses).toBe(false);
    expect(ulang.pesan).toContain("Scan pulang sudah tercatat");
    expect(await tableCount("absensi_harian")).toBe(1);
  });

  test("kegagalan ABSENSI_HARIAN menggulung balik LOG_SCAN", async () => {
    await client.execute(`
      CREATE TRIGGER test_fail_attendance
      BEFORE INSERT ON absensi_harian
      BEGIN
        SELECT RAISE(ABORT, 'simulasi attendance gagal');
      END;
    `);

    await expect(scanAt(jakarta("2026-08-12", "07:00"))).rejects.toThrow(
      "simulasi attendance gagal",
    );
    expect(await tableCount("absensi_harian")).toBe(0);
    expect(await tableCount("log_scan")).toBe(0);
  });

  test("multi-sesi dibaca dari shift ASAL karyawan (cermin scanner.rs)", async () => {
    // Shift 1: 07:00 - 15:00 (asal, multi-sesi), Shift 2: 15:00 - 23:00.
    // Flagnya di shift asal, bukan di shift tujuan (keputusan 2026-11-18).
    await client.batch(
      [
        "UPDATE tbl_shift SET izinkan_multi_sesi = 0, shift_lanjutan_id = 0;",
        "UPDATE tbl_shift SET izinkan_multi_sesi = 1 WHERE id_shift = 1;",
      ],
      "write",
    );

    // 1. Scan Masuk Shift 1
    const in1 = await scanAt(jakarta("2026-08-12", "07:00"));
    expect(in1.sukses).toBe(true);
    expect(in1.shiftEfektif).toBe(1);

    // 2. Scan Pulang Shift 1
    const out1 = await scanAt(jakarta("2026-08-12", "15:00"));
    expect(out1.sukses).toBe(true);
    expect(out1.shiftEfektif).toBe(1);

    // 3. Scan Masuk Shift 2 (Auto Multi-Sesi)
    const in2 = await scanAt(jakarta("2026-08-12", "15:02"));
    expect(in2.sukses).toBe(true);
    expect(in2.shiftEfektif).toBe(2);
    expect(in2.idSesi).toBe(`NORMAL-20260812-${EMPLOYEE.id}-2`);

    // Sesi lanjutan berlaku hari itu saja: shift tetap karyawan tidak pindah,
    // jadi esok paginya scan masuk shift 1 lagi, bukan ditolak "Terlalu Awal".
    const shiftTetap = await client.execute({
      sql: "SELECT id_shift FROM master_data WHERE id_unik = ?;",
      args: [EMPLOYEE.id],
    });
    expect(Number(shiftTetap.rows[0]?.id_shift)).toBe(1);
    const besok = await scanAt(jakarta("2026-08-13", "07:00"));
    expect(besok.sukses).toBe(true);
    expect(besok.shiftEfektif).toBe(1);
  });

  test("scan pertama di jendela shift lanjutan yang ditunjuk masuk ke shift itu", async () => {
    await client.batch(
      [
        "UPDATE tbl_shift SET izinkan_multi_sesi = 0, shift_lanjutan_id = 0;",
        "UPDATE tbl_shift SET izinkan_multi_sesi = 1, shift_lanjutan_id = 2 WHERE id_shift = 1;",
      ],
      "write",
    );
    // Hari itu hanya masuk shift siang.
    const masuk = await scanAt(jakarta("2026-08-14", "15:00"));
    expect(masuk.sukses).toBe(true);
    expect(masuk.shiftEfektif).toBe(2);
    expect(masuk.idSesi).toBe(`NORMAL-20260814-${EMPLOYEE.id}-2`);
  });

  test("scan ulang setelah pulang ditolak aman jika shift target izinkan_multi_sesi = 0", async () => {
    // Pastikan semua shift izinkan_multi_sesi = 0
    await client.execute("UPDATE tbl_shift SET izinkan_multi_sesi = 0;");

    // 1. Scan Masuk Shift 1
    await scanAt(jakarta("2026-08-12", "07:00"));
    // 2. Scan Pulang Shift 1
    await scanAt(jakarta("2026-08-12", "15:00"));

    // 3. Scan Ulang tidak sengaja jam 15:02 (bukan multi-sesi)
    const res = await scanAt(jakarta("2026-08-12", "15:02"));
    expect(res.sukses).toBe(false);
    expect(res.pesan).toContain("Scan pulang sudah tercatat");
  });
});

describe("verifikasi wajah 1:1 (cermin scanner.rs)", () => {
  // Vektor kembar dengan `face-match.test.ts`: skor 0.0118 berasal dari sana.
  const vektor = (seed: number, mod: number, offset: number) =>
    quantizeFaceVector(
      Array.from({ length: 1024 }, (_, i) => ((i * seed) % mod) - offset),
    ) as string;
  const pemilik = vektor(37, 251, 125);
  const orangLain = vektor(53, 241, 120);

  async function siapkan(mode: "pantau" | "tolak") {
    await client.batch(
      [
        "DELETE FROM personil_wajah;",
        "DELETE FROM absensi_foto;",
        ...[
          ["scan_photo_enabled", "true"],
          ["scan_face_verify_enabled", "true"],
          ["scan_face_mode", mode],
          ["scan_face_threshold", "0.55"],
        ].map(([key, value]) => ({
          sql: `INSERT INTO setting_gex_system (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
          args: [key, value],
        })),
        {
          sql: `INSERT INTO personil_wajah (id_unik, model, vektor, jumlah_sampel, sumber)
                VALUES (?, ?, ?, 3, 'kamera');`,
          args: [EMPLOYEE.id, FACE_MODEL_ID, pemilik],
        },
      ],
      "write",
    );
  }

  function scanWajah(wajahVektor: string | undefined) {
    return processWebAttendanceScan(
      client,
      {
        qrText: `${EMPLOYEE.id}|${EMPLOYEE.token}`,
        sumberScan: "Scanner",
        kodeOperator: "OP_WEB",
        fotoBase64: "AAAA",
        fotoMime: "image/jpeg",
        wajahModel: wajahVektor ? FACE_MODEL_ID : undefined,
        wajahVektor,
      },
      {
        waktuScan: jakarta("2026-08-12", "06:30"),
        policy: { requirePhoto: true },
      },
    );
  }

  async function vonisTersimpan() {
    const result = await client.execute(
      "SELECT wajah_vonis, wajah_skor FROM absensi_foto LIMIT 1;",
    );
    return result.rows[0];
  }

  afterAll(async () => {
    await client.execute(
      "DELETE FROM setting_gex_system WHERE key LIKE 'scan_face_%' OR key = 'scan_photo_enabled';",
    );
  });

  test("mode tolak: wajah orang lain ditolak, hanya LOG_SCAN yang tertulis", async () => {
    await siapkan("tolak");
    const result = await scanWajah(orangLain);
    expect(result).toMatchObject({ sukses: false, status: "Ditolak" });
    expect(await tableCount("absensi_harian")).toBe(0);
    const log = await client.execute(
      "SELECT catatan_sistem FROM log_scan LIMIT 1;",
    );
    expect(String(log.rows[0]?.catatan_sistem ?? "")).toContain(
      "Wajah tidak cocok",
    );
  });

  test("mode pantau: wajah orang lain diterima dan ditandai Tidak Cocok", async () => {
    await siapkan("pantau");
    const result = await scanWajah(orangLain);
    expect(result.sukses).toBe(true);
    expect(await vonisTersimpan()).toMatchObject({
      wajah_vonis: "Tidak Cocok",
      wajah_skor: 0.0118,
    });
  });

  test("pemilik kartu cocok; tanpa vektor tetap diterima sebagai Tidak Diperiksa", async () => {
    await siapkan("tolak");
    expect((await scanWajah(pemilik)).sukses).toBe(true);
    expect(await vonisTersimpan()).toMatchObject({ wajah_vonis: "Cocok" });

    await client.batch([
      "DELETE FROM absensi_harian;",
      "DELETE FROM log_scan;",
    ]);
    await siapkan("tolak");
    expect((await scanWajah(undefined)).sukses).toBe(true);
    expect(await vonisTersimpan()).toMatchObject({
      wajah_vonis: "Tidak Diperiksa",
      wajah_skor: null,
    });
  });
});

describe("jam pulang khusus hari ujian (attendance-processor)", () => {
  test("scan masuk 07:00 dan pulang 12:05 (jam pulang khusus 12:00) atau 14:00 -> Pulang Normal tanpa kurang/lembur palsu", async () => {
    try {
      await client.execute({
        sql: `INSERT INTO setting_gex_system (key, value) VALUES ('kalender_hari_khusus', ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
        args: [
          JSON.stringify([
            {
              id: "hk_ujian_scan",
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

      const masuk = await processWebAttendanceScan(
        client,
        { qrText: `${EMPLOYEE.id}|${EMPLOYEE.token}`, sumberScan: "Scanner" },
        { waktuScan: "2026-12-01T07:00:00+07:00" },
      );
      expect(masuk.sukses).toBe(true);

      const pulangCepat = await processWebAttendanceScan(
        client,
        { qrText: `${EMPLOYEE.id}|${EMPLOYEE.token}`, sumberScan: "Scanner" },
        { waktuScan: "2026-12-01T12:05:00+07:00" },
      );
      expect(pulangCepat.sukses).toBe(true);

      const row1 = (
        await client.execute(
          `SELECT keterangan, jam_kerja_kurang, lembur FROM absensi_harian WHERE id_karyawan = '${EMPLOYEE.id}' AND tanggal = '2026-12-01' LIMIT 1;`,
        )
      ).rows[0];
      expect(String(row1?.keterangan ?? "")).toBe("Pulang Normal");
      expect(Number(row1?.jam_kerja_kurang ?? -1)).toBe(0);
      expect(Number(row1?.lembur ?? -1)).toBe(0);

      // Uji pulang sore (14:00) di hari ujian -> tetap Pulang Normal, tidak ditolak dan tidak jadi lembur palsu
      await client.batch([
        "DELETE FROM absensi_harian;",
        "DELETE FROM log_scan;",
      ]);
      await processWebAttendanceScan(
        client,
        { qrText: `${EMPLOYEE.id}|${EMPLOYEE.token}`, sumberScan: "Scanner" },
        { waktuScan: "2026-12-01T07:00:00+07:00" },
      );
      const pulangSore = await processWebAttendanceScan(
        client,
        { qrText: `${EMPLOYEE.id}|${EMPLOYEE.token}`, sumberScan: "Scanner" },
        { waktuScan: "2026-12-01T14:00:00+07:00" },
      );
      expect(pulangSore.sukses).toBe(true);
      const row2 = (
        await client.execute(
          `SELECT keterangan, jam_kerja_kurang, lembur FROM absensi_harian WHERE id_karyawan = '${EMPLOYEE.id}' AND tanggal = '2026-12-01' LIMIT 1;`,
        )
      ).rows[0];
      expect(String(row2?.keterangan ?? "")).toBe("Pulang Normal");
      expect(Number(row2?.jam_kerja_kurang ?? -1)).toBe(0);
      expect(Number(row2?.lembur ?? -1)).toBe(0);
    } finally {
      await client.execute(
        "DELETE FROM setting_gex_system WHERE key = 'kalender_hari_khusus';",
      );
    }
  });
});
