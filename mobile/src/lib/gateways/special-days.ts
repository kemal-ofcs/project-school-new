"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop, kickDesktopSync } from "@/lib/runtime/desktop-commands";
import type { HariKhususItem } from "@/lib/validations/hari-khusus";

export async function getDaftarHariKhusus(): Promise<HariKhususItem[]> {
  if (isDesktopRuntime()) {
    const res = await invokeDesktop<{ items: HariKhususItem[] }>(
      "desktop_get_special_days",
      {},
    );
    return Array.isArray(res?.items) ? res.items : [];
  }
  const res = await requestWebApi<{ items: HariKhususItem[] }>(
    "/api/holidays/special-days/query",
    "POST",
    {},
  );
  return Array.isArray(res?.items) ? res.items : [];
}

export async function simpanDaftarHariKhusus(
  items: HariKhususItem[],
): Promise<{ sukses: true; items: HariKhususItem[] }> {
  if (isDesktopRuntime()) {
    const res = await invokeDesktop<{ sukses: true; items: HariKhususItem[] }>(
      "desktop_save_special_days",
      { items },
    );
    kickDesktopSync();
    return res;
  }
  return requestWebApi<{ sukses: true; items: HariKhususItem[] }>(
    "/api/holidays/special-days/save",
    "POST",
    { items },
  );
}

export async function simpanKunciJadwalKbm(
  aktif: boolean,
): Promise<{ sukses: true; kunciJadwalAktif: boolean }> {
  if (isDesktopRuntime()) {
    const res = await invokeDesktop<{
      sukses: true;
      kunciJadwalAktif: boolean;
    }>("desktop_save_kbm_schedule_lock", { aktif });
    kickDesktopSync();
    return res;
  }
  return requestWebApi<{ sukses: true; kunciJadwalAktif: boolean }>(
    "/api/settings/kbm-schedule-lock",
    "POST",
    { aktif },
  );
}
