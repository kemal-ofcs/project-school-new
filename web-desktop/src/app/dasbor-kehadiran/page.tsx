"use client";

import Link from "next/link";
import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { TabBar } from "@/components/ui/TabBar";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type AttendanceDashboardCategoryMetrics,
  type AttendanceDashboardMetrics,
  getAttendanceDashboardMetrics,
} from "@/lib/gateways/attendance-dashboard";
import { subscribeSyncCompleted, syncNow } from "@/lib/gateways/sync-status";
import {
  getDateRangeForPreset,
  resolveActiveDatePreset,
} from "@/lib/utils/date-presets";
import { nadaStat, type StatTone } from "@/lib/utils/stat-card";

type TabKey = "overview" | "teachers" | "classes" | "anomalies";
type StaffFilter = "ALL" | "Guru" | "Karyawan";
type AuditPreset = "today" | "last7Days" | "thisMonth";

const AUDIT_PRESETS: readonly AuditPreset[] = [
  "today",
  "last7Days",
  "thisMonth",
];

const AUDIT_PRESET_OPTIONS: readonly { id: AuditPreset; label: string }[] = [
  { id: "today", label: "Hari Ini" },
  { id: "last7Days", label: "7 Hari" },
  { id: "thisMonth", label: "Bulan Ini" },
];

