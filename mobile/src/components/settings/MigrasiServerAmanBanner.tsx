"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import {
  getPendingOutboxCount,
  type PendingOutboxSummary,
  syncNow,
} from "@/lib/gateways/sync-status";
import {
  isOutboxPendingError,
  migrateLegacyToAppServer,
  OUTBOX_OVERRIDE_PHRASE,
} from "@/lib/gateways/turso-config";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import {
  formatPinPairing,
  normalisasiPinPairing,
} from "@/lib/validations/perangkat";

export interface MigrasiServerAmanBannerProps {
  onMigrated: (pesan: string) => void;
}

/**
 * Banner migrasi 1-klik dari mode 2-tier lama (`turso`/`self_hosted`)
 * ke Server Aplikasi 3-Tier (`KOSP2`), menghapus token DB lama dari vault.
 */
export function MigrasiServerAmanBanner({
  onMigrated,
}: MigrasiServerAmanBannerProps) {
  const [outbox, setOutbox] = useState<PendingOutboxSummary | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [kode, setKode] = useState("");
  const [pin, setPin] = useState("");
  const [needsOutboxOverride, setNeedsOutboxOverride] = useState(false);
  const [outboxPhrase, setOutboxPhrase] = useState("");
  const [migrating, setMigrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let cancelled = false;
    void getPendingOutboxCount().then((res) => {
      if (!cancelled) setOutbox(res);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!isDesktopRuntime()) return null;

  const refreshOutbox = async () => {
    const res = await getPendingOutboxCount();
    setOutbox(res);
    if (res?.totalUnsynced === 0) {
      setNeedsOutboxOverride(false);
      setOutboxPhrase("");
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      await syncNow();
      await refreshOutbox();
      setNotice("Antrean sinkronisasi sudah diperiksa ulang.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal mendorong antrean sinkronisasi.",
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleMigrate = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const kodeBersih = kode.replace(/\s+/g, "");
    if (!kodeBersih.startsWith("KOSP2.")) {
      setError(
        "Masukkan kode koneksi KOSP2... (bukan KOSP1 lama) dari Superadmin.",
      );
      return;
    }
    const pinNorm = normalisasiPinPairing(pin);
    if (!pinNorm) {
      setError(
        "PIN akses harus 8 karakter kombinasi huruf dan angka (XXXX-XXXX).",
      );
      return;
    }
    const pendingNow = outbox?.totalUnsynced ?? 0;
    const forceDrop = needsOutboxOverride || pendingNow > 0;
    if (
      forceDrop &&
      outboxPhrase.trim().toUpperCase() !== OUTBOX_OVERRIDE_PHRASE
    ) {
      setError(
        `Sinkronkan antrean dulu atau ketik ${OUTBOX_OVERRIDE_PHRASE} untuk memaksa migrasi.`,
      );
      return;
    }
    setMigrating(true);
    try {
      const res = await migrateLegacyToAppServer(
        kodeBersih,
        formatPinPairing(pinNorm),
        true,
        forceDrop,
      );
      setKode("");
      setPin("");
      setOutboxPhrase("");
      onMigrated(
        res.status === "disetujui"
          ? "Migrasi selesai. Token database lama telah dihapus permanen dari perangkat ini. Silakan login kembali."
          : "Migrasi selesai dan menunggu persetujuan Superadmin. Token database lama telah dihapus permanen.",
      );
    } catch (err) {
      await refreshOutbox();
      if (isOutboxPendingError(err)) {
        setNeedsOutboxOverride(true);
      }
      setError(
        err instanceof Error
          ? err.message
          : "Migrasi ke Server Aplikasi (3-Tier) gagal.",
      );
    } finally {
      setMigrating(false);
    }
  };

  const pendingCount = outbox?.totalUnsynced ?? 0;
  const requireOverride = needsOutboxOverride || pendingCount > 0;
  const canForceOutbox =
    !requireOverride ||
    outboxPhrase.trim().toUpperCase() === OUTBOX_OVERRIDE_PHRASE;

  return (
    <div className="rounded-2xl border border-amber-400/35 bg-amber-950/35 p-4 text-xs text-amber-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Icon
            name="alert"
            className="mt-0.5 size-4 shrink-0 text-amber-300"
          />
          <div className="space-y-1">
            <p className="font-black text-amber-100">
              Migrasi ke Koneksi Server Aman (3-Tier)
            </p>
            <p className="leading-5 text-amber-200/90">
              Perangkat ini masih menyimpan token database langsung (mode
              2-tier). Pindahkan ke kode koneksi{" "}
              <code className="font-mono font-bold">KOSP2</code> agar token
              database lama dihapus permanen dari perangkat ini.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowForm((prev) => !prev);
            setError(null);
          }}
          className="min-h-9 shrink-0 rounded-xl bg-amber-400 px-3 text-[11px] font-black text-slate-950 transition hover:bg-amber-300"
        >
          {showForm ? "Tutup Form" : "Migrasi Sekarang"}
        </button>
      </div>

      {pendingCount > 0 || needsOutboxOverride ? (
        <div className="mt-3 space-y-2 rounded-xl border border-rose-400/30 bg-rose-950/40 p-3 text-rose-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Masih ada <strong>{pendingCount}</strong> antrean offline belum
              terkirim ke server lama.
            </span>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="min-h-8 rounded-lg bg-rose-400 px-3 text-[11px] font-black text-slate-950 disabled:opacity-50"
            >
              {syncing ? "Menyinkronkan..." : "Sinkronkan Antrean Sekarang"}
            </button>
          </div>
          <p className="text-[11px] leading-4 opacity-90">
            Jika server lama sudah mati permanen, ketik{" "}
            <code className="font-mono font-bold">
              {OUTBOX_OVERRIDE_PHRASE}
            </code>{" "}
            untuk membuang antrean dan tetap migrasi:
          </p>
          <input
            type="text"
            aria-label="Konfirmasi pembuangan antrean sinkronisasi offline"
            value={outboxPhrase}
            onChange={(e) => setOutboxPhrase(e.target.value.toUpperCase())}
            placeholder={OUTBOX_OVERRIDE_PHRASE}
            autoComplete="off"
            className="min-h-9 w-full rounded-lg border border-rose-400/30 bg-slate-950 px-3 font-mono text-xs text-white outline-none focus:border-rose-400"
          />
        </div>
      ) : null}

      {notice ? (
        <p className="mt-2.5 rounded-lg border border-emerald-400/30 bg-emerald-950/40 px-3 py-2 text-[11px] text-emerald-200">
          {notice}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-2.5 rounded-lg border border-rose-400/30 bg-rose-950/50 px-3 py-2 text-[11px] text-rose-200"
        >
          {error}
        </p>
      ) : null}

      {showForm ? (
        <form onSubmit={handleMigrate} className="mt-3 grid gap-3">
          <label className="grid gap-1 font-bold text-amber-100">
            Kode Koneksi KOSP2
            <input
              type="password"
              value={kode}
              onChange={(e) => setKode(e.target.value)}
              placeholder="Tempel kode koneksi KOSP2..."
              autoComplete="off"
              className="min-h-10 rounded-xl border border-white/15 bg-slate-950 px-3 font-mono text-xs text-white outline-none focus:border-amber-400"
            />
          </label>
          <label className="grid gap-1 font-bold text-amber-100">
            PIN Akses
            <input
              type="text"
              value={pin}
              onChange={(e) => setPin(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX"
              maxLength={12}
              autoComplete="off"
              className="min-h-10 rounded-xl border border-white/15 bg-slate-950 px-3 font-mono text-xs tracking-[0.18em] text-white outline-none focus:border-amber-400"
            />
          </label>
          <button
            type="submit"
            disabled={migrating || !canForceOutbox}
            className="min-h-10 rounded-xl bg-cyan-400 px-4 text-xs font-black text-slate-950 transition hover:bg-cyan-300 disabled:opacity-50"
          >
            {migrating
              ? "Memigrasikan & menghapus token lama..."
              : "Migrasi ke Server Aman (3-Tier)"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
