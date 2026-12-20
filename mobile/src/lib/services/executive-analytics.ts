import "server-only";

import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import { hasPermission } from "@/lib/auth/access";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { NILAI_MUTASI_SQL } from "@/lib/services/inventory";
import {
  type ActionableAlert,
  ANALYTICS_PERSONNEL_GROUP_LABELS,
  type AnalyticsEnvelope,
  type AnalyticsFinanceMode,
  type AnalyticsTab,
  type AttendanceGroupRow,
  type AttendancePersonRow,
  type AttendanceSeries,
  type CategorySlice,
  type DrilldownFinanceRow,
  type DrilldownHeatmapCell,
  type DrilldownInventoryRow,
  type DrilldownResponse,
  deteksiAnomaliMovingAverage,
  type ExecutiveAnalyticsFilterParsed,
  type ExecutiveAnalyticsSeries,
  type FinanceSeries,
  formatBasisPoinPersen,
  formatNominalKompakId,
  hitungNetMovementAkun,
  hitungPersenKehadiranBasisPoin,
  type InventoryAnomalyItem,
  type InventorySeries,
  type KpiCardMetric,
  klasifikasiAgingHari,
  normalisasiReasonCode,
  type ScopeApplied,
  type TimeSeriesPoint,
  type UnitOption,
} from "@/lib/validations/executive-analytics";
import {
  INVENTORY_REASON_LABELS,
  type InventoryReasonCode,
} from "@/lib/validations/inventory";
import { klasifikasiJenisPersonil } from "@/lib/validations/kelompok-personil";

const TARGET_KEY = "analytics_target_kehadiran_persen";
const DEFAULT_TARGET_PERSEN = 90;

function hasPerm(user: OperatorUser, key: string): boolean {
  return hasPermission(user, key as Parameters<typeof hasPermission>[1]);
}

async function resolveScope(
  client: Client,
  operator: OperatorUser,
  requestedUnitId?: string | null,
  requestedRombelId?: string | null,
): Promise<ScopeApplied> {
  if (hasPerm(operator, "analytics.scope.all")) {
    return {
      mode: "ALL",
      unit_id: null,
      unit_nama: null,
      rombel_ids: [],
    };
  }

  const idKaryawan = operator.idKaryawan?.trim() || null;
  if (!idKaryawan) {
    if (requestedUnitId || requestedRombelId) {
      throw new ApiRequestError(
        "Akun ini belum tertaut ke unit atau rombel binaan.",
        403,
      );
    }
    return { mode: "EMPTY", unit_id: null, unit_nama: null, rombel_ids: [] };
  }

  const unitRes = await client.execute({
    sql: "SELECT NULLIF(TRIM(COALESCE(unit, '')), '') AS u FROM master_data WHERE id_unik = ? LIMIT 1;",
    args: [idKaryawan],
  });
  const unitRaw = unitRes.rows[0]?.u ? String(unitRes.rows[0].u) : null;
  if (unitRaw) {
    const uRow = await client.execute({
      sql: `SELECT id_unit, nama_unit FROM akademik_unit
            WHERE id_unit = ? OR LOWER(nama_unit) = LOWER(?) LIMIT 1;`,
      args: [unitRaw, unitRaw],
    });
    const unitId = uRow.rows[0]?.id_unit
      ? String(uRow.rows[0].id_unit)
      : unitRaw;
    const unitNama = uRow.rows[0]?.nama_unit
      ? String(uRow.rows[0].nama_unit)
      : unitRaw;

    if (
      requestedUnitId &&
      requestedUnitId !== unitId &&
      requestedUnitId.toLowerCase() !== unitNama.toLowerCase()
    ) {
      throw new ApiRequestError(
        "Anda tidak memiliki akses ke unit sekolah lain.",
        403,
      );
    }
    if (requestedRombelId) {
      const checkR = await client.execute({
        sql: `SELECT COUNT(*) AS cnt FROM akademik_rombel
              WHERE id_rombel = ? AND (id_unit = ? OR LOWER(COALESCE(id_unit, '')) = LOWER(?));`,
        args: [requestedRombelId, unitId, unitNama],
      });
      if (Number(checkR.rows[0]?.cnt ?? 0) === 0) {
        throw new ApiRequestError(
          "Rombel berada di luar unit sekolah Anda.",
          403,
        );
      }
    }
    return {
      mode: "UNIT",
      unit_id: unitId,
      unit_nama: unitNama,
      rombel_ids: [],
    };
  }

  const rombelRes = await client.execute({
    sql: "SELECT id_rombel FROM akademik_rombel WHERE id_wali_kelas = ? AND is_aktif = 1 LIMIT 50;",
    args: [idKaryawan],
  });
  const rombelIds = rombelRes.rows.map((r) => String(r.id_rombel));
  if (rombelIds.length > 0) {
    if (requestedUnitId) {
      throw new ApiRequestError(
        "Wali kelas hanya dapat melihat rombel binaannya sendiri.",
        403,
      );
    }
    if (requestedRombelId && !rombelIds.includes(requestedRombelId)) {
      throw new ApiRequestError(
        "Anda tidak memiliki akses ke rombel lain.",
        403,
      );
    }
    return {
      mode: "HOMEROOM",
      unit_id: null,
      unit_nama: null,
      rombel_ids: rombelIds,
    };
  }

  if (requestedUnitId || requestedRombelId) {
    throw new ApiRequestError("Akses di luar cakupan ditolak.", 403);
  }
  return { mode: "EMPTY", unit_id: null, unit_nama: null, rombel_ids: [] };
}

