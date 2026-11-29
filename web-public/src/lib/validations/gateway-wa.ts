/**
 * URL gateway WhatsApp kustom (audit keamanan Fase 7, T-45). Kembar
 * `wa_sender::url_gateway_ditolak`; vektor diperiksa `gateway-wa.test.ts`.
 * Gateway di LAN tetap boleh. Yang ditolak hanya perangkat ini sendiri dan
 * alamat metadata cloud.
 */

export const PESAN_URL_GATEWAY_TIDAK_SAH =
  "URL gateway WhatsApp harus diawali http:// atau https://.";
export const PESAN_URL_GATEWAY_INTERNAL =
  "URL gateway WhatsApp tidak boleh menunjuk ke perangkat ini atau alamat metadata cloud.";

export function urlGatewayDitolak(url: string): string | null {
  const teks = url.trim();
  if (!teks) return null;
  let parsed: URL;
  try {
    parsed = new URL(teks);
  } catch {
    return PESAN_URL_GATEWAY_TIDAK_SAH;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return PESAN_URL_GATEWAY_TIDAK_SAH;
  }
  const host = parsed.hostname
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.+$/, "")
    .toLowerCase();
  const internal =
    host === "" ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "metadata.google.internal" ||
    host === "0.0.0.0" ||
    host.startsWith("0.") ||
    host.startsWith("127.") ||
    host.startsWith("169.254.") ||
    host === "::" ||
    host === "::1" ||
    host.startsWith("::ffff:") ||
    (/^fe[89ab]/.test(host) && host.includes(":"));
  return internal ? PESAN_URL_GATEWAY_INTERNAL : null;
}
