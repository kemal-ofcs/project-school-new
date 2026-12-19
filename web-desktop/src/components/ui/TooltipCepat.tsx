"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

/**
 * Tooltip hover/focus cepat (default 150ms) lewat portal `document.body`.
 * Menghindari `title` bawaan browser yang lambat dan terpotong wadah scroll.
 */
export function TooltipCepat({
  label,
  delayMs = 150,
  children,
}: {
  label: string;
  delayMs?: number;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idTip = useId();

  useEffect(() => {
    setMounted(true);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const bersihkanTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const bukaNanti = useCallback(() => {
    bersihkanTimer();
    timerRef.current = setTimeout(() => {
      setOpen(true);
    }, delayMs);
  }, [bersihkanTimer, delayMs]);

  const tutupSegera = useCallback(() => {
    bersihkanTimer();
    setOpen(false);
  }, [bersihkanTimer]);

  const hitungPosisi = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = tipRef.current?.offsetWidth || Math.max(80, label.length * 7);
    const height = tipRef.current?.offsetHeight || 28;
    const spaceAbove = rect.top - 8;
    const showAbove = spaceAbove >= height + 6;
    const rawTop = showAbove ? rect.top - height - 6 : rect.bottom + 6;
    const rawLeft = rect.left + rect.width / 2 - width / 2;
    setPos({
      top: Math.max(8, Math.min(rawTop, window.innerHeight - height - 8)),
      left: Math.max(8, Math.min(rawLeft, window.innerWidth - width - 8)),
    });
  }, [label.length]);

  useLayoutEffect(() => {
    if (!open) return;
    hitungPosisi();
    window.addEventListener("scroll", tutupSegera, true);
    window.addEventListener("resize", tutupSegera);
    return () => {
      window.removeEventListener("scroll", tutupSegera, true);
      window.removeEventListener("resize", tutupSegera);
    };
  }, [open, hitungPosisi, tutupSegera]);

  useEffect(() => {
    const el = triggerRef.current;
    if (!el) return;
    el.addEventListener("mouseenter", bukaNanti);
    el.addEventListener("mouseleave", tutupSegera);
    el.addEventListener("focusin", bukaNanti);
    el.addEventListener("focusout", tutupSegera);
    return () => {
      el.removeEventListener("mouseenter", bukaNanti);
      el.removeEventListener("mouseleave", tutupSegera);
      el.removeEventListener("focusin", bukaNanti);
      el.removeEventListener("focusout", tutupSegera);
    };
  }, [bukaNanti, tutupSegera]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") tutupSegera();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", tutupSegera, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", tutupSegera, true);
    };
  }, [open, tutupSegera]);

  return (
    <>
      <span
        ref={triggerRef}
        className="inline-flex"
        aria-describedby={open ? idTip : undefined}
      >
        {children}
      </span>
      {open && mounted
        ? createPortal(
            <div
              ref={tipRef}
              id={idTip}
              role="tooltip"
              style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
              className="hris-tooltip pointer-events-none fixed z-[140] whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium shadow-lg"
            >
              {label}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/**
 * Popover klik lewat portal `document.body`, dengan auto-flip, clamp viewport,
 * tutup saat klik di luar atau Escape (mengembalikan fokus ke pemicu).
 */
export function PopoverCepat({
  trigger,
  triggerAriaLabel,
  triggerClassName = "inline-flex items-center gap-1 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60",
  align = "left",
  maxWidthClass = "max-w-xs",
  children,
}: {
  trigger: ReactNode;
  triggerAriaLabel: string;
  triggerClassName?: string;
  align?: "left" | "right";
  maxWidthClass?: string;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
  }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePos = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = popRef.current?.offsetWidth || 280;
    const height = popRef.current?.offsetHeight || 120;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp =
      spaceBelow < Math.min(height, 180) && spaceAbove > spaceBelow;
    const rawLeft = align === "right" ? rect.right - width : rect.left;
    const clampedLeft = Math.max(
      8,
      Math.min(rawLeft, window.innerWidth - width - 8),
    );
    if (openUp) {
      setPos({
        bottom: window.innerHeight - rect.top + 6,
        left: clampedLeft,
      });
    } else {
      setPos({
        top: rect.bottom + 6,
        left: clampedLeft,
      });
    }
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePos();
    window.addEventListener("scroll", updatePos, true);
    window.addEventListener("resize", updatePos);
    return () => {
      window.removeEventListener("scroll", updatePos, true);
      window.removeEventListener("resize", updatePos);
    };
  }, [open, updatePos]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={triggerAriaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && mounted
        ? createPortal(
            <div
              ref={popRef}
              role="dialog"
              aria-label={triggerAriaLabel}
              style={{
                top: pos.top !== undefined ? `${pos.top}px` : undefined,
                bottom:
                  pos.bottom !== undefined ? `${pos.bottom}px` : undefined,
                left: `${pos.left}px`,
              }}
              className={`hris-popover fixed z-[130] w-[calc(100vw-1rem)] ${maxWidthClass} rounded-xl border p-3 text-xs leading-relaxed shadow-xl`}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
