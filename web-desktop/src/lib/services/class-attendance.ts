import "server-only";

import type { Client, Transaction } from "@libsql/client";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import { db, ensureDbInitialized } from "@/lib/db";
import {
  isValidOperatorPhone,
  normalizeOperatorPhone,
} from "@/lib/operators/contact";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { generateWaNotificationId } from "@/lib/services/wa-notification";
import {
  isTanggalKalenderValid,
  PESAN_TANGGAL_TIDAK_VALID,
} from "@/lib/validations/cakupan-guru";
import {
  cekBentrokJamGuru,
  composeReconciliationMessage,
  hariDariTanggal,
  JADWAL_GURU_SESI_SQL,
  JP_DURATION_SETTING_KEY,
  JP_MAX_PER_DAY_SETTING_KEY,
  jamKeBeririsan,
  jamTercakupJadwal,
  jpUnitKey,
  MAX_JAM_KE,
  normalizeJamKe,
  type ParentNotificationSource,
  parseJpDurationForUnit,
  parseJpMaxForUnit,
  periksaPresensiGabungan,
  REKONSILIASI_TEMPLATE_KINDS,
  rentangJamKe,
} from "@/lib/validations/class-attendance";
import {
  cariModeUjianTanggal,
  KUNCI_HARI_KHUSUS,
  KUNCI_KBM_KUNCI_JADWAL,
  parseDaftarHariKhusus,
  parseKbmKunciJadwal,
} from "@/lib/validations/hari-khusus";
import { KUNCI_TANPA_KBM, parseTanpaKbm } from "@/lib/validations/hr-kinerja";
import {
  composeWaMessage,
  settingEnabled,
  WA_NOTIFY_BOLOS_KEY,
  waTemplateKey,
} from "@/lib/validations/wa-notification";

/**
 * Status awal roster SELALU "Hadir" — TIDAK PERNAH diturunkan dari scan gerbang.
 *
 * Cerminan `DEFAULT_ROSTER_STATUS` di `class_attendance.rs`; alasan lengkapnya
 * ada di sana. Ringkasnya: mengisi "Alfa" untuk siswa tanpa scan gerbang berarti
 * menghukum kartu yang tertinggal atau scanner yang mati. Alfa keliru mengalir
 * ke notifikasi wali dan catatan BK; Hadir keliru dikoreksi guru yang sedang
 * menatap kelasnya. Anomali TANPA_SCAN_GERBANG yang menjaring sisi sebaliknya.
 */
const DEFAULT_ROSTER_STATUS = "Hadir" as const;

const GATE_SUMMARY_SUBQUERY = `(
  SELECT
    id_karyawan,
    tanggal,
    MIN(NULLIF(TRIM(jam_masuk), '')) AS jam_masuk,
    MAX(CASE
      WHEN COALESCE(TRIM(jam_masuk), '') <> ''
       AND COALESCE(status_kehadiran, '') <> 'Alfa'
      THEN 1 ELSE 0
    END) AS hadir_gerbang,
    MAX(COALESCE(status_kehadiran, '')) AS status_kehadiran
  FROM absensi_harian
  GROUP BY id_karyawan, tanggal
)`;

/**
 * Pengaturan JP sebuah unit (atau sekolah bila `idUnit` kosong), dengan
 * cadangan nilai sekolah. `khususUnit` = unit itu sudah punya nilainya sendiri.
 * Cerminan `get_jp_settings` di `class_attendance.rs`.
 */
export async function readJpSettings(
  idUnit: string | null,
  executor: Client | Transaction = db,
) {
  await ensureDbInitialized();
  const unit = idUnit?.trim() || null;
  const keys = [
    JP_MAX_PER_DAY_SETTING_KEY,
    JP_DURATION_SETTING_KEY,
    KUNCI_KBM_KUNCI_JADWAL,
  ];
  if (unit) {
    keys.push(
      jpUnitKey(JP_MAX_PER_DAY_SETTING_KEY, unit),
      jpUnitKey(JP_DURATION_SETTING_KEY, unit),
    );
  }
  const result = await executor.execute({
    sql: `SELECT key, value FROM setting_gex_system WHERE key IN (${keys.map(() => "?").join(", ")});`,
    args: keys,
  });
  const nilai = new Map(
    result.rows.map((row) => [String(row.key), String(row.value ?? "")]),
  );
  const maxUnit = unit
    ? nilai.get(jpUnitKey(JP_MAX_PER_DAY_SETTING_KEY, unit))
    : undefined;
  const durasiUnit = unit
    ? nilai.get(jpUnitKey(JP_DURATION_SETTING_KEY, unit))
    : undefined;
  return {
    maxPerHari: parseJpMaxForUnit(
      maxUnit,
      nilai.get(JP_MAX_PER_DAY_SETTING_KEY),
    ),
    durasiMenit: parseJpDurationForUnit(
      durasiUnit,
      nilai.get(JP_DURATION_SETTING_KEY),
    ),
    batasStruktural: MAX_JAM_KE,
    khususUnit: maxUnit !== undefined || durasiUnit !== undefined,
    kunciJadwalAktif: parseKbmKunciJadwal(nilai.get(KUNCI_KBM_KUNCI_JADWAL)),
  };
}

