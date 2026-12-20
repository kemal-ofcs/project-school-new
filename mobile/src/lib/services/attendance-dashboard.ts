import "server-only";

import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { db, ensureDbInitialized } from "@/lib/db";
import {
  parseHariKerja,
  tanggalValid,
  wajibMasuk,
} from "@/lib/validations/hari-kerja";
import {
  evaluateHolidayScan,
  type HolidayWhitelistEntry,
} from "@/lib/validations/holiday-whitelist";
import { klasifikasiJenisPersonil } from "@/lib/validations/kelompok-personil";
import {
  daftarTanggal,
  validateRentangLaporan,
} from "@/lib/validations/laporan-kehadiran";
import {
  hariSekolahUntuk,
  parseHariSekolah,
} from "@/lib/validations/nilai-akhir";

const GATE_SUMMARY_RANGE_SUBQUERY = `(
  SELECT
    id_karyawan,
    tanggal,
    MIN(NULLIF(TRIM(jam_masuk), '')) AS jam_masuk,
    MAX(NULLIF(TRIM(jam_pulang), '')) AS jam_pulang,
    MAX(CASE
      WHEN COALESCE(status_kehadiran, '') IN ('Hadir', 'Terlambat')
        OR (COALESCE(TRIM(jam_masuk), '') <> '' AND COALESCE(status_kehadiran, '') <> 'Alfa')
      THEN 1 ELSE 0
    END) AS hadir_gerbang,
    CASE
      WHEN MAX(CASE
        WHEN COALESCE(status_kehadiran, '') IN ('Hadir', 'Terlambat')
          OR (COALESCE(TRIM(jam_masuk), '') <> '' AND COALESCE(status_kehadiran, '') <> 'Alfa')
        THEN 1 ELSE 0
      END) = 1 THEN 'Hadir'
      WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Sakit' THEN 1 ELSE 0 END) = 1 THEN 'Sakit'
      WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Izin' THEN 1 ELSE 0 END) = 1 THEN 'Izin'
      WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') IN ('Dispen', 'Dispensasi') THEN 1 ELSE 0 END) = 1 THEN 'Dispen'
      WHEN MAX(CASE WHEN COALESCE(status_kehadiran, '') = 'Alfa' THEN 1 ELSE 0 END) = 1 THEN 'Alfa'
      ELSE ''
    END AS status_kehadiran,
    MAX(COALESCE(menit_terlambat, 0)) AS menit_terlambat
  FROM absensi_harian
  WHERE tanggal BETWEEN ? AND ?
  GROUP BY id_karyawan, tanggal
)`;

export interface AttendanceDashboardCategoryMetrics {
  total: number;
  hadir: number;
  terlambat: number;
  sakit: number;
  izin: number;
  dispen: number;
  alfa: number;
  hari_wajib: number;
  persentase: number;
}

export interface AttendanceDashboardRombelItem {
  id_rombel: string;
  nama_rombel: string;
  total_siswa: number;
  hadir: number;
  sakit_izin: number;
  alfa: number;
  hari_wajib: number;
  persentase: number;
}

export interface AttendanceDashboardTeacherItem {
  id_karyawan: string;
  nama_lengkap: string;
  jabatan: string;
  jenis_personil: "Guru" | "Karyawan";
  jam_masuk: string;
  jam_pulang: string;
  status_kehadiran: string;
  menit_terlambat: number;
  hadir: number;
  terlambat: number;
  sakit: number;
  izin: number;
  dispen: number;
  alfa: number;
  hari_wajib: number;
  persentase: number;
}

export interface AttendanceDashboardAnomaliBolosItem {
  tanggal: string;
  id_siswa: string;
  nama_siswa: string;
  nama_rombel: string;
  jam_masuk_gerbang: string;
  mapel_alfa: string;
  jumlah_mapel_alfa: number;
}

