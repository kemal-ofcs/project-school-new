import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  HEADER_NO_STORE,
  responTakBerizinGuru,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import {
  cekSkemaPelaksanaanUjian,
  sinkronSemuaNilaiJadwalGuru,
} from "@/lib/services/ujian-jadwal";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizinGuru();

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const hasil = await sinkronSemuaNilaiJadwalGuru(client, sesi.idGuru, id);
    return NextResponse.json(hasil, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "sinkron nilai jadwal ujian gagal");
  }
}
