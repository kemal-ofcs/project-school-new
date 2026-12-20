"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { canAccessArea } from "@/lib/auth/access";
import {
  clearAllRadarSnoozes,
  dismissRadarItemToday,
  isRadarItemMuted,
  RADAR_PREFS_CHANGED_EVENT,
  snoozeRadarItem,
} from "@/lib/client/radar-local-prefs";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getAgendaRadarSummary,
  type KalenderTerpaduData,
  type RadarItem,
} from "@/lib/gateways/agenda";
import { labelSelisihHari } from "@/lib/validations/agenda-radar";

function formatRupiah(nominal?: number): string {
  if (!nominal || nominal <= 0) return "";
  return `Rp ${nominal.toLocaleString("id-ID")}`;
}

export function RadarBellButton() {
  const { user } = useAuth();
  const canView = canAccessArea(user, "kalender");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<KalenderTerpaduData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setPrefTick] = useState(0);

  useEffect(() => {
    const onChanged = () => setPrefTick((n) => n + 1);
    window.addEventListener(RADAR_PREFS_CHANGED_EVENT, onChanged);
    return () =>
      window.removeEventListener(RADAR_PREFS_CHANGED_EVENT, onChanged);
  }, []);

  const loadSummary = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getAgendaRadarSummary();
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat radar pengingat.",
      );
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    if (!canView) return;
    void loadSummary();
  }, [canView, loadSummary]);

  if (!canView) return null;

  const hariIniKey = data?.hariIni ?? "";
  const allItems = data?.items ?? [];
  const items = allItems.filter((it) => !isRadarItemMuted(it.id, hariIniKey));
  const mutedCount = allItems.length - items.length;
  const mendesak = items.length;
  const terlambat = items.filter((it) => it.status === "TERLAMBAT");
  const hariIni = items.filter((it) => it.status === "HARI_INI");
  const besok = items.filter(
    (it) => it.status === "SEGERA" && it.selisihHari === 1,
  );

  const renderGroup = (title: string, rows: RadarItem[], toneClass: string) => {
    if (rows.length === 0) return null;
    return (
      <div className="space-y-2">
        <h3
          className={`text-xs font-bold uppercase tracking-wider ${toneClass}`}
        >
          {title} ({rows.length})
        </h3>
        <div className="space-y-2">
          {rows.map((it) => (
            <div
              key={it.id}
              className="rounded-xl border border-white/10 bg-slate-900/90 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">
                    {it.judul}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {it.subKategori}
                    {it.ringkasan ? ` • ${it.ringkasan}` : ""}
                    {it.nominal ? ` • ${formatRupiah(it.nominal)}` : ""}
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                  {labelSelisihHari(it.selisihHari)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">{it.tanggal}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => snoozeRadarItem(it.id, 60)}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/[0.08]"
                  >
                    Tunda 1j
                  </button>
                  <button
                    type="button"
                    onClick={() => dismissRadarItemToday(it.id, hariIniKey)}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/[0.08]"
                  >
                    Dibaca
                  </button>
                  <Link
                    href={it.href}
                    onClick={() => setOpen(false)}
                    className="text-xs font-semibold text-sky-300 transition hover:text-sky-200"
                  >
                    {it.aksiLabel}
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void loadSummary();
        }}
        aria-label={
          mendesak > 0
            ? `Radar Pengingat (${mendesak} mendesak)`
            : "Radar Pengingat"
        }
        title="Radar Pengingat"
        className="relative grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 transition hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <Icon name="bell" className="size-4" />
        {mendesak > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-on-accent shadow">
            {mendesak > 99 ? "99+" : mendesak}
          </span>
        ) : null}
      </button>

      {open ? (
        <Modal
          title="Radar Pengingat Mendesak"
          titleId="modal-radar-bell"
          onClose={() => setOpen(false)}
        >
          <div className="space-y-4">
            {data?.cloudHrOffline ? (
              <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Mode offline: pengingat HRIS & reimbursement cloud akan tampil
                saat tersambung.
              </div>
            ) : null}
            {error ? (
              <div className="rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            ) : null}
            {loading && !data ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Memuat radar pengingat...
              </p>
            ) : items.length === 0 ? (
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-6 text-center">
                <p className="text-sm font-semibold text-emerald-200">
                  Semua jadwal & tenggat mendesak aman.
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Tidak ada item lewat tempo atau jatuh tempo hari ini/besok.
                </p>
              </div>
            ) : (
              <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
                {renderGroup("Lewat Tempo", terlambat, "text-rose-300")}
                {renderGroup("Hari Ini", hariIni, "text-amber-300")}
                {renderGroup("Besok (H-1)", besok, "text-sky-300")}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSummary()}
                  className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08]"
                >
                  Muat ulang
                </button>
                {mutedCount > 0 ? (
                  <button
                    type="button"
                    onClick={clearAllRadarSnoozes}
                    className="rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
                  >
                    Tampilkan tertunda ({mutedCount})
                  </button>
                ) : null}
              </div>
              <Link
                href="/kalender"
                onClick={() => setOpen(false)}
                className="rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400"
              >
                Buka Kalender Lengkap
              </Link>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
