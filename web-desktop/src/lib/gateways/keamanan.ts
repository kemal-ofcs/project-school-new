"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type { KeamananPanelData } from "@/lib/validations/keamanan-canary";

export async function getKeamananPanelGateway(): Promise<KeamananPanelData> {
  if (isDesktopRuntime()) {
    return invokeDesktop<KeamananPanelData>("desktop_get_keamanan_panel");
  }
  const res = await requestWebApi<{ panel: KeamananPanelData }>(
    "/api/settings/keamanan/query",
    "POST",
    {},
  );
  return res.panel;
}

export async function addCanaryAccountGateway(input: {
  username: string;
  catatan: string;
}): Promise<KeamananPanelData> {
  if (isDesktopRuntime()) {
    return invokeDesktop<KeamananPanelData>("desktop_add_canary_account", {
      username: input.username,
      catatan: input.catatan,
    });
  }
  const res = await requestWebApi<{ panel: KeamananPanelData }>(
    "/api/settings/keamanan/canary",
    "POST",
    input,
  );
  return res.panel;
}

export async function toggleCanaryAccountGateway(
  usernameNorm: string,
  aktif: boolean,
): Promise<KeamananPanelData> {
  if (isDesktopRuntime()) {
    return invokeDesktop<KeamananPanelData>("desktop_toggle_canary_account", {
      usernameNorm,
      aktif,
    });
  }
  const res = await requestWebApi<{ panel: KeamananPanelData }>(
    "/api/settings/keamanan/canary",
    "PATCH",
    { usernameNorm, aktif },
  );
  return res.panel;
}

export async function deleteCanaryAccountGateway(
  usernameNorm: string,
): Promise<KeamananPanelData> {
  if (isDesktopRuntime()) {
    return invokeDesktop<KeamananPanelData>("desktop_delete_canary_account", {
      usernameNorm,
    });
  }
  const res = await requestWebApi<{ panel: KeamananPanelData }>(
    "/api/settings/keamanan/canary",
    "DELETE",
    { usernameNorm },
  );
  return res.panel;
}
