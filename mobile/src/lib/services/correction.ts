import "server-only";

import { randomUUID } from "node:crypto";
import type { Transaction } from "@libsql/client";
import { rebuildAttendanceFromLogs } from "@/lib/attendance/rebuild-from-logs";
import {
  aturanShiftDariBaris,
  diDalamJendelaScanMasuk,
  diDalamRentangKoreksiMasuk,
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
import { queueWaliNotification } from "@/lib/services/wa-notification";
import { cariJamPulangKhususTanggal } from "@/lib/validations/hari-khusus";
import {
  type JenisKoreksi,
  jenisScanKoreksi,
  validasiKoreksi,
} from "@/lib/validations/operational";

export interface KoreksiInput {
  tanggal: string; // YYYY-MM-DD
  id_karyawan: string;
  jenis_koreksi: JenisKoreksi;
  jam_koreksi?: string; // HH:mm
  keterangan_admin?: string;
  kode_operator: string;
  id_shift?: number;
  mode_tugas?: string;
  actorIsSuperadmin?: boolean;
  actorIdKaryawan?: string | null;
}

export interface AktorOperasional {
  isSuperadmin?: boolean;
  idKaryawan?: string | null;
}

const PESAN_TOLAK_SOD =
  "Anda tidak diizinkan mengubah, mengoreksi, atau mengimpor data absensi milik akun Anda sendiri.";

function addCalendarDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

// Log koreksi mode pengganti merujuk ID backup, bukan ID koreksi, sehingga
// tidak ikut terhapus oleh `id_referensi`. Kembar `SQL_HAPUS_LOG_KOREKSI_PENGGANTI`
// di administration.rs (juga dipakai cloud saat menerapkan correction/delete).
const SQL_HAPUS_LOG_KOREKSI_PENGGANTI = `
  DELETE FROM log_scan
  WHERE sumber_data = 'Koreksi Admin' AND id_karyawan = ?1 AND tanggal_kerja = ?2
    AND jenis_scan = ?3
    AND COALESCE(id_referensi, '') IN (
      SELECT id_backup FROM backup_karyawan
      WHERE id_karyawan_pengganti = ?1 AND tanggal_tugas = ?2
    );`;

// Bentuk sama dengan Rust (`KOR-<tanggal koreksi>-<12 hex>`). Angka acak
// 4 digit dulu bertabrakan pada koreksi massal lalu ditolak UNIQUE.
export function generateIdReferensiKoreksi(tanggal: string): string {
  const acak = randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  return `KOR-${tanggal.replace(/-/g, "")}-${acak}`;
}

export async function prosesKoreksiAdmin(input: KoreksiInput) {
  await ensureDbInitialized();

  const date = normalizeDate(input.tanggal);
  const salah = validasiKoreksi(
    {
      tanggal: date,
      id_karyawan: input.id_karyawan,
      jenis_koreksi: input.jenis_koreksi,
      jam_koreksi: input.jam_koreksi ?? "",
    },
    formatTanggalOperasional(Date.now()),
  );
  if (salah) return { sukses: false, pesan: salah };
  const explicitShift =
    Number.isSafeInteger(input.id_shift) && Number(input.id_shift) > 0
      ? Number(input.id_shift)
      : undefined;

  // 1. Validasi Operator
  const opRes = await db.execute({
    sql: "SELECT * FROM master_operator WHERE kode_operator = ? AND status = 'Aktif' LIMIT 1;",
    args: [input.kode_operator],
  });

  if (opRes.rows.length === 0) {
    return {
      sukses: false,
      pesan: `Gagal: Kode Operator '${input.kode_operator}' tidak valid atau nonaktif.`,
    };
  }

  // 2. Validasi Karyawan
  const empRes = await db.execute({
    sql: "SELECT * FROM master_data WHERE id_unik = ? OR kode_karyawan = ? LIMIT 1;",
    args: [input.id_karyawan, input.id_karyawan],
  });

  if (empRes.rows.length === 0) {
    return {
      sukses: false,
      pesan: `Gagal: Personil dengan ID '${input.id_karyawan}' tidak ditemukan.`,
    };
  }

  const emp = empRes.rows[0] as Record<string, unknown>;
  const idUnik = String(emp.id_unik);
  const nama = String(emp.nama);
  const divisi = String(emp.divisi);
  const ownId = input.actorIdKaryawan?.trim() ?? "";
  if (input.actorIsSuperadmin === false && ownId && ownId === idUnik) {
    return {
      sukses: false,
      forbidden: true,
      pesan: PESAN_TOLAK_SOD,
    };
  }
  const idShift = Number(emp.id_shift || 1);
  const daftarHk = await bacaDaftarHariKhususDb(db);
  const adalahSiswa = await cekPersonilSiswaDb(db, idUnik);
  const jamPulangKhusus = cariJamPulangKhususTanggal(
    date,
    adalahSiswa,
    daftarHk,
  );

  // Check backup_karyawan on date
  const backupRes = await db.execute({
    sql: `SELECT * FROM backup_karyawan WHERE tanggal_tugas = ? AND status_tugas = 'Aktif'
          AND (id_karyawan_asal = ? OR id_karyawan_pengganti = ?) LIMIT 1;`,
    args: [date, idUnik, idUnik],
  });
  const backup = backupRes.rows[0];
  if (backup && String(backup.id_karyawan_asal) === idUnik) {
    return {
      sukses: false,
      pesan: `Gagal: Personil '${nama}' sedang digantikan oleh personil lain pada tanggal ${date}. (ID Backup: ${backup.id_backup})`,
    };
  }

  let effectiveShiftId = explicitShift ?? idShift;
  let modeTugas = input.mode_tugas || "NORMAL";
  let backupId = "";
  let originalId = "";

  // Shift pilihan admin yang sama dengan shift backup berarti koreksi untuk
  // tugas penggantiannya. Cermin `create_correction` di administration.rs.
  if (backup && explicitShift === Number(backup.id_shift_backup)) {
    modeTugas = "PENGGANTI";
    backupId = String(backup.id_backup);
    originalId = String(backup.id_karyawan_asal);
  }

  if (backup && !explicitShift) {
    const backupShiftId = Number(backup.id_shift_backup);
    const normalShiftId = idShift;

    const backupShiftRes = await db.execute({
      sql: "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ? LIMIT 1;",
      args: [backupShiftId],
    });
    const normalShiftRes = await db.execute({
      sql: "SELECT jam_masuk, jam_pulang, awal_absen_menit, batas_masuk_menit, toleransi_masuk_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ? LIMIT 1;",
      args: [normalShiftId],
    });
    const bShift = backupShiftRes.rows[0];
    const nShift = normalShiftRes.rows[0];

    const checkTime = input.jam_koreksi || "";
    const isCheckIn = [
      "Lupa Absen Masuk",
      "Kendala Sistem - Jam Masuk",
      "Terlambat",
    ].includes(input.jenis_koreksi);

    const checkShiftMatch = (s: Record<string, unknown> | undefined) => {
      if (!s || !checkTime) return false;
      const parts = checkTime.trim().split(":");
      const userMin = Number(parts[0] || 0) * 60 + Number(parts[1] || 0);
      if (isCheckIn) {
        const sParts = String(s.jam_masuk || "07:00").split(":");
        const sIn = Number(sParts[0] || 0) * 60 + Number(sParts[1] || 0);
        let diff = userMin - sIn;
        if (diff < -720) diff += 1440;
        if (diff > 720) diff -= 1440;
        return diDalamJendelaScanMasuk(diff, aturanShiftDariBaris(s));
      }
      const sInStr = String(s.jam_masuk || "07:00");
      const sOutStr = String(s.jam_pulang || "15:00");
      const sInParts = sInStr.split(":");
      const sIn = Number(sInParts[0] || 0) * 60 + Number(sInParts[1] || 0);
      const sOutParts = sOutStr.split(":");
      const sOut = Number(sOutParts[0] || 0) * 60 + Number(sOutParts[1] || 0);
      const jpkMin = jamPulangKhusus
        ? (parseTimeToMinutes(jamPulangKhusus) ?? null)
        : null;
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
      modeTugas = "PENGGANTI";
      backupId = String(backup.id_backup);
      originalId = String(backup.id_karyawan_asal);
      effectiveShiftId = backupShiftId;
    } else {
      modeTugas = "NORMAL";
      effectiveShiftId = normalShiftId;
    }
  }

  let idSesi =
    modeTugas === "PENGGANTI"
      ? `${backupId}-PENGGANTI-${idUnik}`
      : `NORMAL-${date.replace(/-/g, "")}-${idUnik}-${effectiveShiftId}`;

  const existRes = await db.execute({
    sql: "SELECT * FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
    args: [idSesi],
  });
  let existRecord = (existRes.rows[0] as Record<string, unknown>) || null;

  let targetDate = date;

  // If not found by exact idSesi, check if there is an unclosed session for this employee on this date or yesterday
  if (!existRecord) {
    const isCheckout = [
      "Lupa Absen Pulang",
      "Kendala Sistem - Jam Pulang",
    ].includes(input.jenis_koreksi);

    const unclosedRes = await db.execute({
      sql: `SELECT * FROM absensi_harian 
            WHERE id_karyawan = ? AND tanggal = ? 
              AND ((jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '')) 
                OR ((jam_masuk IS NULL OR jam_masuk = '') AND jam_pulang != '')) 
            LIMIT 1;`,
      args: [idUnik, date],
    });
    if (unclosedRes.rows.length > 0) {
      existRecord = unclosedRes.rows[0] as Record<string, unknown>;
      idSesi = String(existRecord.id_sesi);
      modeTugas = String(existRecord.mode_tugas || "NORMAL");
      backupId = String(existRecord.id_backup || "");
      originalId = String(existRecord.id_karyawan_asal || "");
      if (!explicitShift) {
        effectiveShiftId = Number(existRecord.id_shift || effectiveShiftId);
      }
      targetDate = String(existRecord.tanggal || date);
    } else if (isCheckout) {
      const prevDate = addCalendarDays(date, -1);
      const unclosedPrevRes = await db.execute({
        sql: `SELECT * FROM absensi_harian 
              WHERE id_karyawan = ? AND tanggal = ? 
                AND jam_masuk != '' AND (jam_pulang IS NULL OR jam_pulang = '') 
              LIMIT 1;`,
        args: [idUnik, prevDate],
      });
      if (unclosedPrevRes.rows.length > 0) {
        existRecord = unclosedPrevRes.rows[0] as Record<string, unknown>;
        idSesi = String(existRecord.id_sesi);
        modeTugas = String(existRecord.mode_tugas || "NORMAL");
        backupId = String(existRecord.id_backup || "");
        originalId = String(existRecord.id_karyawan_asal || "");
        if (!explicitShift) {
          effectiveShiftId = Number(existRecord.id_shift || effectiveShiftId);
        }
        targetDate = prevDate;
      }
    }
  }

  // Ambil data shift untuk validasi dan kalkulasi metrik
  const shiftRes = await db.execute({
    sql: "SELECT id_shift, jam_masuk, jam_pulang, nama_shift, jam_kerja_normal_menit, istirahat_menit, offset_istirahat_mulai, toleransi_masuk_menit, batas_masuk_menit, awal_absen_menit, batas_pulang_menit FROM tbl_shift WHERE id_shift = ? LIMIT 1;",
    args: [effectiveShiftId],
  });
  let shiftData = shiftRes.rows[0] as Record<string, unknown> | undefined;
  if (explicitShift && !shiftData) {
    return { sukses: false, pesan: `Shift #${explicitShift} tidak ditemukan.` };
  }

  // Shift fleksibel (00:00-23:59) tidak punya rentang jadwal, jadi jam koreksi
  // apa pun sah. Tanpa pengecualian ini Smart Shift Detection menganggap shift
  // karyawan "tidak cocok" lalu diam-diam memindahkannya ke shift reguler, dan
  // validasi di bawah menolak setiap jam selain 00:00.
  const adalahShiftFleksibel = (s: Record<string, unknown> | undefined) =>
    !!s &&
    isShiftFleksibel(
      String(s.jam_masuk || ""),
      String(s.jam_pulang || ""),
      Number(s.jam_kerja_normal_menit ?? 0),
    );

  // Smart Shift Detection: jika jam yang diinput tidak cocok dengan shift saat ini dan user tidak eksplisit memilih shift, cari shift yang cocok di tbl_shift
  if (input.jam_koreksi && !explicitShift && !adalahShiftFleksibel(shiftData)) {
    const isCheckIn = [
      "Lupa Absen Masuk",
      "Kendala Sistem - Jam Masuk",
      "Terlambat",
    ].includes(input.jenis_koreksi);
    const userTimeMin = parseTimeToMinutes(input.jam_koreksi);

    if (userTimeMin !== null) {
      const isShiftFit = (s: Record<string, unknown> | undefined) => {
        if (!s) return false;
        if (isCheckIn) {
          const sIn = parseTimeToMinutes(String(s.jam_masuk || "07:00")) ?? 420;
          let diff = userTimeMin - sIn;
          if (diff < -720) diff += 1440;
          if (diff > 720) diff -= 1440;
          return diDalamRentangKoreksiMasuk(diff, aturanShiftDariBaris(s));
        }
        const sIn = parseTimeToMinutes(String(s.jam_masuk || "07:00")) ?? 420;
        const sOut = parseTimeToMinutes(String(s.jam_pulang || "15:00")) ?? 900;
        const jpkMin = jamPulangKhusus
          ? (parseTimeToMinutes(jamPulangKhusus) ?? null)
          : null;
        const effOut =
          jpkMin !== null && sOut > sIn && jpkMin > sIn && jpkMin < sOut
            ? jpkMin
            : sOut;
        let diffStart = userTimeMin - effOut;
        if (diffStart < -720) diffStart += 1440;
        if (diffStart > 720) diffStart -= 1440;
        let diffEnd = userTimeMin - sOut;
        if (diffEnd < -720) diffEnd += 1440;
        if (diffEnd > 720) diffEnd -= 1440;
        const batasPulang = Number(s.batas_pulang_menit ?? 240);
        return diffStart >= -120 && diffEnd <= batasPulang;
      };

      if (!isShiftFit(shiftData)) {
        const allShiftsRes = await db.execute(
          "SELECT id_shift, jam_masuk, jam_pulang, nama_shift, jam_kerja_normal_menit, istirahat_menit, offset_istirahat_mulai, toleransi_masuk_menit, batas_masuk_menit, awal_absen_menit, batas_pulang_menit FROM tbl_shift ORDER BY id_shift ASC;",
        );
        const matchingShift = allShiftsRes.rows.find(
          (r) =>
            !adalahShiftFleksibel(r as Record<string, unknown>) &&
            isShiftFit(r as Record<string, unknown>),
        );
        if (matchingShift) {
          shiftData = matchingShift as Record<string, unknown>;
          effectiveShiftId = Number(matchingShift.id_shift);
          if (modeTugas === "NORMAL") {
            const newIdSesi = `NORMAL-${targetDate.replace(/-/g, "")}-${idUnik}-${effectiveShiftId}`;
            if (newIdSesi !== idSesi) {
              idSesi = newIdSesi;
              const reExistRes = await db.execute({
                sql: "SELECT * FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
                args: [idSesi],
              });
              existRecord =
                (reExistRes.rows[0] as Record<string, unknown>) || null;
            }
          }
        }
      }
    }
  }

  const batasPulangShiftMin = Number(shiftData?.batas_pulang_menit ?? 240);
  const shiftJamMasukStr = String(shiftData?.jam_masuk || "07:00");
  const shiftJamPulangStr = String(shiftData?.jam_pulang || "15:00");

  const koreksiPadaShiftFleksibel = adalahShiftFleksibel(shiftData);

  // Validasi Rentang Shift untuk Koreksi Waktu
  if (
    !koreksiPadaShiftFleksibel &&
    ["Lupa Absen Masuk", "Kendala Sistem - Jam Masuk", "Terlambat"].includes(
      input.jenis_koreksi,
    )
  ) {
    if (input.jam_koreksi) {
      const userInMin = parseTimeToMinutes(input.jam_koreksi);
      const shiftInMin = parseTimeToMinutes(shiftJamMasukStr) ?? 420;
      if (userInMin !== null) {
        let diff = userInMin - shiftInMin;
        if (diff < -720) diff += 1440;
        if (diff > 720) diff -= 1440;
        if (
          !diDalamRentangKoreksiMasuk(diff, aturanShiftDariBaris(shiftData))
        ) {
          return {
            sukses: false,
            pesan: `Jam masuk (${input.jam_koreksi}) di luar rentang jadwal ${shiftData?.nama_shift || `Shift ${effectiveShiftId}`} (Jam Masuk: ${shiftJamMasukStr}).`,
          };
        }
      }
    }
  } else if (
    !koreksiPadaShiftFleksibel &&
    ["Lupa Absen Pulang", "Kendala Sistem - Jam Pulang"].includes(
      input.jenis_koreksi,
    )
  ) {
    if (input.jam_koreksi) {
      const userOutMin = parseTimeToMinutes(input.jam_koreksi);
      const shiftInMinCheck = parseTimeToMinutes(shiftJamMasukStr) ?? 420;
      const shiftOutMin = parseTimeToMinutes(shiftJamPulangStr) ?? 900;
      if (userOutMin !== null) {
        const jpkMin = jamPulangKhusus
          ? (parseTimeToMinutes(jamPulangKhusus) ?? null)
          : null;
        const effOut =
          jpkMin !== null &&
          shiftOutMin > shiftInMinCheck &&
          jpkMin > shiftInMinCheck &&
          jpkMin < shiftOutMin
            ? jpkMin
            : shiftOutMin;
        let diffStart = userOutMin - effOut;
        if (diffStart < -720) diffStart += 1440;
        if (diffStart > 720) diffStart -= 1440;
        let diffEnd = userOutMin - shiftOutMin;
        if (diffEnd < -720) diffEnd += 1440;
        if (diffEnd > 720) diffEnd -= 1440;
        if (diffStart < -120 || diffEnd > batasPulangShiftMin) {
          return {
            sukses: false,
            pesan: `Jam pulang (${input.jam_koreksi}) di luar rentang jadwal ${shiftData?.nama_shift || `Shift ${effectiveShiftId}`} (Jam Pulang: ${shiftJamPulangStr}).`,
          };
        }
      }
    }
  }

  const idReferensi = generateIdReferensiKoreksi(date);
  const nowStr = new Date().toISOString();

  // ── Atomic transaction: semua mutasi multi-tabel dalam satu unit ────────
  const transaction = await db.transaction("write");
  try {
    await _prosesKoreksiMutasi(transaction, {
      input,
      idReferensi,
      nowStr,
      idUnik,
      nama,
      divisi,
      date,
      targetDate,
      idSesi,
      effectiveShiftId,
      modeTugas,
      backupId,
      originalId,
      existRecord,
      shiftData,
      jamPulangKhusus,
    });
    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  } finally {
    transaction.close();
  }

  return {
    sukses: true,
    pesan: `Koreksi admin '${input.jenis_koreksi}' untuk ${nama} (${idUnik}) berhasil diproses.`,
    id_referensi: idReferensi,
  };
}

// Internal helper: jalankan seluruh mutasi koreksi dalam transaksi yang diberikan
async function _prosesKoreksiMutasi(
  transaction: Transaction,
  ctx: {
    input: KoreksiInput;
    idReferensi: string;
    nowStr: string;
    idUnik: string;
    nama: string;
    divisi: string;
    date: string;
    targetDate: string;
    idSesi: string;
    effectiveShiftId: number;
    modeTugas: string;
    backupId: string;
    originalId: string;
    existRecord: Record<string, unknown> | null;
    shiftData: Record<string, unknown> | undefined;
    jamPulangKhusus: string | null;
  },
) {
  const {
    input,
    idReferensi,
    nowStr,
    idUnik,
    nama,
    divisi,
    date,
    targetDate,
    idSesi,
    effectiveShiftId,
    modeTugas,
    backupId,
    originalId,
    existRecord,
    shiftData,
    jamPulangKhusus,
  } = ctx;
  let scanKind: string = input.jenis_koreksi;
  let calculatedLate = 0;
  let calculatedEarly = 0;

  const aturanShift = terapkanJamPulangKhusus(
    aturanShiftDariBaris(shiftData),
    jamPulangKhusus,
  );
  const shiftInMin = parseTimeToMinutes(aturanShift.jamMasuk) ?? 420;
  const shiftOutMin = parseTimeToMinutes(aturanShift.jamPulang) ?? 900;
  const isOvernightShift = shiftOutMin < shiftInMin;

  const nextDate = addCalendarDays(targetDate, 1);

  const monthNames = [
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
  const [tahunStr, bulanPartStr] = date.split("-");
  const bulanIdx = Math.max(0, Number.parseInt(bulanPartStr || "1", 10) - 1);
  const bulanStr = monthNames[bulanIdx] || "Januari";
  const tahunNum = Number.parseInt(tahunStr || "1970", 10) || 1970;

  // 3. Simpan ke tabel koreksi_admin
  await transaction.execute({
    sql: `
      INSERT INTO koreksi_admin (
        id_referensi, tanggal, id_karyawan, nama, divisi, jenis_koreksi,
        jam_koreksi, keterangan_admin, status_proses, timestamp, kode_operator
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Sudah Diproses', ?, ?);
    `,
    args: [
      idReferensi,
      targetDate,
      idUnik,
      nama,
      divisi,
      input.jenis_koreksi,
      input.jam_koreksi || "",
      input.keterangan_admin || input.jenis_koreksi,
      nowStr,
      input.kode_operator,
    ],
  });

  if (["Sakit", "Izin", "Dispen", "Alfa"].includes(input.jenis_koreksi)) {
    // ---- KOREKSI SAKIT / IZIN / DISPEN / ALFA ----
    if (existRecord) {
      await transaction.execute({
        sql: `UPDATE absensi_harian SET 
              jam_masuk = '', jam_pulang = '', status_kehadiran = ?, status_absen = 'Tidak Hadir',
              keterangan = ?, sumber = 'Koreksi Admin', update_terakhir = ?,
              menit_terlambat = 0, menit_datang_awal = 0, jam_kerja = 0, lembur = 0, jam_kerja_kurang = 0
              WHERE id_absensi = ?;`,
        args: [
          input.jenis_koreksi,
          input.keterangan_admin || input.jenis_koreksi,
          nowStr,
          Number(existRecord.id_absensi),
        ],
      });
    } else {
      await transaction.execute({
        sql: `INSERT INTO absensi_harian (
                tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
                status_kehadiran, status_absen, keterangan, sumber, update_terakhir,
                menit_terlambat, menit_datang_awal, jam_kerja, lembur, jam_kerja_kurang,
                id_shift, bulan, tahun, id_sesi, mode_tugas, id_backup, id_karyawan_asal, tanggal_tugas
              ) VALUES (?, ?, ?, ?, '', '', ?, 'Tidak Hadir', ?, 'Koreksi Admin', ?, 0, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?);`,
        args: [
          date,
          idUnik,
          nama,
          divisi,
          input.jenis_koreksi,
          input.keterangan_admin || input.jenis_koreksi,
          nowStr,
          effectiveShiftId,
          bulanStr,
          tahunNum,
          idSesi,
          modeTugas,
          backupId,
          originalId,
          modeTugas === "PENGGANTI" ? date : "",
        ],
      });
    }
  } else {
    // ---- KOREKSI WAKTU / JAM ----
    let checkInVal = existRecord ? String(existRecord.jam_masuk || "") : "";
    let checkOutVal = existRecord ? String(existRecord.jam_pulang || "") : "";

    if (
      input.jenis_koreksi === "Lupa Absen Masuk" ||
      input.jenis_koreksi === "Kendala Sistem - Jam Masuk" ||
      input.jenis_koreksi === "Terlambat"
    ) {
      scanKind = "Masuk";
      checkInVal = `${targetDate} ${input.jam_koreksi}:00`;
    } else if (
      input.jenis_koreksi === "Lupa Absen Pulang" ||
      input.jenis_koreksi === "Kendala Sistem - Jam Pulang"
    ) {
      scanKind = "Pulang";
      const outTimeMin = parseTimeToMinutes(input.jam_koreksi) ?? 0;
      const inTimeMin = parseTimeToMinutes(checkInVal);
      const isCrossDay =
        inTimeMin !== null
          ? outTimeMin < inTimeMin
          : isOvernightShift && outTimeMin < shiftInMin;
      const outDate = isCrossDay
        ? nextDate
        : targetDate !== date
          ? date
          : targetDate;
      checkOutVal = `${outDate} ${input.jam_koreksi}:00`;
    }

    const inMin = parseTimeToMinutes(checkInVal);
    const outMin = parseTimeToMinutes(checkOutVal);

    let duration: number | null = null;
    if (inMin !== null && outMin !== null) {
      duration = outMin - inMin;
      if (duration < 0) {
        duration += 1440;
      } else if (
        checkOutVal.startsWith(nextDate) &&
        checkInVal.startsWith(targetDate) &&
        nextDate !== targetDate
      ) {
        duration += 1440;
      }
    }

    const hasil = hitungUlangAbsensiDariJam({
      masukMenit: inMin,
      durasiMenit: duration,
      shift: aturanShift,
    });
    if (scanKind === "Pulang") {
      // Koreksi jam pulang tidak mengubah kapan karyawannya masuk.
      calculatedLate = existRecord?.jam_masuk
        ? Number(existRecord.menit_terlambat || 0)
        : 0;
      calculatedEarly = existRecord?.jam_masuk
        ? Number(existRecord.menit_datang_awal || 0)
        : 0;
    } else {
      calculatedLate = hasil.menitTerlambat;
      calculatedEarly = hasil.menitDatangAwal;
    }
    const calculatedWork = hasil.jamKerja;
    const calculatedOvertime = hasil.lembur;
    const calculatedShortage = hasil.jamKerjaKurang;

    const statusAbsen =
      checkInVal && checkOutVal
        ? "Lengkap"
        : checkInVal
          ? "Belum Pulang"
          : "Perlu Verifikasi";

    if (existRecord) {
      await transaction.execute({
        sql: `UPDATE absensi_harian SET 
              jam_masuk = ?, jam_pulang = ?, status_kehadiran = 'Hadir', 
              status_absen = ?, keterangan = ?, sumber = 'Koreksi Admin', update_terakhir = ?,
              menit_terlambat = ?, menit_datang_awal = ?, jam_kerja = ?, lembur = ?, jam_kerja_kurang = ?
              WHERE id_absensi = ?;`,
        args: [
          checkInVal,
          checkOutVal,
          statusAbsen,
          input.keterangan_admin || `Koreksi Admin - ${input.jenis_koreksi}`,
          nowStr,
          calculatedLate,
          calculatedEarly,
          calculatedWork,
          calculatedOvertime,
          calculatedShortage,
          Number(existRecord.id_absensi),
        ],
      });
    } else {
      await transaction.execute({
        sql: `INSERT INTO absensi_harian (
                tanggal, id_karyawan, nama, kelas_divisi, jam_masuk, jam_pulang,
                status_kehadiran, status_absen, keterangan, sumber, update_terakhir,
                menit_terlambat, menit_datang_awal, jam_kerja, lembur, jam_kerja_kurang,
                id_shift, bulan, tahun, id_sesi, mode_tugas, id_backup, id_karyawan_asal, tanggal_tugas
              ) VALUES (?, ?, ?, ?, ?, ?, 'Hadir', ?, ?, 'Koreksi Admin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        args: [
          targetDate,
          idUnik,
          nama,
          divisi,
          checkInVal,
          checkOutVal,
          statusAbsen,
          input.keterangan_admin || `Koreksi Admin - ${input.jenis_koreksi}`,
          nowStr,
          calculatedLate,
          calculatedEarly,
          calculatedWork,
          calculatedOvertime,
          calculatedShortage,
          effectiveShiftId,
          bulanStr,
          tahunNum,
          idSesi,
          modeTugas,
          backupId,
          originalId,
          modeTugas === "PENGGANTI" ? targetDate : "",
        ],
      });
    }
  }

  // 5. Audit Log ke log_scan (Deduplikasi log koreksi sebelumnya)
  await transaction.execute({
    sql: "DELETE FROM log_scan WHERE tanggal_kerja = ? AND id_karyawan = ? AND jenis_scan = ? AND sumber_data = 'Koreksi Admin' AND COALESCE(id_referensi, '') = ?;",
    args: [
      targetDate,
      idUnik,
      scanKind,
      modeTugas === "PENGGANTI" ? backupId : idReferensi,
    ],
  });

  await transaction.execute({
    sql: `INSERT INTO log_scan (
            timestamp_scan, tanggal_kerja, jam_scan, id_karyawan, nama, divisi,
            jenis_scan, status_proses, sumber_data, catatan_sistem, keterangan,
            menit_terlambat, menit_datang_awal, id_referensi, kode_operator
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Berhasil', 'Koreksi Admin', ?, ?, ?, ?, ?, ?);`,
    args: [
      nowStr,
      targetDate,
      input.jam_koreksi ? `${input.jam_koreksi}:00` : "00:00:00",
      idUnik,
      nama,
      divisi,
      scanKind,
      `Koreksi Admin - ${input.jenis_koreksi}`,
      input.keterangan_admin || `Koreksi Admin - ${input.jenis_koreksi}`,
      scanKind === "Masuk" ? calculatedLate : 0,
      scanKind === "Masuk" ? calculatedEarly : 0,
      modeTugas === "PENGGANTI" ? backupId : idReferensi,
      input.kode_operator,
    ],
  });

  // Cermin blok notifikasi di `administration.rs`. Status akhir ikut ke kunci
  // deduplikasi: koreksi ulang dengan hasil yang sama tidak mengirim dua kali,
  // sementara koreksi yang mengubah hasilnya tetap memberi tahu wali.
  const akhir = await transaction.execute({
    sql: "SELECT status_kehadiran FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
    args: [idSesi],
  });
  const statusAkhir = String(akhir.rows[0]?.status_kehadiran ?? "");
  await queueWaliNotification(
    transaction,
    "koreksi_admin",
    idUnik,
    `koreksi_admin:${idSesi}:${statusAkhir}`,
    () => ({
      tanggal: targetDate,
      status: statusAkhir || "-",
      keterangan: input.keterangan_admin || input.jenis_koreksi,
    }),
  );
}

export async function getDaftarKoreksi(filter?: {
  tanggal?: string;
  id_karyawan?: string;
}) {
  await ensureDbInitialized();

  let query = "SELECT * FROM koreksi_admin WHERE 1=1";
  const params: (string | number | boolean | null)[] = [];

  if (filter?.tanggal) {
    query += " AND tanggal = ?";
    params.push(filter.tanggal);
  }
  if (filter?.id_karyawan) {
    query += " AND id_karyawan = ?";
    params.push(filter.id_karyawan);
  }

  query += " ORDER BY id_koreksi DESC LIMIT 500;";

  const res = await db.execute({ sql: query, args: params });
  return res.rows as unknown as Record<string, unknown>[];
}

export async function hapusKoreksiAdmin(
  idReferensi: string,
  kodeOperator = "SYSTEM",
  aktor?: AktorOperasional,
) {
  await ensureDbInitialized();

  const korRes = await db.execute({
    sql: "SELECT * FROM koreksi_admin WHERE id_referensi = ? LIMIT 1;",
    args: [idReferensi],
  });

  if (korRes.rows.length === 0) {
    return {
      sukses: false,
      pesan: "Data koreksi admin tidak ditemukan.",
    };
  }

  const kor = korRes.rows[0] as Record<string, unknown>;
  const idKaryawan = String(kor.id_karyawan);
  const ownId = aktor?.idKaryawan?.trim() ?? "";
  if (aktor && !aktor.isSuperadmin && ownId && ownId === idKaryawan) {
    return {
      sukses: false,
      forbidden: true,
      pesan: PESAN_TOLAK_SOD,
    };
  }
  const tanggal = String(kor.tanggal);

  const tx = await db.transaction("write");
  try {
    await tx.execute({
      sql: "DELETE FROM koreksi_admin WHERE id_referensi = ?;",
      args: [idReferensi],
    });
    await tx.execute({
      sql: "DELETE FROM log_scan WHERE id_referensi = ?;",
      args: [idReferensi],
    });
    await tx.execute({
      sql: SQL_HAPUS_LOG_KOREKSI_PENGGANTI,
      args: [idKaryawan, tanggal, jenisScanKoreksi(String(kor.jenis_koreksi))],
    });

    await rebuildAttendanceFromLogs(tx, idKaryawan, tanggal, {
      kind: "correction",
    });

    await tx.execute({
      sql: `INSERT INTO audit_absensi (
            waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status
          ) VALUES (strftime('%Y-%m-%d %H:%M:%S', 'now', '+7 hours'), 'Hapus Koreksi', ?, ?, ?, ?, ?, 'Berhasil');`,
      args: [
        tanggal,
        idKaryawan,
        String(kor.nama),
        idReferensi,
        `Koreksi '${kor.jenis_koreksi}' dihapus oleh Operator ${kodeOperator}.`,
      ],
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  } finally {
    tx.close();
  }

  return {
    sukses: true,
    pesan: `Koreksi admin ${idReferensi} berhasil dihapus.`,
  };
}
