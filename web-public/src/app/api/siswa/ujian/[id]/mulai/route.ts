import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import {
  HEADER_NO_STORE,
  responTakBerizinSiswa,
  responValidasiGagal,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiSiswa } from "@/lib/services/siswa-auth";
import {
  cekSkemaPelaksanaanUjian,
  mulaiUjianSiswa,
} from "@/lib/services/ujian-siswa";
import { skemaMulaiUjianSiswa } from "@/lib/validations/ujian-pelaksanaan";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_SISWA)?.value ?? "";
    const sesi = await bacaSesiSiswa(client, token);
    if (!sesi) return responTakBerizinSiswa();

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const mentah = await bacaJsonBerbatas<unknown>(request, 4096);
    const parsed = skemaMulaiUjianSiswa.safeParse(mentah ?? {});
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ??
          "Permintaan mulai ujian tidak valid.",
      );
    }

    const hasil = await mulaiUjianSiswa(
      client,
      sesi.idSiswa,
      sesi.idRombel,
      id,
      parsed.data.tokenRuang,
    );
    return NextResponse.json(hasil, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "mulai ujian siswa gagal");
  }
}
