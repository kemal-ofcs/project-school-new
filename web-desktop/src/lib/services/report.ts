import "server-only";

import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { db, ensureDbInitialized } from "@/lib/db";
import { auditKualitasAbsensi } from "@/lib/services/attendance-audit";
import { tanggalValid } from "@/lib/validations/hari-kerja";
import { LAPORAN_PENGAJUAN_SQL } from "@/lib/validations/hr-pengajuan";
import {
  type KelompokPersonilFilter,
  parseKelompokPersonilFilter,
  SQL_CASE_LABEL_PERSONIL_M,
  sqlFilterKelompokId,
  sqlFilterKelompokM,
} from "@/lib/validations/kelompok-personil";
import {
  type DataLaporanKehadiran,
  validateRentangLaporan,
} from "@/lib/validations/laporan-kehadiran";
import { KUNCI_HARI_SEKOLAH } from "@/lib/validations/nilai-akhir";

export interface DashboardMetrics {
  totalKaryawan: number;
  hadirHariIni: number;
  terlambatHariIni: number;
  sakitIzinHariIni: number;
  alfaHariIni: number;
  persentaseKehadiran: number;
  /** Dijadwalkan masuk hari ini: hari kerja shift / Hari Sekolah, bukan libur. */
  wajibAbsenHariIni: number;
  /** Wajib masuk, belum ada baris absensi, tidak ditutup pengajuan berlaku. */
  belumAbsenHariIni: number;
  /** Aktif tetapi tidak dijadwalkan masuk hari ini. */
  liburHariIni: number;
}

export interface RekapBulananItem {
  idKaryawan: string;
  nama: string;
  divisi: string;
  jenisPersonil: string;
  totalHadir: number;
  totalTerlambat: number; // Menit
  frekuensiTelat: number;
  totalSakit: number;
  totalIzin: number;
  totalDispen: number;
  totalAlfa: number;
  totalJamKerja: number; // Jam
  totalLembur: number; // Jam
}

/** Hitungan kehadiran satu tanggal; kategorinya saling lepas per orang. */
export interface RekapTanggal {
  tanggal: string;
  tepat_waktu: number;
  terlambat: number;
  sakit_izin: number;
  alfa: number;
}

export interface TrenMingguan {
  /** Senin pekan berjalan (WIB), dihitung SQLite, bukan jam perangkat. */
  mulai: string;
  hari_ini: string;
  /** Hanya tanggal yang punya data; tanggal lain berarti nol. */
  hari: RekapTanggal[];
}

/**
 * Satu orang dihitung SEKALI per tanggal walau punya beberapa sesi
 * (`izinkan_multi_sesi`); menghitung baris mentah menggandakannya. Hadir
 * mengikuti leger (`attendance-ledger.ts`): scan gerbang yang bukan Alfa ATAU
 * status Hadir/Terlambat. Terlambat bila SALAH SATU sesi terlambat. Hadir
 * menang atas Sakit/Izin, yang menang atas Alfa. Cermin persis
 * `REKAP_PER_TANGGAL_SQL` di `administration.rs`; keduanya diuji dengan fixture
 * yang sama (`report.test.ts` ↔ `rekap_per_tanggal_*`).
 */