export type ClassAttendanceSessionFilter = {
  id_tahun_ajaran?: string;
  id_rombel?: string;
  id_mapel?: string;
  id_guru?: string;
  tanggal?: string;
  start_date?: string;
  end_date?: string;
  limit?: number;
};

export type StudentAttendanceDraftItem = {
  id_siswa: string;
  status: "Hadir" | "Izin" | "Sakit" | "Alfa" | "Dispensasi";
  catatan?: string | null;
};

export type SaveClassAttendanceDraft = {
  id_presensi_mapel?: string;
  id_tahun_ajaran: string;
  id_rombel: string;
  id_mapel: string;
  id_guru: string;
  tanggal: string;
  jam_ke: string;
  materi_pokok?: string | null;
  catatan?: string | null;
  items: StudentAttendanceDraftItem[];
};

export async function getClassAttendanceSessions(
  filter?: ClassAttendanceSessionFilter,
) {
  await ensureDbInitialized();

  const idTahunAjaran = filter?.id_tahun_ajaran?.trim() || null;
  const idRombel = filter?.id_rombel?.trim() || null;
  const idMapel = filter?.id_mapel?.trim() || null;
  const idGuru = filter?.id_guru?.trim() || null;
  const tanggal = filter?.tanggal?.trim() || null;
  const startDate = filter?.start_date?.trim() || null;
  const endDate = filter?.end_date?.trim() || null;
  const limit = Math.min(
    500,
    Math.max(
      1,
      Math.trunc(filter?.limit && filter.limit > 0 ? filter.limit : 100),
    ),
  );

  const sql = `
    SELECT
      p.id_presensi_mapel,
      p.id_tahun_ajaran,
      COALESCE(ta.nama_tahun, '') AS nama_tahun,
      COALESCE(ta.semester, '') AS semester,
      p.id_rombel,
      COALESCE(r.nama_rombel, '') AS nama_rombel,
      COALESCE(r.tingkat, 0) AS tingkat,
      p.id_mapel,
      COALESCE(m.nama_mapel, '') AS nama_mapel,
      COALESCE(m.kode_mapel, '') AS kode_mapel,
      p.id_guru,
      COALESCE(g.nama, '') AS nama_guru,
      p.tanggal,
      p.jam_ke,
      p.materi_pokok,
      p.catatan,
      p.total_hadir,
      p.total_izin,
      p.total_sakit,
      p.total_alfa,
      p.total_dispensasi,
      p.created_at,
      p.updated_at
    FROM presensi_mapel p
    LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = p.id_tahun_ajaran
    LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
    LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
    LEFT JOIN master_data g ON g.id_unik = p.id_guru
    WHERE (? IS NULL OR p.id_tahun_ajaran = ?)
      AND (? IS NULL OR p.id_rombel = ?)
      AND (? IS NULL OR p.id_mapel = ?)
      AND (? IS NULL OR p.id_guru = ?)
      AND (? IS NULL OR p.tanggal = ?)
      AND (? IS NULL OR p.tanggal >= ?)
      AND (? IS NULL OR p.tanggal <= ?)
    ORDER BY p.tanggal DESC, CAST(p.jam_ke AS INTEGER) ASC, p.jam_ke ASC, p.created_at DESC
    LIMIT ?;
  `;

  const res = await db.execute({
    sql,
    args: [
      idTahunAjaran,
      idTahunAjaran,
      idRombel,
      idRombel,
      idMapel,
      idMapel,
      idGuru,
      idGuru,
      tanggal,
      tanggal,
      startDate,
      startDate,
      endDate,
      endDate,
      limit,
    ],
  });

  return res.rows;
}

export async function getClassAttendanceDetail(idPresensiMapel: string) {
  await ensureDbInitialized();

  const sessionRes = await db.execute({
    sql: `
      SELECT
        p.id_presensi_mapel,
        p.id_tahun_ajaran,
        COALESCE(ta.nama_tahun, '') AS nama_tahun,
        COALESCE(ta.semester, '') AS semester,
        p.id_rombel,
        COALESCE(r.nama_rombel, '') AS nama_rombel,
        COALESCE(r.tingkat, 0) AS tingkat,
        p.id_mapel,
        COALESCE(m.nama_mapel, '') AS nama_mapel,
        COALESCE(m.kode_mapel, '') AS kode_mapel,
        p.id_guru,
        COALESCE(g.nama, '') AS nama_guru,
        p.tanggal,
        p.jam_ke,
        p.materi_pokok,
        p.catatan,
        p.total_hadir,
        p.total_izin,
        p.total_sakit,
        p.total_alfa,
        p.total_dispensasi,
        p.created_at,
        p.updated_at
      FROM presensi_mapel p
      LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = p.id_tahun_ajaran
      LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
      LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
      LEFT JOIN master_data g ON g.id_unik = p.id_guru
      WHERE p.id_presensi_mapel = ?
      LIMIT 1;
    `,
    args: [idPresensiMapel],
  });

  const session = sessionRes.rows[0];
  if (!session) {
    throw new ApiRequestError("Sesi presensi kelas tidak ditemukan.", 404);
  }

  const idRombel = String(session.id_rombel ?? "");
  const tanggal = String(session.tanggal ?? "");

  const detailsRes = await db.execute({
    sql: `
      SELECT
        s.id_siswa,
        s.nis,
        s.nisn,
        s.nama_lengkap,
        s.jenis_kelamin,
        s.no_whatsapp_wali,
        s.nama_wali,
        d.id_detail,
        COALESCE(d.status, 'Hadir') AS status,
        COALESCE(d.catatan, '') AS catatan,
        ah.jam_masuk,
        ah.status_kehadiran AS gate_status
      FROM siswa_data s
      LEFT JOIN presensi_mapel_detail d
        ON d.id_presensi_mapel = ? AND d.id_siswa = s.id_siswa
      LEFT JOIN ${GATE_SUMMARY_SUBQUERY} ah
        ON ah.id_karyawan = s.id_siswa AND ah.tanggal = ?
      WHERE s.id_rombel = ? AND LOWER(TRIM(COALESCE(s.status, 'Aktif'))) = 'aktif'
      ORDER BY s.nama_lengkap ASC;
    `,
    args: [idPresensiMapel, tanggal, idRombel],
  });

  return {
    session,
    details: detailsRes.rows,
  };
}

