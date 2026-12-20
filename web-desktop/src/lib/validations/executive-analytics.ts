import { z } from "zod";
import {
  INVENTORY_REASON_CODES,
  type InventoryReasonCode,
} from "@/lib/validations/inventory";

export const ANALYTICS_DATE_RANGES = [
  "HARI_INI",
  "7_HARI",
  "30_HARI",
  "BULAN_INI",
  "6_BULAN",
  "SEMESTER",
  "CUSTOM",
] as const;
export type AnalyticsDateRange = (typeof ANALYTICS_DATE_RANGES)[number];

export const ANALYTICS_FINANCE_MODES = [
  "ARUS_KAS_RIIL",
  "LABA_RUGI_AKRUAL",
] as const;
export type AnalyticsFinanceMode = (typeof ANALYTICS_FINANCE_MODES)[number];

export const ANALYTICS_PERSONNEL_GROUPS = [
  "SEMUA",
  "PESERTA_DIDIK",
  "GURU",
  "KARYAWAN",
] as const;
export type AnalyticsPersonnelGroup =
  (typeof ANALYTICS_PERSONNEL_GROUPS)[number];

export const ANALYTICS_PERSONNEL_GROUP_LABELS: Record<
  AnalyticsPersonnelGroup,
  string
> = {
  SEMUA: "Semua",
  PESERTA_DIDIK: "Peserta Didik",
  GURU: "Guru",
  KARYAWAN: "Karyawan",
};

export const ANALYTICS_TABS = [
  "ringkasan",
  "kehadiran",
  "keuangan",
  "inventaris",
] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];

export const ANALYTICS_AGING_BUCKETS = [
  "LANCAR",
  "HARI_1_30",
  "HARI_31_60",
  "LEBIH_60",
] as const;
export type AnalyticsAgingBucket = (typeof ANALYTICS_AGING_BUCKETS)[number];

export const ANALYTICS_AUDIT_ACTIONS = [
  "DRILLDOWN_ATTENDANCE",
  "DRILLDOWN_FINANCE",
  "DRILLDOWN_INVENTORY",
  "EXPORT_PDF",
  "EXPORT_XLSX",
] as const;
export type AnalyticsAuditAction = (typeof ANALYTICS_AUDIT_ACTIONS)[number];

export const ANALYTICS_DATE_RANGE_LABELS: Record<AnalyticsDateRange, string> = {
  HARI_INI: "Hari Ini",
  "7_HARI": "7 Hari",
  "30_HARI": "30 Hari",
  BULAN_INI: "Bulan Ini",
  "6_BULAN": "6 Bulan",
  SEMESTER: "Semester",
  CUSTOM: "Rentang Kustom",
};

export const ANALYTICS_AGING_LABELS: Record<AnalyticsAgingBucket, string> = {
  LANCAR: "Lancar",
  HARI_1_30: "1–30 Hari",
  HARI_31_60: "31–60 Hari",
  LEBIH_60: ">60 Hari",
};

export const executiveAnalyticsFilterSchema = z
  .object({
    dateRange: z.enum(ANALYTICS_DATE_RANGES).default("30_HARI"),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    unitId: z.string().trim().max(120).nullable().optional(),
    rombelId: z.string().trim().max(120).nullable().optional(),
    financeMode: z.enum(ANALYTICS_FINANCE_MODES).default("ARUS_KAS_RIIL"),
    personnelGroup: z.enum(ANALYTICS_PERSONNEL_GROUPS).default("SEMUA"),
    tab: z.enum(ANALYTICS_TABS).default("ringkasan"),
    targetKehadiranPersen: z.number().int().min(50).max(100).optional(),
  })
  .strict();

export type ExecutiveAnalyticsFilter = z.input<
  typeof executiveAnalyticsFilterSchema
>;
export type ExecutiveAnalyticsFilterParsed = z.output<
  typeof executiveAnalyticsFilterSchema
>;

export const executiveDrilldownRequestSchema = z
  .object({
    domain: z.enum(["kehadiran", "keuangan", "inventaris"]),
    targetId: z.string().trim().min(1).max(160),
    dateRange: z.enum(ANALYTICS_DATE_RANGES).default("30_HARI"),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    unitId: z.string().trim().max(120).nullable().optional(),
    rombelId: z.string().trim().max(120).nullable().optional(),
    financeMode: z.enum(ANALYTICS_FINANCE_MODES).default("ARUS_KAS_RIIL"),
  })
  .strict();

