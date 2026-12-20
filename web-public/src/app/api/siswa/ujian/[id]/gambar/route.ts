import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import {
  COOKIE_PERANGKAT_UJIAN,
  validasiTokenPerangkat,
} from "@/lib/server/ujian-device";
import {
  HEADER_NO_STORE,
  responTakBerizinSiswa,
  responValidasiGagal,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiSiswa, tolakJikaModeArsip } from "@/lib/services/siswa-auth";
import {
  cekSkemaPelaksanaanUjian,
  simpanGambarJawabanSiswa,
} from "@/lib/services/ujian-siswa";
import { skemaUnggahGambarJawaban } from "@/lib/validations/ujian-pelaksanaan";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_SESI_SISWA)?.value ?? "";
    const sesi = await bacaSesiSiswa(client, token);
    if (!sesi) return responTakBerizinSiswa();
    const blokArsip = tolakJikaModeArsip(sesi);
    if (blokArsip) return blokArsip;

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const mentah = await bacaJsonBerbatas<unknown>(request, 700_000);
    const parsed = skemaUnggahGambarJawaban.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Foto jawaban tidak valid.",
      );
    }

    const tokenPerangkat = validasiTokenPerangkat(
      cookieStore.get(COOKIE_PERANGKAT_UJIAN)?.value,
    );

    const hasil = await simpanGambarJawabanSiswa(
      client,
      sesi.idSiswa,
      sesi.idRombel,
      id,
      parsed.data.idButir,
      parsed.data.dataUrl,
      tokenPerangkat,
    );
    return NextResponse.json(hasil, { status: 201, headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "unggah foto jawaban siswa gagal");
  }
}
