"use client";

import { useEffect, useRef } from "react";
import { hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import { drainSlipEmailGateway } from "@/lib/gateways/payroll-slip-email";
import {
  IZIN_SLIP_EMAIL_KIRIM,
  SLIP_EMAIL_BATCH,
} from "@/lib/validations/payroll-slip-email";

const INTERVAL_MS = 60 * 1000;
const MAX_BATCH_PER_SIKLUS = 15;

/**
 * Menguras antrean email slip gaji secara otomatis selama aplikasi terbuka.
 *
 * Hanya aktif untuk sesi pemegang izin `payroll.slip.send` (termasuk
 * Superadmin). Pengirim di backend yang memeriksa sakelar otomatis (`aktif`)
 * dan `aktif_sejak`; beberapa sesi aman berjalan bersamaan karena setiap
 * baris diklaim atomik dan ID otomatis bersifat deterministik.
 */
export function AutoSlipEmailRunner() {
  const { isAuthenticated, user } = useAuth();
  const bolehKirim =
    isAuthenticated && hasPermission(user, IZIN_SLIP_EMAIL_KIRIM);
  const isRunningRef = useRef(false);
  const pesanTerakhirRef = useRef("");

  useEffect(() => {
    if (!bolehKirim) return;
    let cancelled = false;

    const kuras = async () => {
      if (cancelled || isRunningRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }
      isRunningRef.current = true;
      try {
        for (let i = 0; i < MAX_BATCH_PER_SIKLUS; i++) {
          if (
            cancelled ||
            (typeof navigator !== "undefined" && navigator.onLine === false)
          ) {
            break;
          }
          const hasil = await drainSlipEmailGateway(false);
          if (
            cancelled ||
            hasil.dihentikanGlobal ||
            hasil.terkirim + hasil.gagal < SLIP_EMAIL_BATCH
          ) {
            break;
          }
        }
        pesanTerakhirRef.current = "";
      } catch (error) {
        if (cancelled) return;
        const pesan = error instanceof Error ? error.message : String(error);
        if (pesan !== pesanTerakhirRef.current) {
          pesanTerakhirRef.current = pesan;
          console.warn("[AutoSlipEmailRunner] Kirim slip email gagal:", pesan);
        }
      } finally {
        isRunningRef.current = false;
      }
    };

    const initialTimer = setTimeout(() => void kuras(), 25_000);
    const intervalTimer = setInterval(() => void kuras(), INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
    };
  }, [bolehKirim]);

  return null;
}