async function getWindow(
  client: Client,
  dateRange: string,
  customStart?: string | null,
  customEnd?: string | null,
) {
  const nowRes = await client.execute(
    "SELECT datetime('now', '+7 hours') AS w;",
  );
  const nowWib = String(nowRes.rows[0]?.w ?? "2026-01-01 00:00:00");
  if (dateRange === "CUSTOM") {
    const start = customStart?.trim() ?? "";
    const end = customEnd?.trim() ?? "";
    const re = /^(\d{4})-(\d{2})-(\d{2})$/;
    if (!re.test(start) || !re.test(end)) {
      throw new ApiRequestError(
        "Tanggal mulai dan akhir wajib berformat YYYY-MM-DD.",
        400,
      );
    }
    const sMs = Date.parse(`${start}T00:00:00Z`);
    const eMs = Date.parse(`${end}T00:00:00Z`);
    if (sMs > eMs) {
      throw new ApiRequestError(
        "Tanggal mulai tidak boleh melebihi tanggal akhir.",
        400,
      );
    }
    if ((eMs - sMs) / 86_400_000 > 366) {
      throw new ApiRequestError("Rentang tanggal maksimal 366 hari.", 400);
    }
    return { start, today: end, nowWib };
  }
  const todayRes = await client.execute("SELECT date('now', '+7 hours') AS d;");
  const today = String(todayRes.rows[0]?.d ?? "2026-01-01");
  let startSql = "SELECT date('now', '+7 hours', '-29 days') AS d;";
  if (dateRange === "HARI_INI") {
    startSql = "SELECT date('now', '+7 hours') AS d;";
  } else if (dateRange === "7_HARI") {
    startSql = "SELECT date('now', '+7 hours', '-6 days') AS d;";
  } else if (dateRange === "BULAN_INI") {
    startSql = "SELECT date('now', '+7 hours', 'start of month') AS d;";
  } else if (dateRange === "6_BULAN" || dateRange === "SEMESTER") {
    startSql = "SELECT date('now', '+7 hours', '-180 days') AS d;";
  }
  const startRes = await client.execute(startSql);
  const start = String(startRes.rows[0]?.d ?? today);
  return { start, today, nowWib };
}

