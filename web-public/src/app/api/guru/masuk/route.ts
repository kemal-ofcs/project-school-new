import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import {
  COOKIE_SESI_GURU,
  OPSI_COOKIE_SESI_GURU,
} from "@/lib/server/guru-session";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import {
  aksesPublik,
  assertSameOriginMutation,
  getClientAddress,
  OriginTidakDiizinkanError,
} from "@/lib/server/http/request-security";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import {
  autentikasiGuru,
  cekSkemaPortalGuru,
  terbitkanSesiGuru,
} from "@/lib/services/guru-auth";
import {
  bersihkanPercobaan,
  catatPercobaan,
  KEBIJAKAN_CEK_STATUS,
  KEBIJAKAN_CEK_STATUS_NOMOR,
  kunciRateLimit,
  kurangiSatuPercobaan,
  periksaRateLimit,
  reservasiPercobaan,
} from "@/lib/services/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  aksesPublik("login portal guru, dijaga rate limit");
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    await cekSkemaPortalGuru(client);

    const body = (await bacaJsonBerbatas(request, 8_192)) as {
      identifier?: string;
      password?: string;
      totpCode?: string;
    };

    const identifier = String(body.identifier ?? "").trim();
    const password = String(body.password ?? "");
    const totpCode =
      typeof body.totpCode === "string" ? body.totpCode.trim() : undefined;

    const kunciIp = await kunciRateLimit(
      "guru-masuk-ip",
      getClientAddress(request),
    );
    const batasIp = await periksaRateLimit(client, kunciIp);
    if (!batasIp.diizinkan) {
      return NextResponse.json(
        {
          error: "TERLALU_BANYAK_PERMINTAAN",
          message: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(batasIp.cobaLagiDetik / 60)} menit.`,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(batasIp.cobaLagiDetik),
          },
        },
      );
    }

    if (!identifier || !password) {
      return NextResponse.json(
        {
          error: "VALIDATION_ERROR",
          message: "Nama pengguna/email dan kata sandi wajib diisi.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const kunciAkun = await kunciRateLimit(
      "guru-masuk-akun",
      identifier.toLowerCase(),
    );
    const batasAkun = await reservasiPercobaan(
      client,
      kunciAkun,
      KEBIJAKAN_CEK_STATUS_NOMOR,
    );
    if (!batasAkun.diizinkan) {
      return NextResponse.json(
        {
          error: "TERLALU_BANYAK_PERMINTAAN",
          message: `Terlalu banyak percobaan untuk akun ini. Coba lagi dalam ${Math.ceil(batasAkun.cobaLagiDetik / 60)} menit.`,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(batasAkun.cobaLagiDetik),
          },
        },
      );
    }

    let kunciIdKanonic: string | null = null;
    const hasil = await autentikasiGuru(
      client,
      identifier,
      password,
      totpCode,
      {
        periksaBatasKanonic: async (operatorId) => {
          kunciIdKanonic = await kunciRateLimit(
            "guru-masuk-id",
            String(operatorId),
          );
          return reservasiPercobaan(
            client,
            kunciIdKanonic,
            KEBIJAKAN_CEK_STATUS_NOMOR,
          );
        },
      },
    );

    if (hasil.status === "dibatasi") {
      await catatPercobaan(client, kunciIp, KEBIJAKAN_CEK_STATUS);
      return NextResponse.json(
        {
          error: "TERLALU_BANYAK_PERMINTAAN",
          message: hasil.pesan,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(hasil.cobaLagiDetik),
          },
        },
      );
    }

    if (hasil.status === "perlu_totp") {
      await Promise.all([
        kurangiSatuPercobaan(client, kunciAkun),
        ...(kunciIdKanonic
          ? [kurangiSatuPercobaan(client, kunciIdKanonic)]
          : []),
      ]);
      return NextResponse.json(
        {
          error: "TOTP_REQUIRED",
          requiresTotp: true,
          message: hasil.pesan,
        },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (hasil.status !== "sukses") {
      await catatPercobaan(client, kunciIp, KEBIJAKAN_CEK_STATUS);
      const statusHttp =
        hasil.status === "bukan_guru" || hasil.status === "totp_belum_aktif"
          ? 403
          : 401;
      return NextResponse.json(
        {
          error:
            hasil.status === "totp_salah"
              ? "TOTP_INVALID"
              : hasil.status === "totp_belum_aktif"
                ? "TOTP_ENROLLMENT_REQUIRED"
                : hasil.status === "bukan_guru"
                  ? "BUKAN_GURU"
                  : "KREDENSIAL_TIDAK_COCOK",
          requiresTotp: hasil.status === "totp_salah",
          message: hasil.pesan,
        },
        { status: statusHttp, headers: { "Cache-Control": "no-store" } },
      );
    }

    await Promise.all([
      bersihkanPercobaan(client, kunciAkun),
      ...(kunciIdKanonic ? [bersihkanPercobaan(client, kunciIdKanonic)] : []),
    ]);

    const { token } = await terbitkanSesiGuru(
      client,
      hasil.operatorId,
      hasil.idGuru,
      request.headers.get("user-agent"),
    );

    const jawaban = NextResponse.json(
      { masuk: true, namaGuru: hasil.namaGuru },
      { headers: { "Cache-Control": "no-store" } },
    );
    jawaban.cookies.set(COOKIE_SESI_GURU, token, OPSI_COOKIE_SESI_GURU);
    return jawaban;
  } catch (error) {
    if (error instanceof OriginTidakDiizinkanError) {
      return NextResponse.json(
        { error: "FORBIDDEN", message: error.message },
        { status: 403 },
      );
    }
    if (error instanceof SchemaNotReadyError) {
      return NextResponse.json(
        {
          error: "SKEMA_BELUM_SIAP",
          message: "Portal guru belum dapat dilayani. Silakan hubungi sekolah.",
        },
        { status: 503 },
      );
    }
    console.error("[web-public] masuk portal guru gagal:", error);
    return NextResponse.json(
      {
        error: "INTERNAL_ERROR",
        message: "Terjadi gangguan. Silakan coba beberapa saat lagi.",
      },
      { status: 500 },
    );
  }
}
