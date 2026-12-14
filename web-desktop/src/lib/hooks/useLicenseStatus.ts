"use client";

import { useCallback, useEffect, useState } from "react";
import {
  checkLicenseOnline,
  getLicenseStatus,
  type LicenseStatus,
} from "@/lib/gateways/license";

const HEARTBEAT_STORAGE_KEY = "kos_license_hb_at";
const HEARTBEAT_INTERVAL_MS = 6 * 3_600_000;

/**
 * Status lisensi perangkat ini. Selalu `null` di Web, dan selama `enabled`
 * masih `false` (misalnya database belum dikonfigurasi).
 */
export function useLicenseStatus(enabled = true) {
  const [status, setStatus] = useState<LicenseStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await getLicenseStatus();
      setStatus(next);
      if (next?.onlineCheckEnabled) {
        try {
          const lastAt = Number(
            window.localStorage.getItem(HEARTBEAT_STORAGE_KEY) ?? "0",
          );
          if (Date.now() - lastAt >= HEARTBEAT_INTERVAL_MS) {
            window.localStorage.setItem(
              HEARTBEAT_STORAGE_KEY,
              String(Date.now()),
            );
            void checkLicenseOnline()
              .then((res) => {
                if (res?.synced) setStatus(res.status);
              })
              .catch(() => {});
          }
        } catch {
          // Abaikan bila localStorage tidak tersedia.
        }
      }
      return next;
    } catch {
      // Status lisensi yang gagal dibaca tidak boleh menutup layar login:
      // gerbang sebenarnya ada di `desktop_login`, yang akan menolak dengan
      // pesannya sendiri.
      setStatus(null);
      return null;
    }
  }, []);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  return { status, refresh, setStatus };
}
