"use client";

import type { DrilldownHeatmapCell } from "@/lib/validations/executive-analytics";

const STATUS_COLOR: Record<DrilldownHeatmapCell["status"], string> = {
  Hadir: "--chart-tepat",
  Terlambat: "--chart-telat",
  Izin: "--chart-izin",
  Sakit: "--chart-izin",
  Alfa: "--chart-alfa",
  Kosong: "--chart-grid",
};

interface CalendarHeatmapProps {
  cells: readonly DrilldownHeatmapCell[];
}

export function CalendarHeatmap({ cells }: CalendarHeatmapProps) {
  if (cells.length === 0) {
    return (
      <p className="text-xs text-slate-400">
        Belum ada catatan kehadiran harian pada rentang ini.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-5 sm:grid-cols-7 gap-1.5">
        {cells.map((cell) => (
          <div
            key={cell.tanggal}
            title={`${cell.tanggal}: ${cell.status}${cell.menit_terlambat > 0 ? ` (${cell.menit_terlambat}m)` : ""}`}
            className="rounded-lg border border-slate-700/60 p-2 text-center text-[10px]"
            style={{
              backgroundColor: `color-mix(in srgb, var(${STATUS_COLOR[cell.status]}) 24%, transparent)`,
            }}
          >
            <div className="font-mono-data font-bold text-slate-100">
              {cell.tanggal.slice(5, 10)}
            </div>
            <div className="text-slate-300 truncate">{cell.status}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
        {(["Hadir", "Terlambat", "Izin", "Alfa"] as const).map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: `var(${STATUS_COLOR[status]})` }}
            />
            {status}
          </span>
        ))}
      </div>
    </div>
  );
}
