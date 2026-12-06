import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import { bacaSesiGuru } from "@/lib/services/guru-auth";
import {
  bacaGambarUjianGuru,
  cekSkemaBankSoal,
} from "@/lib/services/ujian-bank-soal";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const client = await getReadyPublicDatabase();
    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value ?? "";
    const sesi = await bacaSesiGuru(client, token);
    if (!sesi) {
      return new NextResponse(null, { status: 401 });
    }

    await cekSkemaBankSoal(client);
    const { id } = await params;

    const gambar = await bacaGambarUjianGuru(client, sesi.idGuru, id);
    if (!gambar) {
      return new NextResponse(null, { status: 404 });
    }

    return new NextResponse(new Uint8Array(gambar.bytes), {
      status: 200,
      headers: {
        "Content-Type": gambar.mimeType,
        "Content-Length": String(gambar.bytes.length),
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[web-public] gagal membaca gambar soal:", error);
    return new NextResponse(null, { status: 404 });
  }
}
