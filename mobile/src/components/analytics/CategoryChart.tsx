"use client";

import type { CategorySlice } from "@/lib/validations/executive-analytics";
import {
  type CompactValueKind,
  formatCompactId,
  maskSensitiveValue,
} from "./chart-layout";

export type CategoryChartMode = "donut" | "bar";

const TONE_VAR: Record<CategorySlice["tone"], string> = {
  tepat: "--chart-tepat",
  telat: "--chart-telat",
  izin: "--chart-izin",
  alfa: "--chart-alfa",
  masuk: "--chart-kas-masuk",
  keluar: "--chart-kas-keluar",
  anomaly: "--chart-anomaly",
};

interface CategoryChartProps {
  slices: readonly CategorySlice[];
  mode: CategoryChartMode;
  valueKind: CompactValueKind;
  privacyMode?: boolean;
  sensitive?: boolean;
  showLabels?: boolean;
  onSliceSelect?: (slice: CategorySlice) => void;
  ariaLabel: string;
}

export function CategoryChart({
  slices,
  mode,
  valueKind,
  privacyMode = false,
  sensitive = false,
  showLabels = true,
  onSliceSelect,
  ariaLabel,
}: CategoryChartProps) {
  const mask = privacyMode && sensitive;
  const nonZero = slices.filter((s) => s.value > 0);
  const total = nonZero.reduce((acc, s) => acc + s.value, 0);

  if (nonZero.length === 0 || total <= 0) {
    return (
      <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-slate-700/70 bg-slate-950/30 text-xs text-slate-400">
        Belum ada rincian kategori.
      </div>
    );
  }

  if (mode === "bar") {
    const maxVal = Math.max(...nonZero.map((s) => s.value), 1);
    return (
      <ul className="space-y-2.5" aria-label={ariaLabel}>
        {nonZero.map((slice) => {
          const pct = Math.round((slice.value / total) * 100);
          const barW = Math.max(4, Math.round((slice.value / maxVal) * 100));
          return (
            <li key={slice.key}>
              <button
                type="button"
                onClick={() => onSliceSelect?.(slice)}
                className="w-full text-left space-y-1 rounded-xl border border-transparent p-1.5 transition hover:border-slate-700 hover:bg-slate-800/40"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-slate-200">
                    {slice.label}
                    {slice.count > 0 ? (
                      <span className="ml-1.5 text-slate-400">
                        ({slice.count})
                      </span>
                    ) : null}
                  </span>
                  {showLabels ? (
                    <span className="shrink-0 font-mono-data font-semibold text-slate-100">
                      {maskSensitiveValue(
                        formatCompactId(slice.value, valueKind),
                        mask,
                        valueKind,
                      )}{" "}
                      <span className="text-slate-400">({pct}%)</span>
                    </span>
                  ) : null}
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${barW}%`,
                      backgroundColor: `var(${TONE_VAR[slice.tone]})`,
                    }}
                  />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox="0 0 160 160"
        className="size-40 shrink-0 -rotate-90"
      >
        {nonZero.map((slice) => {
          const frac = slice.value / total;
          const dash = frac * circumference;
          const segOffset = offset;
          offset += dash;
          return (
            // biome-ignore lint/a11y/useSemanticElements: elemen SVG tidak bisa diganti <button>
            <circle
              key={slice.key}
              cx={80}
              cy={80}
              r={radius}
              fill="none"
              strokeWidth={22}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-segOffset}
              style={{
                stroke: `var(${TONE_VAR[slice.tone]})`,
                cursor: "pointer",
              }}
              role="button"
              tabIndex={0}
              aria-label={slice.label}
              onClick={() => onSliceSelect?.(slice)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSliceSelect?.(slice);
                }
              }}
            />
          );
        })}
      </svg>
      <div className="w-full min-w-0 space-y-1.5">
        {nonZero.map((slice) => {
          const pct = Math.round((slice.value / total) * 100);
          return (
            <button
              key={slice.key}
              type="button"
              onClick={() => onSliceSelect?.(slice)}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-slate-800/60"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: `var(${TONE_VAR[slice.tone]})` }}
                />
                <span className="truncate text-slate-200">{slice.label}</span>
              </span>
              {showLabels ? (
                <span className="shrink-0 font-mono-data font-semibold text-slate-100">
                  {maskSensitiveValue(
                    formatCompactId(slice.value, valueKind),
                    mask,
                    valueKind,
                  )}{" "}
                  <span className="text-slate-400">({pct}%)</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
