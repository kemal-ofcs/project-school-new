"use client";

import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { EksporLaporanKehadiran } from "@/components/dashboard/EksporLaporanKehadiran";
import { PerluPerhatianCard } from "@/components/kepegawaian/PerluPerhatianCard";
import { Icon } from "@/components/ui/Icon";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar } from "@/components/ui/TabBar";
import { AnimatedCounter } from "@/components/visual/AnimatedCounter";
import { AttendanceGaugeGate } from "@/components/visual/AttendanceGaugeGate";
import { AttendanceWeeklyTrend } from "@/components/visual/AttendanceWeeklyTrend";
import { FadeIn } from "@/components/visual/FadeIn";
import { LeaderboardPodium3D } from "@/components/visual/LeaderboardPodium3D";
import { Skeleton } from "@/components/visual/Skeleton";
import { SpotlightCard } from "@/components/visual/SpotlightCard";
import { TiltCard } from "@/components/visual/TiltCard";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type DashboardMetrics,
  getDashboardMetrics,
  getRekapHarian,
  getTopKaryawanTerajin,
  getTrenMingguan,
  type TrenMingguan,
} from "@/lib/gateways/report";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { useCompanyName } from "@/lib/hooks/useCompanyName";
import { useHydrated } from "@/lib/hooks/useHydrated";
import {
  getDateRangeForPreset,
  getOperationalToday,
  resolveActiveDatePreset,
} from "@/lib/utils/date-presets";
import { nadaStat } from "@/lib/utils/stat-card";
import {
  KELOMPOK_PERSONIL_FILTER,
  KELOMPOK_PERSONIL_LABELS,
  type KelompokPersonilFilter,
  kelompokKeJenisLaporan,
} from "@/lib/validations/kelompok-personil";

type DashboardDatePreset = "today" | "last7Days" | "thisMonth";
type LeaderboardPeriod = "thisMonth" | "last7Days" | "allTime" | "range";

const DASHBOARD_DATE_PRESETS: readonly DashboardDatePreset[] = [
  "today",
  "last7Days",
  "thisMonth",
];

const DASHBOARD_PRESET_OPTIONS: readonly {
  id: DashboardDatePreset;
  label: string;
}[] = [
  { id: "today", label: "Hari Ini" },
  { id: "last7Days", label: "7 Hari" },
  { id: "thisMonth", label: "Bulan Ini" },
];

