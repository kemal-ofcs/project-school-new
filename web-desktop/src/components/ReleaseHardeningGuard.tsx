"use client";

import { useEffect } from "react";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";

/**
 * Hardening build rilis Desktop: blokir menu konteks Inspect dan shortcut
 * DevTools (F12, Ctrl+Shift+I/J/C, Ctrl+U) di runtime produksi Tauri.
 */
export function ReleaseHardeningGuard() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !isDesktopRuntime()) {
      return;
    }

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase();
      const mod = event.ctrlKey || event.metaKey;
      const blocked =
        event.key === "F12" ||
        (mod &&
          event.shiftKey &&
          (key === "I" || key === "J" || key === "C")) ||
        (mod && key === "U");
      if (blocked) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    document.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  return null;
}
