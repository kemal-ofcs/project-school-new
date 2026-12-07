import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  HEADER_NO_STORE,
  responTakBerizinGuru,
  responValidasiGagal,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import { cekSkemaPelaksanaanUjian } from "@/lib/services/ujian-jadwal";
import { resetPerangkatPesertaGuru } from "@/lib/services/ujian-keamanan";
import { skemaAksiPesertaPengawas } from "@/lib/validations/ujian-pelaksanaan";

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

    const mentah = await bacaJsonBerbatas<unknown>(request, 8_192);
    const parsed = skemaAksiPesertaPengawas.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Data reset perangkat tidak valid.",
      );
    }

    const hasil = await resetPerangkatPesertaGuru(
      client,
      sesi.idGuru,
      id,
      parsed.data.idPeserta,
    );
    return NextResponse.json(hasil, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "reset perangkat peserta ujian gagal");
  }
}