export type ExecutiveDrilldownRequest = z.input<
  typeof executiveDrilldownRequestSchema
>;

export const analyticsAuditLogRequestSchema = z
  .object({
    action: z.enum(["EXPORT_PDF", "EXPORT_XLSX"]),
    domain: z.enum(ANALYTICS_TABS).default("ringkasan"),
    filterJson: z.string().max(4000).default("{}"),
    targetId: z.string().trim().max(160).nullable().optional(),
  })
  .strict();

export type AnalyticsAuditLogRequest = z.input<
  typeof analyticsAuditLogRequestSchema
>;

export const analyticsTargetSchema = z
  .object({
    targetKehadiranPersen: z.number().int().min(50).max(100),
  })
  .strict();

export type AnalyticsTargetRequest = z.input<typeof analyticsTargetSchema>;

export interface ScopeApplied {
  mode: "ALL" | "UNIT" | "HOMEROOM" | "EMPTY";
  unit_id: string | null;
  unit_nama: string | null;
  rombel_ids: string[];
}

export interface KpiCardMetric {
  id: string;
  label: string;
  value_text: string;
  raw_value: number;
  kind: "percent_bp" | "currency" | "count";
  delta_text: string | null;
  trend: "up" | "down" | "flat";
  sparkline: number[];
  domain: AnalyticsTab;
  sensitive: boolean;
  restricted: boolean;
}

export interface ActionableAlert {
  id: string;
  domain: "kehadiran" | "keuangan" | "inventaris";
  severity: "info" | "warning" | "critical";
  title: string;
  summary: string;
  target_id: string | null;
  link_href: string | null;
}

export interface TimeSeriesPoint {
  label: string;
  date_key: string;
  primary: number;
  secondary?: number;
  tertiary?: number;
  anomaly?: boolean;
  anomaly_note?: string | null;
}

export interface CategorySlice {
  key: string;
  label: string;
  value: number;
  count: number;
  tone: "tepat" | "telat" | "izin" | "alfa" | "masuk" | "keluar" | "anomaly";
}

export interface AttendanceGroupRow {
  id: string;
  label: string;
  sublabel: string | null;
  hadir: number;
  total: number;
  telat: number;
  izin: number;
  alfa: number;
  persen_bp: number;
  below_target: boolean;
}

export interface AttendancePersonRow {
  id_unik: string;
  nama: string;
  jenis_personil: string;
  grup_label: string;
  hadir: number;
  telat: number;
  izin: number;
  alfa: number;
  persen_bp: number;
  rata_menit_telat: number;
}

export interface AttendanceSeries {
  target_persen: number;
  daily: TimeSeriesPoint[];
  by_unit: AttendanceGroupRow[];
  by_rombel: AttendanceGroupRow[];
  individuals: AttendancePersonRow[];
}

export interface FinanceSeries {
  mode: AnalyticsFinanceMode;
  period_locked: boolean;
  journal_restricted: boolean;
  titipan_terpisah: number;
  total_masuk: number;
  total_keluar: number;
  surplus_defisit: number;
  cashflow_daily: TimeSeriesPoint[];
  expense_breakdown: CategorySlice[];
  spp_aging: CategorySlice[];
  spp_total_piutang: number;
}

export interface InventoryAnomalyItem {
  id_barang: string;
  kode_barang: string;
  nama_barang: string;
  satuan: string;
  desimal: boolean;
  rata_rata: number;
  nilai_saat_ini: number;
  rasio_persen: number;
  status: "LONJAKAN" | "ANJLOK";
  reason_code: InventoryReasonCode;
}

export interface InventorySeries {
  daily: TimeSeriesPoint[];
  reason_breakdown: CategorySlice[];
  anomalies_detail: InventoryAnomalyItem[];
  uks_visits_total: number;
  opname_selisih_count: number;
  servis_biaya_total: number;
  low_stock_count: number;
}

export interface UnitOption {
  id_unit: string;
  nama_unit: string;
}

export interface ExecutiveAnalyticsSeries {
  units: UnitOption[];
  attendance: AttendanceSeries | null;
  finance: FinanceSeries | null;
  inventory: InventorySeries | null;
}

