"use client";

import { type FormEvent, useRef, useState } from "react";
import {
  emergencyResetDatabase,
  isOutboxPendingError,
  OUTBOX_OVERRIDE_PHRASE,
} from "@/lib/gateways/turso-config";

type EmergencyResetPanelProps = {
  onResetCompleted: () => void;
  onCancel: () => void;
};

/**
 * Pintu reset koneksi darurat pra-login khusus Superadmin ketika server sekolah
 * lama mati permanen atau tidak lagi terjangkau.
 */
export function EmergencyResetPanel({
  onResetCompleted,
  onCancel,
}: EmergencyResetPanelProps) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [needsOutboxOverride, setNeedsOutboxOverride] = useState(false);
  const [outboxPhrase, setOutboxPhrase] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const canForceOutbox =
    !needsOutboxOverride ||
    outboxPhrase.trim().toUpperCase() === OUTBOX_OVERRIDE_PHRASE;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    if (!identifier.trim() || !password) {
      setFeedback(
        "Username/kode operator dan password Superadmin wajib diisi.",
      );
      return;
    }
    if (!canForceOutbox) {
      setFeedback(
        `Ketik ${OUTBOX_OVERRIDE_PHRASE} untuk mengonfirmasi pembuangan antrean offline.`,
      );
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      await emergencyResetDatabase(identifier, password, needsOutboxOverride);
      setPassword("");
      setOutboxPhrase("");
      onResetCompleted();
    } catch (error: unknown) {
      if (isOutboxPendingError(error)) {
        setNeedsOutboxOverride(true);
      }
      setFeedback(
        error instanceof Error
          ? error.message
          : "Reset koneksi darurat tidak dapat diproses.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <main className="bootstrap-panel-root grid min-h-dvh place-items-center bg-slate-950 p-4 text-slate-100 sm:p-6">
      <section className="bootstrap-panel-card w-full max-w-md rounded-3xl border border-amber-400/25 bg-slate-900/95 p-6 shadow-2xl sm:p-8">
        <p className="bootstrap-panel-eyebrow text-xs font-black uppercase tracking-[0.18em] text-amber-300">
          Reset Koneksi Darurat
        </p>
        <h1 className="bootstrap-panel-title mt-2 text-2xl font-black text-white">
          Verifikasi Superadmin Lokal
        </h1>
        <p className="bootstrap-panel-desc mt-2 text-sm leading-6 text-slate-400">
          Gunakan menu ini hanya jika server sekolah lama sudah ganti alamat
          atau mati permanen. Reset menghapus konfigurasi &amp; cache lokal
          perangkat ini lalu membuka layar Pairing KOSP2.
        </p>

        {feedback ? (
          <p
            role="alert"
            className="bootstrap-alert-error mt-4 rounded-xl border border-rose-500/30 bg-rose-950/50 p-3 text-xs leading-5 text-rose-200"
          >
            {feedback}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-5 grid gap-4">
          <label className="bootstrap-form-label grid gap-1.5 text-xs font-bold text-slate-300">
            Username / Kode Superadmin
            <input
              type="text"
              required
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="superadmin atau SPD001"
              autoComplete="username"
              className="bootstrap-form-input min-h-11 rounded-xl border border-white/15 bg-slate-950 px-3 text-sm text-white"
            />
          </label>

          <label className="bootstrap-form-label grid gap-1.5 text-xs font-bold text-slate-300">
            Password Superadmin
            <input
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Masukkan password Superadmin"
              autoComplete="current-password"
              className="bootstrap-form-input min-h-11 rounded-xl border border-white/15 bg-slate-950 px-3 text-sm text-white"
            />
          </label>

          {needsOutboxOverride ? (
            <div className="bootstrap-alert-error grid gap-2 rounded-xl border border-rose-500/30 bg-rose-950/40 p-3 text-xs text-rose-100">
              <p className="font-bold">
                Konfirmasi pembuangan antrean offline tertunda
              </p>
              <p className="text-[11px] leading-4 opacity-90">
                Data offline yang belum tersinkronisasi akan dihapus permanen.
                Ketik{" "}
                <code className="font-mono font-bold">
                  {OUTBOX_OVERRIDE_PHRASE}
                </code>{" "}
                untuk memaksa reset.
              </p>
              <input
                type="text"
                aria-label="Konfirmasi pembuangan antrean sinkronisasi offline"
                value={outboxPhrase}
                onChange={(event) =>
                  setOutboxPhrase(event.target.value.toUpperCase())
                }
                placeholder={OUTBOX_OVERRIDE_PHRASE}
                autoComplete="off"
                className="bootstrap-form-input min-h-10 rounded-xl border border-rose-400/30 bg-slate-950 px-3 font-mono text-xs text-white"
              />
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting || !canForceOutbox}
            className="min-h-12 rounded-2xl bg-rose-500 px-4 text-sm font-black text-on-accent transition hover:bg-rose-400 disabled:opacity-50"
          >
            {submitting
              ? "Memverifikasi & mereset…"
              : needsOutboxOverride
                ? "Paksa Reset & Buang Antrean"
                : "Reset Koneksi ke Layar Pairing"}
          </button>
        </form>

        <div className="bootstrap-hint-box mt-5 rounded-2xl border border-white/10 bg-slate-950/60 p-3.5 text-[11px] leading-5 text-slate-400">
          <p className="font-bold text-slate-300">
            Perangkat tanpa cache login Superadmin (mis. PC scanner gerbang)?
          </p>
          <p className="mt-1">
            Jika server lama mati permanen, hapus folder data aplikasi di
            Windows (
            <code className="font-mono">
              %LOCALAPPDATA%\id.sekolah.manajemen
            </code>
            ) atau pilih <strong>Hapus Data (Clear Data)</strong> pada Info
            Aplikasi Android, lalu pasangkan ulang lewat kode KOSP2.
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="bootstrap-btn-cancel mt-4 min-h-11 w-full rounded-2xl border border-white/15 px-4 text-xs font-bold text-slate-300 hover:border-sky-400/40 hover:text-sky-200"
        >
          Kembali ke layar login
        </button>
      </section>
    </main>
  );
}
