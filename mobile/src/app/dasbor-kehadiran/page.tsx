"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MobileAppShell } from "@/components/MobileAppShell";
import { StatTile } from "@/components/ui/StatTile";
import { canAccessArea } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type AttendanceDashboardCategoryMetrics,
  type AttendanceDashboardMetrics,
  getAttendanceDashboardMetrics,
} from "@/lib/gateways/attendance-dashboard";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import {
  getDateRangeForPreset,
  getOperationalToday,
} from "@/lib/utils/date-presets";

type StaffFilter = "ALL" | "Guru" | "Karyawan";

function formatTanggalPanjang(value: string) {
  if (!value) return "-";
  try {
    const [y, m, d] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(y, (m ?? 1) - 1, d));
  } catch {
    return value;
  }
}

function toneKehadiran(persentase: number) {
  if (persentase >= 90) return "text-emerald-400";
  if (persentase >= 75) return "text-amber-400";
  return "text-rose-400";
}

function KartuKategori({
  judul,
  data,
  isRentang,
}: {
  judul: string;
  data: AttendanceDashboardCategoryMetrics;
  isRentang: boolean;
}) {
  return (
    <div className="rounded-3xl border border-white/10 bg-slate-900/80 p-4 backdrop-blur-md">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-bold text-white">{judul}</h2>
        <div className="text-right">
          <div
            className={`text-2xl font-black ${toneKehadiran(data.persentase)}`}
          >
            {data.persentase}%
          </div>
          <div className="text-[10px] text-slate-400">
            {isRentang
              ? `${data.hadir} dari ${data.hari_wajib} hari-wajib`
              : `${data.hadir} dari ${data.total} hadir`}
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <StatTile label="Terlambat" value={data.terlambat} activeTone="amber" />
        <StatTile label="Sakit" value={data.sakit} activeTone="cyan" />
        <StatTile label="Izin" value={data.izin} activeTone="sky" />
        <StatTile label="Dispen" value={data.dispen} activeTone="violet" />
        <StatTile label="Alfa" value={data.alfa} activeTone="rose" />
        <StatTile label="Total" value={data.total} activeTone="sky" />
      </div>
    </div>
  );
}

