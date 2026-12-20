import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import {
  COOKIE_PERANGKAT_UJIAN,
  validasiTokenPerangkat,
} from "@/lib/server/ujian-device";
import {
  HEADER_NO_STORE,
  responTakBerizinSiswa,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiSiswa, tolakJikaModeArsip } from "@/lib/services/siswa-auth";
import { cekSkemaPelaksanaanUjian } from "@/lib/services/ujian-jadwal";
import { cekStatusKunciSiswa } from "@/lib/services/ujian-keamanan";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const client = await getReadyPublicDatabase();
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_SESI_SISWA)?.value ?? "";
    const sesi = await bacaSesiSiswa(client, token);
    if (!sesi) return responTakBerizinSiswa();
    const blokArsip = tolakJikaModeArsip(sesi);
    if (blokArsip) return blokArsip;

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const tokenPerangkat = validasiTokenPerangkat(
      cookieStore.get(COOKIE_PERANGKAT_UJIAN)?.value,
    );

    const status = await cekStatusKunciSiswa(
      client,
      sesi.idSiswa,
      sesi.idRombel,
      id,
      tokenPerangkat,
    );
    return NextResponse.json(status, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "cek status kunci ujian siswa gagal");
  }
}
