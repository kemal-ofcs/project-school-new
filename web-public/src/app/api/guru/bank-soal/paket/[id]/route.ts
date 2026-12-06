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
  ambilDetailPaketGuru,
  cekSkemaBankSoal,
  hapusPaketUjian,
  ubahPaketUjian,
} from "@/lib/services/ujian-bank-soal";
import { skemaPaketUjianUbah } from "@/lib/validations/ujian-bank-soal";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizin();

    await cekSkemaBankSoal(client);
    const { id } = await params;

    const detail = await ambilDetailPaketGuru(client, sesi.idGuru, id);
    return NextResponse.json(detail, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatBankSoal(error, "detail paket bank soal gagal");
  }
}

export async function PATCH(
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
    const { id } = await params;

    const mentah = await bacaJsonBerbatas<unknown>(request, 65_536);
    const parsed = skemaPaketUjianUbah.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Perubahan paket soal tidak valid.",
      );
    }

    await ubahPaketUjian(client, sesi.idGuru, id, parsed.data);
    return NextResponse.json({ berhasil: true }, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatBankSoal(error, "ubah paket bank soal gagal");
  }
}

export async function DELETE(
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
    const { id } = await params;

    await hapusPaketUjian(client, sesi.idGuru, id);
    return NextResponse.json({ berhasil: true }, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatBankSoal(error, "hapus paket bank soal gagal");
  }
}
