"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/ui/Icon";
import { TooltipCepat } from "@/components/ui/TooltipCepat";

interface AksiBarisPenilaianProps {
  namaItem: string;
  onInputNilai: () => void;
  onUbah?: () => void;
  onHapus?: () => void;
}

/**
 * Aksi baris penilaian seragam:
 * - Desktop (`>= md`): tombol ringkas `Input Nilai` + ghost icon `edit` (tooltip 150ms) + menu `⋮` (`Hapus`)
 * - Mobile (`< md`): tombol `Input Nilai` + tombol menu `⋮` membuka Bottom Sheet berlabel lengkap
 */
export function AksiBarisPenilaian({
  namaItem,
  onInputNilai,
  onUbah,
  onHapus,
}: AksiBarisPenilaianProps) {
  const [mounted, setMounted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
  }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const sheetTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePos = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = menuRef.current?.offsetWidth || 168;
    const height = menuRef.current?.offsetHeight || 52;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp =
      spaceBelow < Math.min(height, 140) && spaceAbove > spaceBelow;
    const rawLeft = rect.right - width;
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
  }, []);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    updatePos();
    window.addEventListener("scroll", updatePos, true);
    window.addEventListener("resize", updatePos);
    return () => {
      window.removeEventListener("scroll", updatePos, true);
      window.removeEventListener("resize", updatePos);
    };
  }, [menuOpen, updatePos]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setSheetOpen(false);
        sheetTriggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [sheetOpen]);

  const adaAksiLain = Boolean(onUbah || onHapus);

  return (
    <>
      {/* Desktop */}
      <div className="hidden items-center gap-1.5 md:flex">
        <button
          type="button"
          onClick={onInputNilai}
          className="hris-btn-soft-blue rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-200 whitespace-nowrap transition hover:bg-sky-500/20"
        >
          Input Nilai
        </button>

        {onUbah ? (
          <TooltipCepat label="Ubah">
            <button
              type="button"
              aria-label={`Ubah ${namaItem}`}
              onClick={onUbah}
              className="inline-grid size-8 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <Icon name="edit" className="size-4" />
            </button>
          </TooltipCepat>
        ) : null}

        {onHapus ? (
          <TooltipCepat label="Aksi lainnya">
            <button
              ref={triggerRef}
              type="button"
              aria-label={`Aksi lainnya untuk ${namaItem}`}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-grid size-8 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <Icon name="more-vertical" className="size-4" />
            </button>
          </TooltipCepat>
        ) : null}
      </div>

      {/* Mobile */}
      <div className="flex items-center gap-1.5 md:hidden">
        <button
          type="button"
          onClick={onInputNilai}
          className="hris-btn-soft-blue min-h-9 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 text-xs font-semibold text-sky-200 whitespace-nowrap transition hover:bg-sky-500/20"
        >
          Input Nilai
        </button>
        {adaAksiLain ? (
          <button
            ref={sheetTriggerRef}
            type="button"
            aria-label={`Menu aksi untuk ${namaItem}`}
            aria-expanded={sheetOpen}
            aria-haspopup="dialog"
            onClick={() => setSheetOpen(true)}
            className="inline-grid size-9 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <Icon name="more-vertical" className="size-4" />
          </button>
        ) : null}
      </div>

      {menuOpen && mounted && onHapus
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={`Aksi lainnya untuk ${namaItem}`}
              style={{
                top: pos.top !== undefined ? `${pos.top}px` : undefined,
                bottom:
                  pos.bottom !== undefined ? `${pos.bottom}px` : undefined,
                left: `${pos.left}px`,
              }}
              className="personnel-surface-panel fixed z-[120] min-w-[160px] rounded-xl border p-1.5 shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onHapus();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-rose-300 transition hover:bg-rose-500/15"
              >
                <Icon name="trash" className="size-4 shrink-0" />
                <span>Hapus</span>
              </button>
            </div>,
            document.body,
          )
        : null}

      {sheetOpen && mounted && adaAksiLain
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Aksi untuk ${namaItem}`}
              className="fixed inset-0 z-[130] flex items-end bg-slate-950/60 backdrop-blur-[2px] md:hidden"
            >
              <button
                type="button"
                aria-label="Tutup menu aksi"
                onClick={() => setSheetOpen(false)}
                className="absolute inset-0 cursor-default"
                tabIndex={-1}
              />
              <div className="personnel-surface-panel relative z-10 w-full rounded-t-2xl border-t p-4 shadow-2xl">
                <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <p className="truncate text-sm font-semibold text-white">
                    {namaItem}
                  </p>
                  <button
                    type="button"
                    aria-label="Tutup menu aksi"
                    onClick={() => setSheetOpen(false)}
                    className="inline-grid size-8 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
                  >
                    <Icon name="x" className="size-4" />
                  </button>
                </div>
                <div className="space-y-1">
                  {onUbah ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSheetOpen(false);
                        onUbah();
                      }}
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-slate-100 transition hover:bg-white/10"
                    >
                      <Icon name="edit" className="size-4 shrink-0" />
                      <span>Ubah</span>
                    </button>
                  ) : null}
                  {onHapus ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSheetOpen(false);
                        onHapus();
                      }}
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-rose-300 transition hover:bg-rose-500/15"
                    >
                      <Icon name="trash" className="size-4 shrink-0" />
                      <span>Hapus</span>
                    </button>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
