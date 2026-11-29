import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PESAN_URL_GATEWAY_INTERNAL,
  PESAN_URL_GATEWAY_TIDAK_SAH,
  urlGatewayDitolak,
} from "./gateway-wa";

// Vektor kembar `url_gateway_kembar` di `wa_sender.rs` (T-45).
describe("urlGatewayDitolak", () => {
  const kasus: Array<[string, string | null]> = [
    ["", null],
    ["https://api.fonnte.com/send", null],
    ["http://192.168.1.20:8000/send", null],
    ["http://wa.lokal:3000/api", null],
    ["ftp://contoh.id/kirim", PESAN_URL_GATEWAY_TIDAK_SAH],
    ["bukan url", PESAN_URL_GATEWAY_TIDAK_SAH],
    ["http://localhost:8080/kirim", PESAN_URL_GATEWAY_INTERNAL],
    ["http://api.localhost/kirim", PESAN_URL_GATEWAY_INTERNAL],
    ["http://127.0.0.1:8080/v2/pipeline", PESAN_URL_GATEWAY_INTERNAL],
    ["http://0x7f.1/kirim", PESAN_URL_GATEWAY_INTERNAL],
    ["http://169.254.169.254/latest/meta-data", PESAN_URL_GATEWAY_INTERNAL],
    ["http://metadata.google.internal/", PESAN_URL_GATEWAY_INTERNAL],
    ["http://0.0.0.0:80/", PESAN_URL_GATEWAY_INTERNAL],
    ["http://[::1]:8080/", PESAN_URL_GATEWAY_INTERNAL],
    ["http://[::ffff:127.0.0.1]/", PESAN_URL_GATEWAY_INTERNAL],
    ["http://[fe80::1]/", PESAN_URL_GATEWAY_INTERNAL],
  ];
  for (const [url, harapan] of kasus) {
    test(url || "(kosong)", () => {
      expect(urlGatewayDitolak(url)).toBe(harapan);
    });
  }
});

// Salinan Mobile tidak membawa berkas Rust desktop; di sana dilewati.
let rust = "";
try {
  rust = readFileSync(
    join(import.meta.dir, "../../../src-tauri/src/desktop/wa_sender.rs"),
    "utf8",
  );
} catch {
  rust = "";
}

describe("kembaran Rust", () => {
  test.skipIf(!rust)("pesan dieja sama persis", () => {
    for (const teks of [
      PESAN_URL_GATEWAY_TIDAK_SAH,
      PESAN_URL_GATEWAY_INTERNAL,
    ]) {
      expect(rust).toContain(`"${teks}"`);
    }
  });
});
