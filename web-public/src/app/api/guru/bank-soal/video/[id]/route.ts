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
import { bacaBytesBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import {
  cekSkemaBankSoal,
  cekSkemaVideoUjian,
  simpanPotonganVideoUjian,
} from "@/lib/services/ujian-bank-soal";
import { UKURAN_POTONGAN_VIDEO_UJIAN } from "@/lib/validations/ujian-bank-soal";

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
    if (!sesi) return responTakBerizin();

    await cekSkemaBankSoal(client);
    await cekSkemaVideoUjian(client);

    const { id } = await params;
    const indeksParam = new URL(request.url).searchParams.get("indeks");
    if (indeksParam === null || !/^\d+$/.test(indeksParam)) {
      return responValidasiGagal("Indeks potongan video tidak valid.");
    }
    const indeks = Number(indeksParam);

    const bytes = await bacaBytesBerbatas(request, UKURAN_POTONGAN_VIDEO_UJIAN);
    if (!bytes || bytes.byteLength === 0) {
      return responValidasiGagal(
        "Potongan berkas video kosong atau melebihi batas 1 MB per potongan.",
      );
    }

    await simpanPotonganVideoUjian(client, sesi.idGuru, id, indeks, bytes);
    return NextResponse.json(
      { ok: true, indeks },
      { status: 200, headers: HEADER_NO_STORE },
    );
  } catch (error) {
    return tanganiGalatBankSoal(error, "unggah potongan video soal gagal");
  }
}
