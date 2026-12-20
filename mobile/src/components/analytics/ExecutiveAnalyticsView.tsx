"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar, type TabItem } from "@/components/ui/TabBar";
import { hasPermission } from "@/lib/auth/access";
import {
  exportExecutiveAnalyticsPdf,
  exportExecutiveAnalyticsXlsx,
} from "@/lib/client/executive-analytics-export";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type AnalyticsDateRange,
  type AnalyticsEnvelope,
  type AnalyticsFinanceMode,
  type AnalyticsPersonnelGroup,
  type AnalyticsTab,
  type DrilldownResponse,
  type ExecutiveAnalyticsSeries,
  getExecutiveAnalytics,
  getExecutiveDrilldown,
  logAnalyticsExport,
  saveAnalyticsTarget,
} from "@/lib/gateways/executive-analytics";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import {
  ANALYTICS_DATE_RANGE_LABELS,
  ANALYTICS_DATE_RANGES,
  ANALYTICS_PERSONNEL_GROUP_LABELS,
  ANALYTICS_PERSONNEL_GROUPS,
  formatBasisPoinPersen,
  formatNominalKompakId,
  formatTanggalIdPendek,
} from "@/lib/validations/executive-analytics";
import { labelJenisPersonil } from "@/lib/validations/kelompok-personil";
import { CalendarHeatmap } from "./CalendarHeatmap";
import { CategoryChart, type CategoryChartMode } from "./CategoryChart";
import { ChartCardShell } from "./ChartCardShell";
import { maskPersonName, maskSensitiveValue } from "./chart-layout";
import { MiniSparkline } from "./MiniSparkline";
import { TimeSeriesChart, type TimeSeriesMode } from "./TimeSeriesChart";

const PRIVACY_KEY = "dasbor_eksekutif_privacy";

const TAB_ITEMS: readonly TabItem<AnalyticsTab>[] = [
  { id: "ringkasan", label: "Ringkasan" },
  { id: "kehadiran", label: "Kehadiran" },
  { id: "keuangan", label: "Keuangan" },
  { id: "inventaris", label: "Inventaris" },
];

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    const val = window.localStorage.getItem(key);
    return (val as T) || fallback;
  } catch {
    // Abaikan kegagalan akses localStorage pada browser/webview terbatas.
    return fallback;
  }
}

function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Abaikan kegagalan tulis localStorage tanpa mengganggu interaksi grafik.
  }
}

export interface ExecutiveAnalyticsViewProps {
  drawerVariant: "drawer" | "sheet";
}

