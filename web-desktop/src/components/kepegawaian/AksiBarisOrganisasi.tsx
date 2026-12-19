"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "@/components/ui/Icon";
import { TooltipCepat } from "./TooltipCepat";

export interface AksiAmanItem {
  id: string;
  label: string;
  icon: IconName;
  onClick: () => void;
  disabled?: boolean;
}

export interface AksiBerisikoItem {
  id: string;
  label: string;
  icon: IconName;
  tone?: "default" | "danger";
  onClick: () => void;
  disabled?: boolean;
  pemisahSebelum?: boolean;
}

/**
 * Pola aksi baris seragam di Tab Organisasi:
 * - Desktop (`>= md`): maks 2 ghost icon button + TooltipCepat (150ms) dan menu `[⋮]`
 * - Mobile (`< md`): 1 tombol `[⋮]` membuka Bottom Sheet berlabel lengkap
 */
export function AksiBarisOrganisasi({
  namaItem,
  aksiAman,
  aksiBerisiko = [],
}: {
  namaItem: string;
  aksiAman: AksiAmanItem[];
  aksiBerisiko?: AksiBerisikoItem[];
}) {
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
    const width = menuRef.current?.offsetWidth || 200;
    const height =
      menuRef.current?.offsetHeight || aksiBerisiko.length * 40 + 20;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp =
      spaceBelow < Math.min(height, 180) && spaceAbove > spaceBelow;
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
  }, [aksiBerisiko.length]);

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

  if (aksiAman.length === 0 && aksiBerisiko.length === 0) return null;

  const firstDangerIndex = aksiBerisiko.findIndex((a) => a.tone === "danger");

  return (
    <>
      <div className="hidden items-center gap-1 md:flex">
        {aksiAman.slice(0, 2).map((a) => (
          <TooltipCepat key={a.id} label={a.label}>
            <button
              type="button"
              disabled={a.disabled}
              aria-label={`${a.label} ${namaItem}`}
              onClick={a.onClick}
              className="inline-grid size-8 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <Icon name={a.icon} className="size-4" />
            </button>
          </TooltipCepat>
        ))}

        {aksiBerisiko.length > 0 ? (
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

      <div className="flex md:hidden">
        <button
          ref={sheetTriggerRef}
          type="button"
          aria-label={`Menu aksi untuk ${namaItem}`}
          aria-expanded={sheetOpen}
          aria-haspopup="dialog"
          onClick={() => setSheetOpen(true)}
          className="inline-grid min-h-10 min-w-10 place-items-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <Icon name="more-vertical" className="size-5" />
        </button>
      </div>

      {menuOpen && mounted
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
              className="personnel-surface-panel fixed z-[120] min-w-[184px] rounded-xl border p-1.5 shadow-2xl"
            >
              {aksiBerisiko.map((item, idx) => {
                const perluPemisah =
                  item.pemisahSebelum || (idx > 0 && idx === firstDangerIndex);
                return (
                  <div key={item.id}>
                    {perluPemisah ? (
                      <hr className="my-1 border-0 border-t border-white/10" />
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setMenuOpen(false);
                        item.onClick();
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition disabled:opacity-45 ${
                        item.tone === "danger"
                          ? "text-rose-300 hover:bg-rose-500/15"
                          : "text-slate-200 hover:bg-white/10"
                      }`}
                    >
                      <Icon name={item.icon} className="size-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  </div>
                );
              })}
            </div>,
            document.body,
          )
        : null}

      {sheetOpen && mounted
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
                  {aksiAman.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={item.disabled}
                      onClick={() => {
                        setSheetOpen(false);
                        item.onClick();
                      }}
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-slate-100 transition hover:bg-white/10 disabled:opacity-45"
                    >
                      <Icon name={item.icon} className="size-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  ))}

                  {aksiAman.length > 0 && aksiBerisiko.length > 0 ? (
                    <hr className="my-2 border-0 border-t border-white/10" />
                  ) : null}

                  {aksiBerisiko.map((item, idx) => {
                    const perluPemisah =
                      item.pemisahSebelum ||
                      (idx > 0 && idx === firstDangerIndex);
                    return (
                      <div key={item.id}>
                        {perluPemisah ? (
                          <hr className="my-2 border-0 border-t border-white/10" />
                        ) : null}
                        <button
                          type="button"
                          disabled={item.disabled}
                          onClick={() => {
                            setSheetOpen(false);
                            item.onClick();
                          }}
                          className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold transition disabled:opacity-45 ${
                            item.tone === "danger"
                              ? "text-rose-300 hover:bg-rose-500/15"
                              : "text-slate-100 hover:bg-white/10"
                          }`}
                        >
                          <Icon name={item.icon} className="size-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