function buildRekapPerTanggalSql(kelompok: KelompokPersonilFilter): string {
  const joinAndWhere =
    kelompok === "SEMUA"
      ? "WHERE tanggal BETWEEN ? AND ?"
      : `LEFT JOIN master_data m ON m.id_unik = absensi_harian.id_karyawan
         WHERE absensi_harian.tanggal BETWEEN ? AND ? AND ${sqlFilterKelompokId("absensi_harian.id_karyawan", kelompok)}`;
  return `
    SELECT tanggal,
      SUM(CASE WHEN hadir = 1 AND telat = 0 THEN 1 ELSE 0 END) AS tepat_waktu,
      SUM(CASE WHEN hadir = 1 AND telat > 0 THEN 1 ELSE 0 END) AS terlambat,
      SUM(CASE WHEN hadir = 0 AND sakit_izin = 1 THEN 1 ELSE 0 END) AS sakit_izin,
      SUM(CASE WHEN hadir = 0 AND sakit_izin = 0 AND alfa = 1 THEN 1 ELSE 0 END) AS alfa
    FROM (
      SELECT id_karyawan, tanggal,
        MAX(CASE
          WHEN (COALESCE(TRIM(jam_masuk), '') <> ''
                AND COALESCE(status_kehadiran, '') <> 'Alfa')
            OR status_kehadiran IN ('Hadir', 'Terlambat')
          THEN 1 ELSE 0 END) AS hadir,
        MAX(COALESCE(menit_terlambat, 0)) AS telat,
        MAX(CASE WHEN status_kehadiran IN ('Sakit', 'Izin', 'Dispen', 'Dispensasi')
          THEN 1 ELSE 0 END) AS sakit_izin,
        MAX(CASE WHEN status_kehadiran = 'Alfa' THEN 1 ELSE 0 END) AS alfa
      FROM absensi_harian
      ${joinAndWhere}
      GROUP BY id_karyawan, tanggal
    )
    GROUP BY tanggal
    ORDER BY tanggal;
  `;
}

export async function rekapPerTanggal(
  mulai: string,
  selesai: string,
  kelompok: KelompokPersonilFilter = "SEMUA",
): Promise<RekapTanggal[]> {
  const k = parseKelompokPersonilFilter(kelompok);
  const result = await db.execute({
    sql: buildRekapPerTanggalSql(k),
    args: [mulai, selesai],
  });
  return result.rows.map((row) => ({
    tanggal: String(row.tanggal),
    tepat_waktu: Number(row.tepat_waktu || 0),
    terlambat: Number(row.terlambat || 0),
    sakit_izin: Number(row.sakit_izin || 0),
    alfa: Number(row.alfa || 0),
  }));
}

export async function getTrenMingguan(
  kelompok: KelompokPersonilFilter = "SEMUA",
): Promise<TrenMingguan> {
  const k = parseKelompokPersonilFilter(kelompok);
  await ensureDbInitialized();
  // `weekday 0` maju ke Minggu terdekat (hari ini bila sudah Minggu), lalu
  // mundur 6 hari ke Senin pekan yang sama.
  const pekan = await db.execute(`
    SELECT date('now', '+7 hours', 'weekday 0', '-6 days') AS mulai,
      date('now', '+7 hours', 'weekday 0') AS selesai,
      date('now', '+7 hours') AS hari_ini;
  `);
  const { mulai, selesai, hari_ini } = pekan.rows[0] as Record<string, unknown>;
  return {
    mulai: String(mulai),
    hari_ini: String(hari_ini),
    hari: await rekapPerTanggal(String(mulai), String(selesai), k),
  };
}