export interface AttendanceDashboardMetrics {
  tanggal: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  is_rentang: boolean;
  jumlah_hari: number;
  siswa: AttendanceDashboardCategoryMetrics;
  guru: AttendanceDashboardCategoryMetrics;
  karyawan: AttendanceDashboardCategoryMetrics;
  rekapRombel: AttendanceDashboardRombelItem[];
  rekapGuru: AttendanceDashboardTeacherItem[];
  anomaliBolos: number;
  anomaliBolosSiswaUnik: number;
  daftarAnomaliBolos: AttendanceDashboardAnomaliBolosItem[];
}

export class AttendanceDashboardValidationError extends Error {}

function hitungPersen(hadir: number, pembagi: number): number {
  if (pembagi <= 0) return 0;
  return Math.min(100, Math.round((hadir / pembagi) * 100));
}

function emptyCategory(total = 0): AttendanceDashboardCategoryMetrics {
  return {
    total,
    hadir: 0,
    terlambat: 0,
    sakit: 0,
    izin: 0,
    dispen: 0,
    alfa: 0,
    hari_wajib: 0,
    persentase: 0,
  };
}

export function resolveRentangAudit(filter?: {
  tanggal?: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
}): { mulai: string; selesai: string } {
  const mulaiRaw = filter?.tanggal_mulai?.trim() || "";
  const selesaiRaw = filter?.tanggal_selesai?.trim() || "";
  if (Boolean(mulaiRaw) !== Boolean(selesaiRaw)) {
    throw new AttendanceDashboardValidationError(
      "Tanggal mulai dan tanggal selesai wajib diisi bersama.",
    );
  }
  if (mulaiRaw && selesaiRaw) {
    const valid = validateRentangLaporan(mulaiRaw, selesaiRaw);
    if (!valid.ok) {
      throw new AttendanceDashboardValidationError(valid.error);
    }
    return valid.value;
  }
  const singleRaw = filter?.tanggal?.trim() || "";
  if (singleRaw) {
    if (!tanggalValid(singleRaw)) {
      throw new AttendanceDashboardValidationError(
        "Tanggal laporan tidak valid.",
      );
    }
    return { mulai: singleRaw, selesai: singleRaw };
  }
  const today = formatTanggalOperasional(new Date());
  return { mulai: today, selesai: today };
}

interface DailySummaryRow {
  jam_masuk: string;
  jam_pulang: string;
  hadir_gerbang: number;
  status_kehadiran: string;
  menit_terlambat: number;
}

