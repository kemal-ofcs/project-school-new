"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "@/components/ui/Icon";

export interface MenuDropdownItem {
  id: string;
  label: string;
  subtitle?: string;
  icon?: IconName;
  disabled?: boolean;
  tone?: "default" | "danger" | "accent";
  href?: string;
  onClick?: () => void;
}

interface MenuDropdownProps {
  triggerLabel?: string;
  triggerAriaLabel: string;
  triggerIcon?: IconName;
  triggerClassName?: string;
  showChevron?: boolean;
  align?: "left" | "right";
  items: MenuDropdownItem[];
  disabled?: boolean;
}

export function MenuDropdown({
  triggerLabel,
  triggerAriaLabel,
  triggerIcon,
  triggerClassName = "inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50",
  showChevron = true,
  align = "right",
  items,
  disabled = false,
}: MenuDropdownProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
  }>({ top: 0, left: 0 });

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = menuRef.current?.offsetWidth || 232;
    const menuHeight = menuRef.current?.offsetHeight || items.length * 44 + 16;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp =
      spaceBelow < Math.min(menuHeight, 220) && spaceAbove > spaceBelow;

    const rawLeft = align === "right" ? rect.right - menuWidth : rect.left;
    const clampedLeft = Math.max(
      8,
      Math.min(rawLeft, window.innerWidth - menuWidth - 8),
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
  }, [align, items.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  const itemToneClass = (tone?: MenuDropdownItem["tone"]) => {
    if (tone === "danger") {
      return "text-rose-300 hover:bg-rose-500/15";
    }
    if (tone === "accent") {
      return "text-sky-300 hover:bg-sky-500/15";
    }
    return "text-slate-200 hover:bg-slate-800/80";
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={triggerAriaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className={triggerClassName}
      >
        {triggerIcon ? <Icon name={triggerIcon} className="size-3.5" /> : null}
        {triggerLabel ? <span>{triggerLabel}</span> : null}
        {showChevron ? (
          <Icon
            name="chevron-down"
            className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          />
        ) : null}
      </button>

      {open && mounted
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={triggerAriaLabel}
              style={{
                top: pos.top !== undefined ? `${pos.top}px` : undefined,
                bottom:
                  pos.bottom !== undefined ? `${pos.bottom}px` : undefined,
                left: `${pos.left}px`,
              }}
              className="personnel-surface-panel fixed z-[120] min-w-[216px] max-w-[280px] rounded-2xl border p-1.5 shadow-2xl"
            >
              {items.map((item) => {
                const content = (
                  <>
                    {item.icon ? (
                      <Icon
                        name={item.icon}
                        className="mt-0.5 size-4 shrink-0 opacity-85"
                      />
                    ) : null}
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block text-xs font-semibold leading-snug">
                        {item.label}
                      </span>
                      {item.subtitle ? (
                        <span className="mt-0.5 block text-[10px] leading-tight text-slate-400">
                          {item.subtitle}
                        </span>
                      ) : null}
                    </span>
                  </>
                );

                const baseClass = `flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-xs transition ${itemToneClass(item.tone)} ${item.disabled ? "pointer-events-none opacity-45" : ""}`;

                if (item.href && !item.disabled) {
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      role="menuitem"
                      onClick={() => setOpen(false)}
                      className={baseClass}
                    >
                      {content}
                    </Link>
                  );
                }

                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      setOpen(false);
                      item.onClick?.();
                    }}
                    className={baseClass}
                  >
                    {content}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
