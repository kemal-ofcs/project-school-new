import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import {
  buatTokenPerangkatUjian,
  COOKIE_PERANGKAT_UJIAN,
  OPSI_COOKIE_PERANGKAT_UJIAN,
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
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_SESI_SISWA)?.value ?? "";
    const sesi = await bacaSesiSiswa(client, token);
    if (!sesi) return responTakBerizinSiswa();
    const blokArsip = tolakJikaModeArsip(sesi);
    if (blokArsip) return blokArsip;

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

    const tokenPerangkatLama = validasiTokenPerangkat(
      cookieStore.get(COOKIE_PERANGKAT_UJIAN)?.value,
    );
    const tokenPerangkat = tokenPerangkatLama ?? buatTokenPerangkatUjian();

    const hasil = await mulaiUjianSiswa(
      client,
      sesi.idSiswa,
      sesi.idRombel,
      id,
      parsed.data.tokenRuang,
      tokenPerangkat,
    );
    const res = NextResponse.json(hasil, { headers: HEADER_NO_STORE });
    if (!tokenPerangkatLama) {
      res.cookies.set(
        COOKIE_PERANGKAT_UJIAN,
        tokenPerangkat,
        OPSI_COOKIE_PERANGKAT_UJIAN,
      );
    }
    return res;
  } catch (error) {
    return tanganiGalatUjian(error, "mulai ujian siswa gagal");
  }
}
