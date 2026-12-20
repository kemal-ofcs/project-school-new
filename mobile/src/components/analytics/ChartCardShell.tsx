"use client";

import type { ReactNode } from "react";

export interface ChartModeOption<M extends string> {
  id: M;
  label: string;
}

interface ChartCardShellProps<M extends string> {
  title: string;
  subtitle?: string;
  modes?: readonly ChartModeOption<M>[];
  mode?: M;
  onModeChange?: (mode: M) => void;
  showLabels?: boolean;
  onToggleLabels?: () => void;
  extraAction?: ReactNode;
  children: ReactNode;
}

export function ChartCardShell<M extends string>({
  title,
  subtitle,
  modes,
  mode,
  onModeChange,
  showLabels = true,
  onToggleLabels,
  extraAction,
  children,
}: ChartCardShellProps<M>) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold text-slate-100">
            {title}
          </h3>
          {subtitle ? (
            <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {extraAction}
          {onToggleLabels ? (
            <button
              type="button"
              onClick={onToggleLabels}
              aria-label={`Tampilkan angka label grafik ${title}`}
              aria-pressed={showLabels}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                showLabels
                  ? "border-sky-500/60 bg-sky-700 text-on-accent"
                  : "border-slate-700 bg-slate-950/60 text-slate-300 hover:bg-slate-800"
              }`}
            >
              # Angka
            </button>
          ) : null}
          {modes && modes.length > 1 && onModeChange ? (
            <div
              role="group"
              aria-label={`Mode tampilan grafik ${title}`}
              className="inline-flex rounded-lg border border-slate-700 bg-slate-950/70 p-0.5"
            >
              {modes.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onModeChange(opt.id)}
                  aria-pressed={mode === opt.id}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                    mode === opt.id
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-300 hover:text-slate-100"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {children}
    </section>
  );
}
