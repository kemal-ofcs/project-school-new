"use client";

import type { IScannerControls } from "@zxing/browser";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  batalkanPengajuanPerangkat,
  cekStatusPersetujuanPerangkat,
  hubungkanPerangkatDenganKode,
  type StatusPersetujuanPerangkat,
} from "@/lib/gateways/perangkat";
import {
  formatPinPairing,
  normalisasiPinPairing,
} from "@/lib/validations/perangkat";

type DevicePairingPanelProps = {
  mode: "pair" | "pending";
  initialMessage?: string | null;
  legacyDirectDbAllowed?: boolean;
  onPaired: (status: "menunggu" | "disetujui") => void;
  onApproved: () => void;
  onResetToPair: (message: string | null) => void;
  onSwitchToManualSetup?: () => void;
  onCancel?: () => void;
};

/**
 * Pemindai QR kamera untuk kode koneksi `KOSP2` (dan `KOSP1` pada build dev).
 * Kamera dimatikan saat komponen dilepas (`useEffect` tanpa dependensi) agar
 * WebView Android tidak menahan sesi kamera.
 */
function QrPairingScanner({
  onDetected,
  onClose,
}: {
  onDetected: (kode: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const [statusKamera, setStatusKamera] = useState<
    "memuat" | "aktif" | "gagal"
  >("memuat");

  useEffect(() => {
    let controls: IScannerControls | null = null;
    let dilepas = false;
    void (async () => {
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const video = videoRef.current;
        if (dilepas || !video) return;
        const reader = new BrowserQRCodeReader(undefined, {
          delayBetweenScanAttempts: 100,
        });
        const hasil = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: "environment" } } },
          video,
          (result) => {
            const teks = result?.getText().trim();
            if (!teks) return;
            onDetectedRef.current(teks);
          },
        );
        if (dilepas) {
          hasil.stop();
          return;
        }
        controls = hasil;
        setStatusKamera("aktif");
      } catch {
        if (!dilepas) setStatusKamera("gagal");
      }
    })();
    return () => {
      dilepas = true;
      controls?.stop();
    };
  }, []);

  return (
    <div className="space-y-2 rounded-2xl border border-white/10 bg-slate-950/70 p-3">
      {statusKamera === "gagal" ? (
        <p className="text-xs leading-5 text-amber-200">
          Kamera tidak dapat dibuka. Gunakan kolom tempel kode koneksi di bawah.
        </p>
      ) : (
        <video
          ref={videoRef}
          muted
          playsInline
          aria-label="Pratinjau kamera pemindai QR kode koneksi"
          className="aspect-video w-full rounded-xl bg-black object-cover"
        />
      )}
      <button
        type="button"
        onClick={onClose}
        className="bootstrap-btn-cancel min-h-10 w-full rounded-xl border border-white/15 px-3 text-xs font-bold text-slate-300"
      >
        Tutup kamera
      </button>
    </div>
  );
}

