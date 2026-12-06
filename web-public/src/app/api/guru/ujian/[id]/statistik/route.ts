import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import {
  HEADER_NO_STORE,
  responTakBerizinGuru,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import { cekSkemaPelaksanaanUjian } from "@/lib/services/ujian-jadwal";
import { muatStatistikUjianGuru } from "@/lib/services/ujian-statistik";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizinGuru();

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const data = await muatStatistikUjianGuru(client, sesi.idGuru, id);
    return NextResponse.json(data, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "muat statistik ujian guru gagal");
  }
}
