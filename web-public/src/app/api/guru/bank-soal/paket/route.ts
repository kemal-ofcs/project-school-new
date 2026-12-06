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
  buatPaketUjian,
  cekSkemaBankSoal,
  daftarPaketUjianGuru,
} from "@/lib/services/ujian-bank-soal";
import { skemaPaketUjianBuat } from "@/lib/validations/ujian-bank-soal";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizin();

    await cekSkemaBankSoal(client);

    const { searchParams } = new URL(request.url);
    const idMapel = searchParams.get("idMapel") ?? undefined;
    const sertakanArsip = searchParams.get("arsip") === "1";

    const paket = await daftarPaketUjianGuru(client, sesi.idGuru, {
      idMapel,
      sertakanArsip,
    });
    return NextResponse.json({ paket }, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatBankSoal(error, "daftar paket bank soal gagal");
  }
}

export async function POST(request: Request) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizin();

    await cekSkemaBankSoal(client);

    const mentah = await bacaJsonBerbatas<unknown>(request, 65_536);
    const parsed = skemaPaketUjianBuat.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Data paket soal tidak valid.",
      );
    }

    const hasil = await buatPaketUjian(client, sesi.idGuru, parsed.data);
    return NextResponse.json(hasil, { status: 201, headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatBankSoal(error, "buat paket bank soal gagal");
  }
}
