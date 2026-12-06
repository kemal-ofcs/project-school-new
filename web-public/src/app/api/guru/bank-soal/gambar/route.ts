import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  HEADER_NO_STORE,
  responTakBerizin,
  responValidasiGagal,
  tanganiGalatBankSoal,
} from "@/lib/server/bank-soal-response";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import {
  cekSkemaBankSoal,
  simpanGambarUjian,
} from "@/lib/services/ujian-bank-soal";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizin();

    await cekSkemaBankSoal(client);

    const mentah = await bacaJsonBerbatas<{ dataUrl?: unknown }>(
      request,
      700_000,
    );
    if (typeof mentah.dataUrl !== "string" || !mentah.dataUrl) {
      return responValidasiGagal("Berkas gambar wajib disertakan.");
    }

    const hasil = await simpanGambarUjian(client, sesi.idGuru, mentah.dataUrl);
    return NextResponse.json(hasil, { status: 201, headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatBankSoal(error, "unggah gambar soal gagal");
  }
}