async function loadTargetPersen(
  client: Client,
  override?: number,
): Promise<number> {
  if (override !== undefined && override >= 50 && override <= 100) {
    return override;
  }
  const res = await client.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
    args: [TARGET_KEY],
  });
  const parsed = Number.parseInt(String(res.rows[0]?.value ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 50 && parsed <= 100
    ? parsed
    : DEFAULT_TARGET_PERSEN;
}

async function writeAuditLog(
  client: Client,
  operator: OperatorUser,
  action:
    | "DRILLDOWN_ATTENDANCE"
    | "DRILLDOWN_FINANCE"
    | "DRILLDOWN_INVENTORY"
    | "EXPORT_PDF"
    | "EXPORT_XLSX",
  domain: AnalyticsTab,
  targetId: string | null,
  filterJson: string,
) {
  const idLog = `alog-${randomUUID().replaceAll("-", "")}`;
  await client.execute({
    sql: `INSERT INTO analitik_audit_log (
            id_log, operator_id, operator_nama, role_key, action, domain,
            target_id, filter_json, timestamp_wib
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+7 hours'));`,
    args: [
      idLog,
      String(operator.id),
      operator.nama_operator,
      operator.roleKey,
      action,
      domain,
      targetId,
      filterJson,
    ],
  });
}

async function loadUnits(
  client: Client,
  scope: ScopeApplied,
): Promise<UnitOption[]> {
  const res = await client.execute(
    "SELECT id_unit, nama_unit FROM akademik_unit WHERE status_aktif = 1 ORDER BY urutan, nama_unit LIMIT 100;",
  );
  return res.rows
    .map((r) => ({
      id_unit: String(r.id_unit),
      nama_unit: String(r.nama_unit),
    }))
    .filter((u) => {
      if (scope.mode === "ALL") return true;
      if (scope.mode === "UNIT") {
        return (
          u.id_unit === scope.unit_id ||
          u.nama_unit.toLowerCase() === (scope.unit_nama ?? "").toLowerCase()
        );
      }
      return false;
    });
}

export async function getExecutiveAnalytics(
  client: Client,
  operator: OperatorUser,
  filter: ExecutiveAnalyticsFilterParsed,
): Promise<AnalyticsEnvelope<ExecutiveAnalyticsSeries>> {
  const scope = await resolveScope(
    client,
    operator,
    filter.unitId ?? null,
    filter.rombelId ?? null,
  );
  const { start, today, nowWib } = await getWindow(
    client,
    filter.dateRange,
    filter.startDate,
    filter.endDate,
  );
  const targetPersen = await loadTargetPersen(
    client,
    filter.targetKehadiranPersen,
  );
  const targetBp = targetPersen * 100;
  const units = await loadUnits(client, scope);

  const canAtt = hasPerm(operator, "analytics.attendance.view");
  const canFin = hasPerm(operator, "analytics.finance.view");
  const canInv = hasPerm(operator, "analytics.inventory.view");
  const restrictedSections: string[] = [];
  const alerts: ActionableAlert[] = [];
  const kpis: KpiCardMetric[] = [];

  let attendance: AttendanceSeries | null = null;
  if (canAtt) {
    const dailyMap = new Map<
      string,
      { hadir: number; total: number; telat: number; alfa: number }
    >();
    const unitMap = new Map<string, AttendanceGroupRow>();
    const rombelMap = new Map<string, AttendanceGroupRow>();
    const personMap = new Map<
      string,
      {
        nama: string;
        jenis: string;
        grup: string;
        hadir: number;
        telat: number;
        izin: number;
        alfa: number;
        total: number;
        sumMenit: number;
      }
    >();

    if (scope.mode !== "EMPTY") {
      const res = await client.execute({
        sql: `SELECT
                g.tanggal,
                g.id_karyawan,
                COALESCE(m.nama, g.id_karyawan) AS nama,
                COALESCE(m.jenis_personil, '') AS jenis_personil,
                COALESCE(m.jabatan_status, '') AS jabatan_status,
                CASE WHEN s.id_siswa IS NOT NULL THEN 1 ELSE 0 END AS ada_siswa,
                CASE WHEN gd.id_guru IS NOT NULL THEN 1 ELSE 0 END AS ada_guru,
                COALESCE(NULLIF(TRIM(m.unit), ''), 'Umum') AS unit_label,
                COALESCE(s.id_rombel, '') AS id_rombel,
                COALESCE(r.nama_rombel, COALESCE(NULLIF(TRIM(m.divisi), ''), 'Umum')) AS grup_label,
                COALESCE(r.id_unit, '') AS rombel_unit,
                g.hadir_gerbang,
                g.status_kehadiran,
                g.menit_terlambat
              FROM (
                SELECT
                  id_karyawan,
                  tanggal,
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
              ) g
              LEFT JOIN master_data m ON m.id_unik = g.id_karyawan
              LEFT JOIN siswa_data s ON s.id_siswa = g.id_karyawan
              LEFT JOIN guru_data gd ON gd.id_guru = g.id_karyawan
              LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
              LIMIT 5000;`,
        args: [start, today],
      });

      const filterUnit =
        scope.mode === "UNIT" ? scope.unit_id : (filter.unitId ?? null);
      const rombelFilter =
        scope.mode === "HOMEROOM"
          ? scope.rombel_ids
          : filter.rombelId
            ? [filter.rombelId]
            : null;

      for (const row of res.rows) {
        const tgl = String(row.tanggal ?? "");
        const idKar = String(row.id_karyawan ?? "");
        const nama = String(row.nama ?? idKar);
        const jenisP = String(row.jenis_personil ?? "");
        const jab = String(row.jabatan_status ?? "");
        const adaSiswa = Number(row.ada_siswa ?? 0) === 1;
        const adaGuru = Number(row.ada_guru ?? 0) === 1;
        const kategori = klasifikasiJenisPersonil({
          jenisPersonil: jenisP,
          jabatanStatus: jab,
          adaDiSiswaData: adaSiswa,
          adaDiGuruData: adaGuru,
        });
        const unitLbl = String(row.unit_label ?? "Umum");
        const idRombel = String(row.id_rombel ?? "");
        const grupLbl = String(row.grup_label ?? "Umum");
        const rombelUnit = String(row.rombel_unit ?? "");
        const hadir = Number(row.hadir_gerbang ?? 0);
        const status = String(row.status_kehadiran ?? "");
        const menitTelat = Number(row.menit_terlambat ?? 0);

        if (
          filter.personnelGroup !== "SEMUA" &&
          kategori !== filter.personnelGroup
        ) {
          continue;
        }
        if (filterUnit) {
          const ok =
            unitLbl.toLowerCase() === filterUnit.toLowerCase() ||
            rombelUnit.toLowerCase() === filterUnit.toLowerCase() ||
            (scope.mode === "UNIT" &&
              unitLbl.toLowerCase() === (scope.unit_nama ?? "").toLowerCase());
          if (!ok) continue;
        }
        if (rombelFilter && !rombelFilter.includes(idRombel)) continue;

        const telat = menitTelat > 0 ? 1 : 0;
        const izin =
          status === "Izin" || status === "Sakit" || status === "Dispen"
            ? 1
            : 0;
        const alfa = status === "Alfa" ? 1 : 0;

        const d = dailyMap.get(tgl) ?? {
          hadir: 0,
          total: 0,
          telat: 0,
          alfa: 0,
        };
        d.hadir += hadir;
        d.total += 1;
        d.telat += telat;
        d.alfa += alfa;
        dailyMap.set(tgl, d);

        const u = unitMap.get(unitLbl) ?? {
          id: unitLbl,
          label: unitLbl,
          sublabel: null,
          hadir: 0,
          total: 0,
          telat: 0,
          izin: 0,
          alfa: 0,
          persen_bp: 0,
          below_target: false,
        };
        u.hadir += hadir;
        u.total += 1;
        u.telat += telat;
        u.izin += izin;
        u.alfa += alfa;
        unitMap.set(unitLbl, u);

        const rKey = idRombel || grupLbl;
        const r = rombelMap.get(rKey) ?? {
          id: rKey,
          label: grupLbl,
          sublabel: unitLbl,
          hadir: 0,
          total: 0,
          telat: 0,
          izin: 0,
          alfa: 0,
          persen_bp: 0,
          below_target: false,
        };
        r.hadir += hadir;
        r.total += 1;
        r.telat += telat;
        r.izin += izin;
        r.alfa += alfa;
        rombelMap.set(rKey, r);

        const p = personMap.get(idKar) ?? {
          nama,
          jenis: kategori,
          grup: grupLbl,
          hadir: 0,
          telat: 0,
          izin: 0,
          alfa: 0,
          total: 0,
          sumMenit: 0,
        };
        p.hadir += hadir;
        p.telat += telat;
        p.izin += izin;
        p.alfa += alfa;
        p.total += 1;
        p.sumMenit += menitTelat;
        personMap.set(idKar, p);
      }
    }

    const sortedDates = [...dailyMap.keys()].sort();
    let totalHadir = 0;
    let totalRows = 0;
    const daily: TimeSeriesPoint[] = sortedDates.map((tgl) => {
      const d = dailyMap.get(tgl);
      const bp = hitungPersenKehadiranBasisPoin(d?.hadir ?? 0, d?.total ?? 0);
      totalHadir += d?.hadir ?? 0;
      totalRows += d?.total ?? 0;
      return {
        label: tgl.slice(5, 10),
        date_key: tgl,
        primary: bp,
        secondary: d?.telat ?? 0,
        tertiary: d?.alfa ?? 0,
        anomaly: bp < targetBp,
        anomaly_note: bp < targetBp ? `Di bawah target ${targetPersen}%` : null,
      };
    });
    const overallBp = hitungPersenKehadiranBasisPoin(totalHadir, totalRows);

    const byUnit = [...unitMap.values()].map((u) => {
      const bp = hitungPersenKehadiranBasisPoin(u.hadir, u.total);
      return { ...u, persen_bp: bp, below_target: bp < targetBp };
    });
    const byRombel = [...rombelMap.values()].map((r) => {
      const bp = hitungPersenKehadiranBasisPoin(r.hadir, r.total);
      if (bp < targetBp && r.total >= 3 && alerts.length < 2) {
        alerts.push({
          id: `att-${r.id}`,
          domain: "kehadiran",
          severity: bp < targetBp - 1000 ? "critical" : "warning",
          title: `Kehadiran ${r.label} di bawah target`,
          summary: `Capaian ${formatBasisPoinPersen(bp)} vs target ${targetPersen}% (${r.alfa} alfa, ${r.telat} telat).`,
          target_id: r.id,
          link_href: "/dasbor-kehadiran",
        });
      }
      return { ...r, persen_bp: bp, below_target: bp < targetBp };
    });
    const individuals: AttendancePersonRow[] = [...personMap.entries()]
      .map(([idUnik, p]) => ({
        id_unik: idUnik,
        nama: p.nama,
        jenis_personil: p.jenis,
        grup_label: p.grup,
        hadir: p.hadir,
        telat: p.telat,
        izin: p.izin,
        alfa: p.alfa,
        persen_bp: hitungPersenKehadiranBasisPoin(p.hadir, p.total),
        rata_menit_telat: p.telat > 0 ? Math.floor(p.sumMenit / p.telat) : 0,
      }))
      .sort(
        (a, b) =>
          b.alfa * 10000 +
          (10000 - b.persen_bp) -
          (a.alfa * 10000 + (10000 - a.persen_bp)),
      )
      .slice(0, 50);

    attendance = {
      target_persen: targetPersen,
      daily,
      by_unit: byUnit,
      by_rombel: byRombel,
      individuals,
    };
    kpis.push({
      id: "kpi-attendance",
      label: "Kehadiran",
      value_text: formatBasisPoinPersen(overallBp),
      raw_value: overallBp,
      kind: "percent_bp",
      delta_text:
        filter.personnelGroup === "SEMUA"
          ? `Target ${targetPersen}%`
          : `Target ${targetPersen}% • ${ANALYTICS_PERSONNEL_GROUP_LABELS[filter.personnelGroup]}`,
      trend: overallBp >= targetBp ? "up" : "down",
      sparkline: daily.map((d) => d.primary),
      domain: "kehadiran",
      sensitive: false,
      restricted: false,
    });
  } else {
    restrictedSections.push("kehadiran");
    kpis.push({
      id: "kpi-attendance",
      label: "Kehadiran",
      value_text: "Terkunci",
      raw_value: 0,
      kind: "percent_bp",
      delta_text: null,
      trend: "flat",
      sparkline: [],
      domain: "kehadiran",
      sensitive: false,
      restricted: true,
    });
  }

  let finance: FinanceSeries | null = null;
  if (canFin) {
    const journalRestricted = scope.mode !== "ALL";
    if (journalRestricted) restrictedSections.push("keuangan_jurnal");
    let totalMasuk = 0;
    let totalKeluar = 0;
    let titipanTerpisah = 0;
    const cfMap = new Map<string, { masuk: number; keluar: number }>();
    const expenseMap = new Map<string, number>();

    const lockRes = await client.execute({
      sql: "SELECT COUNT(*) AS cnt FROM keu_tutup_buku WHERE status = 'Aktif' AND sampai_tanggal >= ? LIMIT 1;",
      args: [today],
    });
    const periodLocked = Number(lockRes.rows[0]?.cnt ?? 0) > 0;

    if (!journalRestricted) {
      const titipanRes = await client.execute({
        sql: `SELECT COALESCE(SUM(a.nominal), 0) AS total
              FROM keu_pembayaran p
              JOIN keu_pembayaran_alokasi a ON a.id_pembayaran = p.id_pembayaran
              LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = p.id_pembayaran
              WHERE p.tanggal BETWEEN ? AND ? AND pb.id_pembayaran IS NULL AND p.metode = 'Titipan'
              -- batas: agregat satu baris
              ;`,
        args: [start, today],
      });
      titipanTerpisah = Number(titipanRes.rows[0]?.total ?? 0);

      const isAccrual = filter.financeMode === "LABA_RUGI_AKRUAL";
      const jSql = isAccrual
        ? `SELECT j.tanggal, a.kelompok, a.saldo_normal, j.sumber,
                  COALESCE(SUM(b.debit), 0) AS debit, COALESCE(SUM(b.kredit), 0) AS kredit
           FROM keu_jurnal j
           JOIN keu_jurnal_baris b ON b.id_jurnal = j.id_jurnal
           JOIN keu_akun a ON a.id_akun = b.id_akun
           WHERE j.tanggal BETWEEN ? AND ?
             AND j.id_jurnal_batal IS NULL
             AND NOT EXISTS (SELECT 1 FROM keu_jurnal r WHERE r.id_jurnal_batal = j.id_jurnal)
             AND a.kelompok IN ('Pendapatan', 'Beban')
           GROUP BY j.tanggal, a.kelompok, a.saldo_normal, j.sumber
           ORDER BY j.tanggal
           LIMIT 5000;`
        : `SELECT j.tanggal, a.kelompok, a.saldo_normal, j.sumber,
                  COALESCE(SUM(b.debit), 0) AS debit, COALESCE(SUM(b.kredit), 0) AS kredit
           FROM keu_jurnal j
           JOIN keu_jurnal_baris b ON b.id_jurnal = j.id_jurnal
           JOIN keu_akun a ON a.id_akun = b.id_akun
           WHERE j.tanggal BETWEEN ? AND ?
             AND j.id_jurnal_batal IS NULL
             AND NOT EXISTS (SELECT 1 FROM keu_jurnal r WHERE r.id_jurnal_batal = j.id_jurnal)
             AND (a.kode LIKE '1-11%' OR a.kode LIKE '1-12%' OR a.id_akun IN ('akun-kas', 'akun-bank'))
           GROUP BY j.tanggal, a.kelompok, a.saldo_normal, j.sumber
           ORDER BY j.tanggal
           LIMIT 5000;`;
      const jRes = await client.execute({ sql: jSql, args: [start, today] });
      for (const row of jRes.rows) {
        const tgl = String(row.tanggal ?? "");
        const kelompok = String(row.kelompok ?? "");
        const saldoNormal = String(row.saldo_normal ?? "Debit") as
          | "Debit"
          | "Kredit";
        const sumber = String(row.sumber ?? "");
        const debit = Number(row.debit ?? 0);
        const kredit = Number(row.kredit ?? 0);
        const cf = cfMap.get(tgl) ?? { masuk: 0, keluar: 0 };

        if (isAccrual) {
          const net = hitungNetMovementAkun(saldoNormal, debit, kredit);
          if (kelompok === "Pendapatan") {
            totalMasuk += Math.max(0, net);
            cf.masuk += Math.max(0, net);
          } else if (kelompok === "Beban") {
            const beban = Math.max(0, net);
            totalKeluar += beban;
            cf.keluar += beban;
            const cat =
              sumber === "Payroll"
                ? "Penggajian & BPJS"
                : sumber === "Inventaris" || sumber === "Cicilan"
                  ? "Inventaris & Pemeliharaan"
                  : sumber === "Reimburse"
                    ? "Reimburse & Operasional"
                    : "Lainnya";
            expenseMap.set(cat, (expenseMap.get(cat) ?? 0) + beban);
          }
        } else {
          totalMasuk += debit;
          totalKeluar += kredit;
          cf.masuk += debit;
          cf.keluar += kredit;
          if (kredit > 0) {
            const cat =
              sumber === "Payroll"
                ? "Penggajian & BPJS"
                : sumber === "Inventaris" || sumber === "Cicilan"
                  ? "Inventaris & Pemeliharaan"
                  : sumber === "Reimburse"
                    ? "Reimburse & Operasional"
                    : sumber === "Kasbon"
                      ? "Kasbon & Pinjaman"
                      : "Lainnya";
            expenseMap.set(cat, (expenseMap.get(cat) ?? 0) + kredit);
          }
        }
        cfMap.set(tgl, cf);
      }
    }

    const cashflowDaily: TimeSeriesPoint[] = [...cfMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tgl, v]) => ({
        label: tgl.slice(5, 10),
        date_key: tgl,
        primary: v.masuk,
        secondary: v.keluar,
        tertiary: v.masuk - v.keluar,
        anomaly: v.masuk - v.keluar < 0,
        anomaly_note: v.masuk - v.keluar < 0 ? "Defisit harian" : null,
      }));

    const expenseBreakdown: CategorySlice[] = [...expenseMap.entries()]
      .filter(([, v]) => v > 0)
      .map(([label, value]) => ({
        key: label.toLowerCase().replaceAll(" ", "_"),
        label,
        value,
        count: 0,
        tone: label.includes("Inventaris") ? "telat" : "keluar",
      }));

    const agingMap = new Map<string, { val: number; cnt: number }>();
    let sppTotal = 0;
    const sppRes = await client.execute(`
      SELECT t.jatuh_tempo,
             (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) AS sisa,
             COALESCE(r.id_unit, '') AS id_unit,
             COALESCE(s.id_rombel, '') AS id_rombel
      FROM keu_tagihan t
      LEFT JOIN keu_tagihan_batal tb ON tb.id_tagihan = t.id_tagihan
      LEFT JOIN (
        SELECT a.id_tagihan, SUM(a.nominal) AS dibayar
        FROM keu_pembayaran_alokasi a
        JOIN keu_pembayaran p ON p.id_pembayaran = a.id_pembayaran
        LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = p.id_pembayaran
        WHERE a.id_tagihan IS NOT NULL AND pb.id_pembayaran IS NULL
        GROUP BY a.id_tagihan
      ) d ON d.id_tagihan = t.id_tagihan
      LEFT JOIN siswa_data s ON s.id_siswa = t.id_siswa
      LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
      WHERE tb.id_tagihan IS NULL
        AND (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) > 0
      LIMIT 5000;
    `);
    const unitFilter =
      scope.mode === "UNIT" ? scope.unit_id : (filter.unitId ?? null);
    for (const row of sppRes.rows) {
      const due = String(row.jatuh_tempo ?? "");
      const sisa = Number(row.sisa ?? 0);
      const rUnit = String(row.id_unit ?? "");
      const idRombel = String(row.id_rombel ?? "");
      if (scope.mode === "EMPTY") continue;
      if (
        unitFilter &&
        rUnit.toLowerCase() !== unitFilter.toLowerCase() &&
        !(
          scope.mode === "UNIT" &&
          rUnit.toLowerCase() === (scope.unit_nama ?? "").toLowerCase()
        )
      ) {
        continue;
      }
      if (scope.mode === "HOMEROOM" && !scope.rombel_ids.includes(idRombel)) {
        continue;
      }
      const bucket = klasifikasiAgingHari(due, today);
      const cur = agingMap.get(bucket) ?? { val: 0, cnt: 0 };
      cur.val += sisa;
      cur.cnt += 1;
      agingMap.set(bucket, cur);
      sppTotal += sisa;
    }

    const bucketDefs: Array<[string, string, CategorySlice["tone"]]> = [
      ["LANCAR", "Lancar", "tepat"],
      ["HARI_1_30", "1–30 Hari", "telat"],
      ["HARI_31_60", "31–60 Hari", "keluar"],
      ["LEBIH_60", ">60 Hari", "alfa"],
    ];
    const sppAging: CategorySlice[] = bucketDefs.map(([key, label, tone]) => {
      const hit = agingMap.get(key) ?? { val: 0, cnt: 0 };
      return { key, label, value: hit.val, count: hit.cnt, tone };
    });

    const over60 = agingMap.get("LEBIH_60");
    if (over60 && over60.val > 0) {
      alerts.push({
        id: "fin-spp-60",
        domain: "keuangan",
        severity: "critical",
        title: `${over60.cnt} tagihan SPP menunggak >60 hari`,
        summary: `Total piutang >60 hari sebesar Rp ${formatNominalKompakId(over60.val)}.`,
        target_id: "LEBIH_60",
        link_href: "/tagihan",
      });
    }

    const surplus = totalMasuk - totalKeluar;
    finance = {
      mode: filter.financeMode as AnalyticsFinanceMode,
      period_locked: periodLocked,
      journal_restricted: journalRestricted,
      titipan_terpisah: titipanTerpisah,
      total_masuk: totalMasuk,
      total_keluar: totalKeluar,
      surplus_defisit: surplus,
      cashflow_daily: cashflowDaily,
      expense_breakdown: expenseBreakdown,
      spp_aging: sppAging,
      spp_total_piutang: sppTotal,
    };
    kpis.push({
      id: "kpi-cashflow",
      label:
        filter.financeMode === "LABA_RUGI_AKRUAL"
          ? "Surplus Akrual"
          : "Arus Kas Bersih",
      value_text: `Rp ${formatNominalKompakId(surplus)}`,
      raw_value: surplus,
      kind: "currency",
      delta_text: null,
      trend: surplus >= 0 ? "up" : "down",
      sparkline: cashflowDaily.map((d) => d.tertiary ?? 0),
      domain: "keuangan",
      sensitive: true,
      restricted: journalRestricted,
    });
    kpis.push({
      id: "kpi-spp",
      label: "Tunggakan SPP",
      value_text: `Rp ${formatNominalKompakId(sppTotal)}`,
      raw_value: sppTotal,
      kind: "currency",
      delta_text: null,
      trend: sppTotal > 0 ? "down" : "flat",
      sparkline: [],
      domain: "keuangan",
      sensitive: true,
      restricted: false,
    });
  } else {
    restrictedSections.push("keuangan");
    kpis.push(
      {
        id: "kpi-cashflow",
        label: "Arus Kas Bersih",
        value_text: "Terkunci",
        raw_value: 0,
        kind: "currency",
        delta_text: null,
        trend: "flat",
        sparkline: [],
        domain: "keuangan",
        sensitive: true,
        restricted: true,
      },
      {
        id: "kpi-spp",
        label: "Tunggakan SPP",
        value_text: "Terkunci",
        raw_value: 0,
        kind: "currency",
        delta_text: null,
        trend: "flat",
        sparkline: [],
        domain: "keuangan",
        sensitive: true,
        restricted: true,
      },
    );
  }

  let inventory: InventorySeries | null = null;
  if (canInv) {
    const dailyMap = new Map<
      string,
      { masuk: number; keluar: number; biaya: number }
    >();
    const reasonMap = new Map<
      InventoryReasonCode,
      { val: number; cnt: number }
    >();
    const barangMonthly = new Map<
      string,
      {
        kode: string;
        nama: string;
        satuan: string;
        desimal: boolean;
        monthly: Map<string, number>;
        reason: InventoryReasonCode;
      }
    >();
    let totalBiaya = 0;
    let opnameCount = 0;

    const mutRes = await client.execute({
      sql: `SELECT m.tanggal, m.jenis, m.alasan, m.reason_code, m.penerima_nama,
                   m.id_barang, COALESCE(b.kode_barang, m.id_barang) AS kode_barang,
                   COALESCE(b.nama_barang, m.id_barang) AS nama_barang,
                   COALESCE(b.satuan, 'pcs') AS satuan,
                   COALESCE(b.desimal, 0) AS desimal,
                   m.jumlah, ${NILAI_MUTASI_SQL} AS nilai
            FROM inventory_mutasi m
            LEFT JOIN inventory_barang b ON b.id_barang = m.id_barang
            WHERE m.tanggal BETWEEN ? AND ?
              AND m.id_mutasi NOT LIKE 'batal-%'
              AND NOT EXISTS (SELECT 1 FROM inventory_mutasi x WHERE x.id_mutasi = 'batal-' || m.id_mutasi)
            ORDER BY m.tanggal
            LIMIT 5000;`,
      args: [start, today],
    });
    for (const row of mutRes.rows) {
      const tgl = String(row.tanggal ?? "");
      const jenis = String(row.jenis ?? "");
      const alasan = String(row.alasan ?? "");
      const reason = normalisasiReasonCode(
        row.reason_code ? String(row.reason_code) : null,
        alasan,
        row.penerima_nama ? String(row.penerima_nama) : null,
      );
      const idBarang = String(row.id_barang ?? "");
      const jumlah = Number(row.jumlah ?? 0);
      const nilai = Number(row.nilai ?? 0);
      if (alasan === "Selisih Opname") opnameCount += 1;

      const d = dailyMap.get(tgl) ?? { masuk: 0, keluar: 0, biaya: 0 };
      if (jenis === "Masuk") {
        d.masuk += jumlah;
        d.biaya += nilai;
        totalBiaya += nilai;
      } else if (jenis === "Keluar") {
        d.keluar += jumlah;
        const monthKey = tgl.slice(0, 7);
        const bm = barangMonthly.get(idBarang) ?? {
          kode: String(row.kode_barang ?? idBarang),
          nama: String(row.nama_barang ?? idBarang),
          satuan: String(row.satuan ?? "unit"),
          desimal: Number(row.desimal ?? 0) === 1,
          monthly: new Map<string, number>(),
          reason,
        };
        bm.monthly.set(monthKey, (bm.monthly.get(monthKey) ?? 0) + jumlah);
        barangMonthly.set(idBarang, bm);
      }
      dailyMap.set(tgl, d);

      const rm = reasonMap.get(reason) ?? { val: 0, cnt: 0 };
      rm.val += nilai > 0 ? nilai : jumlah;
      rm.cnt += 1;
      reasonMap.set(reason, rm);
    }

    const servisRes = await client.execute({
      sql: `SELECT COALESCE(SUM(biaya), 0) AS total FROM inventory_servis
            WHERE tanggal_mulai BETWEEN ? AND ? AND dibatalkan_pada IS NULL
            -- batas: agregat satu baris
            ;`,
      args: [start, today],
    });
    const servisBiaya = Number(servisRes.rows[0]?.total ?? 0);
    totalBiaya += servisBiaya;

    const uksRes = await client.execute({
      sql: `SELECT COUNT(*) AS cnt FROM uks_kunjungan WHERE tanggal BETWEEN ? AND ?
            -- batas: agregat satu baris
            ;`,
      args: [start, today],
    });
    const uksVisits = Number(uksRes.rows[0]?.cnt ?? 0);

    const lowRes = await client.execute(`
      SELECT COUNT(*) AS cnt FROM (
        SELECT b.id_barang
        FROM inventory_barang b
        LEFT JOIN (SELECT id_barang, SUM(saldo) AS total_saldo FROM inventory_saldo GROUP BY id_barang) s
          ON s.id_barang = b.id_barang
        WHERE b.status_aktif = 1 AND b.dihapus_pada IS NULL AND b.stok_minimum > 0
          AND COALESCE(s.total_saldo, 0) <= b.stok_minimum
      ) -- batas: agregat satu baris
      ;
    `);
    const lowStock = Number(lowRes.rows[0]?.cnt ?? 0);

    const anomaliesDetail: InventoryAnomalyItem[] = [];
    for (const [idBarang, bm] of barangMonthly.entries()) {
      const sortedVals = [...bm.monthly.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, v]) => v);
      if (sortedVals.length < 4) continue;
      const current = sortedVals[sortedVals.length - 1] ?? 0;
      const hist = sortedVals.slice(0, -1);
      const res = deteksiAnomaliMovingAverage(hist, current);
      if (res.status !== "NORMAL") {
        anomaliesDetail.push({
          id_barang: idBarang,
          kode_barang: bm.kode,
          nama_barang: bm.nama,
          satuan: bm.satuan,
          desimal: bm.desimal,
          rata_rata: res.rataRata,
          nilai_saat_ini: current,
          rasio_persen: res.rasioPersen,
          status: res.status,
          reason_code: bm.reason,
        });
        if (alerts.length < 4) {
          alerts.push({
            id: `inv-${idBarang}`,
            domain: "inventaris",
            severity: res.status === "LONJAKAN" ? "warning" : "info",
            title: `Anomali pemakaian ${bm.nama} (${res.rasioPersen}%)`,
            summary: `Pemakaian ${current} vs rata-rata ${res.rataRata} (${bm.reason}).`,
            target_id: idBarang,
            link_href: "/inventaris",
          });
        }
      }
    }
    if (lowStock > 0 && alerts.length < 5) {
      alerts.push({
        id: "inv-low-stock",
        domain: "inventaris",
        severity: "warning",
        title: `${lowStock} barang di bawah stok minimum`,
        summary: "Perlu tinjauan pengajuan pembelian ulang.",
        target_id: null,
        link_href: "/inventaris",
      });
    }

    const daily: TimeSeriesPoint[] = [...dailyMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tgl, v]) => ({
        label: tgl.slice(5, 10),
        date_key: tgl,
        primary: v.masuk + v.keluar,
        secondary: v.biaya,
        tertiary: v.keluar,
        anomaly: false,
        anomaly_note: null,
      }));
    const reasonBreakdown: CategorySlice[] = [...reasonMap.entries()].map(
      ([code, v]) => ({
        key: code,
        label: INVENTORY_REASON_LABELS[code],
        value: v.val,
        count: v.cnt,
        tone:
          code === "LONJAKAN_UKS"
            ? "anomaly"
            : code === "SELISIH_OPNAME"
              ? "alfa"
              : "masuk",
      }),
    );
    inventory = {
      daily,
      reason_breakdown: reasonBreakdown,
      anomalies_detail: anomaliesDetail,
      uks_visits_total: uksVisits,
      opname_selisih_count: opnameCount,
      servis_biaya_total: servisBiaya,
      low_stock_count: lowStock,
    };
    kpis.push({
      id: "kpi-inventory",
      label: "Belanja & Stok Kritis",
      value_text: `Rp ${formatNominalKompakId(totalBiaya)}`,
      raw_value: totalBiaya,
      kind: "currency",
      delta_text: `${lowStock} stok kritis`,
      trend: lowStock > 0 ? "down" : "flat",
      sparkline: daily.map((d) => d.secondary ?? 0),
      domain: "inventaris",
      sensitive: true,
      restricted: false,
    });
  } else {
    restrictedSections.push("inventaris");
    kpis.push({
      id: "kpi-inventory",
      label: "Belanja & Stok Kritis",
      value_text: "Terkunci",
      raw_value: 0,
      kind: "currency",
      delta_text: null,
      trend: "flat",
      sparkline: [],
      domain: "inventaris",
      sensitive: true,
      restricted: true,
    });
  }

  return {
    meta: {
      generated_at_wib: nowWib,
      period_start: start,
      period_end: today,
      data_freshness: "LIVE",
      pending_outbound_sync: 0,
      attendance_window_capped_31d: false,
      scope_applied: scope,
      restricted_sections: restrictedSections,
    },
    kpis,
    series: { units, attendance, finance, inventory },
    anomalies: alerts.slice(0, 5),
  };
}

