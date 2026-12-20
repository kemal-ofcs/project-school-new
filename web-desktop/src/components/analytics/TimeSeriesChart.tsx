"use client";

import { useState } from "react";
import type { TimeSeriesPoint } from "@/lib/validations/executive-analytics";
import {
  type CompactValueKind,
  computeNiceScale,
  formatCompactId,
  type LabelBox,
  maskSensitiveValue,
  resolve2DLabelCollisions,
  selectSmartLabelIndices,
} from "./chart-layout";

export type TimeSeriesMode = "line" | "area" | "bar" | "combo";

interface TimeSeriesChartProps {
  data: readonly TimeSeriesPoint[];
  mode: TimeSeriesMode;
  valueKind: CompactValueKind;
  secondaryKind?: CompactValueKind;
  primaryLabel?: string;
  secondaryLabel?: string;
  primaryColorVar?: string;
  secondaryColorVar?: string;
  referenceValue?: number;
  referenceLabel?: string;
  showLabels?: boolean;
  privacyMode?: boolean;
  sensitive?: boolean;
  onPointSelect?: (point: TimeSeriesPoint) => void;
  ariaLabel: string;
}

export function TimeSeriesChart({
  data,
  mode,
  valueKind,
  secondaryKind,
  primaryLabel = "Utama",
  secondaryLabel = "Pembanding",
  primaryColorVar = "--chart-tepat",
  secondaryColorVar = "--chart-kas-keluar",
  referenceValue,
  referenceLabel,
  showLabels = true,
  privacyMode = false,
  sensitive = false,
  onPointSelect,
  ariaLabel,
}: TimeSeriesChartProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const mask = privacyMode && sensitive;

  if (data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-700/70 bg-slate-950/30 text-xs text-slate-400">
        Belum ada data pada rentang waktu ini.
      </div>
    );
  }

  const width = 660;
  const height = 250;
  const padL = 72;
  const padR = mode === "combo" ? 64 : 22;
  const padT = 28;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const hasSecondary = data.some((d) => d.secondary !== undefined);
  const primaryVals = data.map((d) => d.primary);
  const allLeft = [...primaryVals];
  if (mode !== "combo" && hasSecondary) {
    for (const d of data) {
      if (d.secondary !== undefined) allLeft.push(d.secondary);
    }
  }
  if (referenceValue !== undefined) allLeft.push(referenceValue);
  const minLeft = Math.min(0, ...allLeft);
  const maxLeft = Math.max(1, ...allLeft);
  const scaleL = computeNiceScale(minLeft, maxLeft, 4);

  const secVals = data.map((d) => d.secondary ?? 0);
  const scaleR =
    mode === "combo" ? computeNiceScale(0, Math.max(1, ...secVals), 4) : scaleL;

  const rawBarW = Math.max(
    8,
    Math.min(34, (plotW / Math.max(data.length, 1)) * 0.54),
  );
  const barW = mode === "bar" && hasSecondary ? Math.max(16, rawBarW) : rawBarW;
  const plotInset = Math.max(barW / 2 + 12, 28);
  const usableW = Math.max(1, plotW - plotInset * 2);

  const xAt = (i: number) => {
    if (data.length <= 1) return padL + plotW / 2;
    return padL + plotInset + (i / (data.length - 1)) * usableW;
  };
  const yLeft = (v: number) => {
    const span = scaleL.max - scaleL.min || 1;
    return padT + plotH - ((v - scaleL.min) / span) * plotH;
  };
  const yRight = (v: number) => {
    const span = scaleR.max - scaleR.min || 1;
    return padT + plotH - ((v - scaleR.min) / span) * plotH;
  };

  const refBox: LabelBox | null =
    referenceValue !== undefined && referenceLabel
      ? (() => {
          const refW = Math.max(48, referenceLabel.length * 6.4 + 10);
          return {
            id: "__ref__",
            x: width - padR - refW - 4,
            y: Math.max(6, yLeft(referenceValue) - 16),
            width: refW,
            height: 14,
          };
        })()
      : null;

  const anomalyIndices = data
    .map((d, i) => (d.anomaly ? i : -1))
    .filter((i) => i >= 0);
  const labelIndices = selectSmartLabelIndices(
    primaryVals,
    anomalyIndices,
    data.length > 14,
  );

  const rawBoxes: LabelBox[] = [];
  if (showLabels) {
    for (let i = 0; i < data.length; i++) {
      if (!labelIndices.has(i)) continue;
      const d = data[i];
      const text = maskSensitiveValue(
        formatCompactId(d.primary, valueKind),
        mask,
        valueKind,
      );
      const boxW = Math.max(40, text.length * 6.2 + 12);
      const clampedX = Math.max(
        padL + 4,
        Math.min(width - padR - boxW - 4, xAt(i) - boxW / 2),
      );
      const clampedY = Math.max(
        4,
        Math.min(height - padB - 20, yLeft(d.primary) - 24),
      );
      rawBoxes.push({
        id: String(i),
        x: clampedX,
        y: clampedY,
        width: boxW,
        height: 16,
      });
    }
  }
  const obstacles = refBox ? [refBox] : [];
  const resolvedBoxes = resolve2DLabelCollisions(rawBoxes, 4, obstacles);
  const boxById = new Map(resolvedBoxes.map((b) => [b.id, b]));

  const linePoints = data
    .map((d, i) => `${xAt(i).toFixed(1)},${yLeft(d.primary).toFixed(1)}`)
    .join(" ");
  const areaPoints = `${xAt(0).toFixed(1)},${yLeft(0).toFixed(1)} ${linePoints} ${xAt(data.length - 1).toFixed(1)},${yLeft(0).toFixed(1)}`;

  const activePoint = selectedIdx !== null ? (data[selectedIdx] ?? null) : null;

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[320px] select-none"
        >
          {scaleL.ticks.map((tick) => {
            const y = yLeft(tick);
            const label = maskSensitiveValue(
              formatCompactId(tick, valueKind),
              mask,
              valueKind,
            );
            return (
              <g key={`gl-${tick}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  strokeWidth={1}
                  style={{ stroke: "var(--chart-grid)" }}
                />
                <text
                  x={padL - 10}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={10}
                  style={{ fill: "var(--chart-axis)" }}
                >
                  {label}
                </text>
              </g>
            );
          })}

          {mode === "combo" && secondaryKind
            ? scaleR.ticks.map((tick) => {
                const y = yRight(tick);
                const label = maskSensitiveValue(
                  formatCompactId(tick, secondaryKind),
                  mask,
                  secondaryKind,
                );
                return (
                  <text
                    key={`gr-${tick}`}
                    x={width - padR + 8}
                    y={y + 4}
                    textAnchor="start"
                    fontSize={10}
                    style={{ fill: "var(--chart-axis)" }}
                  >
                    {label}
                  </text>
                );
              })
            : null}

          {referenceValue !== undefined ? (
            <g>
              <line
                x1={padL}
                y1={yLeft(referenceValue)}
                x2={width - padR}
                y2={yLeft(referenceValue)}
                strokeWidth={1.5}
                strokeDasharray="5 4"
                style={{ stroke: "var(--chart-ref-line)" }}
              />
              {refBox && referenceLabel ? (
                <text
                  x={refBox.x + refBox.width}
                  y={refBox.y + 11}
                  textAnchor="end"
                  fontSize={10}
                  fontWeight={700}
                  style={{ fill: "var(--chart-ref-line)" }}
                >
                  {referenceLabel}
                </text>
              ) : null}
            </g>
          ) : null}

          {mode === "area" ? (
            <polygon
              points={areaPoints}
              fillOpacity={0.18}
              style={{ fill: `var(${primaryColorVar})` }}
            />
          ) : null}

          {mode === "bar" || mode === "combo"
            ? data.map((d, i) => {
                const baseY = yLeft(0);
                const cx = xAt(i);
                const grouped = mode === "bar" && hasSecondary;
                const singleW = grouped ? Math.max(6, barW / 2 - 2) : barW;
                const pValY = yLeft(d.primary);
                const pTop = Math.min(baseY, pValY);
                const pH = Math.max(2, Math.abs(baseY - pValY));
                const sVal = d.secondary ?? 0;
                const sValY = yLeft(sVal);
                const sTop = Math.min(baseY, sValY);
                const sH = Math.max(
                  sVal === 0 ? 1 : 2,
                  Math.abs(baseY - sValY),
                );
                return (
                  <g key={`b-${d.date_key}`}>
                    {/* biome-ignore lint/a11y/useSemanticElements: elemen SVG tidak bisa diganti <button> */}
                    <rect
                      x={grouped ? cx - singleW - 1 : cx - singleW / 2}
                      y={pTop}
                      width={singleW}
                      height={pH}
                      rx={3}
                      fillOpacity={selectedIdx === i ? 1 : 0.85}
                      style={{
                        fill: d.anomaly
                          ? "var(--chart-anomaly)"
                          : `var(${primaryColorVar})`,
                        cursor: "pointer",
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`${primaryLabel} ${d.date_key}`}
                      onClick={() => {
                        setSelectedIdx(i);
                        onPointSelect?.(d);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedIdx(i);
                          onPointSelect?.(d);
                        }
                      }}
                    />
                    {grouped ? (
                      // biome-ignore lint/a11y/useSemanticElements: elemen SVG tidak bisa diganti <button>
                      <rect
                        x={cx + 1}
                        y={sTop}
                        width={singleW}
                        height={sH}
                        rx={3}
                        fillOpacity={selectedIdx === i ? 1 : 0.82}
                        style={{
                          fill: `var(${secondaryColorVar})`,
                          cursor: "pointer",
                        }}
                        role="button"
                        tabIndex={0}
                        aria-label={`${secondaryLabel ?? "Seri"} ${d.date_key}`}
                        onClick={() => {
                          setSelectedIdx(i);
                          onPointSelect?.(d);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedIdx(i);
                            onPointSelect?.(d);
                          }
                        }}
                      />
                    ) : null}
                  </g>
                );
              })
            : null}

          {mode === "line" || mode === "area" ? (
            <>
              <polyline
                fill="none"
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={linePoints}
                style={{ stroke: `var(${primaryColorVar})` }}
              />
              {hasSecondary ? (
                <polyline
                  fill="none"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  strokeLinejoin="round"
                  points={data
                    .map(
                      (d, i) =>
                        `${xAt(i).toFixed(1)},${yLeft(d.secondary ?? 0).toFixed(1)}`,
                    )
                    .join(" ")}
                  style={{ stroke: `var(${secondaryColorVar})` }}
                />
              ) : null}
            </>
          ) : null}

          {mode === "combo" && hasSecondary ? (
            <polyline
              fill="none"
              strokeWidth={2.5}
              strokeLinejoin="round"
              points={data
                .map(
                  (d, i) =>
                    `${xAt(i).toFixed(1)},${yRight(d.secondary ?? 0).toFixed(1)}`,
                )
                .join(" ")}
              style={{ stroke: `var(${secondaryColorVar})` }}
            />
          ) : null}

          {data.map((d, i) => {
            const cx = xAt(i);
            const cy = yLeft(d.primary);
            const showXTick =
              data.length <= 10 ||
              i === 0 ||
              i === data.length - 1 ||
              i % Math.ceil(data.length / 6) === 0;
            return (
              <g key={`pt-${d.date_key}`}>
                {mode !== "bar" ? (
                  // biome-ignore lint/a11y/useSemanticElements: elemen SVG tidak bisa diganti <button>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={d.anomaly ? 5.5 : 3.5}
                    strokeWidth={2}
                    style={{
                      fill: d.anomaly
                        ? "var(--chart-anomaly)"
                        : `var(${primaryColorVar})`,
                      stroke: "var(--chart-pill-bg)",
                      cursor: "pointer",
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`${primaryLabel} ${d.date_key}`}
                    onClick={() => {
                      setSelectedIdx(i);
                      onPointSelect?.(d);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedIdx(i);
                        onPointSelect?.(d);
                      }
                    }}
                  />
                ) : null}
                {showXTick ? (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize={10}
                    style={{ fill: "var(--chart-axis)" }}
                  >
                    {d.label}
                  </text>
                ) : null}
              </g>
            );
          })}

          {showLabels
            ? data.map((d, i) => {
                const box = boxById.get(String(i));
                if (!box) return null;
                const text = maskSensitiveValue(
                  formatCompactId(d.primary, valueKind),
                  mask,
                  valueKind,
                );
                return (
                  <g key={`lbl-${d.date_key}`} pointerEvents="none">
                    <rect
                      x={box.x}
                      y={box.y}
                      width={box.width}
                      height={box.height}
                      rx={8}
                      style={{ fill: "var(--chart-pill-bg)" }}
                    />
                    <text
                      x={box.x + box.width / 2}
                      y={box.y + 11.5}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      style={{ fill: "var(--chart-pill-text)" }}
                    >
                      {text}
                    </text>
                  </g>
                );
              })
            : null}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block size-2.5 rounded-full"
              style={{ backgroundColor: `var(${primaryColorVar})` }}
            />
            {primaryLabel}
          </span>
          {mode === "combo" || hasSecondary ? (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: `var(${secondaryColorVar})` }}
              />
              {secondaryLabel}
            </span>
          ) : null}
        </div>
        {activePoint ? (
          <div className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-slate-200">
            <span className="font-semibold">{activePoint.date_key}:</span>{" "}
            {maskSensitiveValue(
              formatCompactId(activePoint.primary, valueKind),
              mask,
              valueKind,
            )}
            {activePoint.secondary !== undefined ? (
              <span className="ml-2 text-slate-400">
                • {secondaryLabel}:{" "}
                {maskSensitiveValue(
                  formatCompactId(
                    activePoint.secondary,
                    secondaryKind ?? valueKind,
                  ),
                  mask,
                  secondaryKind ?? valueKind,
                )}
              </span>
            ) : null}
            {activePoint.anomaly_note ? (
              <span className="ml-2 text-amber-300">
                • {activePoint.anomaly_note}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
