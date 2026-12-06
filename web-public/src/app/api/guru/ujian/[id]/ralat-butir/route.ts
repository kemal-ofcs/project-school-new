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
import {
  cekSkemaPelaksanaanUjian,
  ralatButirDanHitungUlangGuru,
} from "@/lib/services/ujian-jadwal";
import { skemaRalatButirUjian } from "@/lib/validations/ujian-pelaksanaan";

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

    const mentah = await bacaJsonBerbatas<unknown>(request, 65_536);
    const parsed = skemaRalatButirUjian.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Data ralat butir tidak valid.",
      );
    }

    const hasil = await ralatButirDanHitungUlangGuru(
      client,
      sesi.idGuru,
      id,
      parsed.data,
    );
    return NextResponse.json(hasil, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "ralat butir ujian gagal");
  }
}
