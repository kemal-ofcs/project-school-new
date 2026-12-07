"use client";

import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon, type IconName } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { canAccessArea } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getAuditKualitasAbsensi,
  type HasilAuditAbsensi,
  type KeparahanTemuan,
} from "@/lib/gateways/attendance-audit";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { useHydrated } from "@/lib/hooks/useHydrated";
import { nadaStat, type StatTone } from "@/lib/utils/stat-card";

type FilterKeparahan = "semua" | KeparahanTemuan;

const KEPARAHAN_TONE: Record<
  KeparahanTemuan,
  "danger" | "warning" | "info" | "neutral"
> = {
  tinggi: "danger",
  sedang: "warning",
  rendah: "info",
  info: "neutral",
};

const KEPARAHAN_LABEL: Record<KeparahanTemuan, string> = {
  tinggi: "Perlu Tindakan",
  sedang: "Perlu Dicek",
  rendah: "Catatan",
  info: "Informasi",
};

const FILTER_OPTIONS: Array<{ value: FilterKeparahan; label: string }> = [
  { value: "semua", label: "Semua" },
  { value: "tinggi", label: "Perlu Tindakan" },
  { value: "sedang", label: "Perlu Dicek" },
  { value: "rendah", label: "Catatan" },
  { value: "info", label: "Informasi" },
];

function formatTanggalPanjang(value: string) {
  if (!value) return "-";
  try {
    const [y, m, d] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(y, m - 1, d));
  } catch {
    return value;
  }
}

function skorNada(skor: number): StatTone {
  if (skor >= 90) return "emerald";
  if (skor >= 70) return "amber";
  return "rose";
}

