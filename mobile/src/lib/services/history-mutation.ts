import "server-only";

import { rebuildAttendanceFromLogs } from "@/lib/attendance/rebuild-from-logs";
import {
  aturanShiftDariBaris,
  hitungUlangAbsensiDariJam,
  parseTimeToMinutes,
  terapkanJamPulangKhusus,
} from "@/lib/attendance/time-policy";
import { db, ensureDbInitialized } from "@/lib/db";
import {
  bacaDaftarHariKhususDb,
  cekPersonilSiswaDb,
} from "@/lib/services/hari-khusus";
import { cariJamPulangKhususTanggal } from "@/lib/validations/hari-khusus";

export interface EditAbsensiHarianPatch {
  jam_masuk?: string; // e.g. "07:00" or "YYYY-MM-DD HH:mm:ss"
  jam_pulang?: string;
  status_kehadiran?: string; // "Hadir" | "Sakit" | "Izin" | "Dispen" | "Alfa"
  status_absen?: string; // "Lengkap" | "Belum Pulang" | "Tidak Hadir" | "Perlu Verifikasi"
  keterangan?: string;
}

function formatDateTime(dateStr: string, timeStr: string): string {
  if (!timeStr) return "";
  const cleanTime = timeStr.includes(" ")
    ? timeStr.split(" ")[1]
    : timeStr.includes("T")
      ? timeStr.split("T")[1]
      : timeStr;
  if (!cleanTime) return "";
  const parts = cleanTime.split(":");
  if (parts.length < 2) return "";
  const h = parts[0].padStart(2, "0");
  const m = parts[1].padStart(2, "0");
  const s = (parts[2] || "00").slice(0, 2).padStart(2, "0");
  return `${dateStr} ${h}:${m}:${s}`;
}

export interface AktorRiwayat {
  isSuperadmin?: boolean;
  idKaryawan?: string | null;
}

const PESAN_TOLAK_SOD =
  "Anda tidak diizinkan mengubah, mengoreksi, atau mengimpor data absensi milik akun Anda sendiri.";

const ALLOWED_STATUS_KEHADIRAN = new Set([
  "Hadir",
  "Terlambat",
  "Sakit",
  "Izin",
  "Dispen",
  "Alfa",
]);

const ALLOWED_STATUS_ABSEN = new Set([
  "Lengkap",
  "Belum Pulang",
  "Perlu Verifikasi",
  "Tidak Hadir",
]);

function isStrictClockTime(raw: string): boolean {
  const trimmed = raw.trim();
  const clockPart = trimmed.includes(" ")
    ? (trimmed.split(" ")[1] ?? "")
    : trimmed.includes("T")
      ? (trimmed.split("T")[1] ?? "")
      : trimmed;
  if (trimmed !== clockPart) {
    const datePart = trimmed.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return false;
  }
  const m = clockPart.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return false;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const sec = m[3] ? Number(m[3]) : 0;
  return h >= 0 && h <= 23 && min >= 0 && min <= 59 && sec >= 0 && sec <= 59;
}

function addCalendarDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function isSelfMutationBlocked(
  aktor: AktorRiwayat | undefined,
  targetIdKaryawan: string,
): boolean {
  if (!aktor || aktor.isSuperadmin) return false;
  const ownId = aktor.idKaryawan?.trim() ?? "";
  return Boolean(
    ownId && targetIdKaryawan.trim() && ownId === targetIdKaryawan.trim(),
  );
}