export async function getRosterForAttendance(
  idRombel: string,
  tanggal: string,
) {
  await ensureDbInitialized();

  const res = await db.execute({
    sql: `
      SELECT
        s.id_siswa,
        s.nis,
        s.nisn,
        s.nama_lengkap,
        s.jenis_kelamin,
        s.no_whatsapp_wali,
        s.nama_wali,
        ah.jam_masuk,
        ah.status_kehadiran AS gate_status
      FROM siswa_data s
      LEFT JOIN ${GATE_SUMMARY_SUBQUERY} ah
        ON ah.id_karyawan = s.id_siswa AND ah.tanggal = ?
      WHERE s.id_rombel = ? AND LOWER(TRIM(COALESCE(s.status, 'Aktif'))) = 'aktif'
      ORDER BY s.nama_lengkap ASC;
    `,
    args: [tanggal, idRombel],
  });

  return res.rows.map((row) => ({
    id_siswa: row.id_siswa,
    nis: row.nis,
    nisn: row.nisn,
    nama_lengkap: row.nama_lengkap,
    jenis_kelamin: row.jenis_kelamin,
    no_whatsapp_wali: row.no_whatsapp_wali,
    nama_wali: row.nama_wali,
    status: DEFAULT_ROSTER_STATUS,
    catatan: "",
    jam_masuk: row.jam_masuk,
    gate_status: row.gate_status,
  }));
}

type PernyataanSql = {
  sql: string;
  args: Array<string | number | boolean | null>;
};

/**
 * Validasi + susunan pernyataan simpan SATU sesi, tanpa menulis apa pun.
 * Dipakai simpan biasa dan simpan gabungan, supaya keduanya lewat aturan yang
 * persis sama dan presensi gabungan bisa ditulis dalam satu `db.batch`.
 */
async function periksaJadwalDanModeUjian(
  executor: Client | Transaction,
  params: {
    semuaGuru: boolean;
    idTahunAjaran: string;
    idRombel: string;
    idMapel: string;
    idGuru: string;
    tanggal: string;
    jamKe: string;
  },
) {
  if (params.semuaGuru) return;

  const setRes = await executor.execute({
    sql: "SELECT key, value FROM setting_gex_system WHERE key IN (?, ?, ?);",
    args: [KUNCI_HARI_KHUSUS, KUNCI_TANPA_KBM, KUNCI_KBM_KUNCI_JADWAL],
  });
  const peta = new Map(
    setRes.rows.map((r) => [String(r.key ?? ""), String(r.value ?? "")]),
  );
  const daftarHk = parseDaftarHariKhusus(peta.get(KUNCI_HARI_KHUSUS));
  const tanpaKbmLama = parseTanpaKbm(peta.get(KUNCI_TANPA_KBM) ?? null);
  const modeUjian = cariModeUjianTanggal(
    params.tanggal,
    daftarHk,
    tanpaKbmLama,
  );

  if (modeUjian.aktif) {
    if (modeUjian.maksJamKe !== null) {
      const rentang = rentangJamKe(params.jamKe);
      if (rentang && rentang.akhir > modeUjian.maksJamKe) {
        const namaUjian = modeUjian.nama || "Ujian";
        throw new ApiRequestError(
          `Pada masa ${namaUjian}, presensi dibatasi maksimal sampai jam ke-${modeUjian.maksJamKe} (jam ke-${rentang.akhir} ditolak).`,
          400,
        );
      }
    }
    return;
  }

  if (!parseKbmKunciJadwal(peta.get(KUNCI_KBM_KUNCI_JADWAL))) {
    return;
  }

  const hari = hariDariTanggal(params.tanggal);
  if (hari === null) {
    throw new ApiRequestError("Format tanggal presensi tidak valid.", 400);
  }

  const jadwalRes = await executor.execute({
    sql: JADWAL_GURU_SESI_SQL,
    args: [
      params.idTahunAjaran,
      params.idGuru,
      params.idRombel,
      params.idMapel,
      hari,
      params.tanggal,
    ],
  });
  const daftarJam = jadwalRes.rows.map((r) => String(r.jam_ke ?? ""));
  if (!jamTercakupJadwal(params.jamKe, daftarJam)) {
    throw new AuthorizationError(
      "Presensi KBM dikunci ke jadwal mengajar: rombel, mapel, atau jam pelajaran ini tidak sesuai jadwal Anda hari ini.",
      403,
    );
  }
}

