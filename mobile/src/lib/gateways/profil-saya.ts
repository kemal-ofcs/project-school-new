"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type { ProfilSaya } from "@/lib/validations/profil-saya";

export type {
  ProfilAbsensiHariIni,
  ProfilAkun,
  ProfilFoto,
  ProfilGuru,
  ProfilPersonil,
  ProfilSaya,
  ProfilShift,
  ProfilTugasTambahan,
  ProfilWajah,
  StatusTautanProfil,
} from "@/lib/validations/profil-saya";

export async function getOwnProfile(): Promise<ProfilSaya> {
  if (isDesktopRuntime()) {
    return invokeDesktop<ProfilSaya>("desktop_get_own_profile");
  }
  return requestWebApi<ProfilSaya>("/api/auth/profile", "POST", {});
}