export interface AnalyticsEnvelope<T = ExecutiveAnalyticsSeries> {
  meta: {
    generated_at_wib: string;
    period_start: string;
    period_end: string;
    data_freshness: "LIVE" | "LOCAL_OFFLINE" | "STALE";
    pending_outbound_sync: number;
    attendance_window_capped_31d: boolean;
    scope_applied: ScopeApplied;
    restricted_sections: string[];
  };
  kpis: KpiCardMetric[];
  series: T;
  anomalies: ActionableAlert[];
}

export interface DrilldownHeatmapCell {
  tanggal: string;
  status: "Hadir" | "Terlambat" | "Izin" | "Sakit" | "Alfa" | "Kosong";
  menit_terlambat: number;
}

export interface DrilldownFinanceRow {
  id_tagihan: string;
  nama_siswa: string;
  rombel_nama: string;
  jatuh_tempo: string;
  sisa_tagihan: number;
  bucket: AnalyticsAgingBucket;
}

export interface DrilldownInventoryRow {
  id_pengajuan: string;
  nomor: string;
  tanggal: string;
  keperluan: string;
  reason_code: InventoryReasonCode;
  status: string;
  disetujui_oleh: string | null;
  total_estimasi: number;
}

export interface DrilldownResponse {
  domain: "kehadiran" | "keuangan" | "inventaris";
  title: string;
  subtitle: string;
  link_href: string | null;
  link_label: string | null;
  heatmap: DrilldownHeatmapCell[];
  finance_rows: DrilldownFinanceRow[];
  inventory_rows: DrilldownInventoryRow[];
}

// ── Fungsi Murni Kembar (TS <-> Rust, nol float untuk uang) ──────────────────

/**
 * Mengembalikan persentase kehadiran dalam integer basis points (0..10000),
 * misalnya 9140 = 91,40%. Pembulatan half-up integer identik dengan Rust.
 */
export function hitungPersenKehadiranBasisPoin(
  hadir: number,
  total: number,
): number {
  const h = Math.trunc(hadir);
  const t = Math.trunc(total);
  if (t <= 0 || h <= 0) return 0;
  if (h >= t) return 10000;
  return Math.floor((h * 10000 + Math.floor(t / 2)) / t);
}

