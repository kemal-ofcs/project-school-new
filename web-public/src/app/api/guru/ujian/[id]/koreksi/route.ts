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
  muatWorkspaceKoreksiGuru,
  simpanKoreksiButirGuru,
} from "@/lib/services/ujian-jadwal";
import { skemaNilaiKoreksiButir } from "@/lib/validations/ujian-pelaksanaan";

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

    const data = await muatWorkspaceKoreksiGuru(client, sesi.idGuru, id);
    return NextResponse.json(data, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "muat workspace koreksi ujian gagal");
  }
}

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

    const mentah = await bacaJsonBerbatas<unknown>(request, 32_768);
    const parsed = skemaNilaiKoreksiButir.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Data koreksi tidak valid.",
      );
    }

    const hasil = await simpanKoreksiButirGuru(
      client,
      sesi.idGuru,
      id,
      parsed.data,
    );
    return NextResponse.json(hasil, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "simpan koreksi butir ujian gagal");
  }
}
