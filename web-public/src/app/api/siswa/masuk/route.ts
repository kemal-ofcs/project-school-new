import { NextResponse } from "next/server";
import { getReadyPublicDatabase } from "@/lib/server/db";
import { bacaJsonBerbatas } from "@/lib/server/http/json-body";
import {
  aksesPublik,
  assertSameOriginMutation,
  getClientAddress,
  OriginTidakDiizinkanError,
} from "@/lib/server/http/request-security";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import {
  COOKIE_SESI_SISWA,
  OPSI_COOKIE_SESI_SISWA,
} from "@/lib/server/siswa-session";
import {
  bersihkanPercobaan,
  catatPercobaan,
  KEBIJAKAN_CEK_STATUS_NOMOR,
  KEBIJAKAN_MASUK_SISWA_IP,
  kunciRateLimit,
  periksaRateLimit,
  reservasiPercobaan,
} from "@/lib/services/rate-limit";
import {
  autentikasiSiswa,
  cekSkemaPortalSiswa,
  terbitkanSesiSiswa,
} from "@/lib/services/siswa-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  aksesPublik("login portal ujian siswa, dijaga rate limit");
  try {
    assertSameOriginMutation(request);

    const client = await getReadyPublicDatabase();
    await cekSkemaPortalSiswa(client);

    const body = (await bacaJsonBerbatas(request, 8_192)) as {
      nomorInduk?: string;
      password?: string;
    };

    const nomorInduk = String(body.nomorInduk ?? "").trim();
    const password = String(body.password ?? "");

    const kunciIp = await kunciRateLimit(
      "siswa-masuk-ip",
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

    if (!nomorInduk || !password) {
      return NextResponse.json(
        {
          error: "VALIDATION_ERROR",
          message: "NIPD/NISN dan kata sandi ujian wajib diisi.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const kunciNomor = await kunciRateLimit(
      "siswa-masuk-nomor",
      nomorInduk.toUpperCase(),
    );
    const batasNomor = await reservasiPercobaan(
      client,
      kunciNomor,
      KEBIJAKAN_CEK_STATUS_NOMOR,
    );
    if (!batasNomor.diizinkan) {
      return NextResponse.json(
        {
          error: "TERLALU_BANYAK_PERMINTAAN",
          message: `Terlalu banyak percobaan untuk nomor induk ini. Coba lagi dalam ${Math.ceil(batasNomor.cobaLagiDetik / 60)} menit.`,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(batasNomor.cobaLagiDetik),
          },
        },
      );
    }

    let kunciIdKanonic: string | null = null;
    const hasil = await autentikasiSiswa(client, nomorInduk, password, {
      periksaBatasKanonic: async (idSiswa) => {
        kunciIdKanonic = await kunciRateLimit("siswa-masuk-id", idSiswa);
        return reservasiPercobaan(
          client,
          kunciIdKanonic,
          KEBIJAKAN_CEK_STATUS_NOMOR,
        );
      },
    });
    if (hasil.dibatasi) {
      await catatPercobaan(client, kunciIp, KEBIJAKAN_MASUK_SISWA_IP);
      const cobaLagi = hasil.cobaLagiDetik ?? 60;
      return NextResponse.json(
        {
          error: "TERLALU_BANYAK_PERMINTAAN",
          message:
            hasil.pesanError ??
            "Terlalu banyak percobaan untuk akun ini. Coba lagi nanti.",
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(cobaLagi),
          },
        },
      );
    }
    if (!hasil.sukses || !hasil.idSiswa) {
      await catatPercobaan(client, kunciIp, KEBIJAKAN_MASUK_SISWA_IP);
      return NextResponse.json(
        {
          error: "KREDENSIAL_TIDAK_COCOK",
          message:
            hasil.pesanError ?? "NIPD/NISN atau kata sandi ujian tidak cocok.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    await Promise.all([
      bersihkanPercobaan(client, kunciNomor),
      ...(kunciIdKanonic ? [bersihkanPercobaan(client, kunciIdKanonic)] : []),
    ]);

    const { token } = await terbitkanSesiSiswa(
      client,
      hasil.idSiswa,
      request.headers.get("user-agent"),
    );

    const jawaban = NextResponse.json(
      { masuk: true, namaSiswa: hasil.namaSiswa },
      { headers: { "Cache-Control": "no-store" } },
    );
    jawaban.cookies.set(COOKIE_SESI_SISWA, token, OPSI_COOKIE_SESI_SISWA);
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
          message:
            "Portal ujian siswa belum dapat dilayani. Silakan hubungi sekolah.",
        },
        { status: 503 },
      );
    }
    console.error("[web-public] masuk portal siswa gagal:", error);
    return NextResponse.json(
      {
        error: "INTERNAL_ERROR",
        message: "Terjadi gangguan. Silakan coba beberapa saat lagi.",
      },
      { status: 500 },
    );
  }
}