export function ExecutiveAnalyticsView({
  drawerVariant,
}: ExecutiveAnalyticsViewProps) {
  const { user } = useAuth();
  const isSubmittingRef = useRef(false);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  const canExport = hasPermission(user, "analytics.export");
  const canDrilldown = hasPermission(user, "analytics.drilldown.sensitive");
  const canEditTarget =
    hasPermission(user, "analytics.scope.all") ||
    hasPermission(user, "settings.manage");

  const [activeTab, setActiveTab] = useState<AnalyticsTab>("ringkasan");
  const [dateRange, setDateRange] = useState<AnalyticsDateRange>("30_HARI");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [unitId, setUnitId] = useState<string>("");
  const [financeMode, setFinanceMode] =
    useState<AnalyticsFinanceMode>("ARUS_KAS_RIIL");
  const [personnelGroup, setPersonnelGroup] =
    useState<AnalyticsPersonnelGroup>("SEMUA");
  const [privacyMode, setPrivacyMode] = useState<boolean>(false);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [targetInput, setTargetInput] = useState<string>("90");
  const [attMode, setAttMode] = useState<TimeSeriesMode>("line");
  const [finMode, setFinMode] = useState<TimeSeriesMode>("bar");
  const [invMode, setInvMode] = useState<TimeSeriesMode>("combo");
  const [catMode, setCatMode] = useState<CategoryChartMode>("donut");

  const [envelope, setEnvelope] =
    useState<AnalyticsEnvelope<ExecutiveAnalyticsSeries> | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownResponse | null>(null);
  const [drillLoading, setDrillLoading] = useState<boolean>(false);

  useEffect(() => {
    try {
      setPrivacyMode(window.sessionStorage.getItem(PRIVACY_KEY) === "1");
    } catch {
      // Abaikan bila sessionStorage tidak tersedia pada lingkungan terisolasi.
    }
    setAttMode(readPref<TimeSeriesMode>("ea_att_mode", "line"));
    setFinMode(readPref<TimeSeriesMode>("ea_fin_mode", "bar"));
    setInvMode(readPref<TimeSeriesMode>("ea_inv_mode", "combo"));
    setCatMode(readPref<CategoryChartMode>("ea_cat_mode", "donut"));
  }, []);

  const togglePrivacy = () => {
    setPrivacyMode((prev) => {
      const next = !prev;
      try {
        window.sessionStorage.setItem(PRIVACY_KEY, next ? "1" : "0");
      } catch {
        // Abaikan bila sessionStorage penuh atau diblokir oleh kebijakan privasi.
      }
      return next;
    });
  };

  const loadData = useCallback(async () => {
    if (dateRange === "CUSTOM") {
      if (!startDate || !endDate) return;
      if (startDate > endDate) {
        setError("Tanggal mulai tidak boleh melebihi tanggal akhir.");
        return;
      }
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getExecutiveAnalytics({
        dateRange,
        startDate: dateRange === "CUSTOM" ? startDate : null,
        endDate: dateRange === "CUSTOM" ? endDate : null,
        unitId: unitId || null,
        financeMode,
        personnelGroup,
        tab: activeTab,
      });
      setEnvelope(res);
      if (dateRange !== "CUSTOM") {
        setStartDate(res.meta.period_start);
        setEndDate(res.meta.period_end);
      }
      if (res.series.attendance) {
        setTargetInput(String(res.series.attendance.target_persen));
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal memuat data Dasbor Eksekutif.",
      );
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    dateRange,
    startDate,
    endDate,
    unitId,
    financeMode,
    personnelGroup,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => subscribeSyncCompleted(() => void loadData()), [loadData]);

  const openDrilldown = async (
    domain: "kehadiran" | "keuangan" | "inventaris",
    targetId: string,
  ) => {
    if (!canDrilldown) {
      setNotice("Akun Anda tidak memiliki izin drill-down rincian sensitif.");
      return;
    }
    setDrillLoading(true);
    setError(null);
    try {
      const res = await getExecutiveDrilldown({
        domain,
        targetId,
        dateRange,
        startDate: dateRange === "CUSTOM" ? startDate : null,
        endDate: dateRange === "CUSTOM" ? endDate : null,
        unitId: unitId || null,
        financeMode,
      });
      setDrilldown(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal membuka rincian drill-down.",
      );
    } finally {
      setDrillLoading(false);
    }
  };

  const handleSaveTarget = async () => {
    if (isSubmittingRef.current) return;
    const parsed = Number.parseInt(targetInput, 10);
    if (!Number.isFinite(parsed) || parsed < 50 || parsed > 100) {
      setError("Target kehadiran harus antara 50 sampai 100.");
      return;
    }
    isSubmittingRef.current = true;
    setError(null);
    setNotice(null);
    try {
      await saveAnalyticsTarget(parsed);
      setNotice(`Target kehadiran diperbarui ke ${parsed}%.`);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal menyimpan target kehadiran.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleExport = async (kind: "pdf" | "xlsx") => {
    if (!envelope || isSubmittingRef.current) return;
    if (privacyMode) {
      const setuju = await konfirmasi({
        title: "Ekspor dengan Mode Privasi aktif?",
        description:
          "Nominal keuangan dan nama individu akan disamarkan di berkas hasil ekspor.",
        confirmLabel: "Ekspor Tersamarkan",
        cancelLabel: "Batal",
        tone: "warning",
      });
      if (!setuju) return;
    }
    isSubmittingRef.current = true;
    setError(null);
    setNotice(null);
    try {
      const filterJson = JSON.stringify({
        dateRange,
        startDate: envelope.meta.period_start,
        endDate: envelope.meta.period_end,
        unitId: unitId || null,
        financeMode,
        personnelGroup,
        privacyMode,
      });
      await logAnalyticsExport({
        action: kind === "pdf" ? "EXPORT_PDF" : "EXPORT_XLSX",
        domain: activeTab,
        filterJson,
      });
      const result =
        kind === "pdf"
          ? await exportExecutiveAnalyticsPdf(
              envelope,
              dateRange,
              privacyMode,
              personnelGroup,
            )
          : await exportExecutiveAnalyticsXlsx(
              envelope,
              dateRange,
              privacyMode,
              personnelGroup,
            );
      if (result.sukses && !result.cancelled) {
        setNotice(`Laporan ${kind.toUpperCase()} berhasil disimpan.`);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Gagal mengekspor laporan ${kind.toUpperCase()}.`,
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const scope = envelope?.meta.scope_applied;
  const freshness = envelope?.meta.data_freshness ?? "LIVE";

  return (
    <div className="space-y-5 pb-10">
      {dialogKonfirmasi}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-100">
            Dasbor Eksekutif
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Analitik terpadu Kehadiran, Keuangan ISAK 35, dan Inventaris & UKS.
          </p>
          {envelope?.meta.period_start && envelope?.meta.period_end ? (
            <p className="text-xs font-semibold text-sky-400 mt-1">
              Periode aktif: {formatTanggalIdPendek(envelope.meta.period_start)}{" "}
              – {formatTanggalIdPendek(envelope.meta.period_end)}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              freshness === "LIVE"
                ? "bg-emerald-600 text-on-accent"
                : freshness === "STALE"
                  ? "bg-amber-600 text-on-accent"
                  : "bg-slate-700 text-slate-100"
            }`}
          >
            {freshness === "LIVE"
              ? `Live • ${envelope?.meta.generated_at_wib.slice(11, 16) ?? "WIB"} WIB`
              : `Mode Offline • ${envelope?.meta.pending_outbound_sync ?? 0} antrean`}
          </span>
          <button
            type="button"
            onClick={togglePrivacy}
            aria-label="Aktifkan atau nonaktifkan mode privasi angka sensitif"
            aria-pressed={privacyMode}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              privacyMode
                ? "border-amber-400 bg-amber-600 text-on-accent"
                : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
            }`}
          >
            {privacyMode ? "Privasi Aktif" : "Mode Privasi"}
          </button>
        </div>
      </div>

      {/* Sticky Control Bar */}
      <form
        data-tanpa-konfirmasi
        onSubmit={(e) => e.preventDefault()}
        className="sticky top-0 z-20 flex flex-col gap-2.5 rounded-2xl border border-slate-800 bg-slate-950/90 p-3 backdrop-blur-md xl:flex-row xl:items-end"
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:flex-1 xl:grid-cols-[minmax(108px,0.9fr)_minmax(130px,1.08fr)_minmax(130px,1.08fr)_minmax(124px,1fr)_minmax(124px,1fr)]">
          <div className="min-w-0">
            <label
              htmlFor="ea-date-range"
              className="block text-[11px] font-semibold text-slate-400 mb-1"
            >
              Rentang Waktu
            </label>
            <select
              id="ea-date-range"
              aria-label="Rentang Waktu"
              value={dateRange}
              onChange={(e) => {
                const next = e.target.value as AnalyticsDateRange;
                setDateRange(next);
              }}
              className="h-9 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
            >
              {ANALYTICS_DATE_RANGES.map((r) => (
                <option key={r} value={r}>
                  {ANALYTICS_DATE_RANGE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="ea-start-date"
              className="block text-[11px] font-semibold text-slate-400 mb-1"
            >
              Dari
            </label>
            <input
              id="ea-start-date"
              type="date"
              aria-label="Tanggal Mulai"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDateRange("CUSTOM");
              }}
              className="h-9 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
            />
          </div>

          <div className="min-w-0">
            <label
              htmlFor="ea-end-date"
              className="block text-[11px] font-semibold text-slate-400 mb-1"
            >
              Sampai
            </label>
            <input
              id="ea-end-date"
              type="date"
              aria-label="Tanggal Akhir"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setDateRange("CUSTOM");
              }}
              className="h-9 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
            />
          </div>

          <div className="min-w-0">
            <label
              htmlFor="ea-unit-filter"
              className="block text-[11px] font-semibold text-slate-400 mb-1"
            >
              Unit Sekolah
            </label>
            <PilihCari
              id="ea-unit-filter"
              aria-label="Filter Unit Sekolah"
              disabled={scope?.mode !== "ALL"}
              value={scope?.mode === "UNIT" ? (scope.unit_id ?? "") : unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
            >
              <option value="">Semua Unit</option>
              {(envelope?.series.units ?? []).map((u) => (
                <option key={u.id_unit} value={u.id_unit}>
                  {u.nama_unit}
                </option>
              ))}
            </PilihCari>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="ea-personnel-group"
              className="block text-[11px] font-semibold text-slate-400 mb-1"
            >
              Kelompok Personil
            </label>
            <select
              id="ea-personnel-group"
              aria-label="Kelompok Personil"
              value={personnelGroup}
              onChange={(e) =>
                setPersonnelGroup(e.target.value as AnalyticsPersonnelGroup)
              }
              className="h-9 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100"
            >
              {ANALYTICS_PERSONNEL_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {ANALYTICS_PERSONNEL_GROUP_LABELS[g]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800/70 pt-2.5 xl:shrink-0 xl:flex-nowrap xl:border-t-0 xl:pt-0">
          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Muat ulang analitik"
            className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            Muat Ulang
          </button>
          {canExport ? (
            <>
              <button
                type="button"
                onClick={() => void handleExport("pdf")}
                className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-xl bg-sky-700 px-3 text-xs font-bold text-on-accent hover:bg-sky-600"
              >
                Ekspor PDF
              </button>
              <button
                type="button"
                onClick={() => void handleExport("xlsx")}
                className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-xl bg-emerald-700 px-3 text-xs font-bold text-on-accent hover:bg-emerald-600"
              >
                Ekspor XLSX
              </button>
            </>
          ) : null}
        </div>
      </form>

      {envelope?.meta.attendance_window_capped_31d ? (
        <output className="block rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          Perangkat sedang offline atau memakai cache lokal: data kehadiran
          gerbang dibatasi 31 hari terakhir. Sambungkan internet untuk melihat
          riwayat penuh 6 bulan / semester.
        </output>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300"
        >
          {error}
        </div>
      ) : null}
      {notice ? (
        <output className="block rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {notice}
        </output>
      ) : null}

      {/* KPI Bento Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(envelope?.kpis ?? []).map((kpi) => (
          <div
            key={kpi.id}
            className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col justify-between gap-2"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-slate-400">
                {kpi.label}
              </span>
              <span
                className={`text-xs font-bold ${
                  kpi.trend === "up"
                    ? "text-emerald-400"
                    : kpi.trend === "down"
                      ? "text-rose-400"
                      : "text-slate-400"
                }`}
              >
                {kpi.trend === "up" ? "▲" : kpi.trend === "down" ? "▼" : "•"}
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <div className="font-mono-data text-lg sm:text-xl font-black text-slate-100">
                  {kpi.restricted
                    ? "Terkunci"
                    : maskSensitiveValue(
                        kpi.value_text,
                        privacyMode && kpi.sensitive,
                        kpi.kind,
                      )}
                </div>
                {kpi.delta_text ? (
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {kpi.delta_text}
                  </div>
                ) : null}
              </div>
              {!kpi.restricted && !(privacyMode && kpi.sensitive) ? (
                <MiniSparkline
                  values={kpi.sparkline}
                  colorVar={
                    kpi.trend === "down" ? "--chart-alfa" : "--chart-tepat"
                  }
                />
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {/* Segmented Tabs */}
      <TabBar
        tabs={TAB_ITEMS}
        value={activeTab}
        onChange={setActiveTab}
        idPrefix="executive-analytics"
        ariaLabel="Tab Dasbor Eksekutif"
      />

      {loading && !envelope ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center text-xs text-slate-400">
          Memuat analitik eksekutif...
        </div>
      ) : null}

      {/* Tab: Ringkasan */}
      {activeTab === "ringkasan" && envelope ? (
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-100">
              Perlu Tindak Lanjut
            </h2>
            {envelope.anomalies.length === 0 ? (
              <p className="text-xs text-slate-400">
                Tidak ada temuan kritis atau anomali yang perlu ditindaklanjuti
                saat ini.
              </p>
            ) : (
              <div className="divide-y divide-slate-800">
                {envelope.anomalies.map((alert) => (
                  <div
                    key={alert.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            alert.severity === "critical"
                              ? "bg-rose-600 text-on-accent"
                              : alert.severity === "warning"
                                ? "bg-amber-600 text-on-accent"
                                : "bg-sky-700 text-on-accent"
                          }`}
                        >
                          {alert.domain}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                          {alert.title}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        {privacyMode && alert.domain === "keuangan"
                          ? "Nominal disamarkan oleh Mode Privasi."
                          : alert.summary}
                      </p>
                    </div>
                    {alert.link_href ? (
                      <Link
                        href={alert.link_href}
                        className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-slate-800"
                      >
                        Tinjau
                      </Link>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* Tab: Kehadiran */}
      {activeTab === "kehadiran" && envelope ? (
        envelope.series.attendance ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canEditTarget ? (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="ea-target-input"
                    className="text-xs text-slate-400"
                  >
                    Target (%):
                  </label>
                  <input
                    id="ea-target-input"
                    aria-label="Target Kehadiran Persen"
                    type="number"
                    min={50}
                    max={100}
                    value={targetInput}
                    onChange={(e) => setTargetInput(e.target.value)}
                    className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveTarget()}
                    className="rounded-lg bg-sky-700 px-3 py-1 text-xs font-bold text-on-accent hover:bg-sky-600"
                  >
                    Simpan
                  </button>
                </div>
              ) : null}
            </div>

            <ChartCardShell
              title="Tren Kehadiran Harian"
              subtitle={`Dibandingkan dengan target ${envelope.series.attendance.target_persen}%`}
              modes={[
                { id: "line", label: "Garis" },
                { id: "area", label: "Area" },
                { id: "bar", label: "Batang" },
              ]}
              mode={attMode}
              onModeChange={(m) => {
                setAttMode(m);
                writePref("ea_att_mode", m);
              }}
              showLabels={showLabels}
              onToggleLabels={() => setShowLabels((v) => !v)}
            >
              <TimeSeriesChart
                data={envelope.series.attendance.daily}
                mode={attMode}
                valueKind="percent_bp"
                primaryLabel="Kehadiran"
                referenceValue={envelope.series.attendance.target_persen * 100}
                referenceLabel={`Target ${envelope.series.attendance.target_persen}%`}
                showLabels={showLabels}
                ariaLabel="Grafik tren kehadiran harian"
              />
            </ChartCardShell>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-100">
                  Perlu Perhatian Individu
                </h3>
                <span className="text-[11px] text-slate-400">
                  Klik baris untuk heatmap harian
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Nama</th>
                      <th className="py-2 pr-3">Kategori</th>
                      <th className="py-2 pr-3">Grup</th>
                      <th className="py-2 pr-3">Hadir</th>
                      <th className="py-2 pr-3">Telat</th>
                      <th className="py-2 pr-3">Alfa</th>
                      <th className="py-2">Capaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {envelope.series.attendance.individuals
                      .slice(0, 15)
                      .map((p) => {
                        const badgeClass =
                          p.jenis_personil === "PESERTA_DIDIK"
                            ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                            : p.jenis_personil === "GURU"
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                              : "border-amber-500/40 bg-amber-500/15 text-amber-300";
                        return (
                          <tr
                            key={p.id_unik}
                            onClick={() =>
                              void openDrilldown("kehadiran", p.id_unik)
                            }
                            className="cursor-pointer hover:bg-slate-800/50"
                          >
                            <td className="py-2 pr-3 font-semibold text-slate-100">
                              {maskPersonName(p.nama, privacyMode)}
                            </td>
                            <td className="py-2 pr-3">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}
                              >
                                {labelJenisPersonil(p.jenis_personil)}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-slate-300">
                              {p.grup_label}
                            </td>
                            <td className="py-2 pr-3 font-mono-data">
                              {p.hadir}
                            </td>
                            <td className="py-2 pr-3 font-mono-data text-amber-300">
                              {p.telat}
                            </td>
                            <td className="py-2 pr-3 font-mono-data text-rose-300">
                              {p.alfa}
                            </td>
                            <td className="py-2 font-mono-data font-bold">
                              {formatBasisPoinPersen(p.persen_bp)}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-xs text-slate-400">
            Tab Kehadiran terkunci untuk izin akun Anda saat ini.
          </div>
        )
      ) : null}

      {/* Tab: Keuangan */}
      {activeTab === "keuangan" && envelope ? (
        envelope.series.finance ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <fieldset
                aria-label="Mode Laporan Keuangan"
                className="inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-0.5"
              >
                {(
                  [
                    ["ARUS_KAS_RIIL", "Arus Kas Riil"],
                    ["LABA_RUGI_AKRUAL", "Laba Rugi Akrual (ISAK 35)"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFinanceMode(id)}
                    aria-pressed={financeMode === id}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      financeMode === id
                        ? "bg-sky-700 text-on-accent"
                        : "text-slate-300 hover:text-slate-100"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </fieldset>
              {envelope.series.finance.period_locked ? (
                <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                  Periode Tutup Buku Aktif
                </span>
              ) : null}
            </div>

            {envelope.series.finance.journal_restricted ? (
              <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-300">
                Jurnal akuntansi sekolah penuh hanya tersedia bagi peran lintas
                unit (`analytics.scope.all`). Di bawah ini ditampilkan Aging &
                Kolektibilitas SPP untuk unit Anda.
              </div>
            ) : (
              <ChartCardShell
                title={
                  financeMode === "LABA_RUGI_AKRUAL"
                    ? "Pendapatan vs Beban (ISAK 35)"
                    : "Arus Kas Harian"
                }
                subtitle={`Titipan wali terpisah: ${maskSensitiveValue(`Rp ${formatNominalKompakId(envelope.series.finance.titipan_terpisah)}`, privacyMode, "currency")}`}
                modes={[
                  { id: "bar", label: "Batang" },
                  { id: "line", label: "Garis" },
                  { id: "area", label: "Area" },
                ]}
                mode={finMode}
                onModeChange={(m) => {
                  setFinMode(m);
                  writePref("ea_fin_mode", m);
                }}
                showLabels={showLabels}
                onToggleLabels={() => setShowLabels((v) => !v)}
              >
                <TimeSeriesChart
                  data={envelope.series.finance.cashflow_daily}
                  mode={finMode}
                  valueKind="currency"
                  primaryLabel="Masuk"
                  secondaryLabel="Keluar"
                  primaryColorVar="--chart-kas-masuk"
                  secondaryColorVar="--chart-kas-keluar"
                  referenceValue={0}
                  referenceLabel="Impas Rp 0"
                  showLabels={showLabels}
                  privacyMode={privacyMode}
                  sensitive
                  ariaLabel="Grafik arus kas dan laba rugi"
                />
              </ChartCardShell>
            )}

            <div className="flex items-center justify-end">
              <fieldset
                aria-label="Mode tampilan grafik kategori keuangan"
                className="inline-flex rounded-lg border border-slate-700 bg-slate-950/70 p-0.5"
              >
                {(
                  [
                    { id: "donut", label: "Donut" },
                    { id: "bar", label: "Batang" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setCatMode(opt.id);
                      writePref("ea_cat_mode", opt.id);
                    }}
                    aria-pressed={catMode === opt.id}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                      catMode === opt.id
                        ? "bg-sky-700 text-on-accent"
                        : "text-slate-300 hover:text-slate-100"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </fieldset>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartCardShell
                title="Komposisi Beban"
                subtitle="Berdasarkan sumber jurnal"
                showLabels={showLabels}
              >
                <CategoryChart
                  slices={envelope.series.finance.expense_breakdown}
                  mode={catMode}
                  valueKind="currency"
                  privacyMode={privacyMode}
                  sensitive
                  showLabels={showLabels}
                  ariaLabel="Komposisi beban keuangan"
                />
              </ChartCardShell>

              <ChartCardShell
                title="Aging Tunggakan SPP"
                subtitle="Klik kategori untuk melihat daftar tagihan"
                showLabels={showLabels}
              >
                <CategoryChart
                  slices={envelope.series.finance.spp_aging}
                  mode={catMode}
                  valueKind="currency"
                  privacyMode={privacyMode}
                  sensitive
                  showLabels={showLabels}
                  onSliceSelect={(s) => void openDrilldown("keuangan", s.key)}
                  ariaLabel="Aging tunggakan SPP"
                />
              </ChartCardShell>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-xs text-slate-400">
            Tab Keuangan terkunci. Pada perangkat tanpa izin keuangan, data{" "}
            <code>keu_*</code> tidak disinkronkan ke penyimpanan lokal.
          </div>
        )
      ) : null}

      {/* Tab: Inventaris */}
      {activeTab === "inventaris" && envelope ? (
        envelope.series.inventory ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="text-[11px] text-slate-400">Kunjungan UKS</div>
                <div className="font-mono-data text-lg font-black text-slate-100">
                  {envelope.series.inventory.uks_visits_total}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="text-[11px] text-slate-400">Selisih Opname</div>
                <div className="font-mono-data text-lg font-black text-amber-300">
                  {envelope.series.inventory.opname_selisih_count}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="text-[11px] text-slate-400">Biaya Servis</div>
                <div className="font-mono-data text-lg font-black text-slate-100">
                  {maskSensitiveValue(
                    `Rp ${formatNominalKompakId(envelope.series.inventory.servis_biaya_total)}`,
                    privacyMode,
                    "currency",
                  )}
                </div>
              </div>
            </div>

            <ChartCardShell
              title="Qty Mutasi vs Biaya Inventaris"
              subtitle="Sumbu kiri: Qty masuk/keluar • Sumbu kanan: Rupiah"
              modes={[
                { id: "combo", label: "Combo" },
                { id: "bar", label: "Batang" },
                { id: "line", label: "Garis" },
              ]}
              mode={invMode}
              onModeChange={(m) => {
                setInvMode(m);
                writePref("ea_inv_mode", m);
              }}
              showLabels={showLabels}
              onToggleLabels={() => setShowLabels((v) => !v)}
              extraAction={
                <button
                  type="button"
                  onClick={() => void openDrilldown("inventaris", "ALL")}
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-slate-800"
                >
                  Lihat Pengajuan
                </button>
              }
            >
              <TimeSeriesChart
                data={envelope.series.inventory.daily}
                mode={invMode}
                valueKind="count"
                secondaryKind="currency"
                primaryLabel="Qty Mutasi"
                secondaryLabel="Biaya Rupiah"
                primaryColorVar="--chart-surplus"
                secondaryColorVar="--chart-anomaly"
                showLabels={showLabels}
                privacyMode={privacyMode}
                sensitive
                ariaLabel="Grafik dual axis inventaris"
              />
            </ChartCardShell>

            <ChartCardShell
              title="Kategori Penyebab (Reason Code)"
              subtitle="Proporsi nilai / frekuensi mutasi"
              modes={[
                { id: "donut", label: "Donut" },
                { id: "bar", label: "Batang" },
              ]}
              mode={catMode}
              onModeChange={(m) => {
                setCatMode(m);
                writePref("ea_cat_mode", m);
              }}
              showLabels={showLabels}
            >
              <CategoryChart
                slices={envelope.series.inventory.reason_breakdown}
                mode={catMode}
                valueKind="currency"
                privacyMode={privacyMode}
                sensitive
                showLabels={showLabels}
                ariaLabel="Distribusi kategori penyebab inventaris"
              />
            </ChartCardShell>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 text-xs text-slate-400">
            Tab Inventaris terkunci untuk izin akun Anda saat ini.
          </div>
        )
      ) : null}

      {/* Drill-down Drawer / Bottom Sheet */}
      <Modal
        isOpen={Boolean(drilldown) || drillLoading}
        onClose={() => setDrilldown(null)}
        title={
          drillLoading
            ? "Memuat rincian..."
            : maskPersonName(
                drilldown?.title ?? "Rincian",
                privacyMode && drilldown?.domain === "kehadiran",
              )
        }
        subtitle={drilldown?.subtitle}
        variant={drawerVariant}
        maxWidth="max-w-xl"
      >
        {drillLoading ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            Mengambil data dan mencatat jejak audit...
          </p>
        ) : drilldown ? (
          <div className="space-y-4">
            {drilldown.domain === "kehadiran" ? (
              <CalendarHeatmap cells={drilldown.heatmap} />
            ) : null}

            {drilldown.domain === "keuangan" ? (
              <div className="space-y-2">
                {drilldown.finance_rows.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Tidak ada tagihan pada kategori ini.
                  </p>
                ) : (
                  drilldown.finance_rows.map((r) => (
                    <div
                      key={r.id_tagihan}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-100 truncate">
                          {maskPersonName(r.nama_siswa, privacyMode)}
                        </div>
                        <div className="text-slate-400">
                          {r.rombel_nama} • Jatuh tempo {r.jatuh_tempo}
                        </div>
                      </div>
                      <div className="shrink-0 font-mono-data font-bold text-rose-300">
                        {maskSensitiveValue(
                          `Rp ${formatNominalKompakId(r.sisa_tagihan)}`,
                          privacyMode,
                          "currency",
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : null}

            {drilldown.domain === "inventaris" ? (
              <div className="space-y-2">
                {drilldown.inventory_rows.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Belum ada pengajuan pembelian pada periode ini.
                  </p>
                ) : (
                  drilldown.inventory_rows.map((r) => (
                    <div
                      key={r.id_pengajuan}
                      className="rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-100">
                          {r.nomor}
                        </span>
                        <span className="text-slate-400">{r.status}</span>
                      </div>
                      <div className="text-slate-200">{r.keperluan}</div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                        <span>
                          {r.tanggal} • {r.reason_code}
                          {r.disetujui_oleh
                            ? ` • ACC: ${r.disetujui_oleh}`
                            : ""}
                        </span>
                        <span className="font-mono-data font-semibold text-slate-100">
                          {maskSensitiveValue(
                            `Rp ${formatNominalKompakId(r.total_estimasi)}`,
                            privacyMode,
                            "currency",
                          )}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : null}

            {drilldown.link_href ? (
              <Link
                href={drilldown.link_href}
                className="inline-flex rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-on-accent hover:bg-sky-600"
              >
                {drilldown.link_label ?? "Buka Modul Terkait"}
              </Link>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
