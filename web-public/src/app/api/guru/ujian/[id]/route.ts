import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  HEADER_NO_STORE,
  responTakBerizinGuru,
  responValidasiGagal,
  tanganiGalatUjian,
} from "@/lib/server/ujian-response";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import {
  ambilJadwalUjianGuru,
  cekSkemaPelaksanaanUjian,
  hapusJadwalUjianGuru,
  ubahJadwalUjianGuru,
} from "@/lib/services/ujian-jadwal";
import { skemaUbahJadwalUjian } from "@/lib/validations/ujian-pelaksanaan";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizinGuru();

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const jadwal = await ambilJadwalUjianGuru(client, sesi.idGuru, id);
    return NextResponse.json({ jadwal }, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "ambil detail jadwal ujian gagal");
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
    if (!sesi) return responTakBerizinGuru();

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    const mentah = await bacaJsonBerbatas<unknown>(request, 65_536);
    const parsed = skemaUbahJadwalUjian.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Perubahan jadwal tidak valid.",
      );
    }

    const jadwal = await ubahJadwalUjianGuru(
      client,
      sesi.idGuru,
      id,
      parsed.data,
    );
    return NextResponse.json({ jadwal }, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "ubah jadwal ujian gagal");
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
    if (!sesi) return responTakBerizinGuru();

    await cekSkemaPelaksanaanUjian(client);
    const { id } = await params;

    await hapusJadwalUjianGuru(client, sesi.idGuru, id);
    return NextResponse.json({ ok: true }, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "hapus jadwal ujian gagal");
  }
}
