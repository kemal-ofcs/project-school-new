import "server-only";

export const COOKIE_PERANGKAT_UJIAN = "sppg_ujn_dev";

export const OPSI_COOKIE_PERANGKAT_UJIAN = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 7 * 24 * 60 * 60,
};

const POLA_TOKEN_PERANGKAT = /^[0-9a-f]{32}$/;

/** Membangkitkan token perangkat acak 32 karakter hex (128-bit). */
export function buatTokenPerangkatUjian(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function validasiTokenPerangkat(
  raw: string | undefined | null,
): string | null {
  if (typeof raw !== "string") return null;
  const bersih = raw.trim().toLowerCase();
  return POLA_TOKEN_PERANGKAT.test(bersih) ? bersih : null;
}
