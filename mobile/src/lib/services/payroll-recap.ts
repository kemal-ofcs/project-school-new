import "server-only";

import type { Client } from "@libsql/client";
import { cutiDibayar } from "@/lib/services/hr-pengajuan";
import { statusKini, tugasBerlaku } from "@/lib/services/hris";
import { pinjamanAktif } from "@/lib/services/loan";
import {
  adaKomponenTetap,
  applyOvertimePolicy,
  type BpjsRule,
  type ComponentBreakdownEntry,
  calculateComponents,
  calculateOvertimeIndex,
  hitungPajakMasa,
  type JpRate,
  type OvertimeTierRule,
  type PayrollComponent,
  roundMoney,
  summarizeTeaching,
  type TaughtSession,
  type TaxRule,
} from "@/lib/services/payroll-calculator";
import { rapelMenunggu } from "@/lib/services/payroll-rapel";
import { rentangJamKe } from "@/lib/validations/class-attendance";
import { KELUAR_DI_PERIODE_SQL } from "@/lib/validations/hr-keluar";
import { komponenKasbon, potongKasbon } from "@/lib/validations/loan";
import {
  daftarStatusTidakTetap,
  type HasilPph,
  type ItemPembanding,
  KOLOM_PAJAK_SQL,
  KUNCI_STATUS_TIDAK_TETAP,
  masa,
  RUN_TAHUN_SQL,
  ringkasPembanding,
  statusPph,
} from "@/lib/validations/pajak";
import {
  type ComponentSubject,
  isTeacherPersonnel,
  parseTeacherOvertimeSetting,
  TEACHER_OVERTIME_SETTING_KEY,
} from "@/lib/validations/payroll-policy";
import {
  komponenRapel,
  rincianRapelJson,
} from "@/lib/validations/payroll-rapel";

export interface HolidayWorkEntry {
  tanggal: string;
  menit: number;
  alasan: string;
}

export interface PayrollRecapRow {
  id_karyawan: string;
  nama_karyawan: string;
  divisi: string;
  /**
   * Dibawa dari rekap supaya PEMBEKUAN memakai sudut pandang yang sama dengan
   * yang dilihat admin — komponen bertujuan kelompok dinilai dari keduanya.
   */
  jenis_personil: string;
  status_kepegawaian: string;
  /** Jenis tugas tambahan yang berlaku pada periode (`TUGAS_BERLAKU_SQL`). */
  tugas: string[];
  rate_per_hour: number;
  ptkp_status: string;
  total_hadir: number;
  total_terlambat_menit: number;
  total_regular_hours: number;
  total_overtime_hours: number;
  total_overtime_index: number;
  /**
   * Seluruh jam kerja yang jatuh pada tanggal hari libur aktif.
   *
   * Menurut PP 35/2021 tidak ada "jam kerja biasa" pada hari libur resmi: SETIAP
   * jam yang dikerjakan hari itu dihitung lembur. Karena itu nilainya adalah
   * jam_kerja + lembur pada tanggal tersebut, dan ia sengaja TIDAK ikut
   * `total_regular_hours`/`total_overtime_hours`.
   */
  total_holiday_hours: number;
  /** Indeks hasil `total_holiday_hours` melewati jenjang HARI_LIBUR. */
  total_holiday_overtime_index: number;
  /** Jam pelajaran yang diajar dan sudah diparaf pada periode ini. */
  total_teaching_jp: number;
  /** Honor mengajar dari JP di atas. */
  teaching_salary: number;
  /**
   * JP yang tidak menemukan tarif mana pun. Peringatan, BUKAN penghalang:
   * tarif nol adalah keadaan normal bagi sekolah yang tidak memakai honor per
   * JP sama sekali.
   */
  unrated_teaching_jp: number;
  est_basic_salary: number;
  est_overtime_salary: number;
  est_workday_overtime_salary: number;
  est_holiday_salary: number;
  total_hari_kerja: number;
  total_hari_libur: number;
  holiday_dates: HolidayWorkEntry[];
  est_gross_salary: number;
  est_total_allowance: number;
  est_total_deduction: number;
  components_breakdown: ComponentBreakdownEntry[];
  est_bpjs_employee: number;
  est_pph21: number;
  est_net_salary: number;
  /** Cicilan kasbon yang ikut dipotong; sudah termasuk di `est_total_deduction`. */
  est_kasbon: number;
  /** Rapel yang ikut dibayar; sudah termasuk di `est_total_allowance` dan bruto. */
  est_rapel: number;
  /** PTKP yang berlaku 1 Januari (Q-4), dari `KOLOM_PAJAK_SQL`. */
  ptkp_awal_tahun: string;
  /** `tanggal_selesai_aktif` bila personil sudah nonaktif. */
  keluar_pada: string | null;
  /** Isi `breakdown_snapshot.pajak` yang akan dibekukan. */
  pajak: HasilPph;
  /**
   * Cuti/izin Dibayar (HRIS v69, §20.2.7): hari tanpa scan Hadir dan menit
   * yang sudah ikut jam reguler. Hari menambah `hari` TER harian pegawai
   * tidak tetap, tidak `total_hadir` (Q-41).
   */
  cuti_dibayar_hari: number;
  cuti_dibayar_menit: number;
  /** Ada cuti dibayar tetapi jam normal shift-nya 0. */
  jam_normal_nol: boolean;
  // Extra fields (not part of the Rust PayrollRecapRow response shape, but
  // needed by run creation to build payroll_items without recomputing).
  breakdown_snapshot: string;
  bpjs_company_total: number;
}