function parseYmdUtcDay(ymd: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

/**
 * Klasifikasi umur tunggakan SPP berdasarkan selisih hari jatuh tempo terhadap
 * tanggal operasional WIB hari ini.
 */
export function klasifikasiAgingHari(
  jatuhTempoYmd: string,
  hariIniWibYmd: string,
): AnalyticsAgingBucket {
  const dueDay = parseYmdUtcDay(jatuhTempoYmd);
  const todayDay = parseYmdUtcDay(hariIniWibYmd);
  if (dueDay === null || todayDay === null) return "LANCAR";
  const diff = todayDay - dueDay;
  if (diff <= 0) return "LANCAR";
  if (diff <= 30) return "HARI_1_30";
  if (diff <= 60) return "HARI_31_60";
  return "LEBIH_60";
}

/**
 * Mutasi bersih akun sesuai saldo normal ISAK 35 dalam integer Rupiah.
 */
export function hitungNetMovementAkun(
  saldoNormal: "Debit" | "Kredit",
  debit: number,
  kredit: number,
): number {
  const d = Math.trunc(debit);
  const k = Math.trunc(kredit);
  return saldoNormal === "Debit" ? d - k : k - d;
}

export interface MovingAverageAnomalyResult {
  status: "NORMAL" | "LONJAKAN" | "ANJLOK";
  rasioPersen: number;
  rataRata: number;
}

/**
 * Deteksi anomali berbasis aritmetika integer penuh (tanpa float):
 * - minimal 3 periode historis dan jumlah historis > 0
 * - LONJAKAN jika nilaiSaatIni > 1,5x rata-rata historis
 * - ANJLOK jika nilaiSaatIni < 0,4x rata-rata historis
 */
export function deteksiAnomaliMovingAverage(
  nilaiHistoris: readonly number[],
  nilaiSaatIni: number,
): MovingAverageAnomalyResult {
  const n = nilaiHistoris.length;
  const current = Math.max(0, Math.trunc(nilaiSaatIni));
  if (n < 3) {
    return { status: "NORMAL", rasioPersen: 100, rataRata: current };
  }
  const sum = nilaiHistoris.reduce(
    (acc, v) => acc + Math.max(0, Math.trunc(v)),
    0,
  );
  if (sum <= 0) {
    return { status: "NORMAL", rasioPersen: 100, rataRata: 0 };
  }
  const rataRata = Math.floor((sum + Math.floor(n / 2)) / n);
  const rasioPersen = Math.floor(
    (current * 100 * n + Math.floor(sum / 2)) / sum,
  );
  if (current * 10 * n > sum * 15) {
    return { status: "LONJAKAN", rasioPersen, rataRata };
  }
  if (current * 10 * n < sum * 4) {
    return { status: "ANJLOK", rasioPersen, rataRata };
  }
  return { status: "NORMAL", rasioPersen, rataRata };
}

/**
 * Normalisasi `reason_code` historis bila baris lama belum terisi atau masih
 * memakai nilai default `'OPERASIONAL_RUTIN'`.
 */
export function normalisasiReasonCode(
  reasonCode: string | null | undefined,
  alasanMutasi?: string | null,
  penerimaNama?: string | null,
): InventoryReasonCode {
  const clean = reasonCode?.trim();
  if (
    clean &&
    clean !== "OPERASIONAL_RUTIN" &&
    (INVENTORY_REASON_CODES as readonly string[]).includes(clean)
  ) {
    return clean as InventoryReasonCode;
  }
  const penerima = (penerimaNama ?? "").toLowerCase();
  if (penerima.includes("uks")) return "LONJAKAN_UKS";
  const alasan = (alasanMutasi ?? "").trim();
  if (alasan === "Kedaluwarsa") return "GANTI_KEDALUWARSA";
  if (alasan === "Rusak/Afkir") return "GANTI_RUSAK_SERVIS";
  if (alasan === "Selisih Opname" || alasan === "Opname") {
    return "SELISIH_OPNAME";
  }
  if (clean && (INVENTORY_REASON_CODES as readonly string[]).includes(clean)) {
    return clean as InventoryReasonCode;
  }
  return "OPERASIONAL_RUTIN";
}

function formatSatuDesimalId(nilai: number, penyebut: number): string {
  const negatif = nilai < 0;
  const abs = Math.abs(Math.trunc(nilai));
  const scaled = Math.floor((abs * 10 + Math.floor(penyebut / 2)) / penyebut);
  const bulat = Math.floor(scaled / 10);
  const desimal = scaled % 10;
  const tanda = negatif ? "-" : "";
  return desimal === 0 ? `${tanda}${bulat}` : `${tanda}${bulat},${desimal}`;
}

export function formatNominalKompakId(rupiah: number): string {
  const val = Math.trunc(rupiah);
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) {
    return `${formatSatuDesimalId(val, 1_000_000_000)} M`;
  }
  if (abs >= 1_000_000) {
    return `${formatSatuDesimalId(val, 1_000_000)} jt`;
  }
  if (abs >= 1_000) {
    return `${formatSatuDesimalId(val, 1_000)} rb`;
  }
  return `${val}`;
}

export function formatBasisPoinPersen(bp: number): string {
  const clamped = Math.max(0, Math.min(10000, Math.trunc(bp)));
  const bulat = Math.floor(clamped / 100);
  const desimal = Math.floor((clamped % 100) / 10);
  return `${bulat},${desimal}%`;
}

const BULAN_PENDEK_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

export function formatTanggalIdPendek(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return ymd;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = BULAN_PENDEK_ID[monthIdx];
  if (!monthName) return ymd;
  return `${day} ${monthName} ${year}`;
}

export interface NiceScaleResult {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

export function hitungSkalaSumbuY(
  minVal: number,
  maxVal: number,
  targetTicks = 4,
): NiceScaleResult {
  const ticksCount = Math.max(2, Math.trunc(targetTicks));
  let lo = Number.isFinite(minVal) ? minVal : 0;
  let hi = Number.isFinite(maxVal) ? maxVal : 100;
  if (lo === hi) {
    if (hi === 0) {
      hi = ticksCount * 10;
    } else if (hi > 0) {
      lo = 0;
    } else {
      hi = 0;
    }
  }
  if (lo > hi) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }
  const range = hi - lo;
  const rawStep = range / ticksCount;
  const exponent = Math.floor(Math.log10(rawStep));
  const power = 10 ** exponent;
  const fraction = rawStep / power;
  let niceFraction = 10;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 5) niceFraction = 5;
  const step = Math.max(1, Math.round(niceFraction * power));
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax; v += step) {
    ticks.push(v);
    if (ticks.length > 20) break;
  }
  return { min: niceMin, max: niceMax, step, ticks };
}
