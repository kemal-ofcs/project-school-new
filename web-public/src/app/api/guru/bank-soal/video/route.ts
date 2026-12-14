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
  batalkanUnggahVideoUjian,
  cekSkemaBankSoal,
  cekSkemaVideoUjian,
  mulaiUnggahVideoUjian,
  selesaikanUnggahVideoUjian,
} from "@/lib/services/ujian-bank-soal";
import { skemaAksiVideoUjian } from "@/lib/validations/ujian-bank-soal";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizin();

    await cekSkemaBankSoal(client);
    await cekSkemaVideoUjian(client);

    const mentah = await bacaJsonBerbatas(request, 4_096);
    const parsed = skemaAksiVideoUjian.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Permintaan unggah video tidak sah.",
      );
    }

    if (parsed.data.aksi === "mulai") {
      const hasil = await mulaiUnggahVideoUjian(client, sesi.idGuru, {
        mimeType: parsed.data.mimeType,
        ukuranByte: parsed.data.ukuranByte,
        jumlahPotongan: parsed.data.jumlahPotongan,
      });
      return NextResponse.json(hasil, {
        status: 201,
        headers: HEADER_NO_STORE,
      });
    }

    if (parsed.data.aksi === "selesai") {
      const hasil = await selesaikanUnggahVideoUjian(
        client,
        sesi.idGuru,
        parsed.data.idVideo,
      );
      return NextResponse.json(hasil, {
        status: 200,
        headers: HEADER_NO_STORE,
      });
    }

    await batalkanUnggahVideoUjian(client, sesi.idGuru, parsed.data.idVideo);
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: HEADER_NO_STORE },
    );
  } catch (error) {
    return tanganiGalatBankSoal(error, "kelola unggah video soal gagal");
  }
}