export default function DasborKehadiranMobilePage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canView = canAccessArea(user, "dasbor_kehadiran");

  const [mode, setMode] = useState<"single" | "range">("single");
  const [tanggal, setTanggal] = useState(() => getOperationalToday());
  const [tanggalSelesai, setTanggalSelesai] = useState(() =>
    getOperationalToday(),
  );
  const [staffFilter, setStaffFilter] = useState<StaffFilter>("ALL");
  const [data, setData] = useState<AttendanceDashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (!canView) {
      router.replace("/dashboard");
    }
  }, [authLoading, isAuthenticated, canView, router]);

  const loadData = useCallback(
    async (override?: {
      mode?: "single" | "range";
      start?: string;
      end?: string;
    }) => {
      const m = override?.mode ?? mode;
      const s = override?.start ?? tanggal;
      const e = override?.end ?? tanggalSelesai;
      if (m === "range" && s && e && s > e) {
        setError("Tanggal selesai tidak boleh sebelum tanggal mulai.");
        return;
      }
      const seq = ++loadSeqRef.current;
      setLoading(true);
      try {
        const hasil = await getAttendanceDashboardMetrics(
          m === "range"
            ? { tanggal_mulai: s, tanggal_selesai: e }
            : { tanggal: s || undefined },
        );
        if (seq !== loadSeqRef.current) return;
        setData(hasil);
        setError(null);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(
          err instanceof Error
            ? err.message
            : "Gagal memuat dasbor audit kehadiran.",
        );
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [mode, tanggal, tanggalSelesai],
  );

  useEffect(() => {
    if (authLoading || !isAuthenticated || !canView) return;
    void loadData();
  }, [authLoading, isAuthenticated, canView, loadData]);

  useEffect(() => {
    if (!isAuthenticated || !canView) return;
    return subscribeSyncCompleted(() => {
      void loadData();
    });
  }, [isAuthenticated, canView, loadData]);

  const applyPreset = (preset: "today" | "last7Days" | "thisMonth") => {
    triggerHaptic("light");
    const r = getDateRangeForPreset(preset, getOperationalToday());
    const nextMode = preset === "today" ? "single" : "range";
    setMode(nextMode);
    setTanggal(r.start);
    setTanggalSelesai(r.end);
    void loadData({ mode: nextMode, start: r.start, end: r.end });
  };

  const filteredStaff = useMemo(() => {
    const list = data?.rekapGuru ?? [];
    if (staffFilter === "ALL") return list;
    return list.filter((g) => g.jenis_personil === staffFilter);
  }, [data?.rekapGuru, staffFilter]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
        Memeriksa sesi...
      </div>
    );
  }
  if (!isAuthenticated || !canView) {
    return null;
  }

  const isRentang = Boolean(data?.is_rentang);

  return (
    <MobileAppShell>
      <div className="flex flex-col gap-4 pb-16 text-slate-100">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              router.push("/operasional-hub");
            }}
            aria-label="Kembali ke Pusat Operasional"
            className="grid size-9 place-items-center rounded-2xl bg-white/5 text-slate-300 transition hover:bg-white/10 active:scale-95"
          >
            <svg
              className="size-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <title>Kembali</title>
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-black text-white">Dasbor Kehadiran</h1>
            <p className="truncate text-[11px] text-slate-400">
              {isRentang
                ? `${data?.tanggal_mulai} s/d ${data?.tanggal_selesai} (${data?.jumlah_hari} hari)`
                : formatTanggalPanjang(data?.tanggal ?? tanggal)}
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-3xl border border-white/10 bg-slate-900/80 p-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setMode("single");
                setTanggalSelesai(tanggal);
              }}
              className={`min-h-8 rounded-lg font-bold transition ${
                mode === "single"
                  ? "bg-sky-700 text-on-accent"
                  : "text-slate-400"
              }`}
            >
              1 Tanggal
            </button>
            <button
              type="button"
              onClick={() => setMode("range")}
              className={`min-h-8 rounded-lg font-bold transition ${
                mode === "range"
                  ? "bg-sky-700 text-on-accent"
                  : "text-slate-400"
              }`}
            >
              Rentang
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(
              [
                ["today", "Hari Ini"],
                ["last7Days", "7 Hari"],
                ["thisMonth", "Bulan Ini"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                className="min-h-8 rounded-lg border border-white/10 bg-white/5 text-[11px] font-bold text-slate-200 active:scale-95"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="tanggal-dasbor"
              aria-label="Tanggal mulai dasbor"
              type="date"
              value={tanggal}
              onChange={(event) => setTanggal(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
            />
            {mode === "range" ? (
              <input
                aria-label="Tanggal selesai dasbor"
                type="date"
                value={tanggalSelesai}
                onChange={(event) => setTanggalSelesai(event.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
              />
            ) : null}
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                void loadData();
              }}
              className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-black text-on-accent transition hover:bg-indigo-400 active:scale-95"
            >
              Muat
            </button>
          </div>
        </div>

        {error ? (
          <div className="rounded-2xl border border-rose-400/30 bg-rose-400/10 p-3 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="grid place-items-center py-16">
            <div className="size-8 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
          </div>
        ) : data ? (
          <>
            <KartuKategori
              judul="Peserta Didik"
              data={data.siswa}
              isRentang={isRentang}
            />
            <KartuKategori
              judul="Guru"
              data={data.guru}
              isRentang={isRentang}
            />
            <KartuKategori
              judul="Karyawan"
              data={data.karyawan}
              isRentang={isRentang}
            />

            {data.anomaliBolos > 0 ? (
              <div className="rounded-3xl border border-rose-400/30 bg-rose-400/10 p-4 space-y-2">
                <div className="text-sm font-bold text-rose-200">
                  {data.anomaliBolos} kasus anomali bolos (
                  {data.anomaliBolosSiswaUnik} siswa unik)
                </div>
                <p className="text-[11px] leading-relaxed text-rose-200/80">
                  Tercatat masuk gerbang tetapi ditandai Alfa pada presensi mata
                  pelajaran.
                </p>
                {data.daftarAnomaliBolos.length > 0 ? (
                  <ul className="space-y-1.5 pt-1">
                    {data.daftarAnomaliBolos.slice(0, 15).map((row) => (
                      <li
                        key={`${row.tanggal}-${row.id_siswa}`}
                        className="rounded-xl border border-rose-400/20 bg-slate-950/50 px-3 py-2 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white truncate">
                            {row.nama_siswa}
                          </span>
                          <span className="font-mono text-rose-300 shrink-0">
                            {row.tanggal}
                          </span>
                        </div>
                        <div className="text-slate-400">
                          {row.nama_rombel} · masuk{" "}
                          {row.jam_masuk_gerbang || "-"} · {row.mapel_alfa}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <div className="rounded-3xl border border-white/10 bg-slate-900/80 p-4">
              <h2 className="text-sm font-bold text-white">Rekap per Rombel</h2>
              {data.rekapRombel.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  Belum ada rombongan belajar terdaftar.
                </p>
              ) : (
                <ul className="mt-3 flex flex-col gap-2">
                  {data.rekapRombel.map((rombel) => (
                    <li
                      key={rombel.id_rombel}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-white">
                          {rombel.nama_rombel}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {isRentang
                            ? `${rombel.hadir}/${rombel.hari_wajib} hari-wajib`
                            : `${rombel.hadir}/${rombel.total_siswa} hadir`}{" "}
                          · {rombel.sakit_izin} izin/sakit · {rombel.alfa} alfa
                        </div>
                      </div>
                      <div
                        className={`shrink-0 text-lg font-black ${toneKehadiran(rombel.persentase)}`}
                      >
                        {rombel.persentase}%
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-3xl border border-white/10 bg-slate-900/80 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">
                  Guru & Karyawan
                </h2>
                <div className="inline-flex rounded-lg border border-white/10 bg-slate-950/70 p-0.5 text-[10px]">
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
                      onClick={() => setStaffFilter(id)}
                      className={`rounded-md px-2 py-1 font-bold ${
                        staffFilter === id
                          ? "bg-sky-700 text-on-accent"
                          : "text-slate-400"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {filteredStaff.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Belum ada data guru atau karyawan sesuai filter.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {filteredStaff.map((item) => (
                    <li
                      key={item.id_karyawan}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-white">
                          {item.nama_lengkap}
                        </div>
                        <div className="truncate text-[10px] text-slate-400">
                          {item.jenis_personil} · {item.jabatan}
                          {!isRentang && item.jam_masuk
                            ? ` · masuk ${item.jam_masuk}`
                            : ""}
                          {isRentang
                            ? ` · ${item.hadir}/${item.hari_wajib} hadir · ${item.alfa} alfa`
                            : ""}
                          {item.menit_terlambat > 0
                            ? ` · telat ${item.menit_terlambat} mnt`
                            : ""}
                        </div>
                      </div>
                      {isRentang ? (
                        <span
                          className={`shrink-0 text-sm font-black ${toneKehadiran(item.persentase)}`}
                        >
                          {item.persentase}%
                        </span>
                      ) : (
                        <span
                          className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-black ${
                            item.status_kehadiran === "Belum Hadir"
                              ? "bg-slate-800 text-slate-400"
                              : item.status_kehadiran === "Alfa"
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-emerald-500/20 text-emerald-300"
                          }`}
                        >
                          {item.status_kehadiran}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </div>
    </MobileAppShell>
  );
}