export function DevicePairingPanel({
  mode,
  initialMessage,
  legacyDirectDbAllowed = false,
  onPaired,
  onApproved,
  onResetToPair,
  onSwitchToManualSetup,
  onCancel,
}: DevicePairingPanelProps) {
  const [kodeTerenkripsi, setKodeTerenkripsi] = useState("");
  const [pin, setPin] = useState("");
  const [scanningQr, setScanningQr] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(
    initialMessage ?? null,
  );
  const [pendingInfo, setPendingInfo] =
    useState<StatusPersetujuanPerangkat | null>(null);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (initialMessage) {
      setFeedback(initialMessage);
    }
  }, [initialMessage]);

  useEffect(() => {
    if (mode !== "pending") return;
    let cancelled = false;
    void cekStatusPersetujuanPerangkat()
      .then((res) => {
        if (cancelled) return;
        setPendingInfo(res);
        if (res.status === "disetujui") {
          onApproved();
        } else if (
          res.status === "ditolak" ||
          res.status === "dicabut" ||
          res.status === "belum_terkonfigurasi"
        ) {
          onResetToPair(res.pesan);
        }
      })
      .catch(() => {
        // Kegagalan jaringan sesaat: tetap di layar menunggu.
      });
    return () => {
      cancelled = true;
    };
  }, [mode, onApproved, onResetToPair]);

  const handleSubmitPair = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    const kodeBersih = kodeTerenkripsi.replace(/\s+/g, "");
    if (!kodeBersih) {
      setFeedback("Pindai QR atau tempel kode koneksi terlebih dahulu.");
      return;
    }
    const pinNorm = normalisasiPinPairing(pin);
    if (!pinNorm) {
      setFeedback(
        "PIN akses harus 8 karakter kombinasi huruf dan angka (XXXX-XXXX).",
      );
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      const hasil = await hubungkanPerangkatDenganKode(
        kodeBersih,
        formatPinPairing(pinNorm),
      );
      setKodeTerenkripsi("");
      setPin("");
      setScanningQr(false);
      onPaired(hasil.status);
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Perangkat tidak dapat dihubungkan.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCheckStatus = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await cekStatusPersetujuanPerangkat();
      setPendingInfo(res);
      if (res.status === "disetujui") {
        onApproved();
      } else if (
        res.status === "ditolak" ||
        res.status === "dicabut" ||
        res.status === "belum_terkonfigurasi"
      ) {
        onResetToPair(res.pesan);
      } else {
        setFeedback(
          "Pengajuan masih menunggu persetujuan Superadmin. Coba periksa lagi sebentar lagi.",
        );
      }
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Tidak dapat memeriksa status persetujuan saat ini.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCancelPending = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSubmitting(true);
    setFeedback(null);
    try {
      await batalkanPengajuanPerangkat();
      onResetToPair(null);
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Pengajuan tidak dapat dibatalkan.",
      );
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (mode === "pending") {
    return (
      <main className="bootstrap-panel-root grid min-h-dvh place-items-center bg-slate-950 p-4 text-slate-100 sm:p-6">
        <section className="bootstrap-panel-card w-full max-w-md rounded-3xl border border-amber-400/25 bg-slate-900/95 p-6 shadow-2xl sm:p-8">
          <p className="bootstrap-panel-eyebrow text-xs font-black uppercase tracking-[0.18em] text-amber-300">
            Menunggu Persetujuan
          </p>
          <h1 className="bootstrap-panel-title mt-2 text-2xl font-black text-white">
            Menunggu Persetujuan Superadmin
          </h1>
          <p className="bootstrap-panel-desc mt-2 text-sm leading-6 text-slate-400">
            Perangkat ini sudah terhubung dan menunggu persetujuan Superadmin
            sebelum dapat masuk ke aplikasi.
          </p>

          <dl className="mt-5 space-y-2 rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="font-bold text-slate-400">Nama Perangkat</dt>
              <dd className="truncate font-bold text-white">
                {pendingInfo?.namaPerangkat || "Perangkat Ini"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="font-bold text-slate-400">Kode Perangkat</dt>
              <dd className="select-all truncate font-mono text-slate-200">
                {pendingInfo?.kodePerangkat || "Memuat…"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <dt className="font-bold text-slate-400">Status</dt>
              <dd className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-black text-slate-950">
                Menunggu Persetujuan Superadmin
              </dd>
            </div>
          </dl>

          {feedback ? (
            <p
              role="alert"
              className="bootstrap-alert-warning mt-4 rounded-xl border border-amber-400/30 bg-amber-950/40 p-3 text-xs leading-5 text-amber-100"
            >
              {feedback}
            </p>
          ) : null}

          <div className="mt-5 grid gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCheckStatus()}
              className="bootstrap-btn-submit min-h-12 w-full rounded-2xl bg-sky-700 px-4 text-sm font-black text-on-accent disabled:opacity-50"
            >
              {submitting ? "Memeriksa status…" : "Periksa Status Persetujuan"}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCancelPending()}
              className="bootstrap-btn-cancel min-h-11 w-full rounded-2xl border border-white/15 px-4 text-xs font-bold text-slate-300 disabled:opacity-50"
            >
              Batalkan & Ganti Kode
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="bootstrap-panel-root grid min-h-dvh place-items-center bg-slate-950 p-4 text-slate-100 sm:p-6">
      <section className="bootstrap-panel-card w-full max-w-md rounded-3xl border border-sky-400/20 bg-slate-900/95 p-6 shadow-2xl sm:p-8">
        <p className="bootstrap-panel-eyebrow text-xs font-black uppercase tracking-[0.18em] text-sky-300">
          Pairing Perangkat
        </p>
        <h1 className="bootstrap-panel-title mt-2 text-2xl font-black text-white">
          Hubungkan ke Sekolah
        </h1>
        <p className="bootstrap-panel-desc mt-2 text-sm leading-6 text-slate-400">
          Minta QR / Kode Koneksi dan PIN akses dari Superadmin sekolah Anda.
        </p>

        {feedback ? (
          <p
            role="alert"
            className="bootstrap-alert-error mt-4 rounded-xl border border-rose-500/30 bg-rose-950/50 p-3 text-xs leading-5 text-rose-200"
          >
            {feedback}
          </p>
        ) : null}

        <div className="mt-5 space-y-4">
          {scanningQr ? (
            <QrPairingScanner
              onDetected={(kode) => {
                setKodeTerenkripsi(kode);
                setScanningQr(false);
                setFeedback(null);
              }}
              onClose={() => setScanningQr(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setScanningQr(true)}
              className="min-h-11 w-full rounded-2xl border border-sky-400/40 bg-sky-400/10 px-4 text-xs font-black text-sky-200 transition hover:bg-sky-400/20"
            >
              Pindai QR dengan Kamera
            </button>
          )}

          <form onSubmit={handleSubmitPair} className="grid gap-4">
            <label className="bootstrap-form-label grid gap-1.5 text-xs font-bold text-slate-300">
              Tempel Kode Koneksi
              <input
                type="password"
                value={kodeTerenkripsi}
                onChange={(event) => setKodeTerenkripsi(event.target.value)}
                placeholder={
                  legacyDirectDbAllowed
                    ? "Tempel kode koneksi KOSP2... atau KOSP1..."
                    : "Tempel kode koneksi KOSP2..."
                }
                autoComplete="off"
                className="bootstrap-form-input min-h-11 rounded-xl border border-white/15 bg-slate-950 px-3 font-mono text-xs text-white"
              />
              {kodeTerenkripsi.trim().length > 0 ? (
                <span className="font-normal text-emerald-300">
                  Kode koneksi terisi dan siap diverifikasi.
                </span>
              ) : null}
            </label>

            <label className="bootstrap-form-label grid gap-1.5 text-xs font-bold text-slate-300">
              PIN Akses
              <input
                type="text"
                value={pin}
                onChange={(event) => setPin(event.target.value.toUpperCase())}
                placeholder="XXXX-XXXX"
                maxLength={12}
                autoComplete="off"
                autoCapitalize="characters"
                className="bootstrap-form-input min-h-11 rounded-xl border border-white/15 bg-slate-950 px-3 font-mono text-sm tracking-[0.2em] text-white"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="bootstrap-btn-submit min-h-12 rounded-2xl bg-sky-700 px-4 text-sm font-black text-on-accent disabled:opacity-50"
            >
              {submitting ? "Menghubungkan perangkat…" : "Hubungkan Perangkat"}
            </button>
          </form>
        </div>

        <div className="mt-5 flex flex-col gap-2 border-t border-white/10 pt-4 text-center">
          {onSwitchToManualSetup ? (
            <>
              <button
                type="button"
                onClick={onSwitchToManualSetup}
                className="text-xs font-semibold text-slate-400 underline underline-offset-2 hover:text-sky-200"
              >
                {legacyDirectDbAllowed
                  ? "Setup awal sekolah baru (Admin pertama)"
                  : "Gunakan Mode Offline Mandiri (1 Perangkat Tanpa Server)"}
              </button>
              {!legacyDirectDbAllowed ? (
                <p className="bootstrap-panel-desc text-[11px] leading-4 text-slate-400">
                  Setup awal sekolah multi-perangkat (server sekolah / Turso)
                  dilakukan di Web Admin server, lalu buat kode KOSP2 di sana.
                </p>
              ) : null}
            </>
          ) : null}
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="bootstrap-btn-cancel min-h-10 w-full rounded-xl border border-white/15 px-3 text-xs font-bold text-slate-300"
            >
              Kembali ke layar login
            </button>
          ) : null}
        </div>
      </section>
    </main>
  );
}
