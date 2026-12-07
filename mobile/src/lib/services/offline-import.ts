import "server-only";

import { randomUUID } from "node:crypto";
import type { InValue, Transaction } from "@libsql/client";
import {
  aturanShiftDariBaris,
  diDalamJendelaScanMasuk,
  formatTanggalOperasional,
  hitungUlangAbsensiDariJam,
  isShiftFleksibel,
  normalizeDate,
  parseTimeToMinutes,
  terapkanJamPulangKhusus,
} from "@/lib/attendance/time-policy";
import { db, ensureDbInitialized } from "@/lib/db";
import {
  bacaDaftarHariKhususDb,
  cekPersonilSiswaDb,
} from "@/lib/services/hari-khusus";
import {
  MAX_WALI_NOTIFICATIONS_PER_IMPORT,
  queueWaliNotification,
} from "@/lib/services/wa-notification";
import { cariJamPulangKhususTanggal } from "@/lib/validations/hari-khusus";
import { validasiBarisImport } from "@/lib/validations/operational";

export interface OfflineImportRow {
  tanggal: string;
  id_unik: string;
  nama?: string;
  divisi?: string;
  jam_masuk?: string;
  jam_pulang?: string;
  status_kehadiran?: string;
  status_absen?: string;
  keterangan?: string;
}

const MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function addCalendarDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

const PESAN_TOLAK_SOD =
  "Anda tidak diizinkan mengubah, mengoreksi, atau mengimpor data absensi milik akun Anda sendiri.";

export interface AktorImport {
  isSuperadmin?: boolean;
  idKaryawan?: string | null;
}

function timestamp(date: string, time: string, nextDay = false) {
  const clean = time.trim();
  const parts = clean.split(":");
  const h = (parts[0] || "00").padStart(2, "0");
  const m = (parts[1] || "00").padStart(2, "0");
  const s = parts[2] ? parts[2].slice(0, 2).padStart(2, "0") : "00";
  const normalized = `${h}:${m}:${s}`;
  if (!nextDay) return `${date} ${normalized}`;
  return `${addCalendarDays(date, 1)} ${normalized}`;
}

/**
 * Import berhasil sebelumnya yang isinya sama persis. Dieja kembar dengan
 * `SQL_IMPORT_KEMBAR` di `src-tauri/src/desktop/administration.rs`.
 */
export const SQL_IMPORT_KEMBAR = `SELECT event_key FROM import_offline
  WHERE tanggal = ? AND id_unik = ? AND COALESCE(jam_masuk, '') = ?
    AND COALESCE(jam_pulang, '') = ? AND COALESCE(status_kehadiran, '') = ?
    AND status_proses = 'Sudah Diproses'
  ORDER BY id_import DESC LIMIT 1;`;

interface NotifikasiImport {
  diantre: number;
  dibatasi: boolean;
}