function StatCard({
  label,
  value,
  hint,
  tone = "clean",
  icon,
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: StatTone;
  icon: IconName;
}) {
  return (
    <div data-tone={tone} className="stat-card rounded-2xl p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="stat-card-label text-[11px] font-bold uppercase tracking-wide">
          {label}
        </div>
        <Icon name={icon} className="stat-card-icon size-4 shrink-0" />
      </div>
      <div className="stat-card-value mt-1 text-2xl font-black">{value}</div>
      {hint ? (
        <div className="mt-0.5 text-[11px] leading-4 text-slate-500">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export default function AuditAbsensiPage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [tanggal, setTanggal] = useState("");
  const [audit, setAudit] = useState<HasilAuditAbsensi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKeparahan>("semua");
  const [pencarian, setPencarian] = useState("");
  const loadSeqRef = useRef(0);

  const loadData = useCallback(
    async (targetTanggal?: string, silent = false) => {
      const seq = ++loadSeqRef.current;
      if (!silent) setLoading(true);
      try {
        const hasil = await getAuditKualitasAbsensi(targetTanggal || undefined);
        if (seq !== loadSeqRef.current) return;
        setAudit(hasil);
        // Server yang memutuskan tanggal default (zona operasional), bukan
        // jam browser — sinkronkan input dengan jawabannya.
        setTanggal((current) => current || hasil.tanggal);
        setError(null);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(
          err instanceof Error
            ? err.message
            : "Gagal memuat audit kualitas absensi.",
        );
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isHydrated || !isAuthenticated || !canAccessArea(user, "audit"))
      return;
    void loadData();
  }, [isHydrated, isAuthenticated, user, loadData]);

  useEffect(() => {
    if (!isHydrated || !isAuthenticated || !canAccessArea(user, "audit"))
      return;
    return subscribeSyncCompleted(() => void loadData(tanggal, true));
  }, [isHydrated, isAuthenticated, user, loadData, tanggal]);

  const temuanTampil = useMemo(() => {
    if (!audit) return [];
    const kunci = pencarian.trim().toLowerCase();
    return audit.temuan.filter((item) => {
      if (filter !== "semua" && item.keparahan !== filter) return false;
      if (!kunci) return true;
      return (
        item.nama.toLowerCase().includes(kunci) ||
        item.idKaryawan.toLowerCase().includes(kunci) ||
        item.divisi.toLowerCase().includes(kunci) ||
        item.kategori.toLowerCase().includes(kunci)
      );
    });
  }, [audit, filter, pencarian]);

  if (!isHydrated || authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        <div className="flex items-center gap-3 text-slate-400">
          <Icon name="clock" className="size-6 animate-spin text-sky-400" />
          <span>Memuat audit kualitas absensi...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    redirect("/login");
  }

  if (!canAccessArea(user, "audit")) {
    redirect("/forbidden");
  }

  const ringkasan = audit?.ringkasan;

  return (
    <AppShell>
      <PageHeader
        eyebrow="Kualitas Data"
        title="Live Audit Presensi"
        description="Verifikasi integritas log pemindaian gerbang dan deteksi indikasi anomali kehadiran."
        badge={
          audit?.hariLibur ? (
            <StatusBadge tone="info">Hari Libur: {audit.hariLibur}</StatusBadge>
          ) : null
        }
        actions={
          <>
            <label className="sr-only" htmlFor="audit-tanggal">
              Tanggal kerja yang diaudit
            </label>
            <input
              id="audit-tanggal"
              type="date"
              value={tanggal}
              onChange={(event) => {
                setTanggal(event.target.value);
                void loadData(event.target.value);
              }}
              className="min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 text-sm text-white outline-none focus:border-amber-500"
            />
            <button
              type="button"
              onClick={() => void loadData(tanggal)}
              disabled={loading}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sky-700 px-4 text-sm font-bold text-on-accent shadow-lg shadow-sky-500/20 transition hover:bg-sky-800 disabled:opacity-50"
            >
              <Icon
                name="refresh"
                className={`size-4 ${loading ? "animate-spin" : ""}`}
              />
              Muat Ulang
            </button>
          </>
        }
      />

      {error ? (
        <FeedbackBanner tone="error" onDismiss={() => setError(null)}>
          {error}
        </FeedbackBanner>
      ) : null}

      {loading && !audit ? (
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-6 text-slate-400">
          <Icon name="clock" className="size-5 animate-spin text-sky-400" />
          Menghitung kualitas absensi...
        </div>
      ) : null}

      {audit && ringkasan ? (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">
                Ringkasan {formatTanggalPanjang(audit.tanggal)}
              </h2>
              <span className="text-[11px] text-slate-500">
                Diaudit pada {audit.waktuAudit} WIB
              </span>
            </div>

            {audit.hariLibur ? (
              <FeedbackBanner tone="warning">
                <strong>{audit.hariLibur}</strong> — tanggal ini hari libur
                aktif, jadi tidak ada karyawan yang dinilai wajib absen.
              </FeedbackBanner>
            ) : null}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <StatCard
                label="Skor Kualitas"
                value={`${ringkasan.skorKualitas}%`}
                hint={`${ringkasan.wajibAbsen - ringkasan.karyawanBermasalah} dari ${ringkasan.wajibAbsen} karyawan bersih`}
                tone={skorNada(ringkasan.skorKualitas)}
                icon="check"
              />
              <StatCard
                label="Wajib Absen"
                value={ringkasan.wajibAbsen}
                hint={`${ringkasan.totalKaryawanAktif} karyawan aktif`}
                tone={nadaStat(ringkasan.wajibAbsen, "sky")}
                icon="users"
              />
              <StatCard
                label="Belum Scan Masuk"
                value={ringkasan.belumScanMasuk}
                hint="Jam absen sudah lewat"
                tone={nadaStat(ringkasan.belumScanMasuk, "rose")}
                icon="clock"
              />
              <StatCard
                label="Belum Scan Pulang"
                value={ringkasan.belumScanPulang}
                hint="Sesi menggantung"
                tone={nadaStat(ringkasan.belumScanPulang, "amber")}
                icon="clock"
              />
              <StatCard
                label="Perlu Verifikasi"
                value={ringkasan.perluVerifikasi}
                hint={`${ringkasan.scanDitolak} scan ditolak`}
                tone={nadaStat(ringkasan.perluVerifikasi, "amber")}
                icon="check"
              />
              <StatCard
                label="Alfa"
                value={ringkasan.alfa}
                hint={`${ringkasan.hadir} hadir, ${ringkasan.izinSakit} izin/sakit`}
                tone={nadaStat(ringkasan.alfa, "rose")}
                icon="alert"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <StatusBadge tone="success">Hadir {ringkasan.hadir}</StatusBadge>
              <StatusBadge tone="info">
                Sedang Bekerja {ringkasan.sedangBekerja}
              </StatusBadge>
              <StatusBadge tone="neutral">
                Menunggu Jam Absen {ringkasan.menungguJamAbsen}
              </StatusBadge>
              <StatusBadge tone="warning">
                Terlambat {ringkasan.terlambat}
              </StatusBadge>
              <StatusBadge tone="warning">
                Jam Kerja Kurang {ringkasan.jamKerjaKurang}
              </StatusBadge>
              <StatusBadge tone="neutral">
                Koreksi Admin {ringkasan.koreksiAdmin}
              </StatusBadge>
              <StatusBadge tone="neutral">
                Shift Fleksibel {ringkasan.fleksibel}
              </StatusBadge>
              <StatusBadge tone="info">
                Cuti &amp; Izin {ringkasan.pengajuan}
              </StatusBadge>
              {ringkasan.tanpaData > 0 ? (
                <StatusBadge tone="danger">
                  Tanpa Data {ringkasan.tanpaData}
                </StatusBadge>
              ) : null}
              {ringkasan.shiftTidakValid > 0 ? (
                <StatusBadge tone="danger">
                  Shift Tidak Valid {ringkasan.shiftTidakValid}
                </StatusBadge>
              ) : null}
            </div>
          </section>

          <section className="space-y-3">
            <div className="app-group-bar flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">
                Daftar Temuan ({temuanTampil.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="audit-cari">
                  Cari nama, ID, divisi, atau kategori temuan
                </label>
                <input
                  id="audit-cari"
                  type="search"
                  value={pencarian}
                  onChange={(event) => setPencarian(event.target.value)}
                  placeholder="Cari nama / divisi / kategori..."
                  className="min-h-10 w-56 rounded-xl border border-slate-800 bg-slate-950 px-3 text-sm text-white outline-none focus:border-amber-500"
                />
                <div className="flex flex-wrap gap-1.5">
                  {FILTER_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setFilter(option.value)}
                      className={`min-h-8 rounded-lg border px-2.5 text-[11px] font-bold transition ${
                        filter === option.value
                          ? "border-sky-600 bg-sky-700 text-on-accent"
                          : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {temuanTampil.length === 0 ? (
              <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-6 text-center text-sm text-emerald-200">
                <Icon name="check" className="mx-auto mb-2 size-6" />
                {audit.temuan.length === 0
                  ? "Tidak ada temuan. Data absensi tanggal ini bersih."
                  : "Tidak ada temuan yang cocok dengan filter/pencarian ini."}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-white/10">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="bg-slate-900/80 text-[11px] uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Karyawan</th>
                      <th className="px-4 py-3">Shift</th>
                      <th className="px-4 py-3">Temuan</th>
                      <th className="px-4 py-3">Keterangan</th>
                      <th className="px-4 py-3">Masuk / Pulang</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {temuanTampil.map((item) => (
                      <tr
                        key={`${item.idKaryawan}-${item.kategori}`}
                        className="align-top hover:bg-white/5"
                      >
                        <td className="px-4 py-3">
                          <div className="font-bold text-white">
                            {item.nama}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.idKaryawan} &middot; {item.divisi}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          <div>{item.namaShift}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {item.jamShift}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge tone={KEPARAHAN_TONE[item.keparahan]}>
                            {item.kategori}
                          </StatusBadge>
                          <div className="mt-1 text-[11px] text-slate-500">
                            {KEPARAHAN_LABEL[item.keparahan]}
                          </div>
                        </td>
                        <td className="max-w-md px-4 py-3 text-slate-300">
                          {item.detail}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-300">
                          {item.jamMasuk || "--:--"} /{" "}
                          {item.jamPulang || "--:--"}
                          {item.sumber ? (
                            <div className="mt-1 font-sans text-[11px] text-slate-500">
                              {item.sumber}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {audit.logAudit.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">
                Log Audit Tanggal Ini
              </h2>
              <div className="space-y-2">
                {audit.logAudit.map((log, index) => (
                  <div
                    key={`${log.waktu}-${log.jenis}-${log.nama}-${index}`}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5 text-xs"
                  >
                    <span className="shrink-0 font-mono tabular-nums text-slate-500">
                      {log.waktu}
                    </span>
                    <StatusBadge
                      tone={log.status === "Gagal" ? "danger" : "neutral"}
                      className="shrink-0"
                    >
                      {log.jenis}
                    </StatusBadge>
                    <span className="font-semibold text-slate-200">
                      {log.nama || "-"}
                    </span>
                    <span className="min-w-0 basis-full break-words leading-5 text-slate-400 sm:min-w-[220px] sm:flex-1 sm:basis-0">
                      {log.detail}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </AppShell>
  );
}
