import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getReadyPublicDatabase } from "@/lib/server/db";
import {
  bacaSesiGuru,
  SESI_GURU_UMUR_JAM,
  type SesiGuru,
} from "@/lib/services/guru-auth";

export const COOKIE_SESI_GURU = "sppg_guru";

export const OPSI_COOKIE_SESI_GURU = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESI_GURU_UMUR_JAM * 60 * 60,
};

export const ambilSesiGuru = cache(async (): Promise<SesiGuru | null> => {
  const token = (await cookies()).get(COOKIE_SESI_GURU)?.value;
  if (!token) return null;

  try {
    return await bacaSesiGuru(await getReadyPublicDatabase(), token);
  } catch (error) {
    console.error("[web-public] gagal memvalidasi sesi guru:", error);
    return null;
  }
});

export async function wajibSesiGuru(): Promise<SesiGuru> {
  const sesi = await ambilSesiGuru();
  if (!sesi) redirect("/guru");
  return sesi;
}