export async function getDashboardMetrics(
  kelompok: KelompokPersonilFilter = "SEMUA",
): Promise<DashboardMetrics> {
  const k = parseKelompokPersonilFilter(kelompok);
  await ensureDbInitialized();

  const todayStr = formatTanggalOperasional(new Date());

  // 1. Total Personil Aktif sesuai kelompok
  const empRes = await db.execute(
    `SELECT COUNT(*) as count FROM master_data m WHERE m.status_aktif = 'Aktif' AND ${sqlFilterKelompokM(k)};`,
  );
  const totalKaryawan = Number(empRes.rows[0]?.count || 0);

  // 2. Statistik hari ini: rumus yang sama dengan tren mingguan, sehingga
  //    kartu KPI, donat, dan batang hari ini tidak pernah berselisih.
  const [hariIni] = await rekapPerTanggal(todayStr, todayStr, k);
  const terlambatHariIni = hariIni?.terlambat ?? 0;
  const hadirHariIni = (hariIni?.tepat_waktu ?? 0) + terlambatHariIni;
  const sakitIzinHariIni = hariIni?.sakit_izin ?? 0;
  const alfaHariIni = hariIni?.alfa ?? 0;

  // Jadwal masuk dari audit kualitas absensi (kembar `get_attendance_audit_for_group`).
  const { ringkasan } = await auditKualitasAbsensi(
    todayStr,
    undefined,
    undefined,
    k,
  );
  const wajibAbsenHariIni = ringkasan.wajibAbsen;
  const belumAbsenHariIni =
    ringkasan.belumScanMasuk + ringkasan.menungguJamAbsen;
  const liburHariIni = Math.max(
    0,
    ringkasan.totalKaryawanAktif -
      wajibAbsenHariIni -
      ringkasan.shiftTidakValid,
  );

  const persentaseKehadiran =
    wajibAbsenHariIni > 0
      ? Math.min(100, Math.round((hadirHariIni / wajibAbsenHariIni) * 100))
      : 0;

  return {
    totalKaryawan,
    hadirHariIni,
    terlambatHariIni,
    sakitIzinHariIni,
    alfaHariIni,
    persentaseKehadiran,
    wajibAbsenHariIni,
    belumAbsenHariIni,
    liburHariIni,
  };
}

export async function getRekapHarian(filter?: {
  tanggal?: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
  divisi?: string;
  kelompok?: KelompokPersonilFilter;
  limit?: number;
  offset?: number;
}) {
  const kelompok = parseKelompokPersonilFilter(filter?.kelompok);
  await ensureDbInitialized();

  const limit = Math.min(2000, Math.max(1, filter?.limit || 2000));
  const offset = Math.max(0, filter?.offset || 0);

  let query = `
    SELECT a.*, m.kode_karyawan, s.nama_shift, s.kode_shift,
      ${SQL_CASE_LABEL_PERSONIL_M} AS jenis_personil
    FROM absensi_harian a
    LEFT JOIN master_data m ON a.id_karyawan = m.id_unik
    LEFT JOIN tbl_shift s ON a.id_shift = s.id_shift
  `;
  const params: (string | number | boolean | null)[] = [];

  if (filter?.tanggal_mulai && filter?.tanggal_selesai) {
    query += " WHERE a.tanggal >= ? AND a.tanggal <= ?";
    params.push(filter.tanggal_mulai, filter.tanggal_selesai);
  } else {
    const tanggalStr = filter?.tanggal || formatTanggalOperasional(new Date());
    query += " WHERE a.tanggal = ?";
    params.push(tanggalStr);
  }

  if (filter?.divisi) {
    query += " AND a.kelas_divisi = ?";
    params.push(filter.divisi);
  }

  if (kelompok !== "SEMUA") {
    query += ` AND ${sqlFilterKelompokId("a.id_karyawan", kelompok)}`;
  }

  query += " ORDER BY a.update_terakhir DESC, a.tanggal DESC, a.nama ASC";
  query += " LIMIT ? OFFSET ?;";
  params.push(limit, offset);

  const res = await db.execute({ sql: query, args: params });
  return res.rows as unknown as Record<string, unknown>[];
}

