import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { COOKIE_SESI_GURU } from "@/lib/server/guru-session";
import {
  aksesPublik,
  assertSameOriginMutation,
  OriginTidakDiizinkanError,
} from "@/lib/server/http/request-security";
import { cabutSesiGuru } from "@/lib/services/guru-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  aksesPublik("logout portal guru tanpa sesi tetap sah");
  try {
    assertSameOriginMutation(request);

    const token = (await cookies()).get(COOKIE_SESI_GURU)?.value;
    if (token) {
      try {
        await cabutSesiGuru(await getReadyPublicDatabase(), token);
      } catch (error) {
        console.error("[web-public] pencabutan sesi guru gagal:", error);
      }
    }

    const jawaban = NextResponse.json({ keluar: true });
    jawaban.cookies.delete(COOKIE_SESI_GURU);
    return jawaban;
  } catch (error) {
    if (error instanceof OriginTidakDiizinkanError) {
      return NextResponse.json(
        { error: "FORBIDDEN", message: error.message },
        { status: 403 },
      );
    }
    console.error("[web-public] keluar portal guru gagal:", error);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Terjadi gangguan." },
      { status: 500 },
    );
  }
}