async function processRow(
  transaction: Transaction,
  input: OfflineImportRow,
  operator: string,
  notifikasi: NotifikasiImport,
) {
  let eventKey = `IMP-${randomUUID()}`;
  const now = new Date().toISOString();
  let date = normalizeDate(input.tanggal);
  const hadir = (input.status_kehadiran?.trim() || "Hadir") === "Hadir";
  // Hari bukan Hadir tidak punya jam: jam yang terbawa dari formulir atau CSV
  // dulu tersimpan sebagai `jam_kerja` dan ikut digaji.
  const row: OfflineImportRow = hadir
    ? input
    : { ...input, jam_masuk: undefined, jam_pulang: undefined };
  const fail = async (message: string) => {
    await transaction.execute({
      sql: `INSERT INTO import_offline (event_key, timestamp_input, tanggal, id_unik,
            nama, divisi, jam_masuk, jam_pulang, status_kehadiran, status_absen,
            keterangan, status_proses, diproses_pada, pesan_error, kode_operator)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Gagal', ?, ?, ?);`,
      args: [
        eventKey,
        now,
        date,
        input.id_unik,
        input.nama ?? "",
        input.divisi ?? "",
        input.jam_masuk ?? "",
        input.jam_pulang ?? "",
        input.status_kehadiran ?? "",
        input.status_absen ?? "",
        input.keterangan ?? "",
        now,
        message,
        operator,
      ],
    });
    return { sukses: false, eventKey, pesan: message };
  };
  const salah = validasiBarisImport(
    {
      tanggal: date,
      id_unik: input.id_unik,
      jam_masuk: input.jam_masuk ?? "",
      jam_pulang: input.jam_pulang ?? "",
      status_kehadiran: input.status_kehadiran?.trim() ?? "",
      status_absen: input.status_absen?.trim() ?? "",
    },
    formatTanggalOperasional(Date.now()),
    // WIB tanpa DST: geser +7 jam lalu baca jam UTC-nya.
    new Date(Date.now() + 7 * 3_600_000).toISOString().slice(11, 16),
  );
  if (salah) return fail(salah);
  const employeeResult = await transaction.execute({
    sql: "SELECT id_unik, nama, divisi, id_shift, status_aktif, jenis_personil FROM master_data WHERE id_unik = ? OR kode_karyawan = ? LIMIT 1;",
    args: [row.id_unik, row.id_unik],
  });
  const employee = employeeResult.rows[0];
  if (!employee || String(employee.status_aktif) !== "Aktif")
    return fail("Personil tidak ditemukan atau nonaktif.");
  const id = String(employee.id_unik);
  const daftarHk = await bacaDaftarHariKhususDb(transaction);
  const adalahSiswa = await cekPersonilSiswaDb(transaction, id);
  const jamPulangKhusus = cariJamPulangKhususTanggal(
    date,
    adalahSiswa,
    daftarHk,
  );
  const name = row.nama?.trim() || String(employee.nama);
  const division = row.divisi?.trim() || String(employee.divisi);
  let shiftId = Number(employee.id_shift);
  let mode = "NORMAL";
  let backupId = "";
  let originalId = "";
  const backupResult = await transaction.execute({
    sql: `SELECT * FROM backup_karyawan WHERE tanggal_tugas = ? AND status_tugas = 'Aktif'
          AND (id_karyawan_asal = ? OR id_karyawan_pengganti = ?) LIMIT 1;`,
    args: [date, id, id],
  });
  const backup = backupResult.rows[0];
  if (backup && String(backup.id_karyawan_asal) === id)
    return fail(
      `Import ditolak: karyawan sedang digantikan. ID Backup: ${backup.id_backup}`,
    );
  if (backup) {
    const backupShiftId = Number(backup.id_shift_backup);
    const normalShiftId = Number(employee.id_shift);

    const backupShiftRes = await transaction.execute({
      sql: "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ?;",
      args: [backupShiftId],
    });
    const normalShiftRes = await transaction.execute({
      sql: "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ?;",
      args: [normalShiftId],
    });
    const bShift = backupShiftRes.rows[0];
    const nShift = normalShiftRes.rows[0];

    const checkTime = row.jam_masuk || row.jam_pulang || "";
    const isCheckIn = Boolean(row.jam_masuk);

    const checkShiftMatch = (s: Record<string, unknown> | undefined) => {
      if (!s || !checkTime) return false;
      const parseMin = (t: string) => {
        const parts = t.trim().split(":");
        return Number(parts[0] || 0) * 60 + Number(parts[1] || 0);
      };
      const userMin = parseMin(checkTime);
      if (isCheckIn) {
        const sIn = parseMin(String(s.jam_masuk || "07:00"));
        let diff = userMin - sIn;
        if (diff < -720) diff += 1440;
        if (diff > 720) diff -= 1440;
        return diDalamJendelaScanMasuk(diff, aturanShiftDariBaris(s));
      }
      const sIn = parseMin(String(s.jam_masuk || "07:00"));
      const sOut = parseMin(String(s.jam_pulang || "15:00"));
      const jpkMin = jamPulangKhusus ? parseMin(jamPulangKhusus) : null;
      const effOut =
        jpkMin !== null && sOut > sIn && jpkMin > sIn && jpkMin < sOut
          ? jpkMin
          : sOut;
      let diffStart = userMin - effOut;
      if (diffStart < -720) diffStart += 1440;
      if (diffStart > 720) diffStart -= 1440;
      let diffEnd = userMin - sOut;
      if (diffEnd < -720) diffEnd += 1440;
      if (diffEnd > 720) diffEnd -= 1440;
      return (
        diffStart >= -120 && diffEnd <= Number(s.batas_pulang_menit ?? 360)
      );
    };

    const matchesBackup = checkShiftMatch(
      bShift as Record<string, unknown> | undefined,
    );
    const matchesNormal = checkShiftMatch(
      nShift as Record<string, unknown> | undefined,
    );

    if (matchesBackup && !matchesNormal) {
      mode = "PENGGANTI";
      backupId = String(backup.id_backup);
      originalId = String(backup.id_karyawan_asal);
      shiftId = backupShiftId;
    } else {
      mode = "NORMAL";
      shiftId = normalShiftId;
    }
  }

  let sessionId =
    mode === "PENGGANTI"
      ? `${backupId}-PENGGANTI-${id}`
      : `NORMAL-${date.replaceAll("-", "")}-${id}-${shiftId}`;

  const existingResult = await transaction.execute({
    sql: "SELECT * FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
    args: [sessionId],
  });
  let existing = existingResult.rows[0] as Record<string, unknown> | undefined;

  // If not found by exact sessionId, and this row is completing a partial record (e.g. only jam_pulang or only jam_masuk):
  if (
    !existing &&
    ((!row.jam_masuk && row.jam_pulang) || (row.jam_masuk && !row.jam_pulang))
  ) {
    const unclosedResult = await transaction.execute({
      sql: `SELECT * FROM absensi_harian 
            WHERE id_karyawan = ? AND tanggal = ? 
              AND ((jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '')) 
                OR ((jam_masuk IS NULL OR jam_masuk = '') AND jam_pulang != '')) 
            LIMIT 1;`,
      args: [id, date],
    });
    if (unclosedResult.rows.length > 0) {
      existing = unclosedResult.rows[0] as Record<string, unknown>;
      sessionId = String(existing.id_sesi);
      mode = String(existing.mode_tugas || "NORMAL");
      backupId = String(existing.id_backup || "");
      originalId = String(existing.id_karyawan_asal || "");
      shiftId = Number(existing.id_shift || shiftId);
      date = String(existing.tanggal || date);
    } else if (!row.jam_masuk && row.jam_pulang) {
      const prevDate = addCalendarDays(date, -1);
      const unclosedPrevRes = await transaction.execute({
        sql: `SELECT * FROM absensi_harian 
              WHERE id_karyawan = ? AND tanggal = ? 
                AND jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '') 
              LIMIT 1;`,
        args: [id, prevDate],
      });
      if (unclosedPrevRes.rows.length > 0) {
        existing = unclosedPrevRes.rows[0] as Record<string, unknown>;
        sessionId = String(existing.id_sesi);
        mode = String(existing.mode_tugas || "NORMAL");
        backupId = String(existing.id_backup || "");
        originalId = String(existing.id_karyawan_asal || "");
        shiftId = Number(existing.id_shift || shiftId);
        date = prevDate;
      }
    }
  }

  if (existing && String(existing.sumber) === "Koreksi Admin")
    return fail("Data sudah dikoreksi admin; import tidak boleh menimpa.");

  const shiftResult = await transaction.execute({
    sql: "SELECT id_shift, nama_shift, kode_shift, jam_masuk, jam_pulang, jam_kerja_normal_menit, istirahat_menit, offset_istirahat_mulai, toleransi_masuk_menit, awal_absen_menit, batas_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ?;",
    args: [shiftId],
  });
  const shiftRowData = shiftResult.rows[0] as
    | Record<string, unknown>
    | undefined;
  const shiftInMin = parseTimeToMinutes(String(shiftRowData?.jam_masuk ?? ""));
  const shiftOutMin = parseTimeToMinutes(
    String(shiftRowData?.jam_pulang ?? ""),
  );
  const isOvernightShift =
    shiftInMin !== null && shiftOutMin !== null && shiftOutMin < shiftInMin;

  const checkIn = row.jam_masuk
    ? timestamp(date, row.jam_masuk)
    : hadir
      ? String(existing?.jam_masuk ?? "")
      : "";
  const effectiveInClock =
    row.jam_masuk ||
    (hadir && existing?.jam_masuk
      ? String(existing.jam_masuk).includes(" ")
        ? String(existing.jam_masuk).split(" ")[1] || ""
        : String(existing.jam_masuk)
      : "");
  const effectiveInMin = parseTimeToMinutes(effectiveInClock);
  const outTimeMin = row.jam_pulang ? parseTimeToMinutes(row.jam_pulang) : null;
  const nextDay = Boolean(
    row.jam_pulang &&
      outTimeMin !== null &&
      (effectiveInMin !== null
        ? outTimeMin < effectiveInMin
        : isOvernightShift && shiftInMin !== null && outTimeMin < shiftInMin),
  );
  const checkOut = row.jam_pulang
    ? timestamp(date, row.jam_pulang, nextDay)
    : hadir
      ? String(existing?.jam_pulang ?? "")
      : "";

  const statusAttendance = row.status_kehadiran?.trim() || "Hadir";
  const statusRecord = !hadir
    ? "Tidak Hadir"
    : row.status_absen?.trim() ||
      (checkIn && checkOut
        ? "Lengkap"
        : checkIn
          ? "Belum Pulang"
          : "Perlu Verifikasi");
  let durasiHadir: number | null = null;
  if (checkIn && checkOut) {
    const inDate = new Date(`${checkIn.replace(" ", "T")}+07:00`).getTime();
    const outDate = new Date(`${checkOut.replace(" ", "T")}+07:00`).getTime();
    let diffMinutes = Math.floor((outDate - inDate) / 60000);
    if (diffMinutes < 0) {
      diffMinutes += 1440;
    }
    durasiHadir = Math.max(0, diffMinutes);
  }

  const shiftData = shiftResult.rows[0];
  if (!shiftData) return fail(`Shift #${shiftId} tidak ditemukan.`);

  const aturanShift = terapkanJamPulangKhusus(
    aturanShiftDariBaris(shiftData as Record<string, unknown>),
    jamPulangKhusus,
  );
  const normal = aturanShift.jamKerjaNormalMenit;
  const batasPulang = Number(shiftData?.batas_pulang_menit ?? 360);
  const shiftJamMasuk = String(shiftData?.jam_masuk || "07:00");
  const shiftJamPulang = String(shiftData?.jam_pulang || "15:00");

  const parseTimeMin = (t: string) => {
    const parts = t.trim().split(":");
    return Number(parts[0] || 0) * 60 + Number(parts[1] || 0);
  };
  const shiftMasukMin = parseTimeMin(shiftJamMasuk);
  const shiftPulangMin = parseTimeMin(shiftJamPulang);

  // Shift fleksibel tidak punya rentang jadwal: jam berapa pun sah, sehingga
  // import manual tidak boleh menolaknya (semua batas bernilai 0).
  const shiftFleksibel = isShiftFleksibel(
    shiftJamMasuk,
    shiftJamPulang,
    normal,
  );

  // Shift Window Validation for Hadir
  if (statusAttendance === "Hadir" && !shiftFleksibel) {
    if (row.jam_masuk) {
      const userMasukMin = parseTimeMin(row.jam_masuk);
      let diff = userMasukMin - shiftMasukMin;
      if (diff < -720) diff += 1440;
      if (diff > 720) diff -= 1440;
      if (!diDalamJendelaScanMasuk(diff, aturanShift)) {
        return fail(
          `Jam masuk (${row.jam_masuk}) di luar rentang jadwal ${shiftData.nama_shift || `Shift ${shiftId}`} (Jam Masuk: ${shiftJamMasuk}).`,
        );
      }
    }
    if (row.jam_pulang) {
      const userPulangMin = parseTimeMin(row.jam_pulang);
      const jpkMin = jamPulangKhusus ? parseTimeMin(jamPulangKhusus) : null;
      const effPulangMin =
        jpkMin !== null &&
        shiftPulangMin > shiftMasukMin &&
        jpkMin > shiftMasukMin &&
        jpkMin < shiftPulangMin
          ? jpkMin
          : shiftPulangMin;
      let diffStart = userPulangMin - effPulangMin;
      if (diffStart < -720) diffStart += 1440;
      if (diffStart > 720) diffStart -= 1440;
      let diffEnd = userPulangMin - shiftPulangMin;
      if (diffEnd < -720) diffEnd += 1440;
      if (diffEnd > 720) diffEnd -= 1440;
      if (diffStart < -120 || diffEnd > batasPulang) {
        return fail(
          `Jam pulang (${row.jam_pulang}) di luar rentang jadwal ${shiftData.nama_shift || `Shift ${shiftId}`} (Jam Pulang: ${shiftJamPulang}).`,
        );
      }
    }
  }

  // Shift fleksibel tidak punya jam masuk efektif, jadi terlambat/datang awal
  // selalu 0 di sana — ditangani `hitungUlangAbsensiDariJam`.
  const hasil = hadir
    ? hitungUlangAbsensiDariJam({
        masukMenit: checkIn
          ? parseTimeMin(
              checkIn.includes(" ") ? checkIn.split(" ")[1] : checkIn,
            )
          : null,
        durasiMenit: durasiHadir,
        shift: aturanShift,
      })
    : {
        menitTerlambat: 0,
        menitDatangAwal: 0,
        jamKerja: 0,
        lembur: 0,
        jamKerjaKurang: 0,
      };
  const menitTerlambat = hasil.menitTerlambat;
  const menitDatangAwal = hasil.menitDatangAwal;
  const worked = hasil.jamKerja;
  const overtime = hasil.lembur;
  const shortage = hasil.jamKerjaKurang;
  // Import ulang baris yang sama (mis. setelah "failed to fetch" padahal
  // server sudah menyimpan) memakai ulang event lamanya, sehingga log scan
  // dan riwayat import tertimpa, tidak dobel.
  const kembar = await transaction.execute({
    sql: SQL_IMPORT_KEMBAR,
    args: [
      date,
      id,
      row.jam_masuk ?? "",
      row.jam_pulang ?? "",
      statusAttendance,
    ],
  });
  const eventLama = kembar.rows[0]?.event_key;
  if (eventLama) eventKey = String(eventLama);
  const [year, month] = date.split("-").map(Number);
  await transaction.execute({
    sql: `INSERT INTO absensi_harian (id_absensi, tanggal, id_karyawan, nama, kelas_divisi,
      jam_masuk, jam_pulang, status_kehadiran, status_absen, keterangan, sumber,
      update_terakhir, menit_terlambat, menit_datang_awal, jam_kerja, lembur,
      jam_kerja_kurang, id_shift, bulan, tahun, id_sesi, mode_tugas, id_backup,
      id_karyawan_asal, tanggal_tugas)
      VALUES ((SELECT id_absensi FROM absensi_harian WHERE id_sesi = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Import Manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id_absensi) DO UPDATE SET jam_masuk = excluded.jam_masuk,
      jam_pulang = excluded.jam_pulang, status_kehadiran = excluded.status_kehadiran,
      status_absen = excluded.status_absen, keterangan = excluded.keterangan,
      sumber = 'Import Manual', update_terakhir = excluded.update_terakhir,
      menit_terlambat = excluded.menit_terlambat, menit_datang_awal = excluded.menit_datang_awal,
      jam_kerja = excluded.jam_kerja, lembur = excluded.lembur,
      jam_kerja_kurang = excluded.jam_kerja_kurang;`,
    args: [
      sessionId,
      date,
      id,
      name,
      division,
      checkIn,
      checkOut,
      statusAttendance,
      statusRecord,
      row.keterangan ?? "",
      now,
      menitTerlambat,
      menitDatangAwal,
      worked,
      overtime,
      shortage,
      shiftId,
      MONTHS[month - 1] ?? "Januari",
      year,
      sessionId,
      mode,
      backupId,
      originalId,
      mode === "PENGGANTI" ? date : "",
    ],
  });
  for (const [kind, time] of [
    ["Masuk", checkIn],
    ["Pulang", checkOut],
  ] as const) {
    if (!time) continue;
    await transaction.execute({
      sql: "DELETE FROM log_scan WHERE tanggal_kerja = ? AND id_karyawan = ? AND jenis_scan = ? AND (COALESCE(id_referensi, '') = ? OR COALESCE(id_referensi, '') = ?) AND (sumber_data = 'Import Offline' OR sumber_data = 'Import Manual');",
      args: [date, id, kind, backupId, eventKey],
    });
    await transaction.execute({
      sql: `INSERT INTO log_scan (timestamp_scan, tanggal_kerja, jam_scan,
        id_karyawan, nama, divisi, jenis_scan, status_proses, sumber_data,
        catatan_sistem, keterangan, menit_terlambat, menit_datang_awal,
        id_referensi, kode_operator) VALUES (?, ?, ?, ?, ?, ?, ?, 'Berhasil',
        'Import Manual', ?, ?, ?, ?, ?, ?);`,
      args: [
        // Waktu pembuatan baris, bukan jam kerja yang diimpor.
        now,
        date,
        time.slice(11),
        id,
        name,
        division,
        kind,
        backupId
          ? `Import Manual sebagai karyawan pengganti. ID Backup: ${backupId}`
          : "Import Manual",
        row.keterangan ?? statusAttendance,
        kind === "Masuk" ? menitTerlambat : 0,
        kind === "Masuk" ? menitDatangAwal : 0,
        // Tanpa backup, referensinya adalah event import itu sendiri — sama
        // seperti jalur Rust. Kalau dikosongkan, penghapusan log tidak bisa
        // menemukan riwayat import yang harus ikut dibersihkan.
        backupId || eventKey,
        operator,
      ],
    });
  }

  await transaction.execute({
    sql: `INSERT INTO import_offline (id_import, event_key, timestamp_input, tanggal, id_unik,
      nama, divisi, jam_masuk, jam_pulang, status_kehadiran, status_absen,
      keterangan, status_proses, diproses_pada, pesan_error, kode_operator)
      VALUES ((SELECT id_import FROM import_offline WHERE event_key = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sudah Diproses', ?, '', ?)
      ON CONFLICT(id_import) DO UPDATE SET timestamp_input = excluded.timestamp_input,
      nama = excluded.nama, divisi = excluded.divisi, status_absen = excluded.status_absen,
      keterangan = excluded.keterangan, diproses_pada = excluded.diproses_pada,
      kode_operator = excluded.kode_operator;`,
    args: [
      eventKey,
      eventKey,
      now,
      date,
      id,
      name,
      division,
      row.jam_masuk ?? "",
      row.jam_pulang ?? "",
      statusAttendance,
      statusRecord,
      row.keterangan ?? "",
      now,
      operator,
    ],
  });
  // Cermin blok notifikasi di `administration.rs::import_offline`: hanya
  // siswa, dibatasi per satu aksi import. Import-nya sendiri tidak pernah
  // dibatasi; yang dilewati hanya notifikasinya.
  if (notifikasi.diantre < MAX_WALI_NOTIFICATIONS_PER_IMPORT) {
    const diantre = await queueWaliNotification(
      transaction,
      "import_manual",
      id,
      `import_manual:${id}:${date}:${statusAttendance}`,
      () => ({
        tanggal: date,
        status: statusAttendance,
        keterangan: row.keterangan?.trim() || "Import manual",
      }),
    );
    if (diantre) notifikasi.diantre += 1;
  } else {
    notifikasi.dibatasi = true;
  }

  return {
    sukses: true,
    eventKey,
    pesan: eventLama
      ? `Import ${id} sudah pernah diimpor; data lamanya diperbarui.`
      : `Import ${id} berhasil diproses.`,
    sessionId,
  };
}

