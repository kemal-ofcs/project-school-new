"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";

interface PopoverFilterProps {
  activeCount: number;
  label?: string;
  title?: string;
  onReset?: () => void;
  children: ReactNode;
}

export function PopoverFilter({
  activeCount,
  label = "Filter Lainnya",
  title = "Filter Tambahan",
  onReset,
  children,
}: PopoverFilterProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (wrapperRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ${
          open || activeCount > 0
            ? "border-sky-500/60 bg-sky-500/15 text-sky-300"
            : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
        }`}
      >
        <Icon name="filter" className="size-3.5 shrink-0" />
        <span>{label}</span>
        {activeCount > 0 ? (
          <span className="inline-grid size-5 place-items-center rounded-full bg-sky-600 text-[10px] font-bold text-on-accent">
            {activeCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="personnel-surface-panel absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border p-4 shadow-2xl">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <span className="text-xs font-bold">{title}</span>
            {onReset && activeCount > 0 ? (
              <button
                type="button"
                onClick={onReset}
                className="text-[11px] font-semibold text-sky-400 hover:text-sky-300"
              >
                Reset Filter
              </button>
            ) : null}
          </div>
          <div className="space-y-3">{children}</div>
        </div>
      ) : null}
    </div>
  );
}