function emptyCategory(): AttendanceDashboardCategoryMetrics {
  return {
    total: 0,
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

function KartuRingkasan({
  judul,
  subjudul,
  data,
  isRentang,
  accentClass,
  barClass,
  icon,
}: {
  judul: string;
  subjudul: string;
  data: AttendanceDashboardCategoryMetrics;
  isRentang: boolean;
  accentClass: string;
  barClass: string;
  icon: "users" | "user" | "tools";
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 backdrop-blur shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accentClass}`}
          >
            <Icon name={icon} className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-100 truncate">
              {judul}
            </h3>
            <p className="text-xs text-slate-400 truncate">
              {subjudul}
              {isRentang
                ? ` • ${data.hadir}/${data.hari_wajib} hari-wajib`
                : ""}
            </p>
          </div>
        </div>
        <div className="text-right shrink-0 pl-2">
          <span className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
            {data.persentase}%
          </span>
          <p className="text-[11px] text-slate-400">Tingkat Hadir</p>
        </div>
      </div>

      <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full rounded-full transition-all duration-500 ${barClass}`}
          style={{
            width: `${Math.min(100, Math.max(0, data.persentase))}%`,
          }}
        />
      </div>

      <div className="mt-5 grid grid-cols-3 gap-2.5 text-left sm:grid-cols-6">
        {(
          [
            ["Hadir", data.hadir, "emerald"],
            ["Terlambat", data.terlambat, "amber"],
            ["Sakit", data.sakit, "cyan"],
            ["Izin", data.izin, "sky"],
            ["Dispen", data.dispen, "violet"],
            ["Alfa", data.alfa, "rose"],
          ] as [string, number, Exclude<StatTone, "clean">][]
        ).map(([label, nilai, nada]) => (
          <div
            key={label}
            data-tone={nadaStat(nilai, nada)}
            className="stat-card rounded-xl p-2.5"
          >
            <p className="stat-card-label text-[11px] font-semibold">{label}</p>
            <p className="stat-card-value mt-0.5 text-lg font-black">{nilai}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DasborKehadiranPage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const todayStr = formatTanggalOperasional(new Date());

  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [filterMode, setFilterMode] = useState<"single" | "range">("single");
  const [startDate, setStartDate] = useState(() => todayStr);
  const [endDate, setEndDate] = useState(() => todayStr);
  const [staffFilter, setStaffFilter] = useState<StaffFilter>("ALL");

  const loadSeqRef = useRef(0);
  const canAccess = canAccessArea(user, "dasbor_kehadiran");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<AttendanceDashboardMetrics | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    message: string;
  } | null>(null);

  const activePreset = resolveActiveDatePreset(
    AUDIT_PRESETS,
    startDate,
    filterMode === "single" ? startDate : endDate,
    todayStr,
  );

  const applyPreset = (preset: AuditPreset) => {
    const r = getDateRangeForPreset(preset, todayStr);
    setStartDate(r.start);
    setEndDate(r.end);
    setFilterMode(preset === "today" ? "single" : "range");
  };

  const loadMetrics = useCallback(async (): Promise<boolean> => {
    if (filterMode === "range" && (!startDate || !endDate)) return false;
    if (filterMode === "range" && startDate > endDate) {
      setFeedback({
        tone: "warning",
        message: "Tanggal selesai tidak boleh sebelum tanggal mulai.",
      });
      return false;
    }
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const res = await getAttendanceDashboardMetrics(
        filterMode === "range"
          ? { tanggal_mulai: startDate, tanggal_selesai: endDate }
          : { tanggal: startDate },
      );
      if (seq !== loadSeqRef.current) return false;
      setData(res);
      return true;
    } catch (err) {
      if (seq !== loadSeqRef.current) return false;
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memuat data dasbor audit kehadiran.",
      });
      return false;
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [filterMode, startDate, endDate]);

  useEffect(() => {
    if (!authLoading && isAuthenticated && canAccess) {
      void loadMetrics();
    }
  }, [authLoading, isAuthenticated, canAccess, loadMetrics]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      if (!authLoading && isAuthenticated && canAccess) {
        void loadMetrics();
      }
    });
  }, [authLoading, isAuthenticated, canAccess, loadMetrics]);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      await syncNow();
    } catch {
      // Abaikan error sync, tetap muat data lokal
    }
    const ok = await loadMetrics();
    if (ok) {
      setFeedback({
        tone: "success",
        message:
          "Data dasbor kehadiran berhasil disinkronkan dan dimuat ulang.",
      });
    }
  };

  const filteredStaff = useMemo(() => {
    const list = data?.rekapGuru ?? [];
    if (staffFilter === "ALL") return list;
    return list.filter((item) => item.jenis_personil === staffFilter);
  }, [data?.rekapGuru, staffFilter]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-100 font-sans">
        <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!isAuthenticated) redirect("/login");
  if (!canAccess) redirect("/forbidden");

  const isRentang = Boolean(data?.is_rentang);
  const siswa = data?.siswa ?? emptyCategory();
  const guru = data?.guru ?? emptyCategory();
  const karyawan = data?.karyawan ?? emptyCategory();
  const periodeLabel =
    data?.is_rentang && data.tanggal_mulai !== data.tanggal_selesai
      ? `${data.tanggal_mulai} s/d ${data.tanggal_selesai} (${data.jumlah_hari} hari)`
      : startDate;

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="DASBOR"
          title="Live Pantau & Audit Kehadiran KBM"
          description="Pemantauan harian maupun rentang tanggal untuk Peserta Didik, Guru, Karyawan, dan anomali bolos."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="app-segment-track inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode("single");
                    setEndDate(startDate);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 font-bold transition ${
                    filterMode === "single"
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  1 Tanggal
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("range")}
                  className={`rounded-lg px-2.5 py-1.5 font-bold transition ${
                    filterMode === "range"
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Rentang
                </button>
              </div>

              {filterMode === "single" ? (
                <input
                  aria-label="Tanggal dasbor kehadiran"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setEndDate(e.target.value);
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-100 shadow-inner transition focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              ) : (
                <div className="flex items-center gap-1.5 text-xs">
                  <input
                    aria-label="Tanggal mulai audit kehadiran"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="rounded-xl border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                  <span className="text-slate-400">s/d</span>
                  <input
                    aria-label="Tanggal selesai audit kehadiran"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="rounded-xl border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center gap-1">
                {AUDIT_PRESET_OPTIONS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={activePreset === preset.id}
                    onClick={() => applyPreset(preset.id)}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold transition ${
                      activePreset === preset.id
                        ? "border-sky-600 bg-sky-700 text-on-accent"
                        : "border-slate-700 bg-slate-900/70 text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/90 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white disabled:opacity-50"
              >
                <Icon
                  name="refresh"
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span>Muat Ulang</span>
              </button>
            </div>
          }
        />

        {feedback ? (
          <FeedbackBanner
            tone={feedback.tone}
            onDismiss={() => setFeedback(null)}
          >
            {feedback.message}
          </FeedbackBanner>
        ) : null}

        <TabBar
          ariaLabel="Bagian dasbor kehadiran sekolah"
          idPrefix="dasbor-kehadiran"
          panelId="panel-dasbor-kehadiran"
          value={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: "overview", label: "Ringkasan Eksekutif" },
            {
              id: "teachers",
              label: `Guru & Karyawan (${guru.total + karyawan.total})`,
            },
            {
              id: "classes",
              label: `Kehadiran per Kelas (${data?.rekapRombel?.length || 0} Rombel)`,
            },
            {
              id: "anomalies",
              label: "Deteksi Anomali",
              badge:
                (data?.anomaliBolos || 0) > 0 ? (
                  <span className="rounded-full bg-rose-700 px-2 py-0.5 text-xs font-semibold text-on-accent">
                    {data?.anomaliBolos}
                  </span>
                ) : undefined,
            },
          ]}
        />

        {/* Tab 1: Ringkasan Eksekutif */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              <KartuRingkasan
                judul="Peserta Didik"
                subjudul={`${siswa.total} siswa aktif`}
                data={siswa}
                isRentang={isRentang}
                accentClass="bg-blue-500/10 text-blue-400"
                barClass="bg-gradient-to-r from-blue-600 to-indigo-500"
                icon="users"
              />
              <KartuRingkasan
                judul="Guru"
                subjudul={`${guru.total} guru aktif`}
                data={guru}
                isRentang={isRentang}
                accentClass="bg-emerald-500/10 text-emerald-400"
                barClass="bg-gradient-to-r from-emerald-600 to-teal-500"
                icon="user"
              />
              <KartuRingkasan
                judul="Karyawan"
                subjudul={`${karyawan.total} karyawan aktif`}
                data={karyawan}
                isRentang={isRentang}
                accentClass="bg-amber-500/10 text-amber-400"
                barClass="bg-gradient-to-r from-amber-500 to-orange-500"
                icon="tools"
              />
            </div>

            {(data?.anomaliBolos || 0) > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-rose-200">
                <div className="flex items-center gap-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400">
                    <Icon name="alert" className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-rose-100">
                      Terdeteksi {data?.anomaliBolos} Kasus Anomali Bolos (
                      {data?.anomaliBolosSiswaUnik ?? 0} Siswa Unik)
                    </h4>
                    <p className="text-xs text-rose-300">
                      Siswa tercatat scan masuk gerbang sekolah, namun ditandai
                      Alfa pada presensi mata pelajaran kelas.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("anomalies")}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-on-accent transition hover:bg-rose-500"
                >
                  Lihat Rincian
                </button>
              </div>
            ) : null}
          </div>
        )}

        {/* Tab 2: Guru & Karyawan */}
        {activeTab === "teachers" && (
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  Daftar Presensi Guru & Karyawan
                </h3>
                <p className="text-xs text-slate-400">
                  {isRentang
                    ? `Akumulasi kehadiran periode ${periodeLabel}`
                    : `Rekam jejak scan masuk dan pulang untuk tanggal ${periodeLabel}`}
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-0.5 text-xs">
                {(
                  [
                    ["ALL", "Semua"],
                    ["Guru", "Guru"],
                    ["Karyawan", "Karyawan"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={staffFilter === id}
                    onClick={() => setStaffFilter(id)}
                    className={`rounded-lg px-3 py-1 font-bold transition ${
                      staffFilter === id
                        ? "bg-sky-700 text-on-accent"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-xs font-medium uppercase text-slate-400">
                  {isRentang ? (
                    <tr>
                      <th className="px-5 py-3">Nama Lengkap</th>
                      <th className="px-5 py-3">Kategori</th>
                      <th className="px-5 py-3">Jabatan</th>
                      <th className="px-5 py-3 text-center">Hadir / Wajib</th>
                      <th className="px-5 py-3 text-center">Telat</th>
                      <th className="px-5 py-3 text-center">Sakit</th>
                      <th className="px-5 py-3 text-center">Izin / Dispen</th>
                      <th className="px-5 py-3 text-center">Alfa</th>
                      <th className="px-5 py-3">% Hadir</th>
                    </tr>
                  ) : (
                    <tr>
                      <th className="px-5 py-3">Nama Lengkap</th>
                      <th className="px-5 py-3">Kategori</th>
                      <th className="px-5 py-3">Jabatan / Peran</th>
                      <th className="px-5 py-3">Jam Masuk</th>
                      <th className="px-5 py-3">Jam Pulang</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Terlambat</th>
                    </tr>
                  )}
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredStaff.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isRentang ? 9 : 7}
                        className="py-8 text-center text-sm text-slate-500"
                      >
                        Tidak ada data guru atau karyawan aktif yang sesuai
                        filter.
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((item) => (
                      <tr
                        key={item.id_karyawan}
                        className="hover:bg-slate-800/30 transition"
                      >
                        <td className="px-5 py-3.5 font-medium text-slate-200">
                          {item.nama_lengkap}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              item.jenis_personil === "Guru"
                                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {item.jenis_personil}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-400">
                          {item.jabatan}
                        </td>
                        {isRentang ? (
                          <>
                            <td className="px-5 py-3.5 text-center font-mono text-xs font-semibold text-emerald-400">
                              {item.hadir} / {item.hari_wajib}
                            </td>
                            <td className="px-5 py-3.5 text-center font-mono text-xs text-amber-400">
                              {item.terlambat}x ({item.menit_terlambat} mnt)
                            </td>
                            <td className="px-5 py-3.5 text-center font-mono text-xs text-cyan-400">
                              {item.sakit}
                            </td>
                            <td className="px-5 py-3.5 text-center font-mono text-xs text-sky-400">
                              {item.izin + item.dispen}
                            </td>
                            <td className="px-5 py-3.5 text-center font-mono text-xs text-rose-400">
                              {item.alfa}
                            </td>
                            <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-100">
                              {item.persentase}%
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-5 py-3.5 font-mono text-xs">
                              {item.jam_masuk ? item.jam_masuk : "-"}
                            </td>
                            <td className="px-5 py-3.5 font-mono text-xs">
                              {item.jam_pulang ? item.jam_pulang : "-"}
                            </td>
                            <td className="px-5 py-3.5">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                  item.status_kehadiran === "Hadir"
                                    ? "bg-emerald-500/10 text-emerald-400"
                                    : item.status_kehadiran === "Sakit"
                                      ? "bg-cyan-500/10 text-cyan-400"
                                      : item.status_kehadiran === "Izin"
                                        ? "bg-indigo-500/10 text-indigo-400"
                                        : item.status_kehadiran === "Dispen"
                                          ? "bg-purple-500/10 text-purple-400"
                                          : item.status_kehadiran === "Alfa"
                                            ? "bg-rose-500/10 text-rose-400"
                                            : "bg-slate-800 text-slate-400"
                                }`}
                              >
                                {item.status_kehadiran}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-xs">
                              {item.menit_terlambat > 0 ? (
                                <span className="text-amber-400 font-semibold">
                                  {item.menit_terlambat} mnt
                                </span>
                              ) : (
                                <span className="text-slate-500">
                                  Tepat Waktu
                                </span>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Kehadiran per Kelas (Rombel) */}
        {activeTab === "classes" && (
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 shadow-sm">
            <div className="border-b border-slate-800 p-4">
              <h3 className="text-base font-semibold text-slate-100">
                Rekapitulasi Kehadiran per Rombongan Belajar
              </h3>
              <p className="text-xs text-slate-400">
                Tingkat kehadiran siswa per kelas untuk {periodeLabel}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-xs font-medium uppercase text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Nama Kelas / Rombel</th>
                    <th className="px-5 py-3 text-center">Total Siswa</th>
                    <th className="px-5 py-3 text-center">
                      {isRentang ? "Hadir / Wajib" : "Hadir"}
                    </th>
                    <th className="px-5 py-3 text-center">Sakit / Izin</th>
                    <th className="px-5 py-3 text-center">Alfa</th>
                    <th className="px-5 py-3">Persentase</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(data?.rekapRombel || []).length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-sm text-slate-500"
                      >
                        Tidak ada rombongan belajar terdaftar.
                      </td>
                    </tr>
                  ) : (
                    data?.rekapRombel.map((item) => (
                      <tr
                        key={item.id_rombel}
                        className="hover:bg-slate-800/30 transition"
                      >
                        <td className="px-5 py-3.5 font-medium text-slate-200">
                          {item.nama_rombel}
                        </td>
                        <td className="px-5 py-3.5 text-center font-semibold text-slate-300">
                          {item.total_siswa}
                        </td>
                        <td className="px-5 py-3.5 text-center text-emerald-400 font-semibold font-mono text-xs">
                          {isRentang
                            ? `${item.hadir} / ${item.hari_wajib}`
                            : item.hadir}
                        </td>
                        <td className="px-5 py-3.5 text-center text-indigo-400">
                          {item.sakit_izin}
                        </td>
                        <td className="px-5 py-3.5 text-center text-rose-400 font-semibold">
                          {item.alfa}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-800">
                              <div
                                className="h-full rounded-full bg-indigo-500"
                                style={{
                                  width: `${Math.min(100, Math.max(0, item.persentase))}%`,
                                }}
                              />
                            </div>
                            <span className="text-xs font-bold text-slate-200">
                              {item.persentase}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 4: Deteksi Anomali */}
        {activeTab === "anomalies" && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-400">
                    <Icon name="alert" className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-100">
                      Audit Anomali & Rekonsiliasi Kehadiran
                    </h3>
                    <p className="text-xs text-slate-400">
                      Periode {periodeLabel} — scan gerbang masuk vs presensi
                      jam pelajaran Alfa.
                    </p>
                  </div>
                </div>
                {canAccessArea(user, "presensi_kelas") ? (
                  <Link
                    href="/presensi-kelas"
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-on-accent transition hover:bg-indigo-500"
                  >
                    <Icon name="chevron-right" className="h-4 w-4" />
                    <span>Buka Modul Rekonsiliasi</span>
                  </Link>
                ) : null}
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-200">
                      Total Kasus Bolos (Siswa × Tanggal)
                    </h4>
                    <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-xs font-bold text-rose-400">
                      {data?.anomaliBolos || 0} Kasus
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    {data?.anomaliBolosSiswaUnik || 0} siswa unik terdeteksi
                    scan gerbang tetapi ditandai Alfa di jam pelajaran.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-200">
                      Tindak Lanjut Wali & BK
                    </h4>
                    <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-xs font-bold text-indigo-400">
                      Tersedia
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                    Kasus yang telah diverifikasi dapat diteruskan ke notifikasi
                    WhatsApp wali murid atau dicatat dalam Bimbingan Konseling.
                  </p>
                </div>
              </div>

              <div className="mt-6 overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="border-b border-slate-800 bg-slate-950/60 font-medium uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Tanggal</th>
                      <th className="px-4 py-3">Nama Siswa</th>
                      <th className="px-4 py-3">Kelas / Rombel</th>
                      <th className="px-4 py-3">Jam Masuk Gerbang</th>
                      <th className="px-4 py-3">Mapel Alfa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {(data?.daftarAnomaliBolos || []).length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-8 text-center text-slate-500"
                        >
                          Tidak ada kasus anomali bolos pada periode ini.
                        </td>
                      </tr>
                    ) : (
                      data?.daftarAnomaliBolos.map((row) => (
                        <tr
                          key={`${row.tanggal}-${row.id_siswa}`}
                          className="hover:bg-slate-800/30"
                        >
                          <td className="px-4 py-3 font-mono text-slate-300">
                            {row.tanggal}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-100">
                            {row.nama_siswa}
                          </td>
                          <td className="px-4 py-3 text-slate-300">
                            {row.nama_rombel}
                          </td>
                          <td className="px-4 py-3 font-mono text-emerald-400">
                            {row.jam_masuk_gerbang || "-"}
                          </td>
                          <td className="px-4 py-3 text-rose-300">
                            {row.mapel_alfa}{" "}
                            <span className="text-slate-500">
                              ({row.jumlah_mapel_alfa} sesi)
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
