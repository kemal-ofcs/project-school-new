import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALASAN_TOLAK_BAWAAN,
  alasanCabutSchema,
  alasanTolakSchema,
  durasiPairingSchema,
  formatPinPairing,
  normalisasiPinPairing,
  PAIRING_PIN_ALPHABET,
  PESAN_ALASAN_CABUT,
  SQL_CABUT_PERANGKAT,
  SQL_DAFTAR_PERANGKAT,
  SQL_PULIHKAN_PERANGKAT,
  SQL_SETUJUI_PERANGKAT,
  SQL_TOLAK_PERANGKAT,
} from "./perangkat";

// Vektor kembar `alasan_cabut_3_sampai_200_karakter` di `desktop/perangkat.rs`.
describe("alasan pencabutan perangkat", () => {
  test("3 sampai 200 karakter sesudah dirapikan", () => {
    for (const salah of ["", "  ", "ab", " ab ", "x".repeat(201)]) {
      const hasil = alasanCabutSchema.safeParse(salah);
      expect(hasil.success).toBe(false);
      expect(hasil.error?.issues[0]?.message).toBe(PESAN_ALASAN_CABUT);
    }
    expect(alasanCabutSchema.parse("  HP hilang  ")).toBe("HP hilang");
    expect(alasanCabutSchema.safeParse("é".repeat(200)).success).toBe(true);
  });
});

describe("pairing PIN dan durasi", () => {
  test("normalisasi dan format PIN pairing", () => {
    expect(normalisasiPinPairing("k7m9 p4x2")).toBe("K7M9P4X2");
    expect(formatPinPairing("K7M9P4X2")).toBe("K7M9-P4X2");
    expect(normalisasiPinPairing("K7M0-P4X2")).toBeNull();
    expect(normalisasiPinPairing("K7M1-P4X2")).toBeNull();
    expect(normalisasiPinPairing("K7MI-P4X2")).toBeNull();
    expect(normalisasiPinPairing("K7MO-P4X2")).toBeNull();
    expect(normalisasiPinPairing("K7M9-P4X")).toBeNull();
  });

  test("durasi hanya menerima 15, 60, atau 1440 menit", () => {
    for (const sah of [15, 60, 1440]) {
      expect(durasiPairingSchema.safeParse(sah).success).toBe(true);
    }
    for (const salah of [0, 5, 30, 120, 2880]) {
      expect(durasiPairingSchema.safeParse(salah).success).toBe(false);
    }
  });

  test("alasan penolakan opsional dan maks 200 karakter", () => {
    expect(alasanTolakSchema.parse(undefined)).toBe(ALASAN_TOLAK_BAWAAN);
    expect(alasanTolakSchema.parse("   ")).toBe(ALASAN_TOLAK_BAWAAN);
    expect(alasanTolakSchema.parse("  Bukan milik sekolah  ")).toBe(
      "Bukan milik sekolah",
    );
    expect(alasanTolakSchema.safeParse("x".repeat(201)).success).toBe(false);
  });
});

// Salinan Mobile tidak membawa berkas Rust desktop; di sana dilewati.
let rust = "";
let pairingRust = "";
try {
  rust = readFileSync(
    join(import.meta.dir, "../../../src-tauri/src/desktop/perangkat.rs"),
    "utf8",
  );
  pairingRust = readFileSync(
    join(import.meta.dir, "../../../src-tauri/src/desktop/pairing.rs"),
    "utf8",
  );
} catch {
  rust = "";
  pairingRust = "";
}

describe("kembaran Rust", () => {
  test.skipIf(!rust)("SQL dan pesan dieja sama persis", () => {
    for (const sql of [
      SQL_DAFTAR_PERANGKAT,
      SQL_SETUJUI_PERANGKAT,
      SQL_TOLAK_PERANGKAT,
      SQL_CABUT_PERANGKAT,
      SQL_PULIHKAN_PERANGKAT,
    ]) {
      expect(rust).toContain(`"${sql}"`);
    }
    expect(rust).toContain(`"${PESAN_ALASAN_CABUT}"`);
    expect(rust).toContain(`"${ALASAN_TOLAK_BAWAAN}"`);
    expect(pairingRust).toContain(`"${PAIRING_PIN_ALPHABET}"`);
  });
});
