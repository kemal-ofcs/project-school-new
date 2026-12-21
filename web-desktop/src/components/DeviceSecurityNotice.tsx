"use client";

import { useEffect, useState } from "react";
import { getDeviceSecurityStatusGateway } from "@/lib/gateways/keamanan";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import type { DeviceSecurityStatus } from "@/lib/validations/keamanan-canary";

/**
 * Penjaga antarmuka untuk integritas aplikasi (Anti-Repackaging & Anti-Frida)
 * serta banner peringatan hybrid pada perangkat Android ter-root (K-9).
 */
export function DeviceSecurityNotice() {
  const [status, setStatus] = useState<DeviceSecurityStatus | null>(null);

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let aktif = true;
    void getDeviceSecurityStatusGateway()
      .then((hasil) => {
        if (aktif) setStatus(hasil);
      })
      .catch(() => undefined);
    return () => {
      aktif = false;
    };
  }, []);

  if (!status) return null;

  if (status.tamperBlocked) {
    return (
      <dialog
        open
        aria-modal="true"
        aria-labelledby="device-security-block-title"
        aria-describedby="device-security-block-desc"
        className="fixed inset-0 z-[200] m-0 flex h-dvh max-h-none w-dvw max-w-none items-center justify-center border-0 bg-slate-950 p-6 text-slate-100"
      >
        <div className="w-full max-w-md rounded-3xl border border-rose-500/40 bg-slate-900 p-6 shadow-2xl">
          <p className="text-xs font-black uppercase tracking-wider text-rose-300">
            Integritas Aplikasi Ditolak
          </p>
          <h2
            id="device-security-block-title"
            className="mt-2 text-xl font-black text-white"
          >
            Akses Dihentikan Sementara
          </h2>
          <p
            id="device-security-block-desc"
            className="mt-3 text-sm leading-6 text-slate-300"
          >
            {status.tamperReason ||
              "Modifikasi paket atau alat instrumentasi terdeteksi pada perangkat ini. Pasang ulang aplikasi resmi dari sekolah."}
          </p>
        </div>
      </dialog>
    );
  }

  if (!status.rootDetected) return null;

  return (
    <output className="relative z-40 block border-b border-amber-400/40 bg-amber-950/90 px-4 py-2.5 text-xs font-semibold text-amber-100">
      Perangkat ini terdeteksi dalam kondisi <strong>root</strong>. Untuk
      keamanan data sekolah, fitur sensitif (keuangan, payroll, dan
      administrasi) diblokir sementara.
    </output>
  );
}