export async function getRiwayatScan(filter?: {
  tanggal?: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  await ensureDbInitialized();
  const search = filter?.search?.trim() || "";
  const limit = Math.min(500, Math.max(1, filter?.limit || 200));
  const offset = Math.max(0, filter?.offset || 0);

  let whereClause = "";
  const params: (string | number | boolean | null)[] = [];

  if (filter?.tanggal_mulai && filter?.tanggal_selesai) {
    whereClause = "tanggal_kerja >= ? AND tanggal_kerja <= ?";
    params.push(filter.tanggal_mulai, filter.tanggal_selesai);
  } else {
    const tanggal = filter?.tanggal || formatTanggalOperasional(new Date());
    whereClause = "tanggal_kerja = ?";
    params.push(tanggal);
  }

  params.push(
    search,
    `%${search}%`,
    `%${search}%`,
    `%${search}%`,
    `%${search}%`,
    `%${search}%`,
    limit,
    offset,
  );

  const result = await db.execute({
    sql: `
      SELECT id_log, timestamp_scan, tanggal_kerja, jam_scan, id_karyawan,
        nama, divisi, jenis_scan, status_proses, sumber_data,
        catatan_sistem, keterangan, menit_terlambat, menit_datang_awal,
        id_referensi, kode_operator
      FROM log_scan
      WHERE ${whereClause}
        AND (? = '' OR nama LIKE ? OR id_karyawan LIKE ? OR divisi LIKE ? OR id_referensi LIKE ? OR kode_operator LIKE ?)
      ORDER BY timestamp_scan DESC, id_log DESC
      LIMIT ? OFFSET ?;
    `,
    args: params,
  });
  return result.rows as unknown as Record<string, unknown>[];
}

export async function getRekapBulanan(filter?: {
  bulan?: string; // Nama Bulan (e.g. "Agustus")
  tahun?: number;
  divisi?: string;
  kelompok?: KelompokPersonilFilter;
}): Promise<RekapBulananItem[]> {
  const kelompok = parseKelompokPersonilFilter(filter?.kelompok);
  await ensureDbInitialized();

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
  const operationalDate = formatTanggalOperasional(new Date());
  const operationalYear = Number(operationalDate.slice(0, 4));
  const operationalMonth = Number(operationalDate.slice(5, 7));
  const bulanStr =
    filter?.bulan || monthNames[operationalMonth - 1] || "Agustus";
  const tahunNum = filter?.tahun || operationalYear;

  const params: (string | number | boolean | null)[] = [bulanStr, tahunNum];
  let divisiClause = "";
  if (filter?.divisi) {
    divisiClause = " AND a.kelas_divisi = ?";
    params.push(filter.divisi);
  }
  const kelompokClause =
    kelompok === "SEMUA"
      ? ""
      : ` AND ${sqlFilterKelompokId("a.id_karyawan", kelompok)}`;

  const query = `
    SELECT
      id_karyawan,
      MAX(nama) AS nama,
      MAX(divisi) AS divisi,
      MAX(jenis_personil) AS jenis_personil,
      SUM(CASE WHEN status_harian = 'Hadir' THEN 1 ELSE 0 END) AS totalHadir,
      SUM(menit_terlambat) AS totalTerlambat,
      SUM(CASE WHEN menit_terlambat > 0 THEN 1 ELSE 0 END) AS frekuensiTelat,
      SUM(CASE WHEN status_harian = 'Sakit' THEN 1 ELSE 0 END) AS totalSakit,
      SUM(CASE WHEN status_harian = 'Izin' THEN 1 ELSE 0 END) AS totalIzin,
      SUM(CASE WHEN status_harian = 'Dispen' THEN 1 ELSE 0 END) AS totalDispen,
      SUM(CASE WHEN status_harian = 'Alfa' THEN 1 ELSE 0 END) AS totalAlfa,
      ROUND(SUM(jam_kerja) / 60.0, 1) AS totalJamKerja,
      ROUND(SUM(lembur) / 60.0, 1) AS totalLembur
    FROM (
      SELECT
        a.id_karyawan,
        a.tanggal,
        MAX(a.nama) AS nama,
        MAX(a.kelas_divisi) AS divisi,
        MAX(${SQL_CASE_LABEL_PERSONIL_M}) AS jenis_personil,
        CASE
          WHEN MAX(CASE WHEN a.status_kehadiran IN ('Hadir', 'Terlambat') THEN 1 ELSE 0 END) = 1 THEN 'Hadir'
          WHEN MAX(CASE WHEN a.status_kehadiran = 'Sakit' THEN 1 ELSE 0 END) = 1 THEN 'Sakit'
          WHEN MAX(CASE WHEN a.status_kehadiran = 'Izin' THEN 1 ELSE 0 END) = 1 THEN 'Izin'
          WHEN MAX(CASE WHEN a.status_kehadiran IN ('Dispen', 'Dispensasi') THEN 1 ELSE 0 END) = 1 THEN 'Dispen'
          WHEN MAX(CASE WHEN a.status_kehadiran = 'Alfa' THEN 1 ELSE 0 END) = 1 THEN 'Alfa'
          ELSE ''
        END AS status_harian,
        MAX(COALESCE(a.menit_terlambat, 0)) AS menit_terlambat,
        SUM(COALESCE(a.jam_kerja, 0)) AS jam_kerja,
        SUM(COALESCE(a.lembur, 0)) AS lembur
      FROM absensi_harian a
      LEFT JOIN master_data m ON m.id_unik = a.id_karyawan
      WHERE a.bulan = ? AND a.tahun = ?${divisiClause}${kelompokClause}
      GROUP BY a.id_karyawan, a.tanggal
    ) daily
    GROUP BY id_karyawan
    ORDER BY nama ASC;
  `;

  const res = await db.execute({ sql: query, args: params });

  return res.rows.map((r) => {
    const row = r as Record<string, unknown>;
    return {
      idKaryawan: String(row.id_karyawan || ""),
      nama: String(row.nama || ""),
      divisi: String(row.divisi || ""),
      jenisPersonil: String(row.jenis_personil || "Karyawan"),
      totalHadir: Number(row.totalHadir || 0),
      totalTerlambat: Number(row.totalTerlambat || 0),
      frekuensiTelat: Number(row.frekuensiTelat || 0),
      totalSakit: Number(row.totalSakit || 0),
      totalIzin: Number(row.totalIzin || 0),
      totalDispen: Number(row.totalDispen || 0),
      totalAlfa: Number(row.totalAlfa || 0),
      totalJamKerja: Number(row.totalJamKerja || 0),
      totalLembur: Number(row.totalLembur || 0),
    };
  });
}

/**
 * Data mentah laporan kehadiran; matriksnya disusun `susunLaporanKehadiran`.
 * Setiap kueri berbentuk satu kolom `json_object` dengan parameter ?1 = mulai
 * dan ?2 = selesai. Cermin persis `LAPORAN_KEHADIRAN_SQL` di
 * `administration.rs`, diuji dengan fixture yang sama.
 *
 * - personil: aktif, ditambah yang sudah nonaktif tetapi punya catatan di
 *   rentang itu. Predikat siswa dan unitnya sama dengan `generateAlfaHarian`.
 * - hari: satu baris per orang per tanggal; hadir dan telat memakai rumus
 *   `REKAP_PER_TANGGAL_SQL` supaya totalnya cocok dengan kartu dasbor;
 *   `menit` menjumlah menit terlambat semua sesi hari itu.
 * - whitelist: yang berlaku untuk semua libur, atau tanggalnya di rentang.
 */
export const LAPORAN_KEHADIRAN_SQL = {
  personil: `
    SELECT json_object(
      'id', m.id_unik, 'kode', COALESCE(m.kode_karyawan, ''), 'nama', m.nama,
      'jenis', CASE
        WHEN LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'siswa'
          OR LOWER(TRIM(COALESCE(m.jabatan_status, ''))) = 'siswa'
          OR EXISTS (SELECT 1 FROM siswa_data s WHERE s.id_siswa = m.id_unik)
          THEN 'Peserta Didik'
        WHEN LOWER(TRIM(COALESCE(m.jenis_personil, ''))) = 'guru'
          OR EXISTS (SELECT 1 FROM guru_data g WHERE g.id_guru = m.id_unik)
          THEN 'Guru'
        ELSE 'Karyawan' END,
      'divisi', COALESCE(m.divisi, ''),
      'aktif', CASE WHEN m.status_aktif = 'Aktif' THEN 1 ELSE 0 END,
      'hari_kerja', sh.hari_kerja, 'kode_shift', sh.kode_shift,
      'id_unit_siswa', (SELECT u.id_unit FROM akademik_unit u
        WHERE LOWER(TRIM(u.nama_unit)) = LOWER(TRIM(m.unit))
        ORDER BY u.id_unit LIMIT 1))
    FROM master_data m LEFT JOIN tbl_shift sh ON sh.id_shift = m.id_shift
    WHERE m.status_aktif = 'Aktif'
      OR EXISTS (SELECT 1 FROM absensi_harian a WHERE a.id_karyawan = m.id_unik
        AND a.tanggal BETWEEN ?1 AND ?2)
    ORDER BY m.nama;
  `,
  hari: `
    SELECT json_object(
      'id', id_karyawan, 'tanggal', tanggal,
      'hadir', MAX(CASE
        WHEN (COALESCE(TRIM(jam_masuk), '') <> ''
              AND COALESCE(status_kehadiran, '') <> 'Alfa')
          OR status_kehadiran IN ('Hadir', 'Terlambat')
        THEN 1 ELSE 0 END),
      'telat', MAX(COALESCE(menit_terlambat, 0)),
      'menit', SUM(COALESCE(menit_terlambat, 0)),
      'sakit', MAX(CASE WHEN status_kehadiran = 'Sakit' THEN 1 ELSE 0 END),
      'izin', MAX(CASE WHEN status_kehadiran = 'Izin' THEN 1 ELSE 0 END),
      'dispensasi', MAX(CASE WHEN status_kehadiran IN ('Dispen', 'Dispensasi')
        THEN 1 ELSE 0 END),
      'alfa', MAX(CASE WHEN status_kehadiran = 'Alfa' THEN 1 ELSE 0 END))
    FROM absensi_harian
    WHERE tanggal BETWEEN ?1 AND ?2
    GROUP BY id_karyawan, tanggal
    ORDER BY id_karyawan, tanggal;
  `,
  libur: `
    SELECT json_object('tanggal', tanggal, 'nama', nama_libur)
    FROM tbl_hari_libur
    WHERE status_aktif = 1 AND tanggal BETWEEN ?1 AND ?2
    ORDER BY tanggal;
  `,
  whitelist: `
    SELECT json_object('id', id, 'scope_type', scope_type,
      'scope_value', scope_value, 'tanggal_libur', tanggal_libur,
      'keterangan', keterangan, 'status_aktif', status_aktif)
    FROM hari_libur_whitelist
    WHERE status_aktif = 1 AND (COALESCE(TRIM(tanggal_libur), '') = ''
      OR tanggal_libur BETWEEN ?1 AND ?2)
    ORDER BY id;
  `,
} as const;

export class RentangLaporanError extends Error {}

export async function getLaporanKehadiran(
  mulai: string,
  selesai: string,
): Promise<DataLaporanKehadiran> {
  const rentang = validateRentangLaporan(mulai, selesai);
  if (!rentang.ok) throw new RentangLaporanError(rentang.error);
  await ensureDbInitialized();

  const daftar = async <T>(sql: string): Promise<T[]> => {
    const result = await db.execute({ sql, args: [mulai, selesai] });
    return result.rows.map((row) => JSON.parse(String(row[0])) as T);
  };
  const umum = await db.execute({
    sql: "SELECT date('now', '+7 hours') AS hari_ini, (SELECT value FROM setting_gex_system WHERE key = ?) AS hari_sekolah;",
    args: [KUNCI_HARI_SEKOLAH],
  });
  const baris = umum.rows[0] as Record<string, unknown>;
  return {
    mulai,
    selesai,
    hari_ini: String(baris.hari_ini),
    hari_sekolah:
      baris.hari_sekolah == null ? null : String(baris.hari_sekolah),
    personil: await daftar(LAPORAN_KEHADIRAN_SQL.personil),
    hari: await daftar(LAPORAN_KEHADIRAN_SQL.hari),
    libur: await daftar(LAPORAN_KEHADIRAN_SQL.libur),
    whitelist: await daftar(LAPORAN_KEHADIRAN_SQL.whitelist),
    // Pengajuan berlaku (HRIS v69); kembar `laporan_kehadiran` Rust.
    pengajuan: await daftar(LAPORAN_PENGAJUAN_SQL),
  };
}

export interface TopKaryawanFilter {
  limit?: number;
  kelompok?: KelompokPersonilFilter;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
  sort_by?: "disiplin" | "jam_kerja";
}

export async function getTopKaryawanTerajin(
  limitOrFilter: number | TopKaryawanFilter = 5,
) {
  const opts: TopKaryawanFilter =
    typeof limitOrFilter === "number"
      ? { limit: limitOrFilter }
      : limitOrFilter;
  const limit = Math.min(50, Math.max(1, Number(opts.limit) || 5));
  const kelompok = parseKelompokPersonilFilter(opts.kelompok);
  const sortBy = opts.sort_by ?? "disiplin";
  if (sortBy !== "disiplin" && sortBy !== "jam_kerja") {
    throw new RentangLaporanError("Urutan peringkat tidak valid.");
  }

  const mulai = opts.tanggal_mulai?.trim() || "";
  const selesai = opts.tanggal_selesai?.trim() || "";
  if (Boolean(mulai) !== Boolean(selesai)) {
    throw new RentangLaporanError(
      "Tanggal mulai dan tanggal selesai wajib diisi bersama.",
    );
  }
  if (mulai && selesai) {
    if (!tanggalValid(mulai) || !tanggalValid(selesai)) {
      throw new RentangLaporanError("Tanggal peringkat tidak valid.");
    }
    if (mulai > selesai) {
      throw new RentangLaporanError(
        "Tanggal selesai tidak boleh sebelum tanggal mulai.",
      );
    }
  }

  await ensureDbInitialized();

  const conditions = ["a.status_kehadiran IN ('Hadir', 'Terlambat')"];
  const args: (string | number)[] = [];
  if (mulai && selesai) {
    conditions.push("a.tanggal BETWEEN ? AND ?");
    args.push(mulai, selesai);
  }
  if (kelompok !== "SEMUA") {
    conditions.push(sqlFilterKelompokId("a.id_karyawan", kelompok));
  }
  args.push(limit);

  const orderBy =
    sortBy === "jam_kerja"
      ? "total_jam_kerja DESC, total_kehadiran DESC, total_telat ASC"
      : "total_kehadiran DESC, total_telat ASC";

  const res = await db.execute({
    sql: `
      SELECT
        id_karyawan,
        MAX(nama) AS nama,
        MAX(divisi) AS divisi,
        MAX(jenis_personil) AS jenis_personil,
        COUNT(*) AS total_kehadiran,
        SUM(menit_terlambat) AS total_telat,
        ROUND(SUM(jam_kerja) / 60.0, 1) AS total_jam_kerja
      FROM (
        SELECT
          a.id_karyawan,
          a.tanggal,
          MAX(a.nama) AS nama,
          MAX(a.kelas_divisi) AS divisi,
          MAX(${SQL_CASE_LABEL_PERSONIL_M}) AS jenis_personil,
          MAX(COALESCE(a.menit_terlambat, 0)) AS menit_terlambat,
          SUM(COALESCE(a.jam_kerja, 0)) AS jam_kerja
        FROM absensi_harian a
        LEFT JOIN master_data m ON m.id_unik = a.id_karyawan
        WHERE ${conditions.join(" AND ")}
        GROUP BY a.id_karyawan, a.tanggal
      ) daily
      GROUP BY id_karyawan
      ORDER BY ${orderBy}
      LIMIT ?;
    `,
    args,
  });

  return res.rows as unknown as Record<string, unknown>[];
}
