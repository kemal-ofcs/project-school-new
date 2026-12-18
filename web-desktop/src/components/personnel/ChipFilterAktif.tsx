"use client";

import { Icon } from "@/components/ui/Icon";

export interface FilterChipItem {
  id: string;
  label: string;
  value: string;
  onRemove: () => void;
}

interface ChipFilterAktifProps {
  chips: FilterChipItem[];
  onResetAll: () => void;
  className?: string;
}

export function ChipFilterAktif({
  chips,
  onResetAll,
  className = "",
}: ChipFilterAktifProps) {
  if (chips.length === 0) return null;

  return (
    <section
      className={`flex flex-wrap items-center gap-2 text-xs ${className}`}
      aria-label="Filter yang sedang aktif"
    >
      {chips.map((chip) => (
        <span
          key={chip.id}
          className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 py-1 pr-1.5 pl-2.5 text-[11px] font-medium text-sky-200"
        >
          <span className="text-slate-400">{chip.label}:</span>
          <span className="font-semibold">{chip.value}</span>
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={`Hapus filter ${chip.label}`}
            className="grid size-4 place-items-center rounded-full text-slate-300 transition hover:bg-sky-500/25 hover:text-white"
          >
            <Icon name="x" className="size-3" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={onResetAll}
        className="rounded-full border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:bg-slate-800"
      >
        Reset Filter
      </button>
    </section>
  );
}
