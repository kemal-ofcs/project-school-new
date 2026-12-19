"use client";

import type { ReactNode } from "react";
import { KARTU_SEKSI } from "./gaya";

/**
 * Pembungkus 1 kartu seksi seragam untuk seluruh 10 seksi Tab Organisasi.
 * Menggunakan `scroll-mt-24` agar smooth scroll dari Scrollspy tidak tertutup header.
 */
export function KartuSeksiOrganisasi({
  idSeksi,
  idJudul,
  judul,
  jumlah,
  deskripsi,
  aksiHeader,
  nada = "default",
  children,
}: {
  idSeksi: string;
  idJudul: string;
  judul: string;
  jumlah?: number | null;
  deskripsi?: string;
  aksiHeader?: ReactNode;
  nada?: "default" | "peringatan";
  children: ReactNode;
}) {
  const kelasKartu =
    nada === "peringatan"
      ? "rounded-2xl border border-amber-300/30 bg-amber-300/5"
      : KARTU_SEKSI;

  return (
    <section
      id={idSeksi}
      aria-labelledby={idJudul}
      className={`scroll-mt-24 overflow-hidden ${kelasKartu}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3.5 sm:px-5">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={idJudul} className="text-base font-semibold text-white">
              {judul}
            </h2>
            {typeof jumlah === "number" ? (
              <span
                className={`rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                  nada === "peringatan"
                    ? "border-amber-300/35 bg-amber-300/15 text-amber-100"
                    : "border-white/10 bg-slate-800/80 text-slate-300"
                }`}
              >
                {jumlah}
              </span>
            ) : null}
          </div>
          {deskripsi ? (
            <p className="text-xs leading-relaxed text-slate-400">
              {deskripsi}
            </p>
          ) : null}
        </div>
        {aksiHeader ? <div className="shrink-0">{aksiHeader}</div> : null}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}
