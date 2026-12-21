"use client";

import { type FormEvent, useState } from "react";
import {
  type DbRecoveryState,
  recoverResetForRepairing,
  recoverRestoreLocalBackup,
} from "@/lib/gateways/bootstrap";

type DbKeyRecoveryPanelProps = {
  recovery: DbRecoveryState;
  onRecoveredForPairing: () => void;
  onRecoveredLocalBackup: () => void;
};

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + CHUNK_SIZE),
    );
  }
  return btoa(binary);
}

export function DbKeyRecoveryPanel({
  recovery,
  onRecoveredForPairing,
  onRecoveredLocalBackup,
}: DbKeyRecoveryPanelProps) {
  const defaultMode =
    recovery.lastProvider === "local_file" || recovery.hasLocalHub
      ? "local_file"
      : "repair";
  const [mode, setMode] = useState<"repair" | "local_file">(defaultMode);
  const [confirmed, setConfirmed] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleResetAndRepair = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmed || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await recoverResetForRepairing(true);
      onRecoveredForPairing();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Gagal mereset kunci perangkat. Coba ulangi.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreLocalBackup = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !passphrase.trim() || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await recoverRestoreLocalBackup({
        fileName: file.name,
        base64Data: bytesToBase64(bytes),
        passphrase,
      });
      onRecoveredLocalBackup();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Gagal memulihkan cadangan .sppgbak. Periksa frasa sandi dan berkas Anda.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-shell min-h-dvh flex items-center justify-center p-4 sm:p-6 font-sans">
      <div className="login-panel w-full max-w-lg rounded-3xl border border-amber-500/30 bg-slate-900/95 p-6 sm:p-8 shadow-2xl">
        <p className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-300">
          Pemulihan Kunci Keamanan
        </p>
        <h1 className="mt-2 text-2xl font-black text-white">
          Database Lokal Terkunci
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          {recovery.message}
        </p>
        <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-100">
          Aplikasi <strong>tidak</strong> menimpa database lama secara otomatis.
          Berkas terkunci: {recovery.lockedFiles.join(", ") || "database lokal"}
          .
        </div>

        {errorMessage ? (
          <div className="bootstrap-alert-error mt-4 rounded-xl border border-rose-500/35 bg-rose-950/50 p-3 text-xs font-semibold leading-5 text-rose-200">
            {errorMessage}
          </div>
        ) : null}

        {mode === "repair" ? (
          <form onSubmit={handleResetAndRepair} className="mt-5 space-y-4">
            <p className="text-xs leading-5 text-slate-400">
              Untuk perangkat yang terhubung ke Server Aplikasi (3-Tier), buat
              ulang kunci keamanan lokal lalu hubungkan ulang perangkat memakai{" "}
              <strong>kode koneksi KOSP2</strong> dari Superadmin. Data induk
              akan ditarik ulang secara penuh dari server.
            </p>
            <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-xs leading-5 text-slate-200">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-1 size-4 accent-amber-400"
              />
              <span>
                Saya mengerti berkas cache database lokal yang terkunci akan
                dihapus agar perangkat dapat dipasangkan ulang (KOSP2).
              </span>
            </label>
            <button
              type="submit"
              disabled={!confirmed || submitting}
              className="min-h-11 w-full rounded-xl bg-amber-400 px-4 text-xs font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? "Menyiapkan ulang perangkat..."
                : "Hubungkan Ulang Perangkat (KOSP2)"}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("local_file");
                setErrorMessage(null);
              }}
              className="min-h-10 w-full rounded-xl border border-white/15 px-3 text-xs font-semibold text-slate-300 transition hover:bg-white/5"
            >
              Pulihkan dari cadangan .sppgbak (Mode Database Lokal)
            </button>
          </form>
        ) : (
          <form onSubmit={handleRestoreLocalBackup} className="mt-5 space-y-4">
            <p className="text-xs leading-5 text-slate-400">
              Perangkat ini berada pada Mode Database Lokal. Pilih berkas
              cadangan terenkripsi (<strong>.sppgbak</strong>) milik Superadmin
              beserta frasa sandinya. Berkas database lama tetap diamankan
              dengan akhiran <code>.locked-*.db</code>.
            </p>
            <div>
              <label
                htmlFor="recovery-backup-file"
                className="block text-xs font-bold text-slate-200 mb-1.5"
              >
                Berkas Cadangan (.sppgbak)
              </label>
              <input
                id="recovery-backup-file"
                type="file"
                accept=".sppgbak"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-xl border border-white/15 bg-slate-950/60 px-3 py-2 text-xs text-slate-200 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-400 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-slate-950"
                required
              />
            </div>
            <div>
              <label
                htmlFor="recovery-backup-passphrase"
                className="block text-xs font-bold text-slate-200 mb-1.5"
              >
                Frasa Sandi Cadangan
              </label>
              <input
                id="recovery-backup-passphrase"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Masukkan frasa sandi ekspor .sppgbak"
                className="min-h-11 w-full rounded-xl border border-white/15 bg-slate-950/60 px-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                required
              />
            </div>
            <button
              type="submit"
              disabled={!file || !passphrase.trim() || submitting}
              className="min-h-11 w-full rounded-xl bg-amber-400 px-4 text-xs font-black text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? "Memverifikasi & memulihkan..."
                : "Pulihkan Cadangan .sppgbak"}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("repair");
                setErrorMessage(null);
              }}
              className="min-h-10 w-full rounded-xl border border-white/15 px-3 text-xs font-semibold text-slate-300 transition hover:bg-white/5"
            >
              Beralih ke Hubungkan Ulang Perangkat (KOSP2)
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