async function loadOvertimeTiers(
  client: Client,
  ruleType: string,
): Promise<OvertimeTierRule[]> {
  const result = await client.execute({
    sql: `SELECT id, rule_type, tier_order, hour_start, hour_end, multiplier, is_active
          FROM overtime_tier_rules
          WHERE rule_type = ? AND is_active = 1
          ORDER BY tier_order ASC;`,
    args: [ruleType],
  });
  return result.rows.map((row) => ({
    id: String(row.id),
    rule_type: String(row.rule_type),
    tier_order: Number(row.tier_order),
    hour_start: Number(row.hour_start),
    hour_end: row.hour_end === null ? null : Number(row.hour_end),
    multiplier: Number(row.multiplier),
    is_active: Number(row.is_active),
  }));
}

/**
 * Sesi mengajar yang JP-nya dihitung, dikelompokkan per guru.
 *
 * Syaratnya satu: jurnal mengajarnya SUDAH DIPARAF. Dipakai `EXISTS`, bukan
 * JOIN — `jurnal_mengajar` tidak punya UNIQUE pada `id_presensi_mapel`,
 * sehingga dua perangkat offline bisa menulis dua jurnal untuk sesi yang sama
 * dan JOIN akan menggandakan honornya.
 *
 * SQL-nya sama persis dengan `load_taught_sessions` di `payroll/commands.rs`.
 */
async function loadTaughtSessions(
  client: Client,
  periodStart: string,
  periodEnd: string,
): Promise<Map<string, TaughtSession[]>> {
  const result = await client.execute({
    sql: `
      -- batas: dijepit satu periode payroll (sebulan) di kedua ujung tanggal, dan di dalamnya jumlah baris dibatasi jumlah rombel dikali jam pelajaran per hari — bukan oleh waktu. LIMIT justru berbahaya di sini: memotong sesi berarti memotong honor guru tanpa satu pun tanda.
      SELECT pm.id_presensi_mapel, pm.id_guru, pm.id_mapel, pm.tanggal, pm.jam_ke
      FROM presensi_mapel pm
      WHERE pm.tanggal >= ? AND pm.tanggal <= ?
        AND EXISTS (
          SELECT 1 FROM jurnal_mengajar j
          WHERE j.id_presensi_mapel = pm.id_presensi_mapel
            AND j.paraf_at IS NOT NULL AND TRIM(j.paraf_at) <> ''
        )
      ORDER BY pm.tanggal, pm.jam_ke;
    `,
    args: [periodStart, periodEnd],
  });

  const perGuru = new Map<string, TaughtSession[]>();
  for (const row of result.rows) {
    // `jam_ke` yang tidak terbaca dilewati, bukan dianggap satu JP: baris lama
    // bisa memuat teks apa pun, dan menebaknya berarti menebak uang.
    const rentang = rentangJamKe(String(row.jam_ke ?? ""));
    if (rentang === null) continue;
    const idGuru = String(row.id_guru ?? "");
    const daftar = perGuru.get(idGuru) ?? [];
    daftar.push({
      id_presensi_mapel: String(row.id_presensi_mapel ?? ""),
      id_mapel: String(row.id_mapel ?? ""),
      tanggal: String(row.tanggal ?? ""),
      jam_awal: rentang.awal,
      jam_akhir: rentang.akhir,
    });
    perGuru.set(idGuru, daftar);
  }
  return perGuru;
}

/**
 * Seluruh tarif JP. Tabelnya sebesar daftar mata pelajaran sekolah, jadi dibaca
 * utuh sekali per rekap alih-alih satu query per sesi.
 */
async function loadJpRates(client: Client): Promise<JpRate[]> {
  const result = await client.execute(
    `SELECT id, id_mapel, id_guru, rate_per_jp, effective_date, status_aktif, updated_at
     FROM tarif_jp
     ORDER BY id_mapel, effective_date DESC;`,
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    id_mapel: String(row.id_mapel),
    id_guru: row.id_guru === null ? null : String(row.id_guru),
    rate_per_jp: Number(row.rate_per_jp ?? 0),
    effective_date: String(row.effective_date ?? ""),
    status_aktif: Number(row.status_aktif ?? 1),
    updated_at: String(row.updated_at ?? ""),
  }));
}

