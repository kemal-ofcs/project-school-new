"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type { SesiLuarJadwal } from "@/lib/validations/cakupan-guru";

/** Sesi mengajar berhonor di luar jadwal untuk satu periode payroll (T-32). */
export async function daftarSesiLuarJadwal(
  periodStart: string,
  periodEnd: string,
): Promise<SesiLuarJadwal[]> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SesiLuarJadwal[]>("desktop_payroll_sesi_luar_jadwal", {
      periodStart,
      periodEnd,
    });
  }
  const response = await requestWebApi<{ data: SesiLuarJadwal[] }>(
    "/api/payroll/sesi-luar-jadwal/query",
    "POST",
    { periodStart, periodEnd },
  );
  return response.data;
}