export default function DashboardPage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const companyName = useCompanyName();

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [kelompokFilter, setKelompokFilter] =
    useState<KelompokPersonilFilter>("SEMUA");
  const [activeTab, setActiveTab] = useState<"harian" | "leaderboard">(
    "harian",
  );
  const [filterMode, setFilterMode] = useState<"single" | "range">("single");
  const [startDate, setStartDate] = useState<string>(() =>
    getOperationalToday(),
  );
  const [endDate, setEndDate] = useState<string>(() => getOperationalToday());
  const [leaderboardPeriod, setLeaderboardPeriod] =
    useState<LeaderboardPeriod>("thisMonth");
  const [lbStartDate, setLbStartDate] = useState<string>(
    () => getDateRangeForPreset("thisMonth", getOperationalToday()).start,
  );
  const [lbEndDate, setLbEndDate] = useState<string>(() =>
    getOperationalToday(),
  );
  const [leaderboardSortMode, setLeaderboardSortMode] = useState<
    "disiplin" | "jamKerja"
  >("disiplin");
  const [rekapHarianList, setRekapHarianList] = useState<
    Record<string, unknown>[]
  >([]);
  const [topKaryawanList, setTopKaryawanList] = useState<
    Record<string, unknown>[]
  >([]);
  const [trenMingguan, setTrenMingguan] = useState<TrenMingguan | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const overviewSeqRef = useRef(0);
  const harianSeqRef = useRef(0);
  const topSeqRef = useRef(0);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [eksporTerbuka, setEksporTerbuka] = useState(false);

  // ── Data Grid Filters & Pagination ───────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [divisionFilter, setDivisionFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortField, setSortField] = useState<string>("id");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [rowsPerPage, setRowsPerPage] = useState<number>(15);

  const activeDatePreset = resolveActiveDatePreset(
    DASHBOARD_DATE_PRESETS,
    startDate,
    filterMode === "single" ? startDate : endDate,
    getOperationalToday(),
  );

  const applyDatePreset = (preset: DashboardDatePreset) => {
    const range = getDateRangeForPreset(preset, getOperationalToday());
    setStartDate(range.start);
    setEndDate(range.end);
    setFilterMode(preset === "today" ? "single" : "range");
    setCurrentPage(1);
  };

  const effectiveLeaderboardRange = useMemo(() => {
    const today = getOperationalToday();
    if (leaderboardPeriod === "allTime") return null;
    if (leaderboardPeriod === "last7Days") {
      const r = getDateRangeForPreset("last7Days", today);
      return { tanggal_mulai: r.start, tanggal_selesai: r.end };
    }
    if (leaderboardPeriod === "thisMonth") {
      const r = getDateRangeForPreset("thisMonth", today);
      return { tanggal_mulai: r.start, tanggal_selesai: r.end };
    }
    if (lbStartDate && lbEndDate && lbStartDate <= lbEndDate) {
      return { tanggal_mulai: lbStartDate, tanggal_selesai: lbEndDate };
    }
    return null;
  }, [leaderboardPeriod, lbStartDate, lbEndDate]);

  // ── Overview data: metrics & tren mingguan ───────────────────────────────
  useEffect(() => {
    if (!isHydrated || !isAuthenticated) return;

    let isCancelled = false;
    setLoading(true);
    setLoadError(null);

    async function loadOverviewData() {
      const seq = ++overviewSeqRef.current;
      try {
        const [metricsData, trenData] = await Promise.all([
          getDashboardMetrics({ kelompok: kelompokFilter }),
          getTrenMingguan({ kelompok: kelompokFilter }),
        ]);
        if (isCancelled || seq !== overviewSeqRef.current) return;
        setMetrics(metricsData);
        setTrenMingguan(trenData);
      } catch (error: unknown) {
        if (isCancelled || seq !== overviewSeqRef.current) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Data dashboard tidak dapat dimuat.",
        );
      } finally {
        if (!isCancelled && seq === overviewSeqRef.current) setLoading(false);
      }
    }

    loadOverviewData();
    return () => {
      isCancelled = true;
    };
  }, [isHydrated, isAuthenticated, kelompokFilter]);

  // ── Leaderboard data: top per kelompok + periode + sort ──────────────────
  useEffect(() => {
    if (!isHydrated || !isAuthenticated) return;
    const seq = ++topSeqRef.current;
    const sortBy =
      kelompokFilter !== "PESERTA_DIDIK" && leaderboardSortMode === "jamKerja"
        ? "jam_kerja"
        : "disiplin";
    void getTopKaryawanTerajin({
      limit: 10,
      kelompok: kelompokFilter,
      sort_by: sortBy,
      ...(effectiveLeaderboardRange ?? {}),
    })
      .then((topData) => {
        if (seq === topSeqRef.current) {
          setTopKaryawanList(topData);
        }
      })
      .catch((error: unknown) => {
        if (seq === topSeqRef.current) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Data papan peringkat tidak dapat dimuat.",
          );
        }
      });
  }, [
    isHydrated,
    isAuthenticated,
    kelompokFilter,
    leaderboardSortMode,
    effectiveLeaderboardRange,
  ]);

  // ── Harian data: rekap per-tanggal / rentang ───────────────────────────────
  const [harianLoading, setHarianLoading] = useState(false);
  const loadHarianData = useCallback(async () => {
    if (!isHydrated || !isAuthenticated) return;
    const seq = ++harianSeqRef.current;
    setHarianLoading(true);
    try {
      const filter =
        filterMode === "range"
          ? {
              tanggal_mulai: startDate,
              tanggal_selesai: endDate,
              kelompok: kelompokFilter,
            }
          : { tanggal: startDate, kelompok: kelompokFilter };
      const harianData = await getRekapHarian(filter);
      if (seq !== harianSeqRef.current) return;
      setRekapHarianList(harianData);
      setLoadError(null);
    } catch (error: unknown) {
      if (seq !== harianSeqRef.current) return;
      setLoadError(
        error instanceof Error
          ? error.message
          : "Data rekap harian tidak dapat dimuat.",
      );
    } finally {
      if (seq === harianSeqRef.current) setHarianLoading(false);
    }
  }, [
    isHydrated,
    isAuthenticated,
    filterMode,
    startDate,
    endDate,
    kelompokFilter,
  ]);

  useEffect(() => {
    void loadHarianData();
  }, [loadHarianData]);

  // Re-fetch dashboard data automatically when auto-sync pulls new scans from Cloud
  useEffect(() => {
    if (!isHydrated || !isAuthenticated) return;

    return subscribeSyncCompleted(() => {
      const oSeq = ++overviewSeqRef.current;
      const hSeq = ++harianSeqRef.current;
      const tSeq = ++topSeqRef.current;
      const sortBy =
        kelompokFilter !== "PESERTA_DIDIK" && leaderboardSortMode === "jamKerja"
          ? "jam_kerja"
          : "disiplin";
      Promise.all([
        getDashboardMetrics({ kelompok: kelompokFilter }),
        getTopKaryawanTerajin({
          limit: 10,
          kelompok: kelompokFilter,
          sort_by: sortBy,
          ...(effectiveLeaderboardRange ?? {}),
        }),
        getTrenMingguan({ kelompok: kelompokFilter }),
        getRekapHarian(
          filterMode === "range"
            ? {
                tanggal_mulai: startDate,
                tanggal_selesai: endDate,
                kelompok: kelompokFilter,
              }
            : { tanggal: startDate, kelompok: kelompokFilter },
        ),
      ])
        .then(([metricsData, topData, trenData, harianData]) => {
          if (oSeq === overviewSeqRef.current) {
            setMetrics(metricsData);
            setTrenMingguan(trenData);
          }
          if (tSeq === topSeqRef.current) {
            setTopKaryawanList(topData);
          }
          if (hSeq === harianSeqRef.current) {
            setRekapHarianList(harianData);
          }
        })
        .catch(() => undefined);
    });
  }, [
    isHydrated,
    isAuthenticated,
    filterMode,
    startDate,
    endDate,
    kelompokFilter,
    leaderboardSortMode,
    effectiveLeaderboardRange,
  ]);

  // Combined loading state for skeleton rendering
  const isLoading = useMemo(
    () => loading || harianLoading,
    [loading, harianLoading],
  );

  const metricsPending = loading && metrics === null;

  // ── Extract Unique Divisions for Filter Dropdown ─────────────────────────
  const availableDivisions = useMemo(() => {
    const set = new Set<string>();
    for (const row of rekapHarianList) {
      const div = String(row.kelas_divisi || row.divisi || "").trim();
      if (div && div !== "-") set.add(div);
    }
    return Array.from(set).sort();
  }, [rekapHarianList]);

  // ── Filtered & Sorted Daily List ─────────────────────────────────────────
  const filteredDailyList = useMemo(() => {
    let list = [...rekapHarianList];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (row) =>
          String(row.nama || "")
            .toLowerCase()
            .includes(q) ||
          String(row.id_karyawan || "")
            .toLowerCase()
            .includes(q) ||
          String(row.kelas_divisi || row.divisi || "")
            .toLowerCase()
            .includes(q),
      );
    }

    if (divisionFilter !== "all") {
      list = list.filter(
        (row) =>
          String(row.kelas_divisi || row.divisi || "").trim() ===
          divisionFilter,
      );
    }

    if (statusFilter !== "all") {
      list = list.filter(
        (row) => String(row.status_kehadiran || "").trim() === statusFilter,
      );
    }

    list.sort((a, b) => {
      let valA: string | number = "";
      let valB: string | number = "";

      if (sortField === "nama") {
        valA = String(a.nama || "").toLowerCase();
        valB = String(b.nama || "").toLowerCase();
      } else if (sortField === "divisi") {
        valA = String(a.kelas_divisi || a.divisi || "").toLowerCase();
        valB = String(b.kelas_divisi || b.divisi || "").toLowerCase();
      } else if (sortField === "jam_masuk") {
        valA = String(a.jam_masuk || "");
        valB = String(b.jam_masuk || "");
      } else if (sortField === "menit_terlambat") {
        valA = Number(a.menit_terlambat || 0);
        valB = Number(b.menit_terlambat || 0);
      } else {
        valA = String(a.id_karyawan || "");
        valB = String(b.id_karyawan || "");
      }

      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });

    return list;
  }, [
    rekapHarianList,
    searchQuery,
    divisionFilter,
    statusFilter,
    sortField,
    sortOrder,
  ]);

  // ── Pagination Calculation ───────────────────────────────────────────────
  const totalItems = filteredDailyList.length;
  const effectiveRowsPerPage = rowsPerPage > 0 ? rowsPerPage : totalItems || 1;
  const totalPages = Math.max(1, Math.ceil(totalItems / effectiveRowsPerPage));

  const paginatedDailyList = useMemo(() => {
    if (rowsPerPage <= 0) return filteredDailyList;
    const start = (currentPage - 1) * rowsPerPage;
    return filteredDailyList.slice(start, start + rowsPerPage);
  }, [filteredDailyList, currentPage, rowsPerPage]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortOrder("asc");
    }
  };

  if (!isHydrated || authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-100 font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-slate-400 font-mono animate-pulse">
            Memuat Dashboard Analytics...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) redirect("/login");
  if (!canAccessArea(user, "dashboard")) redirect("/forbidden");

  return (
    <AppShell>
      <div className="w-full space-y-8">
        {/* Top Header Navigation with Action Buttons */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <span className="text-xs uppercase tracking-widest text-amber-400 font-semibold font-mono">
              Executive Analytics & Reports
            </span>
            <h1 className="text-xl sm:text-2xl font-bold text-white mt-1">
              Rekap & Laporan Kehadiran {companyName}
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Rekap kehadiran per tanggal atau rentang tanggal, peringkat
              terajin, dan ekspor data Excel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasPermission(user, "dashboard.export") ? (
              <button
                type="button"
                onClick={() => {
                  setExportMessage(null);
                  setEksporTerbuka(true);
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-2 text-xs font-bold text-on-accent shadow-lg shadow-emerald-950/60 transition hover:from-emerald-500 hover:to-teal-500"
              >
                <Icon name="document" className="size-3.5" />
                <span>Ekspor Laporan Excel</span>
              </button>
            ) : null}
          </div>
        </div>

        {exportMessage ? (
          <output className="rounded-2xl border border-emerald-400/25 bg-emerald-400/10 p-4 text-sm text-emerald-100 flex items-center justify-between">
            <p className="font-bold">{exportMessage}</p>
            <button
              type="button"
              onClick={() => setExportMessage(null)}
              className="text-xs text-emerald-300 hover:text-white"
            >
              &times;
            </button>
          </output>
        ) : null}

        {eksporTerbuka ? (
          <EksporLaporanKehadiran
            onClose={() => setEksporTerbuka(false)}
            onTersimpan={(namaBerkas) => {
              setEksporTerbuka(false);
              setExportMessage(`Laporan Excel tersimpan: ${namaBerkas}`);
            }}
            defaultMulai={startDate}
            defaultSelesai={filterMode === "range" ? endDate : startDate}
            defaultJenis={kelompokKeJenisLaporan(kelompokFilter)}
            defaultDivisi={divisionFilter !== "all" ? divisionFilter : ""}
            opsiDivisi={availableDivisions}
          />
        ) : null}

        {/* Filter Global Kelompok Personil */}
        <fieldset
          aria-label="Filter kelompok personil global"
          className="app-group-bar flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-2.5"
        >
          <span className="px-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            Kelompok Personil
          </span>
          <div className="app-segment-track flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-slate-950/60 p-1">
            {KELOMPOK_PERSONIL_FILTER.map((item) => {
              const aktif = kelompokFilter === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={aktif}
                  onClick={() => {
                    setKelompokFilter(item);
                    setDivisionFilter("all");
                    setCurrentPage(1);
                    if (item === "PESERTA_DIDIK") {
                      setLeaderboardSortMode("disiplin");
                    }
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    aktif
                      ? "bg-sky-700 text-on-accent shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {KELOMPOK_PERSONIL_LABELS[item]}
                </button>
              );
            })}
          </div>
        </fieldset>

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-400/25 bg-rose-400/10 p-4 text-sm text-rose-100"
          >
            <p className="font-bold">Dashboard gagal dimuat</p>
            <p className="mt-1 text-xs text-rose-200">{loadError}</p>
          </div>
        )}

        <PerluPerhatianCard />

        {/* 4 Metric Cards with 3D Tilt */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <FadeIn className="h-full" delaySeconds={0}>
            <TiltCard maxTilt={8} className="h-full">
              <SpotlightCard>
                <div
                  data-tone={nadaStat(metrics?.totalKaryawan, "sky")}
                  className="stat-card h-full rounded-3xl p-5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                      Total{" "}
                      {kelompokFilter === "SEMUA"
                        ? "Personil"
                        : KELOMPOK_PERSONIL_LABELS[kelompokFilter]}{" "}
                      Aktif
                    </span>
                    <Icon
                      name="users"
                      className="stat-card-icon size-4 shrink-0"
                    />
                  </div>
                  <div className="stat-card-value text-2xl font-black">
                    {metricsPending ? (
                      <Skeleton className="h-7 w-28" />
                    ) : (
                      <AnimatedCounter
                        suffix=" Orang"
                        value={metrics?.totalKaryawan ?? 0}
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Terdaftar di Master Data
                  </p>
                </div>
              </SpotlightCard>
            </TiltCard>
          </FadeIn>

          <FadeIn className="h-full" delaySeconds={0.06}>
            <TiltCard maxTilt={8} className="h-full">
              <SpotlightCard>
                <div
                  data-tone={nadaStat(metrics?.hadirHariIni, "emerald")}
                  className="stat-card h-full rounded-3xl p-5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                      Hadir Hari Ini
                    </span>
                    <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-full text-[10px] font-bold">
                      {metrics?.persentaseKehadiran || 0}% Rate
                    </span>
                  </div>
                  <div className="stat-card-value text-2xl font-black">
                    {metricsPending ? (
                      <Skeleton className="h-7 w-28" />
                    ) : (
                      <AnimatedCounter
                        suffix=" Orang"
                        value={metrics?.hadirHariIni ?? 0}
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Status Hadir Berhasil
                  </p>
                </div>
              </SpotlightCard>
            </TiltCard>
          </FadeIn>

          <FadeIn className="h-full" delaySeconds={0.12}>
            <TiltCard maxTilt={8} className="h-full">
              <SpotlightCard>
                <div
                  data-tone={nadaStat(metrics?.terlambatHariIni, "amber")}
                  className="stat-card h-full rounded-3xl p-5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                      Terlambat Hari Ini
                    </span>
                    <Icon
                      name="clock"
                      className="stat-card-icon size-4 shrink-0"
                    />
                  </div>
                  <div className="stat-card-value text-2xl font-black">
                    {metricsPending ? (
                      <Skeleton className="h-7 w-28" />
                    ) : (
                      <AnimatedCounter
                        suffix=" Orang"
                        value={metrics?.terlambatHariIni ?? 0}
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Datang melebihi toleransi
                  </p>
                </div>
              </SpotlightCard>
            </TiltCard>
          </FadeIn>

          <FadeIn className="h-full" delaySeconds={0.18}>
            <TiltCard maxTilt={8} className="h-full">
              <SpotlightCard>
                <div
                  data-tone={
                    (metrics?.alfaHariIni ?? 0) > 0
                      ? "rose"
                      : (metrics?.sakitIzinHariIni ?? 0) > 0
                        ? "amber"
                        : "clean"
                  }
                  className="stat-card h-full rounded-3xl p-5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="stat-card-label text-xs font-bold uppercase tracking-wider">
                      Alfa / Tidak Hadir
                    </span>
                    <Icon
                      name="alert"
                      className="stat-card-icon size-4 shrink-0"
                    />
                  </div>
                  <div className="stat-card-value text-2xl font-black">
                    {metricsPending ? (
                      <Skeleton className="h-7 w-28" />
                    ) : (
                      <AnimatedCounter
                        suffix=" Orang"
                        value={metrics?.alfaHariIni ?? 0}
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Sakit/Izin: {metrics?.sakitIzinHariIni || 0} Orang
                  </p>
                </div>
              </SpotlightCard>
            </TiltCard>
          </FadeIn>
        </div>

        {/* Visual Analytics Overview: 3D Gauge & Weekly Trend */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: 3D Donut Gauge */}
          <div className="lg:col-span-4 flex flex-col justify-between rounded-3xl border border-white/10 bg-slate-900/80 p-5 shadow-xl">
            <div className="border-b border-white/5 pb-3">
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-sky-400">
                Visualisasi Presensi
              </span>
              <h3 className="text-base font-black text-white">
                Proporsi Kehadiran Hari Ini
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Rasio kehadiran tepat waktu, keterlambatan, dan ketidakhadiran.
              </p>
            </div>

            <div className="py-2">
              <AttendanceGaugeGate
                hadir={metrics?.hadirHariIni ?? 0}
                terlambat={metrics?.terlambatHariIni ?? 0}
                sakitIzin={metrics?.sakitIzinHariIni ?? 0}
                alfa={metrics?.alfaHariIni ?? 0}
                total={metrics?.totalKaryawan ?? 1}
                persentase={metrics?.persentaseKehadiran ?? 0}
                subjectLabel={
                  kelompokFilter === "SEMUA"
                    ? "Personil"
                    : KELOMPOK_PERSONIL_LABELS[kelompokFilter]
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono border-t border-white/5 pt-3">
              <div className="flex items-center gap-1.5 text-emerald-400">
                <span className="size-2 rounded-full bg-(--chart-tepat)" />
                <span>
                  Tepat Waktu:{" "}
                  {Math.max(
                    0,
                    (metrics?.hadirHariIni ?? 0) -
                      (metrics?.terlambatHariIni ?? 0),
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-amber-400">
                <span className="size-2 rounded-full bg-(--chart-telat)" />
                <span>Telat: {metrics?.terlambatHariIni ?? 0}</span>
              </div>
              <div className="flex items-center gap-1.5 text-purple-400">
                <span className="size-2 rounded-full bg-(--chart-izin)" />
                <span>Izin: {metrics?.sakitIzinHariIni ?? 0}</span>
              </div>
              <div className="flex items-center gap-1.5 text-rose-400">
                <span className="size-2 rounded-full bg-(--chart-alfa)" />
                <span>Alfa: {metrics?.alfaHariIni ?? 0}</span>
              </div>
            </div>
          </div>

          {/* Right: Weekly Trend Bars */}
          <div className="lg:col-span-8">
            <AttendanceWeeklyTrend
              tren={trenMingguan}
              totalKaryawan={metrics?.totalKaryawan ?? 1}
              kelompokLabel={KELOMPOK_PERSONIL_LABELS[kelompokFilter]}
            />
          </div>
        </div>

        {/* Tab Navigation & Dynamic Filter Controls Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          {/* shrink-0 di xl: label tab tidak terpotong, bilah tanggal yang membungkus. */}
          <div className="w-full xl:w-auto xl:shrink-0">
            <TabBar
              tabs={[
                {
                  id: "harian",
                  label:
                    filterMode === "single" || startDate === endDate
                      ? `Rekap Kehadiran (${startDate})`
                      : `Rekap Kehadiran (${startDate} s/d ${endDate})`,
                },
                { id: "leaderboard", label: "Papan Peringkat (Leaderboard)" },
              ]}
              value={activeTab}
              onChange={(id) => {
                setActiveTab(id);
                setCurrentPage(1);
              }}
              idPrefix="dashboard"
              ariaLabel="Tampilan laporan kehadiran"
              panelId="panel-dashboard-laporan"
            />
          </div>

          {/* Date Filter Controls Bar */}
          {activeTab === "harian" ? (
            <div className="app-group-bar flex flex-wrap items-center gap-2 bg-slate-900/60 border border-slate-800 p-1.5 rounded-2xl">
              <div className="app-segment-track inline-flex rounded-xl border border-white/10 bg-slate-950/60 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode("single");
                    setEndDate(startDate);
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold transition ${
                    filterMode === "single"
                      ? "bg-sky-700 text-on-accent shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  1 Tanggal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode("range");
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold transition ${
                    filterMode === "range"
                      ? "bg-sky-700 text-on-accent shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Rentang
                </button>
              </div>

              {filterMode === "single" ? (
                <input
                  aria-label="Tanggal filter"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setEndDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-white outline-none focus:border-sky-500"
                />
              ) : (
                <div className="flex items-center gap-1.5 font-mono text-xs">
                  <input
                    aria-label="Tanggal mulai rentang"
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1 text-white outline-none focus:border-sky-500"
                  />
                  <span className="text-slate-400 text-xs font-sans">s/d</span>
                  <input
                    aria-label="Tanggal selesai rentang"
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1 text-white outline-none focus:border-sky-500"
                  />
                </div>
              )}

              {/* Quick Presets */}
              <div className="flex flex-wrap items-center gap-1">
                {DASHBOARD_PRESET_OPTIONS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={activeDatePreset === preset.id}
                    onClick={() => applyDatePreset(preset.id)}
                    className={`px-2 py-1 text-[10px] font-bold rounded-lg border transition ${
                      activeDatePreset === preset.id
                        ? "border-sky-600 bg-sky-700 text-on-accent shadow-sm"
                        : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="app-group-bar flex flex-wrap items-center gap-2 bg-slate-900/60 border border-slate-800 p-1.5 rounded-2xl">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ["thisMonth", "Bulan Ini"],
                    ["last7Days", "7 Hari"],
                    ["range", "Rentang"],
                    ["allTime", "Semua Waktu"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={leaderboardPeriod === id}
                    onClick={() => setLeaderboardPeriod(id)}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition ${
                      leaderboardPeriod === id
                        ? "border-sky-600 bg-sky-700 text-on-accent shadow-sm"
                        : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {leaderboardPeriod === "range" ? (
                <div className="flex items-center gap-1.5 font-mono text-xs">
                  <input
                    aria-label="Tanggal mulai peringkat"
                    type="date"
                    value={lbStartDate}
                    onChange={(e) => setLbStartDate(e.target.value)}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1 text-white outline-none focus:border-sky-500"
                  />
                  <span className="text-slate-400 text-xs font-sans">s/d</span>
                  <input
                    aria-label="Tanggal selesai peringkat"
                    type="date"
                    value={lbEndDate}
                    onChange={(e) => setLbEndDate(e.target.value)}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1 text-white outline-none focus:border-sky-500"
                  />
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Search, Filter & Controls Bar for Tables */}
        {activeTab !== "leaderboard" ? (
          <div className="app-group-bar flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              {/* Search Bar */}
              <div className="relative flex-1 min-w-[200px] max-w-md">
                <input
                  aria-label="Cari personil"
                  type="text"
                  placeholder="Cari nama, ID, atau divisi/kelas..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 pl-8 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-500 font-sans"
                />
                <span className="absolute left-2.5 top-2 text-slate-500">
                  <svg
                    aria-hidden="true"
                    className="size-3.5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <circle cx="11" cy="11" r="8" strokeWidth="2" />
                    <path
                      d="m21 21-4.35-4.35"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1.5 text-xs text-slate-400 hover:text-white"
                  >
                    &times;
                  </button>
                ) : null}
              </div>

              {/* Division Filter */}
              {availableDivisions.length > 0 ? (
                <PilihCari
                  aria-label="Filter divisi"
                  value={divisionFilter}
                  onChange={(e) => {
                    setDivisionFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-sky-500 font-sans cursor-pointer"
                >
                  <option value="all">Semua Divisi / Kelas</option>
                  {availableDivisions.map((div) => (
                    <option key={div} value={div}>
                      {div}
                    </option>
                  ))}
                </PilihCari>
              ) : null}

              {/* Status Filter (Daily only) */}
              {activeTab === "harian" ? (
                <select
                  aria-label="Filter status kehadiran"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 outline-none focus:border-sky-500 font-sans cursor-pointer"
                >
                  <option value="all">Semua Status</option>
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Izin">Izin</option>
                  <option value="Alfa">Alfa</option>
                </select>
              ) : null}
            </div>

            {/* Rows Per Page Selector */}
            <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
              <span>Baris:</span>
              <select
                aria-label="Jumlah baris per halaman"
                value={rowsPerPage}
                onChange={(e) => {
                  setRowsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 outline-none focus:border-sky-500 cursor-pointer"
              >
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={-1}>Semua ({totalItems})</option>
              </select>
            </div>
          </div>
        ) : null}

        {/* Table Data / Leaderboard Container */}
        <div
          id="panel-dashboard-laporan"
          role="tabpanel"
          aria-labelledby={`tab-dashboard-${activeTab}`}
          className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl"
        >
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center space-y-3">
              <div className="w-8 h-8 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-xs text-slate-400 font-mono">
                Memuat laporan data...
              </p>
            </div>
          ) : activeTab === "harian" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 font-mono select-none">
                    {filterMode === "range" && startDate !== endDate ? (
                      <th className="p-4">Tanggal</th>
                    ) : null}
                    <th
                      className="p-4 cursor-pointer hover:text-white transition"
                      onClick={() => handleSort("id")}
                    >
                      <div className="flex items-center gap-1">
                        <span>ID / NIK</span>
                        {sortField === "id" && (
                          <span>{sortOrder === "asc" ? "▲" : "▼"}</span>
                        )}
                      </div>
                    </th>
                    <th
                      className="p-4 cursor-pointer hover:text-white transition"
                      onClick={() => handleSort("nama")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Nama</span>
                        {sortField === "nama" && (
                          <span>{sortOrder === "asc" ? "▲" : "▼"}</span>
                        )}
                      </div>
                    </th>
                    {kelompokFilter === "SEMUA" ? (
                      <th className="p-4">Kategori</th>
                    ) : null}
                    <th
                      className="p-4 cursor-pointer hover:text-white transition"
                      onClick={() => handleSort("divisi")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Divisi / Kelas</span>
                        {sortField === "divisi" && (
                          <span>{sortOrder === "asc" ? "▲" : "▼"}</span>
                        )}
                      </div>
                    </th>
                    <th
                      className="p-4 cursor-pointer hover:text-white transition"
                      onClick={() => handleSort("jam_masuk")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Jam Masuk</span>
                        {sortField === "jam_masuk" && (
                          <span>{sortOrder === "asc" ? "▲" : "▼"}</span>
                        )}
                      </div>
                    </th>
                    <th className="p-4">Jam Pulang</th>
                    <th className="p-4">Status Kehadiran</th>
                    <th
                      className="p-4 cursor-pointer hover:text-white transition"
                      onClick={() => handleSort("menit_terlambat")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Menit Telat</span>
                        {sortField === "menit_terlambat" && (
                          <span>{sortOrder === "asc" ? "▲" : "▼"}</span>
                        )}
                      </div>
                    </th>
                    <th className="p-4">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {paginatedDailyList.length === 0 ? (
                    <tr>
                      <td
                        colSpan={
                          8 +
                          (filterMode === "range" && startDate !== endDate
                            ? 1
                            : 0) +
                          (kelompokFilter === "SEMUA" ? 1 : 0)
                        }
                        className="p-12 text-center text-slate-400 font-sans"
                      >
                        Tidak ada data absensi yang sesuai dengan filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedDailyList.map((row) => (
                      <tr
                        key={String(
                          row.id_absensi ??
                            `${row.id_karyawan}-${row.tanggal || startDate}`,
                        )}
                        className="hover:bg-slate-800/40 transition"
                      >
                        {filterMode === "range" && startDate !== endDate ? (
                          <td className="p-4 text-slate-300">
                            {String(row.tanggal || "-")}
                          </td>
                        ) : null}
                        <td className="p-4 text-sky-400 font-bold">
                          {String(row.id_karyawan)}
                        </td>
                        <td className="p-4 text-white font-semibold">
                          {String(row.nama)}
                        </td>
                        {kelompokFilter === "SEMUA" ? (
                          <td className="p-4">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                row.jenis_personil === "Peserta Didik"
                                  ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                                  : row.jenis_personil === "Guru"
                                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                    : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {String(row.jenis_personil || "Karyawan")}
                            </span>
                          </td>
                        ) : null}
                        <td className="p-4 text-slate-300">
                          {String(row.kelas_divisi || row.divisi || "-")}
                        </td>
                        <td className="p-4 text-slate-300">
                          {String(row.jam_masuk || "-")}
                        </td>
                        <td className="p-4 text-slate-300">
                          {String(row.jam_pulang || "-")}
                        </td>
                        <td className="p-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              row.status_kehadiran === "Hadir"
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                : row.status_kehadiran === "Terlambat"
                                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                  : row.status_kehadiran === "Alfa"
                                    ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                    : "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                            }`}
                          >
                            {String(row.status_kehadiran || "-")}
                          </span>
                        </td>
                        <td className="p-4 text-amber-300 font-bold">
                          {Number(row.menit_terlambat) > 0
                            ? `${row.menit_terlambat} mnt`
                            : "-"}
                        </td>
                        <td className="p-4 text-slate-400">
                          {String(row.keterangan || "-")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6">
              <LeaderboardPodium3D
                topKaryawanList={topKaryawanList}
                kelompok={kelompokFilter}
                sortMode={leaderboardSortMode}
                onSortModeChange={setLeaderboardSortMode}
              />
            </div>
          )}

          {/* Pagination Footer */}
          {activeTab !== "leaderboard" && totalPages > 1 ? (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/80 p-4 font-mono text-xs text-slate-400">
              <div>
                Menampilkan{" "}
                <span className="font-bold text-white">
                  {(currentPage - 1) * effectiveRowsPerPage + 1}
                </span>{" "}
                -{" "}
                <span className="font-bold text-white">
                  {Math.min(currentPage * effectiveRowsPerPage, totalItems)}
                </span>{" "}
                dari <span className="font-bold text-white">{totalItems}</span>{" "}
                data
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() =>
                    setCurrentPage((prev) => Math.max(1, prev - 1))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-slate-300 transition hover:bg-slate-800 disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <span className="px-2 font-bold text-sky-400">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() =>
                    setCurrentPage((prev) => Math.min(totalPages, prev + 1))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-slate-300 transition hover:bg-slate-800 disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
}