/** Item run pembanding per personil (`RUN_TAHUN_SQL`); cermin `load_pembanding`. */
async function loadPembanding(
  client: Client,
  periodStart: string,
): Promise<Map<string, ItemPembanding[]>> {
  const result = await client.execute({
    sql: RUN_TAHUN_SQL,
    args: [periodStart],
  });
  const hasil = new Map<string, ItemPembanding[]>();
  for (const row of result.rows) {
    const id = String(row.id_karyawan);
    const daftar = hasil.get(id) ?? [];
    daftar.push({
      masa: String(row.masa),
      gross_salary: Number(row.gross_salary ?? 0),
      overtime_salary: Number(row.overtime_salary ?? 0),
      pph21_amount: Number(row.pph21_amount ?? 0),
      breakdown_snapshot: String(row.breakdown_snapshot ?? ""),
    });
    hasil.set(id, daftar);
  }
  return hasil;
}

/** Rincian tanggal hari libur/akhir pekan per personil; cermin `load_holiday_work_entries`. */
async function loadHolidayWorkEntries(
  client: Client,
  periodStart: string,
  periodEnd: string,
): Promise<Map<string, HolidayWorkEntry[]>> {
  const result = await client.execute({
    sql: `
      SELECT
        ah.id_karyawan,
        ah.tanggal,
        COALESCE(SUM(COALESCE(ah.jam_kerja, 0) + COALESCE(ah.lembur, 0)), 0) AS menit,
        COALESCE(MAX(NULLIF(TRIM(hl.nama_libur), '')), 'Di luar hari kerja shift') AS alasan
      FROM absensi_harian ah
      LEFT JOIN tbl_hari_libur hl ON hl.tanggal = ah.tanggal AND hl.status_aktif = 1
      LEFT JOIN tbl_shift sh ON sh.id_shift = ah.id_shift
      WHERE ah.tanggal >= ? AND ah.tanggal <= ?
        AND (
          hl.tanggal IS NOT NULL
          OR COALESCE(instr(COALESCE(NULLIF(TRIM(sh.hari_kerja), ''), '1,2,3,4,5,6,7'), replace(strftime('%w', ah.tanggal), '0', '7')), 1) = 0
        )
        AND (COALESCE(ah.jam_kerja, 0) + COALESCE(ah.lembur, 0) > 0 OR ah.status_kehadiran IN ('Hadir', 'PRESENT'))
      GROUP BY ah.id_karyawan, ah.tanggal
      ORDER BY ah.tanggal ASC;
    `,
    args: [periodStart, periodEnd],
  });
  const perOrang = new Map<string, HolidayWorkEntry[]>();
  for (const row of result.rows) {
    const id = String(row.id_karyawan ?? "");
    const daftar = perOrang.get(id) ?? [];
    daftar.push({
      tanggal: String(row.tanggal ?? ""),
      menit: Number(row.menit ?? 0),
      alasan: String(row.alasan ?? "Di luar hari kerja shift"),
    });
    perOrang.set(id, daftar);
  }
  return perOrang;
}

async function loadPayrollComponents(
  client: Client,
): Promise<PayrollComponent[]> {
  const result = await client.execute(
    `SELECT id, name, category, calc_type, default_value, applies_to, is_active, dasar_bpjs,
            COALESCE(basis_persen, 'BASIC') AS basis_persen
     FROM payroll_components
     WHERE is_active = 1
     ORDER BY category, name ASC;`,
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    category: String(row.category),
    calc_type: String(row.calc_type),
    default_value: Number(row.default_value),
    applies_to: String(row.applies_to),
    is_active: Number(row.is_active),
    dasar_bpjs: Number(row.dasar_bpjs ?? 0),
    basis_persen: String(row.basis_persen ?? "BASIC"),
  }));
}

/**
 * Tarif pajak yang BERLAKU pada akhir periode, bukan seluruh isi tabelnya.
 *
 * `effective_date` sudah ada di skema dan didokumentasikan sebagai kunci
 * generasi tarif, tetapi tidak pernah dipakai menyaring: tabelnya dibaca utuh,
 * lalu `calculatePph21Ter` memakai bracket PERTAMA yang cocok. Menambahkan
 * tabel TER tahun depan membuat periode berjalan memakai bracket yang
 * urutannya tidak ditentukan siapa pun. Bahkan tanpa generasi ganda, tarif
 * yang berlakunya masih di MASA DEPAN pun ikut terpakai hari ini.
 *
 * SQL-nya sama persis dengan `load_tax_rules` di `payroll/commands.rs`.
 */