async function siapkanSimpanPresensi(
  executor: Client | Transaction,
  draft: SaveClassAttendanceDraft,
  semuaGuru = false,
): Promise<{ statements: PernyataanSql[]; idPresensi: string }> {
  const idTahunAjaran = draft.id_tahun_ajaran.trim();
  const idRombel = draft.id_rombel.trim();
  const idMapel = draft.id_mapel.trim();
  const idGuru = draft.id_guru.trim();
  const tanggal = draft.tanggal.trim();
  const jamKe = draft.jam_ke.trim();
  const materiPokok = draft.materi_pokok?.trim() || null;
  const catatan = draft.catatan?.trim() || null;

  if (
    !idTahunAjaran ||
    !idRombel ||
    !idMapel ||
    !idGuru ||
    !tanggal ||
    !jamKe
  ) {
    throw new ApiRequestError(
      "Tahun ajaran, rombel, mata pelajaran, guru, tanggal, dan jam ke wajib diisi.",
      400,
    );
  }
  if (!isTanggalKalenderValid(tanggal)) {
    throw new ApiRequestError(PESAN_TANGGAL_TIDAK_VALID, 400);
  }

  // Dinormalkan SEBELUM pemeriksaan duplikat: tanpa itu "1-2" dan "1 - 2"
  // terbaca sebagai dua sesi berbeda untuk jam pelajaran yang sama.
  const jamKeNormal = normalizeJamKe(jamKe);
  if (jamKeNormal === null) {
    throw new ApiRequestError(
      `Jam pelajaran '${jamKe}' tidak valid. Gunakan angka 1-${MAX_JAM_KE} atau rentang seperti 1-2.`,
      400,
    );
  }

  // Batas sekolah ditegakkan SETELAH batas struktural: yang pertama menjaga
  // databasenya, yang kedua kebijakan sekolahnya. Pesan errornya menyebut angka
  // yang benar-benar dipakai sekolah itu, bukan pagar terluarnya. Batasnya
  // milik unit rombel (v60). Cerminan `configured_jp_max` di `class_attendance.rs`.
  const rombelRow = await executor.execute({
    sql: "SELECT id_unit FROM akademik_rombel WHERE id_rombel = ?;",
    args: [idRombel],
  });
  const unitRombel = String(rombelRow.rows[0]?.id_unit ?? "").trim() || null;
  const batasSekolah = (await readJpSettings(unitRombel, executor)).maxPerHari;
  const rentang = rentangJamKe(jamKeNormal);
  if (rentang && rentang.akhir > batasSekolah) {
    throw new ApiRequestError(
      `Sekolah ini memakai ${batasSekolah} jam pelajaran per hari, sehingga jam ke-${rentang.akhir} tidak tersedia. Ubah di Pengaturan bila jumlahnya bertambah.`,
      400,
    );
  }

  const idPresensi =
    draft.id_presensi_mapel?.trim() ||
    `pm_${crypto.randomUUID().replace(/-/g, "")}`;

  // Aturan 32: Validasi keunikan di level aplikasi. Yang diperiksa IRISAN
  // jamnya, bukan teksnya — `1-2` dan `2` adalah dua nilai berbeda bagi `=`,
  // padahal keduanya memakai jam ke-2 yang sama. Cakupannya (rombel, mapel,
  // tanggal): dua mapel berbeda pada jam yang sama itu sah (Agama memecah satu
  // rombel), begitu pula satu guru pada dua rombel (kelas gabungan).
  // Cerminan `find_overlapping_session` di `class_attendance.rs`.
  //
  // Tanpa LIMIT: dipatok `tanggal = ?` pada satu rombel dan satu mapel, jadi
  // hasilnya paling banyak beberapa sesi dalam sehari.
  const sesiLain = await executor.execute({
    sql: `
      SELECT jam_ke FROM presensi_mapel
      WHERE id_tahun_ajaran = ?
        AND id_rombel = ?
        AND id_mapel = ?
        AND tanggal = ?
        AND id_presensi_mapel <> ?;
    `,
    args: [idTahunAjaran, idRombel, idMapel, tanggal, idPresensi],
  });

  const bentrok = sesiLain.rows
    .map((row) => String(row.jam_ke ?? ""))
    .find((tersimpan) => jamKeBeririsan(jamKeNormal, tersimpan));

  if (bentrok !== undefined) {
    throw new ApiRequestError(
      `Sesi mata pelajaran ini pada rombel dan tanggal tersebut sudah tercatat di jam ke-${bentrok}, yang beririsan dengan jam ke-${jamKeNormal}.`,
      409,
    );
  }

  // Cegah guru mencatat 2 sesi beririsan pada tanggal sama (kecuali kelas gabungan sah).
  const sesiGuruRes = await executor.execute({
    sql: `
      SELECT pm.id_tahun_ajaran, pm.id_rombel, pm.id_mapel, pm.jam_ke,
             r.nama_rombel, mp.nama_mapel
      FROM presensi_mapel pm
      LEFT JOIN akademik_rombel r ON r.id_rombel = pm.id_rombel
      LEFT JOIN akademik_mapel mp ON mp.id_mapel = pm.id_mapel
      WHERE pm.id_guru = ?
        AND pm.tanggal = ?
        AND pm.id_presensi_mapel <> ?;
    `,
    args: [idGuru, tanggal, idPresensi],
  });
  const pesanBentrokGuru = cekBentrokJamGuru(
    {
      id_tahun_ajaran: idTahunAjaran,
      id_rombel: idRombel,
      id_mapel: idMapel,
      jam_ke: jamKeNormal,
    },
    sesiGuruRes.rows.map((r) => ({
      id_tahun_ajaran: String(r.id_tahun_ajaran ?? ""),
      id_rombel: String(r.id_rombel ?? ""),
      id_mapel: String(r.id_mapel ?? ""),
      jam_ke: String(r.jam_ke ?? ""),
      nama_rombel: r.nama_rombel ? String(r.nama_rombel) : null,
      nama_mapel: r.nama_mapel ? String(r.nama_mapel) : null,
    })),
  );
  if (pesanBentrokGuru) {
    throw new ApiRequestError(pesanBentrokGuru, 409);
  }

  await periksaJadwalDanModeUjian(executor, {
    semuaGuru,
    idTahunAjaran,
    idRombel,
    idMapel,
    idGuru,
    tanggal,
    jamKe: jamKeNormal,
  });

  let totalHadir = 0;
  let totalIzin = 0;
  let totalSakit = 0;
  let totalAlfa = 0;
  let totalDispensasi = 0;

  const seenStudentIds = new Set<string>();
  const validItems = (draft.items ?? []).map((item) => {
    const idSiswa = String(item.id_siswa ?? "").trim();
    if (!idSiswa) {
      throw new ApiRequestError(
        "Setiap baris detail presensi wajib memiliki ID siswa.",
        400,
      );
    }
    if (seenStudentIds.has(idSiswa)) {
      throw new ApiRequestError(
        `Duplikat siswa '${idSiswa}' dalam satu sesi presensi tidak diizinkan.`,
        400,
      );
    }
    seenStudentIds.add(idSiswa);
    // Cerminan `class_status` di `class_attendance.rs`: kosong berarti "belum
    // ditandai" dan jatuh ke Hadir, tetapi nilai tak dikenal DITOLAK. Mengubah
    // status asing menjadi Hadir secara diam-diam akan menandai siswa yang
    // tidak hadir sebagai hadir tanpa satu pun tanda.
    const raw = String(item.status ?? "").trim();
    if (
      raw !== "" &&
      raw !== "Hadir" &&
      raw !== "Izin" &&
      raw !== "Sakit" &&
      raw !== "Alfa" &&
      raw !== "Dispensasi"
    ) {
      throw new ApiRequestError(
        `Status kehadiran '${raw}' tidak dikenal. Gunakan Hadir, Izin, Sakit, Alfa, atau Dispensasi.`,
        400,
      );
    }
    const status: "Hadir" | "Izin" | "Sakit" | "Alfa" | "Dispensasi" =
      raw === "Izin" ||
      raw === "Sakit" ||
      raw === "Alfa" ||
      raw === "Dispensasi"
        ? raw
        : "Hadir";

    if (status === "Hadir") totalHadir++;
    else if (status === "Izin") totalIzin++;
    else if (status === "Sakit") totalSakit++;
    else if (status === "Alfa") totalAlfa++;
    else if (status === "Dispensasi") totalDispensasi++;

    return {
      id_siswa: item.id_siswa.trim(),
      status,
      catatan: item.catatan?.trim() || null,
    };
  });

  const statements: PernyataanSql[] = [
    {
      sql: `
        INSERT INTO presensi_mapel (
          id_presensi_mapel, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
          tanggal, jam_ke, materi_pokok, catatan,
          total_hadir, total_izin, total_sakit, total_alfa, total_dispensasi,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        ON CONFLICT(id_presensi_mapel) DO UPDATE SET
          id_tahun_ajaran = excluded.id_tahun_ajaran,
          id_rombel = excluded.id_rombel,
          id_mapel = excluded.id_mapel,
          id_guru = excluded.id_guru,
          tanggal = excluded.tanggal,
          jam_ke = excluded.jam_ke,
          materi_pokok = excluded.materi_pokok,
          catatan = excluded.catatan,
          total_hadir = excluded.total_hadir,
          total_izin = excluded.total_izin,
          total_sakit = excluded.total_sakit,
          total_alfa = excluded.total_alfa,
          total_dispensasi = excluded.total_dispensasi,
          updated_at = datetime('now');
      `,
      args: [
        idPresensi,
        idTahunAjaran,
        idRombel,
        idMapel,
        idGuru,
        tanggal,
        jamKeNormal,
        materiPokok,
        catatan,
        totalHadir,
        totalIzin,
        totalSakit,
        totalAlfa,
        totalDispensasi,
      ],
    },
  ];

  // Baris detail yang sudah ada untuk sesi ini.
  //
  // WAJIB dibaca lebih dulu. Versi sebelumnya selalu membuat `id_detail` baru,
  // sehingga `ON CONFLICT(id_detail)` tidak pernah aktif dan setiap penyimpanan
  // ulang MENGGANDAKAN seluruh baris detail sesi itu — tiga kali simpan berarti
  // tiga baris per siswa, dan rekonsiliasi menghitungnya berkali-kali.
  const existingRes = await executor.execute({
    sql: "SELECT id_detail, id_siswa FROM presensi_mapel_detail WHERE id_presensi_mapel = ?;",
    args: [idPresensi],
  });
  const existingByStudent = new Map<string, string>();
  for (const row of existingRes.rows) {
    existingByStudent.set(
      String(row.id_siswa ?? ""),
      String(row.id_detail ?? ""),
    );
  }

  const submitted = new Set<string>();
  for (const item of validItems) {
    if (!item.id_siswa) continue;
    submitted.add(item.id_siswa);
    const idDetail =
      existingByStudent.get(item.id_siswa) ??
      `pmd_${crypto.randomUUID().replace(/-/g, "")}`;
    statements.push({
      sql: `
        INSERT INTO presensi_mapel_detail (
          id_detail, id_presensi_mapel, id_siswa, status, catatan, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        ON CONFLICT(id_detail) DO UPDATE SET
          status = excluded.status,
          catatan = excluded.catatan,
          updated_at = datetime('now');
      `,
      args: [idDetail, idPresensi, item.id_siswa, item.status, item.catatan],
    });
  }

  // Siswa yang keluar dari roster: barisnya dibuang supaya isi tabel detail
  // tetap cocok dengan `total_*` di header — lihat alasan lengkapnya di
  // `save_class_attendance` (`class_attendance.rs`).
  for (const [idSiswa, idDetail] of existingByStudent) {
    if (submitted.has(idSiswa)) continue;
    statements.push({
      sql: "DELETE FROM presensi_mapel_detail WHERE id_detail = ?;",
      args: [idDetail],
    });
  }

  // Produsen Notifikasi Bolos (Tahap C):
  // Evaluasi siswa yang diberi status 'Alfa' padahal tercatat masuk gerbang (hadir_gerbang = 1)
  const alfaStudents = validItems.filter(
    (item) => item.status === "Alfa" && item.id_siswa,
  );
  if (alfaStudents.length > 0) {
    const bolosSettingRes = await executor.execute({
      sql: "SELECT key, value FROM setting_gex_system WHERE key IN (?, ?);",
      args: [WA_NOTIFY_BOLOS_KEY, waTemplateKey("bolos")],
    });
    const bolosSettings = new Map(
      bolosSettingRes.rows.map((r) => [String(r.key), String(r.value ?? "")]),
    );
    const bolosEnabled = settingEnabled(bolosSettings.get(WA_NOTIFY_BOLOS_KEY));

    if (bolosEnabled) {
      const alfaIds = alfaStudents.map((s) => s.id_siswa);
      const placeholders = alfaIds.map(() => "?").join(",");
      const gateRes = await executor.execute({
        sql: `
          SELECT ah.id_karyawan,
                 COALESCE(s.nama_lengkap, m.nama, '') AS nama_siswa,
                 COALESCE(s.no_whatsapp_wali, m.no_hp, '') AS no_wa,
                 COALESCE(r.nama_rombel, m.divisi, '') AS nama_rombel,
                 COALESCE(mapel.nama_mapel, '') AS nama_mapel
          FROM ${GATE_SUMMARY_SUBQUERY} ah
          JOIN master_data m ON m.id_unik = ah.id_karyawan
          LEFT JOIN siswa_data s ON s.id_siswa = ah.id_karyawan
          LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
          LEFT JOIN akademik_mapel mapel ON mapel.id_mapel = ?
          WHERE ah.tanggal = ?
            AND ah.hadir_gerbang = 1
            AND ah.id_karyawan IN (${placeholders});
        `,
        args: [idMapel, tanggal, ...alfaIds],
      });

      for (const row of gateRes.rows) {
        const idSiswa = String(row.id_karyawan ?? "");
        const dedupeKey = `bolos:${idSiswa}:${tanggal}`;
        const existingNotif = await executor.execute({
          sql: "SELECT 1 FROM notifikasi_wa WHERE dedupe_key = ? LIMIT 1;",
          args: [dedupeKey],
        });
        if (existingNotif.rows.length === 0) {
          const canonPhone = normalizeOperatorPhone(String(row.no_wa ?? ""));
          if (isValidOperatorPhone(canonPhone)) {
            const idNotif = generateWaNotificationId();
            const namaSiswa = String(row.nama_siswa || "Siswa");
            const namaRombel = String(row.nama_rombel || "-");
            const namaMapel = String(row.nama_mapel || "Mata Pelajaran");
            const pesan = composeWaMessage(
              "bolos",
              bolosSettings.get(waTemplateKey("bolos")),
              {
                nama: namaSiswa,
                rombel: namaRombel,
                mapel: namaMapel,
                jam_ke: String(jamKeNormal),
                tanggal,
              },
            );
            statements.push({
              sql: `
                INSERT INTO notifikasi_wa (
                  id_notifikasi, dedupe_key, jenis, id_siswa, tujuan_nomor,
                  isi_pesan, status, attempt_count, created_at, updated_at
                ) VALUES (?, ?, 'bolos', ?, ?, ?, 'Menunggu', 0, datetime('now'), datetime('now'))
                ON CONFLICT(id_notifikasi) DO UPDATE SET
                  isi_pesan = excluded.isi_pesan,
                  updated_at = datetime('now');
              `,
              args: [idNotif, dedupeKey, idSiswa, canonPhone, pesan],
            });
          }
        }
      }
    }
  }

  return { statements, idPresensi };
}

