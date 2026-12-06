import "server-only";

import { NextResponse } from "next/server";
import { OriginTidakDiizinkanError } from "@/lib/server/http/request-security";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { BankSoalError } from "@/lib/services/ujian-bank-soal";

export const HEADER_NO_STORE = { "Cache-Control": "no-store" } as const;

export function responTakBerizin() {
  return NextResponse.json(
    {
      error: "UNAUTHORIZED",
      message: "Sesi guru tidak valid atau telah berakhir.",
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

export function tanganiGalatBankSoal(error: unknown, konteks: string) {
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
        message: "Bank soal belum dapat digunakan. Hubungi operator sekolah.",
      },
      { status: 503, headers: HEADER_NO_STORE },
    );
  }
  if (error instanceof BankSoalError) {
    return NextResponse.json(
      { error: error.code, message: error.message },
      { status: error.status, headers: HEADER_NO_STORE },
    );
  }
  console.error(`[web-public] ${konteks}:`, error);
  return NextResponse.json(
    {
      error: "INTERNAL_ERROR",
      message: "Terjadi gangguan saat memproses data bank soal.",
    },
    { status: 500, headers: HEADER_NO_STORE },
  );
}
