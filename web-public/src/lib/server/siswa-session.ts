import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getReadyPublicDatabase } from "@/lib/server/db";
import {
  bacaSesiSiswa,
  SESI_SISWA_UMUR_JAM,
  type SesiSiswa,
} from "@/lib/services/siswa-auth";

export const COOKIE_SESI_SISWA = "sppg_siswa";

export const OPSI_COOKIE_SESI_SISWA = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESI_SISWA_UMUR_JAM * 60 * 60,
};

export const ambilSesiSiswa = cache(async (): Promise<SesiSiswa | null> => {
  const token = (await cookies()).get(COOKIE_SESI_SISWA)?.value;
  if (!token) return null;

  try {
    return await bacaSesiSiswa(await getReadyPublicDatabase(), token);
  } catch (error) {
    console.error("[web-public] gagal memvalidasi sesi siswa:", error);
    return null;
  }
});

export async function wajibSesiSiswa(): Promise<SesiSiswa> {
  const sesi = await ambilSesiSiswa();
  if (!sesi) redirect("/siswa");
  return sesi;
}