export async function getAttendanceDashboardMetrics(filter?: {
  tanggal?: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
}): Promise<AttendanceDashboardMetrics> {
  const { mulai, selesai } = resolveRentangAudit(filter);
  await ensureDbInitialized();

  const daftarTgl = daftarTanggal(mulai, selesai);
  const isRentang = mulai !== selesai;

  // Tanggal operasional WIB + Hari Sekolah dari database
  const umumRes = await db.execute(
    "SELECT date('now', '+7 hours') AS hari_ini, (SELECT value FROM setting_gex_system WHERE key = 'hari_sekolah') AS hari_sekolah;",
  );
  const hariIniWib = String(
    umumRes.rows[0]?.hari_ini ?? formatTanggalOperasional(new Date()),
  );
  const hariSekolah = parseHariSekolah(
    umumRes.rows[0]?.hari_sekolah == null
      ? null
      : String(umumRes.rows[0].hari_sekolah),
  );

  // Personil aktif beserta klasifikasi 3 kategori kanonik
  const personilRes = await db.execute(`
    SELECT
      m.id_unik,
      m.nama,
      COALESCE(m.divisi, '') AS divisi,
      COALESCE(m.jabatan_status, '') AS jabatan_status,
      COALESCE(m.jenis_personil, '') AS jenis_personil,
      CASE WHEN s.id_siswa IS NOT NULL THEN 1 ELSE 0 END AS ada_siswa,
      CASE WHEN g.id_guru IS NOT NULL THEN 1 ELSE 0 END AS ada_guru,
      COALESCE(s.id_rombel, '') AS id_rombel,
      sh.hari_kerja,
      sh.kode_shift,
      (SELECT u.id_unit FROM akademik_unit u
        WHERE LOWER(TRIM(u.nama_unit)) = LOWER(TRIM(m.unit))
        ORDER BY u.id_unit LIMIT 1) AS id_unit_siswa
    FROM master_data m
    LEFT JOIN siswa_data s ON s.id_siswa = m.id_unik
    LEFT JOIN guru_data g ON g.id_guru = m.id_unik
    LEFT JOIN tbl_shift sh ON sh.id_shift = m.id_shift
    WHERE m.status_aktif = 'Aktif'
    ORDER BY m.nama ASC;
  `);

  const absensiRes = await db.execute({
    sql: `
      SELECT id_karyawan, tanggal, jam_masuk, jam_pulang, hadir_gerbang, status_kehadiran, menit_terlambat
      FROM ${GATE_SUMMARY_RANGE_SUBQUERY} ah;
    `,
    args: [mulai, selesai],
  });

  const absensiMap = new Map<string, DailySummaryRow>();
  for (const row of absensiRes.rows) {
    const id = String(row.id_karyawan ?? "");
    const tgl = String(row.tanggal ?? "");
    absensiMap.set(`${id}|${tgl}`, {
      jam_masuk: String(row.jam_masuk ?? ""),
      jam_pulang: String(row.jam_pulang ?? ""),
      hadir_gerbang: Number(row.hadir_gerbang ?? 0),
      status_kehadiran: String(row.status_kehadiran ?? ""),
      menit_terlambat: Number(row.menit_terlambat ?? 0),
    });
  }

  let liburSet = new Set<string>();
  let whitelist: HolidayWhitelistEntry[] = [];
  if (isRentang) {
    const [liburRes, wlRes] = await Promise.all([
      db.execute({
        sql: "SELECT tanggal FROM tbl_hari_libur WHERE status_aktif = 1 AND tanggal BETWEEN ? AND ?;",
        args: [mulai, selesai],
      }),
      db.execute({
        sql: `SELECT id, scope_type, scope_value, tanggal_libur, keterangan, status_aktif
              FROM hari_libur_whitelist
              WHERE status_aktif = 1
                AND (COALESCE(TRIM(tanggal_libur), '') = '' OR tanggal_libur BETWEEN ? AND ?);`,
        args: [mulai, selesai],
      }),
    ]);
    liburSet = new Set(liburRes.rows.map((r) => String(r.tanggal ?? "")));
    whitelist = wlRes.rows.map((r) => ({
      id: String(r.id ?? ""),
      scope_type: String(r.scope_type ?? ""),
      scope_value: String(r.scope_value ?? ""),
      tanggal_libur: r.tanggal_libur == null ? null : String(r.tanggal_libur),
      keterangan: r.keterangan == null ? null : String(r.keterangan),
      status_aktif: Number(r.status_aktif ?? 0),
    }));
  }

  const rombelMasterRes = await db.execute(`
    SELECT r.id_rombel, r.nama_rombel
    FROM akademik_rombel r
    INNER JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = r.id_tahun_ajaran AND ta.is_aktif = 1
    WHERE r.is_aktif = 1
    ORDER BY r.nama_rombel ASC;
  `);

  const rombelMap = new Map<string, AttendanceDashboardRombelItem>();
  for (const r of rombelMasterRes.rows) {
    const id = String(r.id_rombel);
    rombelMap.set(id, {
      id_rombel: id,
      nama_rombel: String(r.nama_rombel),
      total_siswa: 0,
      hadir: 0,
      sakit_izin: 0,
      alfa: 0,
      hari_wajib: 0,
      persentase: 0,
    });
  }

  const siswa = emptyCategory();
  const guru = emptyCategory();
  const karyawan = emptyCategory();
  const rekapGuru: AttendanceDashboardTeacherItem[] = [];

  for (const row of personilRes.rows) {
    const idUnik = String(row.id_unik ?? "");
    const nama = String(row.nama ?? idUnik);
    const divisi = String(row.divisi ?? "");
    const jabatanRaw = String(row.jabatan_status ?? "").trim();
    const kategori = klasifikasiJenisPersonil({
      jenisPersonil: String(row.jenis_personil ?? ""),
      jabatanStatus: jabatanRaw,
      adaDiSiswaData: Number(row.ada_siswa ?? 0) === 1,
      adaDiGuruData: Number(row.ada_guru ?? 0) === 1,
    });
    const idRombel = String(row.id_rombel ?? "");
    const idUnitSiswa =
      row.id_unit_siswa == null ? null : String(row.id_unit_siswa);
    const hariMasuk =
      kategori === "PESERTA_DIDIK"
        ? hariSekolahUntuk(hariSekolah, idUnitSiswa)
        : parseHariKerja(
            row.hari_kerja == null ? null : String(row.hari_kerja),
          );
    const kodeShiftNum = Number(row.kode_shift);
    const kodeShift = Number.isFinite(kodeShiftNum) ? kodeShiftNum : null;

    const bucket =
      kategori === "PESERTA_DIDIK"
        ? siswa
        : kategori === "GURU"
          ? guru
          : karyawan;
    bucket.total += 1;

    const rombelItem = idRombel ? rombelMap.get(idRombel) : undefined;
    if (rombelItem && kategori === "PESERTA_DIDIK") {
      rombelItem.total_siswa += 1;
    }

    let pHadir = 0;
    let pTelat = 0;
    let pMenitTelat = 0;
    let pSakit = 0;
    let pIzin = 0;
    let pDispen = 0;
    let pAlfa = 0;
    let pWajib = 0;
    let jamMasukSingle = "";
    let jamPulangSingle = "";
    let statusSingle = "Belum Hadir";

    if (!isRentang) {
      const rec = absensiMap.get(`${idUnik}|${mulai}`);
      bucket.hari_wajib += 1;
      pWajib = 1;
      if (rombelItem && kategori === "PESERTA_DIDIK") {
        rombelItem.hari_wajib += 1;
      }
      if (rec) {
        jamMasukSingle = rec.jam_masuk;
        jamPulangSingle = rec.jam_pulang;
        statusSingle = rec.status_kehadiran || "Belum Hadir";
        pMenitTelat = rec.menit_terlambat;
        const isHadir =
          rec.hadir_gerbang === 1 || rec.status_kehadiran === "Hadir";
        if (isHadir) {
          bucket.hadir += 1;
          pHadir += 1;
          if (rombelItem && kategori === "PESERTA_DIDIK") rombelItem.hadir += 1;
        }
        if (rec.menit_terlambat > 0) {
          bucket.terlambat += 1;
          pTelat += 1;
        }
        if (rec.status_kehadiran === "Sakit") {
          bucket.sakit += 1;
          pSakit += 1;
          if (rombelItem && kategori === "PESERTA_DIDIK") {
            rombelItem.sakit_izin += 1;
          }
        } else if (rec.status_kehadiran === "Izin") {
          bucket.izin += 1;
          pIzin += 1;
          if (rombelItem && kategori === "PESERTA_DIDIK") {
            rombelItem.sakit_izin += 1;
          }
        } else if (rec.status_kehadiran === "Dispen") {
          bucket.dispen += 1;
          pDispen += 1;
          if (rombelItem && kategori === "PESERTA_DIDIK") {
            rombelItem.sakit_izin += 1;
          }
        } else if (rec.status_kehadiran === "Alfa") {
          bucket.alfa += 1;
          pAlfa += 1;
          if (rombelItem && kategori === "PESERTA_DIDIK") rombelItem.alfa += 1;
        }
      }
    } else {
      for (const t of daftarTgl) {
        if (t > hariIniWib) continue;
        const rec = absensiMap.get(`${idUnik}|${t}`);
        const isLibur = liburSet.has(t);
        const masukJadwal = wajibMasuk({
          tanggal: t,
          hariMasuk,
          libur: isLibur,
          masukSaatLibur:
            isLibur &&
            evaluateHolidayScan(whitelist, {
              tanggal: t,
              divisi,
              kodeShift,
            }).allowed,
        });

        if (rec) {
          bucket.hari_wajib += 1;
          pWajib += 1;
          if (rombelItem && kategori === "PESERTA_DIDIK") {
            rombelItem.hari_wajib += 1;
          }
          const isHadir =
            rec.hadir_gerbang === 1 || rec.status_kehadiran === "Hadir";
          if (isHadir) {
            bucket.hadir += 1;
            pHadir += 1;
            if (rombelItem && kategori === "PESERTA_DIDIK") {
              rombelItem.hadir += 1;
            }
          }
          if (rec.menit_terlambat > 0) {
            bucket.terlambat += 1;
            pTelat += 1;
            pMenitTelat += rec.menit_terlambat;
          }
          if (rec.status_kehadiran === "Sakit") {
            bucket.sakit += 1;
            pSakit += 1;
            if (rombelItem && kategori === "PESERTA_DIDIK") {
              rombelItem.sakit_izin += 1;
            }
          } else if (rec.status_kehadiran === "Izin") {
            bucket.izin += 1;
            pIzin += 1;
            if (rombelItem && kategori === "PESERTA_DIDIK") {
              rombelItem.sakit_izin += 1;
            }
          } else if (rec.status_kehadiran === "Dispen") {
            bucket.dispen += 1;
            pDispen += 1;
            if (rombelItem && kategori === "PESERTA_DIDIK") {
              rombelItem.sakit_izin += 1;
            }
          } else if (rec.status_kehadiran === "Alfa") {
            bucket.alfa += 1;
            pAlfa += 1;
            if (rombelItem && kategori === "PESERTA_DIDIK") {
              rombelItem.alfa += 1;
            }
          }
        } else if (masukJadwal) {
          bucket.hari_wajib += 1;
          pWajib += 1;
          if (rombelItem && kategori === "PESERTA_DIDIK") {
            rombelItem.hari_wajib += 1;
          }
        }
      }
    }

    if (kategori === "GURU" || kategori === "KARYAWAN") {
      const jenisLabel: "Guru" | "Karyawan" =
        kategori === "GURU" ? "Guru" : "Karyawan";
      rekapGuru.push({
        id_karyawan: idUnik,
        nama_lengkap: nama,
        jabatan: jabatanRaw || jenisLabel,
        jenis_personil: jenisLabel,
        jam_masuk: jamMasukSingle,
        jam_pulang: jamPulangSingle,
        status_kehadiran: isRentang ? "Rekap Rentang" : statusSingle,
        menit_terlambat: pMenitTelat,
        hadir: pHadir,
        terlambat: pTelat,
        sakit: pSakit,
        izin: pIzin,
        dispen: pDispen,
        alfa: pAlfa,
        hari_wajib: pWajib,
        persentase: hitungPersen(pHadir, isRentang ? pWajib : 1),
      });
    }
  }

  siswa.persentase = hitungPersen(
    siswa.hadir,
    isRentang ? siswa.hari_wajib : siswa.total,
  );
  guru.persentase = hitungPersen(
    guru.hadir,
    isRentang ? guru.hari_wajib : guru.total,
  );
  karyawan.persentase = hitungPersen(
    karyawan.hadir,
    isRentang ? karyawan.hari_wajib : karyawan.total,
  );

  const rekapRombel = [...rombelMap.values()].map((item) => ({
    ...item,
    persentase: hitungPersen(
      item.hadir,
      isRentang ? item.hari_wajib : item.total_siswa,
    ),
  }));

  // Anomali bolos: jumlah kasus (siswa x tanggal), siswa unik, & daftar rincian (maks 200)
  const bolosCountRes = await db.execute({
    sql: `
      SELECT
        COUNT(DISTINCT ah.id_karyawan || '|' || ah.tanggal) AS total_kasus,
        COUNT(DISTINCT ah.id_karyawan) AS siswa_unik
      FROM ${GATE_SUMMARY_RANGE_SUBQUERY} ah
      JOIN presensi_mapel pm ON pm.tanggal = ah.tanggal
      JOIN presensi_mapel_detail pmd ON pmd.id_presensi_mapel = pm.id_presensi_mapel
           AND pmd.id_siswa = ah.id_karyawan
      WHERE ah.hadir_gerbang = 1
        AND pmd.status = 'Alfa';
    `,
    args: [mulai, selesai],
  });
  const anomaliBolos = Number(bolosCountRes.rows[0]?.total_kasus ?? 0);
  const anomaliBolosSiswaUnik = Number(bolosCountRes.rows[0]?.siswa_unik ?? 0);

  const bolosListRes = await db.execute({
    sql: `
      SELECT
        ah.tanggal,
        ah.id_karyawan AS id_siswa,
        COALESCE(m.nama, ah.id_karyawan) AS nama_siswa,
        COALESCE(r.nama_rombel, '-') AS nama_rombel,
        COALESCE(ah.jam_masuk, '') AS jam_masuk_gerbang,
        GROUP_CONCAT(DISTINCT COALESCE(NULLIF(TRIM(mp.nama_mapel), ''), pm.id_mapel)) AS mapel_alfa,
        COUNT(DISTINCT pm.id_presensi_mapel) AS jumlah_mapel_alfa
      FROM ${GATE_SUMMARY_RANGE_SUBQUERY} ah
      JOIN presensi_mapel pm ON pm.tanggal = ah.tanggal
      JOIN presensi_mapel_detail pmd ON pmd.id_presensi_mapel = pm.id_presensi_mapel
           AND pmd.id_siswa = ah.id_karyawan
      LEFT JOIN master_data m ON m.id_unik = ah.id_karyawan
      LEFT JOIN akademik_rombel r ON r.id_rombel = pm.id_rombel
      LEFT JOIN akademik_mapel mp ON mp.id_mapel = pm.id_mapel
      WHERE ah.hadir_gerbang = 1
        AND pmd.status = 'Alfa'
      GROUP BY ah.tanggal, ah.id_karyawan, m.nama, r.nama_rombel, ah.jam_masuk
      ORDER BY ah.tanggal DESC, nama_siswa ASC
      LIMIT 200;
    `,
    args: [mulai, selesai],
  });

  const daftarAnomaliBolos: AttendanceDashboardAnomaliBolosItem[] =
    bolosListRes.rows.map((r) => ({
      tanggal: String(r.tanggal ?? ""),
      id_siswa: String(r.id_siswa ?? ""),
      nama_siswa: String(r.nama_siswa ?? ""),
      nama_rombel: String(r.nama_rombel ?? "-"),
      jam_masuk_gerbang: String(r.jam_masuk_gerbang ?? ""),
      mapel_alfa: String(r.mapel_alfa ?? "-"),
      jumlah_mapel_alfa: Number(r.jumlah_mapel_alfa ?? 0),
    }));

  return {
    tanggal: mulai,
    tanggal_mulai: mulai,
    tanggal_selesai: selesai,
    is_rentang: isRentang,
    jumlah_hari: daftarTgl.length,
    siswa,
    guru,
    karyawan,
    rekapRombel,
    rekapGuru,
    anomaliBolos,
    anomaliBolosSiswaUnik,
    daftarAnomaliBolos,
  };
}
