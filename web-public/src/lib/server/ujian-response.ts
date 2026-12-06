import "server-only";

import { NextResponse } from "next/server";
import { OriginTidakDiizinkanError } from "@/lib/server/http/request-security";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { UjianError } from "@/lib/services/ujian-error";

export { UjianError };

export const HEADER_NO_STORE = { "Cache-Control": "no-store" } as const;

export function responTakBerizinGuru() {
  return NextResponse.json(
    {
      error: "UNAUTHORIZED",
      message: "Sesi guru tidak valid atau telah berakhir.",
    },
    { status: 401, headers: HEADER_NO_STORE },
  );
}

export function responTakBerizinSiswa() {
  return NextResponse.json(
    {
      error: "UNAUTHORIZED",
      message: "Sesi ujian siswa tidak valid atau telah berakhir.",
    },
    { status: 401, headers: HEADER_NO_STORE },
  );
}

export function responValidasiGagal(message: string) {
  return NextResponse.json(
    { error: "VALIDATION_ERROR", message },
    { status: 400, headers: HEADER_NO_STORE },
  );
}

export function tanganiGalatUjian(error: unknown, konteks: string) {
  if (error instanceof OriginTidakDiizinkanError) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: error.message },
      { status: 403, headers: HEADER_NO_STORE },
    );
  }
  if (error instanceof SchemaNotReadyError) {
    return NextResponse.json(
      {
        error: "SKEMA_BELUM_SIAP",
        message: "Modul ujian belum dapat digunakan. Hubungi operator sekolah.",
      },
      { status: 503, headers: HEADER_NO_STORE },
    );
  }
  if (error instanceof UjianError) {
    return NextResponse.json(
      { error: error.code, message: error.message },
      { status: error.status, headers: HEADER_NO_STORE },
    );
  }
  console.error(`[web-public] ${konteks}:`, error);
  return NextResponse.json(
    {
      error: "INTERNAL_ERROR",
      message: "Terjadi gangguan saat memproses data ujian.",
    },
    { status: 500, headers: HEADER_NO_STORE },
  );
}