export async function prosesImportOffline(
  rows: OfflineImportRow[],
  operator: string,
  aktor?: AktorImport,
) {
  await ensureDbInitialized();

  const ownId = aktor?.idKaryawan?.trim() ?? "";
  if (aktor && !aktor.isSuperadmin && ownId) {
    for (const row of rows) {
      const empKey = row.id_unik?.trim() ?? "";
      if (!empKey) continue;
      if (empKey === ownId) {
        return {
          sukses: false,
          forbidden: true,
          berhasil: 0,
          gagal: rows.length,
          notifikasiDiantre: 0,
          notifikasiDibatasi: false,
          catatanNotifikasi: "",
          pesan: PESAN_TOLAK_SOD,
          results: [],
        };
      }
      const empRes = await db.execute({
        sql: "SELECT id_unik FROM master_data WHERE (id_unik = ? OR kode_karyawan = ?) LIMIT 1;",
        args: [empKey, empKey],
      });
      const resolvedId = String(empRes.rows[0]?.id_unik ?? "");
      if (resolvedId && resolvedId === ownId) {
        return {
          sukses: false,
          forbidden: true,
          berhasil: 0,
          gagal: rows.length,
          notifikasiDiantre: 0,
          notifikasiDibatasi: false,
          catatanNotifikasi: "",
          pesan: PESAN_TOLAK_SOD,
          results: [],
        };
      }
    }
  }

  const results = [];
  const notifikasi: NotifikasiImport = { diantre: 0, dibatasi: false };
  for (const row of rows) {
    const transaction = await db.transaction("write");
    try {
      const result = await processRow(transaction, row, operator, notifikasi);
      await transaction.commit();
      results.push(result);
    } catch (error) {
      await transaction.rollback();
      results.push({
        sukses: false,
        pesan: error instanceof Error ? error.message : "Import gagal.",
      });
    } finally {
      transaction.close();
    }
  }
  return {
    sukses: results.some((item) => item.sukses),
    berhasil: results.filter((item) => item.sukses).length,
    gagal: results.filter((item) => !item.sukses).length,
    notifikasiDiantre: notifikasi.diantre,
    notifikasiDibatasi: notifikasi.dibatasi,
    // Kalimat yang sama dengan `catatan_notif` di Rust.
    catatanNotifikasi: notifikasi.dibatasi
      ? ` Notifikasi wali: ${notifikasi.diantre} diantrekan; sisanya dilewati karena melebihi batas ${MAX_WALI_NOTIFICATIONS_PER_IMPORT} per satu aksi import.`
      : notifikasi.diantre > 0
        ? ` Notifikasi wali: ${notifikasi.diantre} diantrekan.`
        : "",
    results,
  };
}

export async function getDaftarImport(
  filter: { tanggal?: string; id_karyawan?: string; search?: string } = {},
) {
  await ensureDbInitialized();
  let sql = "SELECT * FROM import_offline WHERE 1=1";
  const args: InValue[] = [];
  if (filter.tanggal) {
    sql += " AND tanggal = ?";
    args.push(filter.tanggal);
  }
  if (filter.id_karyawan) {
    sql += " AND id_unik = ?";
    args.push(filter.id_karyawan);
  }
  if (filter.search) {
    sql += " AND (id_unik LIKE ? OR nama LIKE ?)";
    args.push(`%${filter.search}%`, `%${filter.search}%`);
  }
  sql += " ORDER BY id_import DESC LIMIT 200;";
  const result = await db.execute({ sql, args });
  return result.rows as unknown as Record<string, unknown>[];
}
