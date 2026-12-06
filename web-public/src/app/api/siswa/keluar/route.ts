import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import {
  aksesPublik,
  assertSameOriginMutation,
  OriginTidakDiizinkanError,
} from "@/lib/server/http/request-security";
import { COOKIE_SESI_SISWA } from "@/lib/server/siswa-session";
import { cabutSesiSiswa } from "@/lib/services/siswa-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  aksesPublik("logout portal ujian siswa tanpa sesi tetap sah");
  try {
    assertSameOriginMutation(request);

    const token = (await cookies()).get(COOKIE_SESI_SISWA)?.value;
    if (token) {
      try {
        await cabutSesiSiswa(await getReadyPublicDatabase(), token);
      } catch (error) {
        console.error("[web-public] pencabutan sesi siswa gagal:", error);
      }
    }

    const jawaban = NextResponse.json({ keluar: true });
    jawaban.cookies.delete(COOKIE_SESI_SISWA);
    return jawaban;
  } catch (error) {
    if (error instanceof OriginTidakDiizinkanError) {
      return NextResponse.json(
        { error: "FORBIDDEN", message: error.message },
        { status: 403 },
      );
    }
    console.error("[web-public] keluar portal siswa gagal:", error);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: "Terjadi gangguan." },
      { status: 500 },
    );
  }
}
