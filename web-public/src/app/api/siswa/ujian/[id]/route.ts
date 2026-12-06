import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import {
  HEADER_NO_STORE,
  responTakBerizinSiswa,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiSiswa } from "@/lib/services/siswa-auth";
import {
  cekSkemaPelaksanaanUjian,
  muatRuangUjianSiswa,
} from "@/lib/services/ujian-siswa";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_SISWA)?.value ?? "";
    const sesi = await bacaSesiSiswa(client, token);
    if (!sesi) return responTakBerizinSiswa();

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const ruang = await muatRuangUjianSiswa(
      client,
      sesi.idSiswa,
      sesi.idRombel,
      id,
    );
    return NextResponse.json(ruang, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "muat ruang ujian siswa gagal");
  }
}