async function loadTaxRules(
  client: Client,
  periodEnd: string,
): Promise<TaxRule[]> {
  const result = await client.execute({
    sql: `SELECT id, category, bracket_min, bracket_max, rate_percentage, effective_date
     FROM tax_rules
     WHERE effective_date = COALESCE(
       (SELECT MAX(t2.effective_date) FROM tax_rules t2
         WHERE t2.category = tax_rules.category AND t2.effective_date <= ?),
       (SELECT MIN(t3.effective_date) FROM tax_rules t3
         WHERE t3.category = tax_rules.category)
     )
     ORDER BY category, bracket_min ASC;`,
    args: [periodEnd],
  });
  return result.rows.map((row) => ({
    id: String(row.id),
    category: String(row.category),
    bracket_min: Number(row.bracket_min),
    bracket_max: row.bracket_max === null ? null : Number(row.bracket_max),
    rate_percentage: Number(row.rate_percentage),
    effective_date: String(row.effective_date),
  }));
}

/**
 * Iuran BPJS yang BERLAKU pada akhir periode.
 *
 * Alasannya sama dengan `loadTaxRules`. SQL-nya sama persis dengan
 * `load_bpjs_rules` di `payroll/commands.rs`.
 */
async function loadBpjsRules(
  client: Client,
  periodEnd: string,
): Promise<BpjsRule[]> {
  const result = await client.execute({
    sql: `SELECT id, component_code, component_name, rate_percentage, wage_cap, effective_date
     FROM bpjs_rules
     WHERE effective_date = COALESCE(
       (SELECT MAX(b2.effective_date) FROM bpjs_rules b2
         WHERE b2.component_code = bpjs_rules.component_code AND b2.effective_date <= ?),
       (SELECT MIN(b3.effective_date) FROM bpjs_rules b3
         WHERE b3.component_code = bpjs_rules.component_code)
     )
     ORDER BY component_code ASC;`,
    args: [periodEnd],
  });
  return result.rows.map((row) => ({
    id: String(row.id),
    component_code: String(row.component_code),
    component_name: String(row.component_name),
    rate_percentage: Number(row.rate_percentage),
    wage_cap: row.wage_cap === null ? null : Number(row.wage_cap),
    effective_date: String(row.effective_date),
  }));
}