export async function editAbsensiHarian(
  idSesi: string,
  patch: EditAbsensiHarianPatch,
  kodeOperator: string,
  aktor?: AktorRiwayat,
) {
  await ensureDbInitialized();

  const existRes = await db.execute({
    sql: "SELECT * FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
    args: [idSesi],
  });

  if (existRes.rows.length === 0) {
    return { sukses: false, pesan: "Data absensi harian tidak ditemukan." };
  }

  const current = existRes.rows[0] as Record<string, unknown>;
  const idKaryawan = String(current.id_karyawan ?? "");
  if (isSelfMutationBlocked(aktor, idKaryawan)) {
    return { sukses: false, forbidden: true, pesan: PESAN_TOLAK_SOD };
  }

  if (patch.jam_masuk !== undefined && patch.jam_masuk.trim() !== "") {
    if (!isStrictClockTime(patch.jam_masuk)) {
      return {
        sukses: false,
        pesan:
          "Format jam masuk harus HH:mm atau HH:mm:ss yang valid (00:00–23:59).",
      };
    }
  }
  if (patch.jam_pulang !== undefined && patch.jam_pulang.trim() !== "") {
    if (!isStrictClockTime(patch.jam_pulang)) {
      return {
        sukses: false,
        pesan:
          "Format jam pulang harus HH:mm atau HH:mm:ss yang valid (00:00–23:59).",
      };
    }
  }
  if (
    patch.status_kehadiran !== undefined &&
    patch.status_kehadiran.trim() !== "" &&
    !ALLOWED_STATUS_KEHADIRAN.has(patch.status_kehadiran.trim())
  ) {
    return { sukses: false, pesan: "Status kehadiran tidak valid." };
  }
  if (
    patch.status_absen !== undefined &&
    patch.status_absen.trim() !== "" &&
    !ALLOWED_STATUS_ABSEN.has(patch.status_absen.trim())
  ) {
    return { sukses: false, pesan: "Status absen tidak valid." };
  }

  const tanggal = String(current.tanggal);
  const idShift = Number(current.id_shift || 1);

  // Fetch shift details
  const shiftRes = await db.execute({
    sql: "SELECT jam_masuk, jam_pulang, jam_kerja_normal_menit, istirahat_menit, offset_istirahat_mulai FROM tbl_shift WHERE id_shift = ? LIMIT 1;",
    args: [idShift],
  });
  const aturanShiftBase = aturanShiftDariBaris(
    shiftRes.rows[0] as Record<string, unknown> | undefined,
  );
  const daftarHk = await bacaDaftarHariKhususDb(db);
  const adalahSiswa = await cekPersonilSiswaDb(db, idKaryawan);
  const jamPulangKhusus = cariJamPulangKhususTanggal(
    tanggal,
    adalahSiswa,
    daftarHk,
  );
  const aturanShift = terapkanJamPulangKhusus(aturanShiftBase, jamPulangKhusus);
  const shiftInMin = parseTimeToMinutes(aturanShift.jamMasuk) ?? 420;
  const shiftOutMin = parseTimeToMinutes(aturanShift.jamPulang) ?? 900;
  const isOvernightShift = shiftOutMin < shiftInMin;

  const nextDate = addCalendarDays(tanggal, 1);

  // Format jam masuk and jam pulang cleanly
  let checkInVal =
    patch.jam_masuk !== undefined
      ? patch.jam_masuk.trim()
      : String(current.jam_masuk || "");
  checkInVal = formatDateTime(tanggal, checkInVal);

  let checkOutVal =
    patch.jam_pulang !== undefined
      ? patch.jam_pulang.trim()
      : String(current.jam_pulang || "");
  if (checkOutVal) {
    const outMin = parseTimeToMinutes(checkOutVal) ?? 0;
    const inMin = parseTimeToMinutes(checkInVal);
    const isCross =
      inMin !== null ? outMin < inMin : isOvernightShift && outMin < shiftInMin;
    const outDate = isCross ? nextDate : tanggal;
    checkOutVal = formatDateTime(outDate, checkOutVal);
  }

  const statusKehadiran =
    patch.status_kehadiran !== undefined
      ? patch.status_kehadiran.trim()
      : String(current.status_kehadiran || "Hadir");

  const keterangan =
    patch.keterangan !== undefined
      ? patch.keterangan.trim()
      : String(current.keterangan || "");

  let calculatedLate = 0;
  let calculatedEarly = 0;
  let calculatedWork = 0;
  let calculatedOvertime = 0;
  let calculatedShortage = 0;

  if (["Sakit", "Izin", "Dispen", "Alfa"].includes(statusKehadiran)) {
    checkInVal = "";
    checkOutVal = "";
  } else {
    const inMin = parseTimeToMinutes(checkInVal);
    const outMin = parseTimeToMinutes(checkOutVal);

    let duration: number | null = null;
    if (inMin !== null && outMin !== null) {
      duration = outMin - inMin;
      if (duration < 0) {
        duration += 1440;
      } else if (
        checkOutVal.startsWith(nextDate) &&
        checkInVal.startsWith(tanggal) &&
        nextDate !== tanggal
      ) {
        duration += 1440;
      }
    }

    const hasil = hitungUlangAbsensiDariJam({
      masukMenit: inMin,
      durasiMenit: duration,
      shift: aturanShift,
    });
    calculatedLate = hasil.menitTerlambat;
    calculatedEarly = hasil.menitDatangAwal;
    calculatedWork = hasil.jamKerja;
    calculatedOvertime = hasil.lembur;
    calculatedShortage = hasil.jamKerjaKurang;
  }

  const statusAbsen =
    patch.status_absen !== undefined
      ? patch.status_absen.trim()
      : ["Sakit", "Izin", "Dispen", "Alfa"].includes(statusKehadiran)
        ? "Tidak Hadir"
        : checkInVal && checkOutVal
          ? "Lengkap"
          : checkInVal
            ? "Belum Pulang"
            : "Perlu Verifikasi";

  // ── Atomic transaction: UPDATE absensi + INSERT audit trail ────────────
  const tx = await db.transaction("write");
  try {
    await tx.execute({
      sql: `UPDATE absensi_harian SET
            jam_masuk = ?,
            jam_pulang = ?,
            status_kehadiran = ?,
            status_absen = ?,
            keterangan = ?,
            sumber = 'Koreksi Admin',
            update_terakhir = strftime('%Y-%m-%d %H:%M:%S', 'now', '+7 hours'),
            menit_terlambat = ?,
            menit_datang_awal = ?,
            jam_kerja = ?,
            lembur = ?,
            jam_kerja_kurang = ?
          WHERE id_sesi = ?;`,
      args: [
        checkInVal,
        checkOutVal,
        statusKehadiran,
        statusAbsen,
        keterangan,
        calculatedLate,
        calculatedEarly,
        calculatedWork,
        calculatedOvertime,
        calculatedShortage,
        idSesi,
      ],
    });

    // Audit trail
    await tx.execute({
      sql: `INSERT INTO audit_absensi (
            waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status
          ) VALUES (strftime('%Y-%m-%d %H:%M:%S', 'now', '+7 hours'), 'Edit Absensi', ?, ?, ?, ?, ?, 'Berhasil');`,
      args: [
        tanggal,
        String(current.id_karyawan),
        String(current.nama),
        idSesi,
        `Diedit oleh Operator ${kodeOperator}. Jam Masuk: '${checkInVal}', Jam Pulang: '${checkOutVal}', Status: '${statusKehadiran}/${statusAbsen}'.`,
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
    pesan: "Data absensi harian berhasil diperbarui.",
  };
}

export async function hapusAbsensiHarian(
  idSesi: string,
  kodeOperator = "SYSTEM",
  aktor?: AktorRiwayat,
) {
  await ensureDbInitialized();

  const existRes = await db.execute({
    sql: "SELECT id_karyawan, tanggal, nama FROM absensi_harian WHERE id_sesi = ? LIMIT 1;",
    args: [idSesi],
  });

  if (existRes.rows.length === 0) {
    return { sukses: false, pesan: "Data absensi harian tidak ditemukan." };
  }

  const current = existRes.rows[0] as Record<string, unknown>;
  if (isSelfMutationBlocked(aktor, String(current.id_karyawan ?? ""))) {
    return { sukses: false, forbidden: true, pesan: PESAN_TOLAK_SOD };
  }

  // Satu batch: penghapusan tanpa jejak audit tidak boleh terjadi. Waktu dari
  // jam database dalam WIB, format yang sama dengan jalur Rust.
  await db.batch(
    [
      {
        sql: "DELETE FROM absensi_harian WHERE id_sesi = ?;",
        args: [idSesi],
      },
      {
        sql: `INSERT INTO audit_absensi (
              waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status
            ) VALUES (strftime('%Y-%m-%d %H:%M:%S', 'now', '+7 hours'), 'Hapus Absensi', ?, ?, ?, ?, ?, 'Berhasil');`,
        args: [
          String(current.tanggal),
          String(current.id_karyawan),
          String(current.nama),
          idSesi,
          `Dihapus oleh Operator ${kodeOperator}.`,
        ],
      },
    ],
    "write",
  );

  return {
    sukses: true,
    pesan: "Data absensi harian berhasil dihapus.",
  };
}

export async function hapusLogScan(
  idLog: number | string,
  kodeOperator = "SYSTEM",
  aktor?: AktorRiwayat,
) {
  await ensureDbInitialized();

  const logRes = await db.execute({
    sql: "SELECT * FROM log_scan WHERE id_log = ? LIMIT 1;",
    args: [idLog],
  });

  if (logRes.rows.length === 0) {
    return { sukses: false, pesan: "Log scan tidak ditemukan." };
  }

  const log = logRes.rows[0] as Record<string, unknown>;
  const idKaryawan = String(log.id_karyawan);
  if (isSelfMutationBlocked(aktor, idKaryawan)) {
    return { sukses: false, forbidden: true, pesan: PESAN_TOLAK_SOD };
  }
  const tanggalKerja = String(log.tanggal_kerja);
  const jenisScanDeleted = String(log.jenis_scan || "");
  const referensi = String(log.id_referensi ?? "");
  let deletedAbsensiIdSesi: string[] = [];

  const tx = await db.transaction("write");
  try {
    await tx.execute({
      sql: "DELETE FROM log_scan WHERE id_log = ?;",
      args: [idLog],
    });

    // Log yang ditolak tidak pernah membentuk absensi, jadi menghapusnya
    // tidak boleh menyentuh absensi_harian sama sekali.
    if (
      (jenisScanDeleted === "Masuk" || jenisScanDeleted === "Pulang") &&
      String(log.status_proses ?? "") !== "Ditolak"
    ) {
      const rebuilt = await rebuildAttendanceFromLogs(
        tx,
        idKaryawan,
        tanggalKerja,
        {
          kind: "scan-log",
          jenisScan: jenisScanDeleted,
          ofCorrection: referensi.startsWith("KOR-"),
        },
      );
      deletedAbsensiIdSesi = rebuilt.deletedIdSesi;
    }

    // Riwayat asal ikut terhapus begitu tidak ada lagi log yang merujuknya.
    // Selama masih ada log lain dengan referensi sama — misalnya satu import
    // yang membuat baris Masuk DAN Pulang — riwayatnya dipertahankan supaya
    // log yang tersisa tidak menggantung tanpa asal-usul.
    //
    // Prefiks id_referensi membedakan sumbernya: `KOR-` koreksi admin, `IMP-`
    // import manual. ID penugasan backup tidak berawalan keduanya, jadi
    // penugasan backup tidak pernah ikut terhapus.
    if (referensi) {
      const sisaRes = await tx.execute({
        sql: "SELECT COUNT(*) AS total FROM log_scan WHERE COALESCE(id_referensi, '') = ?;",
        args: [referensi],
      });
      const masihDirujuk = Number(sisaRes.rows[0]?.total ?? 0) > 0;

      if (!masihDirujuk) {
        if (referensi.startsWith("KOR-")) {
          await tx.execute({
            sql: "DELETE FROM koreksi_admin WHERE id_referensi = ?;",
            args: [referensi],
          });
        } else if (referensi.startsWith("IMP-")) {
          await tx.execute({
            sql: "DELETE FROM import_offline WHERE event_key = ?;",
            args: [referensi],
          });
        }
      }
    }

    await tx.execute({
      sql: `INSERT INTO audit_absensi (
            waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status
          ) VALUES (strftime('%Y-%m-%d %H:%M:%S', 'now', '+7 hours'), 'Hapus Log Scan', ?, ?, ?, ?, ?, 'Berhasil');`,
      args: [
        tanggalKerja,
        idKaryawan,
        String(log.nama),
        String(idLog),
        `Log scan ${log.jenis_scan} (${log.jam_scan}) dihapus oleh Operator ${kodeOperator}.`,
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
    pesan: "Log scan berhasil dihapus dan absensi telah diperbarui.",
    deletedAbsensiIdSesi,
  };
}

/**
 * Log milik SATU baris import. Dulu semua log import orang itu pada tanggal
 * itu ikut dihapus, sehingga import lain hari yang sama kehilangan efeknya.
 * Log mode pengganti merujuk ID backup, dan log import lama berreferensi
 * kosong; keduanya dicocokkan lewat jamnya. Kembar `SQL_HAPUS_LOG_IMPORT` di
 * administration.rs (juga dipakai cloud saat menerapkan offline-import/delete).
 */
const SQL_HAPUS_LOG_IMPORT = `
  DELETE FROM log_scan
  WHERE id_referensi = ?1
     OR (sumber_data IN ('Import Offline', 'Import Manual')
         AND id_karyawan = ?2 AND tanggal_kerja = ?3
         AND (COALESCE(id_referensi, '') = ''
              OR id_referensi IN (
                SELECT id_backup FROM backup_karyawan
                WHERE id_karyawan_pengganti = ?2 AND tanggal_tugas = ?3))
         AND ((jenis_scan = 'Masuk' AND ?4 <> '' AND substr(jam_scan, 1, 5) = substr(?4, 1, 5))
           OR (jenis_scan = 'Pulang' AND ?5 <> '' AND substr(jam_scan, 1, 5) = substr(?5, 1, 5))));`;

export async function hapusImportOffline(
  eventKey: string,
  kodeOperator: string,
  aktor?: AktorRiwayat,
) {
  await ensureDbInitialized();

  const importRes = await db.execute({
    sql: "SELECT * FROM import_offline WHERE event_key = ? LIMIT 1;",
    args: [eventKey],
  });

  if (importRes.rows.length === 0) {
    return { sukses: false, pesan: "Data import offline tidak ditemukan." };
  }

  const imp = importRes.rows[0] as Record<string, unknown>;
  const idUnik = String(imp.id_unik);
  if (isSelfMutationBlocked(aktor, idUnik)) {
    return { sukses: false, forbidden: true, pesan: PESAN_TOLAK_SOD };
  }
  const tanggal = String(imp.tanggal);
  // Baris "Gagal" tidak pernah menulis absensi maupun log.
  const pernahDiterapkan = String(imp.status_proses) !== "Gagal";

  const tx = await db.transaction("write");
  try {
    await tx.execute({
      sql: "DELETE FROM import_offline WHERE event_key = ?;",
      args: [eventKey],
    });
    if (pernahDiterapkan) {
      await tx.execute({
        sql: SQL_HAPUS_LOG_IMPORT,
        args: [
          eventKey,
          idUnik,
          tanggal,
          String(imp.jam_masuk ?? ""),
          String(imp.jam_pulang ?? ""),
        ],
      });
      await rebuildAttendanceFromLogs(tx, idUnik, tanggal, {
        kind: "import",
      });
    }

    await tx.execute({
      sql: `INSERT INTO audit_absensi (
            waktu, jenis, tanggal, id_karyawan, nama, baris_referensi, detail, status
          ) VALUES (strftime('%Y-%m-%d %H:%M:%S', 'now', '+7 hours'), 'Hapus Import Offline', ?, ?, ?, ?, ?, 'Berhasil');`,
      args: [
        tanggal,
        idUnik,
        String(imp.nama || "-"),
        eventKey,
        `Baris import offline dihapus oleh Operator ${kodeOperator}.`,
      ],
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  } finally {
    tx.close();
  }

  return { sukses: true, pesan: "Data import offline berhasil dihapus." };
}