export async function saveClassAttendance(
  draft: SaveClassAttendanceDraft,
  opts?: { semuaGuru?: boolean },
) {
  await ensureDbInitialized();
  const tx = await db.transaction("write");
  try {
    const { statements, idPresensi } = await siapkanSimpanPresensi(
      tx,
      draft,
      Boolean(opts?.semuaGuru),
    );
    for (const stmt of statements) {
      await tx.execute(stmt);
    }
    await tx.commit();
    return { sukses: true, id_presensi_mapel: idPresensi };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

/**
 * Presensi kelas gabungan: satu sesi per rombel, ditulis SEKALIGUS dalam satu
 * transaksi: satu rombel yang ditolak membatalkan semuanya, sehingga tidak
 * ada kelas gabungan yang tersimpan setengah. Pesan penolakan diberi nama
 * rombelnya. Cerminan `save_class_attendance_gabungan` di `class_attendance.rs`.
 */
export async function saveClassAttendanceGabungan(
  drafts: SaveClassAttendanceDraft[],
  opts?: { semuaGuru?: boolean },
) {
  await ensureDbInitialized();
  const pesan = periksaPresensiGabungan(drafts);
  if (pesan) throw new ApiRequestError(pesan, 400);

  const tx = await db.transaction("write");
  try {
    const ids: string[] = [];
    const semuaGuru = Boolean(opts?.semuaGuru);
    for (const draft of drafts) {
      try {
        const hasil = await siapkanSimpanPresensi(tx, draft, semuaGuru);
        for (const stmt of hasil.statements) {
          await tx.execute(stmt);
        }
        ids.push(hasil.idPresensi);
      } catch (error) {
        if (!(error instanceof ApiRequestError)) throw error;
        const rombel = await tx.execute({
          sql: "SELECT nama_rombel FROM akademik_rombel WHERE id_rombel = ?;",
          args: [draft.id_rombel],
        });
        const nama = String(rombel.rows[0]?.nama_rombel ?? draft.id_rombel);
        throw new ApiRequestError(
          `Rombel ${nama}: ${error.message}`,
          error.status,
        );
      }
    }
    await tx.commit();
    return { sukses: true, id_presensi_mapel: ids };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

/** Pesan penolakan yang SAMA dengan `delete_class_attendance` di `class_attendance.rs`. */
const PESAN_SESI_BERJURNAL =
  "Sesi presensi ini sudah punya jurnal mengajar. Hapus jurnalnya lebih dulu lewat menu Jurnal Mengajar.";

export async function deleteClassAttendance(idPresensiMapel: string) {
  await ensureDbInitialized();
  const tx = await db.transaction("write");
  try {
    // Daftar jurnal memakai JOIN ke `presensi_mapel`, jadi menghapus sesinya
    // membuat jurnal itu lenyap dari tampilan tanpa pernah dihapus. Tidak ada
    // FOREIGN KEY yang menolaknya, maka penolakannya di sini.
    const jurnal = await tx.execute({
      sql: "SELECT COUNT(*) AS n FROM jurnal_mengajar WHERE id_presensi_mapel = ?;",
      args: [idPresensiMapel],
    });
    if (Number(jurnal.rows[0]?.n ?? 0) > 0) {
      throw new ApiRequestError(PESAN_SESI_BERJURNAL, 409);
    }

    await tx.execute({
      sql: "DELETE FROM presensi_mapel_detail WHERE id_presensi_mapel = ?;",
      args: [idPresensiMapel],
    });
    const delRes = await tx.execute({
      sql: "DELETE FROM presensi_mapel WHERE id_presensi_mapel = ?;",
      args: [idPresensiMapel],
    });
    if (delRes.rowsAffected === 0) {
      throw new ApiRequestError(
        "Sesi presensi pelajaran tidak ditemukan.",
        404,
      );
    }
    await tx.commit();
    return { sukses: true };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

export async function getAttendanceReconciliation(filter?: {
  tanggal?: string;
  id_rombel?: string;
}) {
  await ensureDbInitialized();

  // "Hari ini" WAJIB WIB, bukan UTC — lihat alasan lengkapnya di
  // `get_attendance_reconciliation` (`class_attendance.rs`). Formulanya sama
  // dengan `attendance-processor.ts` dan `current_jakarta_moment` di Rust.
  const nowRow = await db.execute("SELECT date('now','+7 hours') AS today;");
  const defaultToday = String(nowRow.rows[0]?.today ?? "").trim();
  if (!defaultToday) {
    throw new Error("Tanggal server tidak dapat dibaca.");
  }
  const tanggal = filter?.tanggal?.trim() || defaultToday;
  const idRombel = filter?.id_rombel?.trim() || null;

  // Anomali 1: Bolos di sekolah (Hadir gerbang, Alfa di kelas)
  const bolosRes = await db.execute({
    sql: `
      SELECT
        s.id_siswa,
        COALESCE(s.nis, '') AS nis,
        s.nama_lengkap AS nama_siswa,
        r.id_rombel,
        r.nama_rombel,
        p.tanggal,
        ah.jam_masuk AS jam_masuk_gerbang,
        ah.status_kehadiran AS status_gerbang,
        p.id_presensi_mapel,
        m.nama_mapel,
        p.jam_ke,
        COALESCE(g.nama, '') AS nama_guru,
        d.status AS status_mapel,
        COALESCE(d.catatan, '') AS catatan_mapel,
        s.no_whatsapp_wali,
        s.nama_wali,
        'BOLOS_DI_SEKOLAH' AS anomaly_type,
        'Tercatat masuk gerbang pagi hari, tetapi Alfa pada jam pelajaran' AS anomaly_label
      FROM presensi_mapel_detail d
      JOIN presensi_mapel p ON p.id_presensi_mapel = d.id_presensi_mapel
      JOIN siswa_data s ON s.id_siswa = d.id_siswa
      JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
      JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
      LEFT JOIN master_data g ON g.id_unik = p.id_guru
      JOIN ${GATE_SUMMARY_SUBQUERY} ah ON ah.id_karyawan = s.id_siswa AND ah.tanggal = p.tanggal
      WHERE p.tanggal = ?
        AND (? IS NULL OR p.id_rombel = ?)
        AND d.status = 'Alfa'
        AND ah.hadir_gerbang = 1
      ORDER BY r.nama_rombel ASC, s.nama_lengkap ASC, CAST(p.jam_ke AS INTEGER) ASC, p.jam_ke ASC;
    `,
    args: [tanggal, idRombel, idRombel],
  });

  // Anomali 2: Hadir tanpa scan gerbang (Hadir di kelas, tidak ada scan gerbang)
  const tanpaScanRes = await db.execute({
    sql: `
      SELECT
        s.id_siswa,
        COALESCE(s.nis, '') AS nis,
        s.nama_lengkap AS nama_siswa,
        r.id_rombel,
        r.nama_rombel,
        p.tanggal,
        ah.jam_masuk AS jam_masuk_gerbang,
        COALESCE(ah.status_kehadiran, 'Tidak Ada Scan') AS status_gerbang,
        p.id_presensi_mapel,
        m.nama_mapel,
        p.jam_ke,
        COALESCE(g.nama, '') AS nama_guru,
        d.status AS status_mapel,
        COALESCE(d.catatan, '') AS catatan_mapel,
        s.no_whatsapp_wali,
        s.nama_wali,
        'HADIR_TANPA_SCAN_GERBANG' AS anomaly_type,
        'Hadir di kelas, tetapi belum/tidak melakukan scan di gerbang sekolah' AS anomaly_label
      FROM presensi_mapel_detail d
      JOIN presensi_mapel p ON p.id_presensi_mapel = d.id_presensi_mapel
      JOIN siswa_data s ON s.id_siswa = d.id_siswa
      JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
      JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
      LEFT JOIN master_data g ON g.id_unik = p.id_guru
      LEFT JOIN ${GATE_SUMMARY_SUBQUERY} ah ON ah.id_karyawan = s.id_siswa AND ah.tanggal = p.tanggal
      WHERE p.tanggal = ?
        AND (? IS NULL OR p.id_rombel = ?)
        AND d.status = 'Hadir'
        AND COALESCE(ah.hadir_gerbang, 0) = 0
      ORDER BY r.nama_rombel ASC, s.nama_lengkap ASC, CAST(p.jam_ke AS INTEGER) ASC, p.jam_ke ASC;
    `,
    args: [tanggal, idRombel, idRombel],
  });

  // Pesan wali disusun di sini, bukan di halaman: guru yang membuka
  // rekonsiliasi tidak perlu izin notifikasi untuk membaca template-nya.
  const templateRes = await db.execute({
    sql: "SELECT key, value FROM setting_gex_system WHERE key IN (?, ?);",
    args: REKONSILIASI_TEMPLATE_KINDS.map(waTemplateKey),
  });
  const tersimpan = new Map(
    templateRes.rows.map((row) => [String(row.key), String(row.value ?? "")]),
  );
  const templates = Object.fromEntries(
    REKONSILIASI_TEMPLATE_KINDS.map((jenis) => [
      jenis,
      tersimpan.get(waTemplateKey(jenis)) ?? "",
    ]),
  );

  return {
    tanggal,
    anomalies: [...bolosRes.rows, ...tanpaScanRes.rows].map((row) => ({
      ...row,
      pesan_wali: composeReconciliationMessage(
        row as ParentNotificationSource,
        templates,
      ),
    })),
  };
}
