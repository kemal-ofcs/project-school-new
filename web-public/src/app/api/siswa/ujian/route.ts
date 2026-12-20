import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import {
  HEADER_NO_STORE,
  responTakBerizinSiswa,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiSiswa, tolakJikaModeArsip } from "@/lib/services/siswa-auth";
import {
  cekSkemaPelaksanaanUjian,
  daftarUjianSiswa,
} from "@/lib/services/ujian-siswa";

export const runtime = "nodejs";

export async function GET() {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_SISWA)?.value ?? "";
    const sesi = await bacaSesiSiswa(client, token);
    if (!sesi) return responTakBerizinSiswa();
    const blokArsip = tolakJikaModeArsip(sesi);
    if (blokArsip) return blokArsip;

    await cekSkemaPelaksanaanUjian(client);

    const data = await daftarUjianSiswa(client, sesi.idSiswa, sesi.idRombel);
    return NextResponse.json(data, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "daftar ujian siswa gagal");
  }
}
