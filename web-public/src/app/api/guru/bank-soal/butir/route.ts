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
  buatButirUjian,
  cekSkemaBankSoal,
} from "@/lib/services/ujian-bank-soal";
import { skemaBuatButirRequest } from "@/lib/validations/ujian-bank-soal";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizin();

    await cekSkemaBankSoal(client);

    const mentah = await bacaJsonBerbatas<unknown>(request, 65_536);
    const parsed = skemaBuatButirRequest.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Data butir soal tidak valid.",
      );
    }

    const hasil = await buatButirUjian(
      client,
      sesi.idGuru,
      parsed.data.idPaket,
      parsed.data.butir,
    );
    return NextResponse.json(hasil, { status: 201, headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatBankSoal(error, "buat butir soal gagal");
  }
}
