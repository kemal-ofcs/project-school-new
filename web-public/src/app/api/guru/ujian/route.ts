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
  buatJadwalUjianGuru,
  buatRemedialUjianGuru,
  cekSkemaPelaksanaanUjian,
  daftarJadwalUjianGuru,
} from "@/lib/services/ujian-jadwal";
import {
  skemaBuatJadwalUjian,
  skemaBuatRemedialUjian,
} from "@/lib/validations/ujian-pelaksanaan";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizinGuru();

    await cekSkemaPelaksanaanUjian(client);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") ?? undefined;
    const idMapel = searchParams.get("idMapel") ?? undefined;

    const jadwal = await daftarJadwalUjianGuru(client, sesi.idGuru, {
      status,
      idMapel,
    });
    return NextResponse.json({ jadwal }, { headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "daftar jadwal ujian guru gagal");
  }
}

export async function POST(request: Request) {
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) return responTakBerizinGuru();

    await cekSkemaPelaksanaanUjian(client);

    const mentah = await bacaJsonBerbatas<Record<string, unknown>>(
      request,
      65_536,
    );

    if (
      mentah &&
      typeof mentah === "object" &&
      "idJadwalInduk" in mentah &&
      mentah.idJadwalInduk
    ) {
      const parsed = skemaBuatRemedialUjian.safeParse(mentah);
      if (!parsed.success) {
        return responValidasiGagal(
          parsed.error.issues[0]?.message ??
            "Data jadwal remedial tidak valid.",
        );
      }
      const hasil = await buatRemedialUjianGuru(
        client,
        sesi.idGuru,
        parsed.data,
      );
      return NextResponse.json(
        { jadwalIds: [hasil.idJadwal], idJadwal: hasil.idJadwal },
        { status: 201, headers: HEADER_NO_STORE },
      );
    }

    const parsed = skemaBuatJadwalUjian.safeParse(mentah);
    if (!parsed.success) {
      return responValidasiGagal(
        parsed.error.issues[0]?.message ?? "Data jadwal ujian tidak valid.",
      );
    }

    const hasil = await buatJadwalUjianGuru(client, sesi.idGuru, parsed.data);
    return NextResponse.json(hasil, { status: 201, headers: HEADER_NO_STORE });
  } catch (error) {
    return tanganiGalatUjian(error, "buat jadwal ujian guru gagal");
  }
}
