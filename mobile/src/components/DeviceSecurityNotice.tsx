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
      <div
        role="alertdialog"
        aria-modal="true"
        className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950 p-6 text-slate-100"
      >
        <div className="w-full max-w-md rounded-3xl border border-rose-500/40 bg-slate-900 p-6 shadow-2xl">
          <p className="text-xs font-black uppercase tracking-wider text-rose-300">
            Integritas Aplikasi Ditolak
          </p>
          <h2 className="mt-2 text-xl font-black text-white">
            Akses Dihentikan Sementara
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-300">
            {status.tamperReason ||
              "Modifikasi paket atau alat instrumentasi terdeteksi pada perangkat ini. Pasang ulang aplikasi resmi dari sekolah."}
          </p>
        </div>
      </div>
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