export async function computePayrollRecap(
  client: Client,
  periodStart: string,
  periodEnd: string,
): Promise<PayrollRecapRow[]> {
  const [
    overtimeTiers,
    holidayTiers,
    components,
    taxRules,
    bpjsRules,
    teacherOvertimeRow,
    taughtSessions,
    jpRates,
    aggResult,
    kasbonAktif,
    rapelAktif,
    tidakTetapRow,
    pembandingPerOrang,
    statusPeriode,
    tugasPeriode,
    cutiPeriode,
    holidayEntries,
  ] = await Promise.all([
    loadOvertimeTiers(client, "HARI_KERJA"),
    // Jenjang lembur hari libur dikonfigurasi terpisah oleh user di menu
    // "Aturan Jenjang Lembur" (rule_type = 'HARI_LIBUR'). Sebelum ini jenjang
    // itu tersimpan dan bisa disunting, tetapi tidak pernah dibaca siapa pun.
    loadOvertimeTiers(client, "HARI_LIBUR"),
    loadPayrollComponents(client),
    loadTaxRules(client, periodEnd),
    loadBpjsRules(client, periodEnd),
    // Sakelar lembur guru: kebijakan sekolah di `setting_gex_system`, dibaca
    // sekali per rekap. Cerminan `teacher_overtime_enabled` di
    // `payroll/commands.rs`.
    client.execute({
      sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
      args: [TEACHER_OVERTIME_SETTING_KEY],
    }),
    loadTaughtSessions(client, periodStart, periodEnd),
    loadJpRates(client),
    client.execute({
      sql: `
          SELECT
            md.id_unik,
            md.nama,
            md.divisi,
            COALESCE(md.jenis_personil, '') AS jenis_personil,
            -- Status kepegawaian hanya ada pada guru, dan hanya dipakai
            -- komponen bertujuan kelompok (STATUS:Honorer). Kosong untuk yang
            -- bukan guru, sehingga kelompok itu tidak pernah cocok.
            COALESCE(g.status_kepegawaian, '') AS status_kepegawaian,
            COALESCE(sc.rate_per_hour, 0) AS rate_per_hour,
            COALESCE(sc.rate_per_jp, 0) AS rate_per_jp,
            COALESCE(sc.ptkp_status, 'TK/0') AS ptkp_status,
            -- Hari, bukan baris: shift multi-sesi menulis beberapa baris per
            -- tanggal, dan komponen PER_HADIR dibayar per hari.
            COUNT(DISTINCT CASE WHEN ah.status_kehadiran IN ('Hadir', 'PRESENT') THEN ah.tanggal END) AS total_hadir,
            COALESCE(SUM(ah.menit_terlambat), 0) AS total_terlambat_menit,
            COALESCE(SUM(CASE WHEN (hl.tanggal IS NOT NULL OR COALESCE(instr(COALESCE(NULLIF(TRIM(sh.hari_kerja), ''), '1,2,3,4,5,6,7'), replace(strftime('%w', ah.tanggal), '0', '7')), 1) = 0) THEN 0 ELSE ah.jam_kerja END), 0) AS total_jam_kerja_menit,
            COALESCE(SUM(CASE WHEN (hl.tanggal IS NOT NULL OR COALESCE(instr(COALESCE(NULLIF(TRIM(sh.hari_kerja), ''), '1,2,3,4,5,6,7'), replace(strftime('%w', ah.tanggal), '0', '7')), 1) = 0) THEN 0 ELSE ah.lembur END), 0) AS total_lembur_menit,
            COALESCE(SUM(CASE WHEN (hl.tanggal IS NOT NULL OR COALESCE(instr(COALESCE(NULLIF(TRIM(sh.hari_kerja), ''), '1,2,3,4,5,6,7'), replace(strftime('%w', ah.tanggal), '0', '7')), 1) = 0)
              THEN COALESCE(ah.jam_kerja, 0) + COALESCE(ah.lembur, 0) ELSE 0 END), 0) AS total_libur_menit,
            -- Jam kerja (tanpa lembur) yang jatuh pada tanggal libur. Hanya
            -- dipakai ketika lembur seseorang dimatikan: menit ini pindah ke jam
            -- reguler supaya hari itu tetap dibayar. Lihat applyOvertimePolicy.
            COALESCE(SUM(CASE WHEN (hl.tanggal IS NOT NULL OR COALESCE(instr(COALESCE(NULLIF(TRIM(sh.hari_kerja), ''), '1,2,3,4,5,6,7'), replace(strftime('%w', ah.tanggal), '0', '7')), 1) = 0)
              THEN COALESCE(ah.jam_kerja, 0) ELSE 0 END), 0) AS total_libur_jam_kerja_menit,
            -- ?1/?2 bernomor; tanda tanya polos sesudahnya mulai dari 3.
            ${KOLOM_PAJAK_SQL},
            COUNT(DISTINCT CASE WHEN ah.status_kehadiran IN ('Hadir', 'PRESENT')
              AND NOT (hl.tanggal IS NOT NULL OR COALESCE(instr(COALESCE(NULLIF(TRIM(sh.hari_kerja), ''), '1,2,3,4,5,6,7'), replace(strftime('%w', ah.tanggal), '0', '7')), 1) = 0)
              THEN ah.tanggal END) AS total_hari_kerja,
            COUNT(DISTINCT CASE WHEN ah.status_kehadiran IN ('Hadir', 'PRESENT')
              AND (hl.tanggal IS NOT NULL OR COALESCE(instr(COALESCE(NULLIF(TRIM(sh.hari_kerja), ''), '1,2,3,4,5,6,7'), replace(strftime('%w', ah.tanggal), '0', '7')), 1) = 0)
              THEN ah.tanggal END) AS total_hari_libur
          FROM master_data md
          LEFT JOIN guru_data g ON g.id_guru = md.id_unik
          LEFT JOIN salary_configs sc ON sc.id_karyawan = md.id_unik
            AND sc.effective_date = (
              SELECT MAX(effective_date) FROM salary_configs
              WHERE id_karyawan = md.id_unik AND effective_date <= ?
            )
          LEFT JOIN absensi_harian ah ON ah.id_karyawan = md.id_unik
            AND ah.tanggal >= ? AND ah.tanggal <= ?
          -- Penanda hari libur diambil dari tanggal kerja barisnya, BUKAN dari
          -- kolom pada absensi_harian. Kolom tbl_hari_libur.tanggal UNIQUE sehingga
          -- join ini tidak pernah menggandakan baris, dan absensi lama otomatis
          -- ikut terhitung benar begitu admin melengkapi daftar hari liburnya.
          LEFT JOIN tbl_hari_libur hl ON hl.tanggal = ah.tanggal AND hl.status_aktif = 1
          -- Libur mingguan: tanggal di luar hari kerja shift barisnya ikut
          -- dihitung jam hari libur (PP 35/2021 menyamakan hari istirahat
          -- mingguan dengan hari libur resmi untuk lembur). replace() mengubah
          -- 0 (Minggu) dari strftime('%w') menjadi 7; hari_kerja kosong = 7 hari.
          LEFT JOIN tbl_shift sh ON sh.id_shift = ah.id_shift
          -- Yang dinonaktifkan tetap dibayar untuk hari yang masih ia kerjakan
          -- pada periode ini, termasuk jam mengajar yang sudah diparaf.
          WHERE (md.status_aktif = 'Aktif'
              OR EXISTS (SELECT 1 FROM absensi_harian x
                         WHERE x.id_karyawan = md.id_unik AND x.tanggal >= ? AND x.tanggal <= ?)
              OR EXISTS (SELECT 1 FROM presensi_mapel x
                         WHERE x.id_guru = md.id_unik AND x.tanggal >= ? AND x.tanggal <= ?)
              -- Pegawai keluar ikut periode yang memuat hari terakhirnya walau
              -- tanpa absensi (HRIS Fase 4b, Q-85). ?1 = awal periode.
              ${KELUAR_DI_PERIODE_SQL})
            -- Siswa TIDAK digaji. Mereka hidup di master_data yang sama dengan
            -- guru dan karyawan, sehingga tanpa baris ini setiap siswa aktif
            -- ikut masuk rekap dan setiap komponen tunjangan yang berlaku untuk
            -- 'ALL' menerbitkan slip untuk mereka. Dibandingkan dalam bentuk
            -- ternormalisasi karena kolomnya tersimpan dengan ejaan
            -- berbeda-beda ('SISWA', 'Siswa').
            AND LOWER(TRIM(COALESCE(md.jenis_personil, ''))) <> 'siswa'
          GROUP BY md.id_unik
          ORDER BY md.nama ASC;
        `,
      args: [
        periodStart,
        periodEnd,
        periodEnd,
        periodStart,
        periodEnd,
        periodStart,
        periodEnd,
        periodStart,
        periodEnd,
      ],
    }),
    // Kasbon dipotong per proses gaji; penundaan dan bulan mulai potong dinilai
    // terhadap bulan awal periode. Cerminan `loan::pinjaman_aktif`.
    pinjamanAktif(client, periodStart.slice(0, 7)),
    // Rapel yang belum dipegang proses gaji mana pun ikut dibayar sebagai
    // tunjangan. Cerminan `rapel::rapel_menunggu`.
    rapelMenunggu(client),
    // PPh 21 dan BPJS per masa (v67): status tidak tetap dari Pengaturan,
    // run lain di masa/tahun yang sama sebagai pembanding.
    client.execute({
      sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
      args: [KUNCI_STATUS_TIDAK_TETAP],
    }),
    loadPembanding(client, periodStart),
    // HRIS Fase 1b: status dari kontrak pada akhir periode (guru dan tendik,
    // Q-25) dan tugas tambahan yang berlaku (`TUGAS:`, Q-29). Cerminan
    // `hris::status_kini`/`tugas_berlaku` di `payroll/commands.rs`.
    statusKini(client, periodEnd),
    tugasBerlaku(client, periodStart, periodEnd),
    // HRIS Fase 2 (§20.2.7): cuti/izin Dibayar menambah menit reguler.
    // Cerminan `hr_pengajuan::cuti_dibayar`.
    cutiDibayar(client, periodStart, periodEnd),
    loadHolidayWorkEntries(client, periodStart, periodEnd),
  ]);
  const tidakTetap = daftarStatusTidakTetap(
    tidakTetapRow.rows[0] ? String(tidakTetapRow.rows[0].value ?? "") : null,
  );
  const masaRun = masa(periodStart);

  const teacherOvertime = parseTeacherOvertimeSetting(
    teacherOvertimeRow.rows[0]
      ? String(teacherOvertimeRow.rows[0].value ?? "")
      : null,
  );

  return aggResult.rows.map((row) => {
    const idKaryawan = String(row.id_unik);
    const ratePerHour = Number(row.rate_per_hour || 0);
    const ptkpStatus = String(row.ptkp_status || "TK/0");

    // Sakelar lembur guru: kebijakan sekolah, tidak pernah berlaku untuk
    // selain guru.
    const overtimeAllowed =
      teacherOvertime || !isTeacherPersonnel(row.jenis_personil);
    const cuti = cutiPeriode.get(idKaryawan) ?? {
      hari: 0,
      menit: 0,
      jam_normal_nol: false,
    };
    // Menit cuti adalah jam hari biasa (tanggal wajib tidak pernah libur),
    // jadi masuk sebelum kebijakan lembur.
    const {
      regular: jamKerjaMenit,
      overtime: lemburMenit,
      holiday: liburMenit,
    } = applyOvertimePolicy(
      Number(row.total_jam_kerja_menit || 0) + cuti.menit,
      Number(row.total_lembur_menit || 0),
      Number(row.total_libur_menit || 0),
      Number(row.total_libur_jam_kerja_menit || 0),
      overtimeAllowed,
      holidayTiers.length > 0,
    );

    const regHours = jamKerjaMenit / 60;
    const otHours = lemburMenit / 60;
    const holidayHours = liburMenit / 60;

    // Dua indeks, dua jenjang: jam lembur hari biasa memakai HARI_KERJA,
    // seluruh jam pada tanggal libur memakai HARI_LIBUR. Keduanya dijumlahkan
    // lalu dikalikan rate per jam SEKALI, supaya pembulatannya identik dengan
    // `desktop_get_payroll_recap` di payroll/commands.rs.
    const otIndex = calculateOvertimeIndex(lemburMenit, overtimeTiers);
    const holidayIndex = calculateOvertimeIndex(liburMenit, holidayTiers);

    // Uang diturunkan dari MENIT BULAT, bukan dari jam yang sudah dibagi.
    //
    // `regHours * ratePerHour` menempuh dua operasi pecahan: menit dibagi 60
    // lalu dikalikan tarif, dan galat pembagiannya membuat nilai yang
    // seharusnya jatuh TEPAT di titik tengah pembulatan mendarat sedikit di
    // bawahnya. Sebelas menit pada tarif 18.750/jam bernilai 3.437,5 persis,
    // tetapi lewat jalur itu ia menjadi 3.437,4999… lalu dibulatkan ke 3.437.
    //
    // `menit * tarif` adalah bilangan bulat eksak, dan hasil baginya oleh 60
    // hanya punya satu bit pecahan ketika ia setengah bulat — sehingga
    // titik tengahnya terwakili persis dan `roundMoney` menjawab benar. Ini
    // yang membuat hasilnya sama dengan `Decimal` di `payroll/commands.rs`.
    const basicSalary = roundMoney((jamKerjaMenit * ratePerHour) / 60);

    // Alasan yang sama untuk lembur: indeksnya sudah dibulatkan ke 2 desimal,
    // jadi seratus kalinya bilangan bulat dan perkaliannya menjadi eksak.
    const indeksRatusan = Math.round((otIndex + holidayIndex) * 100);
    const overtimeSalary = roundMoney((indeksRatusan * ratePerHour) / 100);
    const otIndeksRatusan = Math.round(otIndex * 100);
    const workdayOvertimeSalary = roundMoney(
      (otIndeksRatusan * ratePerHour) / 100,
    );
    const holidaySalary = overtimeSalary - workdayOvertimeSalary;

    // Honor mengajar berdiri SENDIRI di samping upah kehadiran: gaji pokok
    // berasal dari jam di sekolah lewat scan gerbang, honor ini dari jam
    // pelajaran yang benar-benar diajar dan sudah diparaf. Guru honorer dengan
    // rate pokok 0 karenanya tetap dibayar.
    const teaching = summarizeTeaching(
      taughtSessions.get(idKaryawan) ?? [],
      jpRates,
      idKaryawan,
      Number(row.rate_per_jp || 0),
    );

    const rapel = rapelAktif.get(idKaryawan) ?? [];
    const rapelTotal = rapel.reduce((n, item) => n + item.jumlah, 0);
    const subject: ComponentSubject = {
      id_karyawan: idKaryawan,
      jenis_personil: String(row.jenis_personil ?? ""),
      status_kepegawaian:
        statusPeriode.get(idKaryawan) ?? String(row.status_kepegawaian ?? ""),
      divisi: String(row.divisi ?? ""),
      tugas: tugasPeriode.get(idKaryawan) ?? [],
      total_teaching_jp: teaching.total_jp,
      total_hadir: Number(row.total_hadir || 0),
    };
    const grossBaseBeforeComponents =
      basicSalary + overtimeSalary + teaching.honor + rapelTotal;
    const {
      allowance: allowanceKomponen,
      deduction,
      dasarBpjs,
      breakdown: compBreakdown,
    } = calculateComponents(
      basicSalary,
      components,
      subject,
      grossBaseBeforeComponents,
    );
    const allowance = allowanceKomponen + rapelTotal;
    const pakaiTarifLibur = overtimeAllowed && holidayTiers.length > 0;
    const totalHariKerja = pakaiTarifLibur
      ? Number(row.total_hari_kerja || 0)
      : Number(row.total_hadir || 0);
    const totalHariLibur = pakaiTarifLibur
      ? Number(row.total_hari_libur || 0)
      : 0;
    const holidayDates = pakaiTarifLibur
      ? (holidayEntries.get(idKaryawan) ?? [])
      : [];

    const gross = basicSalary + overtimeSalary + teaching.honor + allowance;
    const statusPajak = statusPph(subject.status_kepegawaian, tidakTetap);
    const ptkpAwalTahun = String(row.ptkp_awal_tahun || "TK/0");
    const keluarPada =
      row.keluar_pada === null || row.keluar_pada === undefined
        ? null
        : String(row.keluar_pada);
    const pajakMasa = hitungPajakMasa(
      gross,
      basicSalary + dasarBpjs,
      adaKomponenTetap(compBreakdown),
      {
        period_start: periodStart,
        period_end: periodEnd,
        status: statusPajak,
        ptkp_awal_tahun: ptkpAwalTahun,
        keluar_pada: keluarPada,
        // Q-41: hari cuti dibayar ikut `hari` TER harian.
        hari: subject.total_hadir + cuti.hari,
        pembanding: ringkasPembanding(
          pembandingPerOrang.get(idKaryawan) ?? [],
          masaRun,
          statusPajak,
        ),
      },
      bpjsRules,
      taxRules,
    );
    const bpjsEmployee = pajakMasa.bpjs.karyawan;
    const bpjsCompany = pajakMasa.bpjs.perusahaan;
    // PPh negatif (pengembalian di masa terakhir, Q-5) menambah bersih.
    const pph21Amount = pajakMasa.pph.pph;

    const netSebelumKasbon = Math.max(
      0,
      gross - deduction - bpjsEmployee - pph21Amount,
    );
    // Kasbon dipotong TERAKHIR dari gaji bersih yang tersisa, aturan yang sama
    // persis dengan `loan::potong_kasbon` di pratinjau dan pembekuan Rust.
    const kasbon = potongKasbon(
      netSebelumKasbon,
      kasbonAktif.get(idKaryawan) ?? [],
    );
    const net = netSebelumKasbon - kasbon.total;
    const totalDeduction = deduction + kasbon.total;

    const breakdownSnapshot = JSON.stringify({
      rate_per_hour: ratePerHour,
      regular_hours: regHours,
      overtime_hours: otHours,
      overtime_index: otIndex,
      holiday_hours: holidayHours,
      holiday_overtime_index: holidayIndex,
      basic_salary: basicSalary,
      overtime_salary: overtimeSalary,
      workday_overtime_salary: workdayOvertimeSalary,
      holiday_salary: holidaySalary,
      teaching_jp: teaching.total_jp,
      teaching_salary: teaching.honor,
      components: [
        ...compBreakdown,
        ...komponenRapel(rapel),
        ...komponenKasbon(kasbon.rincian),
      ],
      bpjs: pajakMasa.bpjs.rincian,
      bpjs_masa: pajakMasa.bpjsMasa,
      tax: pajakMasa.tax,
      pajak: pajakMasa.pph,
      kasbon: kasbon.rincian,
      rapel: rincianRapelJson(rapel),
      cuti_dibayar: { hari: cuti.hari, menit: cuti.menit },
      calculated_at: new Date().toISOString(),
    });

    return {
      id_karyawan: idKaryawan,
      nama_karyawan: String(row.nama || ""),
      divisi: subject.divisi,
      jenis_personil: subject.jenis_personil,
      status_kepegawaian: subject.status_kepegawaian,
      tugas: [...subject.tugas],
      rate_per_hour: ratePerHour,
      ptkp_status: ptkpStatus,
      total_hadir: Number(row.total_hadir || 0),
      total_terlambat_menit: Number(row.total_terlambat_menit || 0),
      total_regular_hours: regHours,
      total_overtime_hours: otHours,
      total_overtime_index: otIndex,
      total_holiday_hours: holidayHours,
      total_holiday_overtime_index: holidayIndex,
      total_teaching_jp: teaching.total_jp,
      teaching_salary: teaching.honor,
      unrated_teaching_jp: teaching.unrated_jp,
      est_basic_salary: basicSalary,
      est_overtime_salary: overtimeSalary,
      est_workday_overtime_salary: workdayOvertimeSalary,
      est_holiday_salary: holidaySalary,
      total_hari_kerja: totalHariKerja,
      total_hari_libur: totalHariLibur,
      holiday_dates: holidayDates,
      est_gross_salary: gross,
      est_total_allowance: allowance,
      est_total_deduction: totalDeduction,
      components_breakdown: compBreakdown,
      est_bpjs_employee: bpjsEmployee,
      est_pph21: pph21Amount,
      est_net_salary: net,
      est_kasbon: kasbon.total,
      est_rapel: rapelTotal,
      ptkp_awal_tahun: ptkpAwalTahun,
      keluar_pada: keluarPada,
      pajak: pajakMasa.pph,
      cuti_dibayar_hari: cuti.hari,
      cuti_dibayar_menit: cuti.menit,
      jam_normal_nol: cuti.jam_normal_nol,
      breakdown_snapshot: breakdownSnapshot,
      bpjs_company_total: bpjsCompany,
    };
  });
}