export async function getExecutiveDrilldown(
  client: Client,
  operator: OperatorUser,
  request: {
    domain: "kehadiran" | "keuangan" | "inventaris";
    targetId: string;
    dateRange: string;
    startDate?: string | null;
    endDate?: string | null;
    unitId?: string | null;
    rombelId?: string | null;
  },
): Promise<DrilldownResponse> {
  const scope = await resolveScope(
    client,
    operator,
    request.unitId ?? null,
    request.rombelId ?? null,
  );
  const { start, today } = await getWindow(
    client,
    request.dateRange,
    request.startDate,
    request.endDate,
  );
  const action =
    request.domain === "kehadiran"
      ? "DRILLDOWN_ATTENDANCE"
      : request.domain === "keuangan"
        ? "DRILLDOWN_FINANCE"
        : "DRILLDOWN_INVENTORY";
  await writeAuditLog(
    client,
    operator,
    action,
    request.domain,
    request.targetId,
    JSON.stringify(request),
  );

  if (request.domain === "kehadiran") {
    if (scope.mode === "EMPTY") {
      throw new ApiRequestError("Tidak ada akses rincian individu.", 403);
    }
    const personRes = await client.execute({
      sql: "SELECT COALESCE(nama, id_unik) AS nama, COALESCE(jenis_personil, 'Pegawai') AS jenis FROM master_data WHERE id_unik = ? LIMIT 1;",
      args: [request.targetId],
    });
    const nama = String(personRes.rows[0]?.nama ?? request.targetId);
    const isSiswa =
      String(personRes.rows[0]?.jenis ?? "").toLowerCase() === "siswa";
    const rowsRes = await client.execute({
      sql: `SELECT tanggal, COALESCE(status_kehadiran, 'Kosong') AS status,
                   MAX(COALESCE(menit_terlambat, 0)) AS menit
            FROM absensi_harian
            WHERE id_karyawan = ? AND tanggal BETWEEN ? AND ?
            GROUP BY tanggal
            ORDER BY tanggal DESC
            LIMIT 62;`,
      args: [request.targetId, start, today],
    });
    const heatmap: DrilldownHeatmapCell[] = rowsRes.rows.map((r) => {
      const s = String(r.status ?? "Kosong");
      const m = Number(r.menit ?? 0);
      let status: DrilldownHeatmapCell["status"] = "Kosong";
      if (s === "Hadir") status = m > 0 ? "Terlambat" : "Hadir";
      else if (s === "Terlambat") status = "Terlambat";
      else if (s === "Izin" || s === "Dispen" || s === "Dispensasi")
        status = "Izin";
      else if (s === "Sakit") status = "Sakit";
      else if (s === "Alfa") status = "Alfa";
      return {
        tanggal: String(r.tanggal ?? ""),
        status,
        menit_terlambat: m,
      };
    });
    return {
      domain: "kehadiran",
      title: nama,
      subtitle: `Pola kehadiran harian (${start} s.d. ${today})`,
      link_href: isSiswa ? "/bimbingan-konseling" : "/kepegawaian",
      link_label: isSiswa ? "Buka Bimbingan Konseling" : "Buka Kepegawaian",
      heatmap,
      finance_rows: [],
      inventory_rows: [],
    };
  }

  if (request.domain === "keuangan") {
    const res = await client.execute(`
      SELECT t.id_tagihan, t.nama_siswa, COALESCE(r.nama_rombel, '-') AS rombel_nama,
             t.jatuh_tempo, (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) AS sisa
      FROM keu_tagihan t
      LEFT JOIN keu_tagihan_batal tb ON tb.id_tagihan = t.id_tagihan
      LEFT JOIN (
        SELECT a.id_tagihan, SUM(a.nominal) AS dibayar
        FROM keu_pembayaran_alokasi a
        JOIN keu_pembayaran p ON p.id_pembayaran = a.id_pembayaran
        LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = p.id_pembayaran
        WHERE a.id_tagihan IS NOT NULL AND pb.id_pembayaran IS NULL
        GROUP BY a.id_tagihan
      ) d ON d.id_tagihan = t.id_tagihan
      LEFT JOIN siswa_data s ON s.id_siswa = t.id_siswa
      LEFT JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
      WHERE tb.id_tagihan IS NULL
        AND (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) > 0
      ORDER BY t.jatuh_tempo ASC
      LIMIT 100;
    `);
    const financeRows: DrilldownFinanceRow[] = res.rows
      .map((r) => {
        const due = String(r.jatuh_tempo ?? "");
        const bucket = klasifikasiAgingHari(due, today);
        return {
          id_tagihan: String(r.id_tagihan ?? ""),
          nama_siswa: String(r.nama_siswa ?? ""),
          rombel_nama: String(r.rombel_nama ?? "-"),
          jatuh_tempo: due,
          sisa_tagihan: Number(r.sisa ?? 0),
          bucket,
        };
      })
      .filter(
        (r) => request.targetId === "ALL" || r.bucket === request.targetId,
      );
    return {
      domain: "keuangan",
      title: `Rincian Tunggakan SPP (${request.targetId})`,
      subtitle: `Per ${today} WIB (maks 100 baris)`,
      link_href: "/tagihan",
      link_label: "Buka Halaman Tagihan",
      heatmap: [],
      finance_rows: financeRows,
      inventory_rows: [],
    };
  }

  const invRes = await client.execute({
    sql: `SELECT p.id_pengajuan, p.nomor, p.tanggal, p.keperluan,
                 COALESCE(p.reason_code, 'OPERASIONAL_RUTIN') AS reason_code,
                 CASE
                   WHEN p.dibatalkan_pada IS NOT NULL THEN 'Dibatalkan'
                   WHEN p.ditolak_pada IS NOT NULL THEN 'Ditolak'
                   WHEN p.disetujui_pada IS NOT NULL THEN 'Disetujui'
                   ELSE 'Menunggu'
                 END AS status,
                 p.disetujui_oleh,
                 COALESCE((
                   SELECT SUM(CASE WHEN b.desimal = 1 THEN (b.jumlah * b.harga_satuan + 50) / 100 ELSE b.jumlah * b.harga_satuan END)
                   FROM inventory_pengajuan_baris b WHERE b.id_pengajuan = p.id_pengajuan
                 ), 0) AS total_est
          FROM inventory_pengajuan p
          WHERE p.tanggal BETWEEN ? AND ?
          ORDER BY p.tanggal DESC
          LIMIT 100;`,
    args: [start, today],
  });
  const inventoryRows: DrilldownInventoryRow[] = invRes.rows.map((r) => ({
    id_pengajuan: String(r.id_pengajuan ?? ""),
    nomor: String(r.nomor ?? ""),
    tanggal: String(r.tanggal ?? ""),
    keperluan: String(r.keperluan ?? ""),
    reason_code: normalisasiReasonCode(
      r.reason_code ? String(r.reason_code) : null,
    ),
    status: String(r.status ?? "Menunggu"),
    disetujui_oleh: r.disetujui_oleh ? String(r.disetujui_oleh) : null,
    total_estimasi: Number(r.total_est ?? 0),
  }));
  return {
    domain: "inventaris",
    title: "Rincian Pengajuan & Persetujuan Inventaris",
    subtitle: `Periode ${start} s.d. ${today}`,
    link_href: "/inventaris",
    link_label: "Buka Halaman Inventaris",
    heatmap: [],
    finance_rows: [],
    inventory_rows: inventoryRows,
  };
}

export async function logAnalyticsExport(
  client: Client,
  operator: OperatorUser,
  request: {
    action: "EXPORT_PDF" | "EXPORT_XLSX";
    domain: AnalyticsTab;
    filterJson: string;
    targetId?: string | null;
  },
) {
  await writeAuditLog(
    client,
    operator,
    request.action,
    request.domain,
    request.targetId ?? null,
    request.filterJson,
  );
  return { sukses: true };
}

export async function saveAnalyticsTarget(
  client: Client,
  targetPersen: number,
) {
  if (
    !Number.isInteger(targetPersen) ||
    targetPersen < 50 ||
    targetPersen > 100
  ) {
    throw new ApiRequestError(
      "Target kehadiran harus antara 50% sampai 100%.",
      400,
    );
  }
  await client.execute({
    sql: `INSERT INTO setting_gex_system (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
    args: [TARGET_KEY, String(targetPersen)],
  });
  return { sukses: true, target_persen: targetPersen };
}
