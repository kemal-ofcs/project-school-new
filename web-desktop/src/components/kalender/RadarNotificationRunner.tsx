"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { canAccessArea } from "@/lib/auth/access";
import {
  dismissRadarItemToday,
  isRadarItemMuted,
  markRadarItemNotified,
  readRadarLocalPrefs,
  snoozeRadarItem,
  wasRadarItemNotified,
} from "@/lib/client/radar-local-prefs";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getAgendaRadarSummary,
  type RadarItem,
  runRadarMorningDigest,
} from "@/lib/gateways/agenda";
import { audioSynth } from "@/lib/utils/audio";

const INTERVAL_MS = 60_000;

function menitDariJam(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function jamWibSekarang(): { hhmm: string; menit: number } {
  const wib = new Date(Date.now() + 7 * 3_600_000);
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const mm = String(wib.getUTCMinutes()).padStart(2, "0");
  return {
    hhmm: `${hh}:${mm}`,
    menit: wib.getUTCHours() * 60 + wib.getUTCMinutes(),
  };
}

/** Runner latar untuk antrean Morning Digest harian (idempoten & aman offline) dan alarm toast lokal perangkat. */
export function RadarNotificationRunner() {
  const { user, isAuthenticated } = useAuth();
  const canView = canAccessArea(user, "kalender");
  const busyRef = useRef(false);
  const [toast, setToast] = useState<{
    item: RadarItem;
    hariIni: string;
  } | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !canView) return;

    const cek = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        // Pemicu digest pagi harian; aman dipanggil berulang karena dedup di server/cloud.
        await runRadarMorningDigest(false).catch(() => undefined);

        const prefs = readRadarLocalPrefs();
        if (!prefs.alarmLokalAktif) return;

        const data = await getAgendaRadarSummary();
        const hariIni = data.hariIni;
        const { menit: menitKini } = jamWibSekarang();

        const kandidat = data.items.find((it) => {
          if (it.status === "SELESAI" || it.status === "DIBATALKAN")
            return false;
          if (it.status !== "HARI_INI") return false;
          if (isRadarItemMuted(it.id, hariIni, Date.now(), prefs)) return false;
          if (wasRadarItemNotified(hariIni, it.id)) return false;
          if (it.jamMulai) {
            const target = menitDariJam(it.jamMulai);
            if (target !== null) {
              const delta = target - menitKini;
              return delta <= 15 && delta >= -30;
            }
          }
          return true;
        });

        if (kandidat) {
          markRadarItemNotified(hariIni, kandidat.id);
          setToast({ item: kandidat, hariIni });
          if (prefs.suaraAktif) {
            try {
              audioSynth.playChime();
            } catch {
              // Abaikan bila Web Audio terkunci.
            }
          }
          if (
            typeof window !== "undefined" &&
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            try {
              new Notification(kandidat.judul, {
                body: kandidat.ringkasan || kandidat.subKategori,
              });
            } catch {
              // Abaikan jika OS menolak notifikasi.
            }
          }
        }
      } catch {
        // Senyap: kegagalan sementara tidak mengganggu halaman aktif.
      } finally {
        busyRef.current = false;
      }
    };

    const awal = setTimeout(() => void cek(), 12_000);
    const timer = setInterval(() => void cek(), INTERVAL_MS);
    return () => {
      clearTimeout(awal);
      clearInterval(timer);
    };
  }, [isAuthenticated, canView]);

  if (!toast) return null;

  return (
    <div className="fixed bottom-20 right-4 z-[90] w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-amber-400/40 bg-slate-900/95 p-4 shadow-2xl backdrop-blur-xl lg:bottom-5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
        Pengingat Hari Ini
      </p>
      <p className="mt-1 text-sm font-bold text-white">{toast.item.judul}</p>
      <p className="mt-0.5 text-xs text-slate-400">
        {toast.item.subKategori}
        {toast.item.jamMulai ? ` • ${toast.item.jamMulai} WIB` : ""}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            snoozeRadarItem(toast.item.id, 60);
            setToast(null);
          }}
          className="rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.1]"
        >
          Tunda 1 jam
        </button>
        <button
          type="button"
          onClick={() => {
            dismissRadarItemToday(toast.item.id, toast.hariIni);
            setToast(null);
          }}
          className="rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-sky-400"
        >
          Tandai dibaca
        </button>
        <Link
          href={toast.item.href}
          onClick={() => setToast(null)}
          className="ml-auto text-[11px] font-semibold text-sky-300 hover:text-sky-200"
        >
          Buka
        </Link>
      </div>
    </div>
  );
}
