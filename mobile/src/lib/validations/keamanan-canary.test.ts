import { describe, expect, test } from "bun:test";
import {
  COOLDOWN_KEAMANAN_DETIK,
  formatLogKeamananJson,
  hashPendek8,
  idAntreanKeamananCooldown,
  idAntreanKeamananTunggal,
  KEJADIAN_KEAMANAN,
  MAKS_CANARY_AKTIF,
  MAKS_CATATAN_CANARY,
  pesanKeamanan,
  slotCooldown15Menit,
  validasiCatatanCanary,
  validasiUsernameCanary,
} from "./keamanan-canary";
import vektor from "./keamanan-canary.vektor.json";

describe("keamanan-canary vektor kembar", () => {
  test("konstanta dasar", () => {
    expect(MAKS_CANARY_AKTIF).toBe(5);
    expect(MAKS_CATATAN_CANARY).toBe(120);
    expect(COOLDOWN_KEAMANAN_DETIK).toBe(900);
    expect(KEJADIAN_KEAMANAN).toHaveLength(6);
  });

  test("validasiUsernameCanary valid dan invalid", () => {
    for (const kasus of vektor.usernameValid) {
      expect(validasiUsernameCanary(kasus.input)).toBe(kasus.expected);
    }
    for (const invalid of vektor.usernameInvalid) {
      expect(() => validasiUsernameCanary(invalid)).toThrow();
    }
  });

  test("validasiCatatanCanary", () => {
    for (const kasus of vektor.catatanValid) {
      expect(validasiCatatanCanary(kasus.input)).toBe(kasus.expected);
    }
    expect(() => validasiCatatanCanary("a".repeat(121))).toThrow();
    expect(validasiCatatanCanary("é".repeat(120))).toBe("é".repeat(120));
  });

  test("hashPendek8 FNV-1a identik", () => {
    for (const kasus of vektor.fnv1a) {
      expect(hashPendek8(kasus.input)).toBe(kasus.expected);
    }
  });

  test("id cooldown 15 menit dan id tunggal", () => {
    for (const kasus of vektor.cooldown) {
      expect(slotCooldown15Menit(kasus.epoch)).toBe(kasus.slot);
      expect(
        idAntreanKeamananCooldown(
          kasus.jenis as (typeof KEJADIAN_KEAMANAN)[number],
          kasus.kunci,
          kasus.epoch,
        ),
      ).toBe(kasus.id);
    }
    for (const kasus of vektor.tunggal) {
      expect(
        idAntreanKeamananTunggal(
          kasus.jenis as (typeof KEJADIAN_KEAMANAN)[number],
          kasus.idKejadian,
        ),
      ).toBe(kasus.expected);
    }
  });

  test("formatLogKeamananJson 1 baris tanpa rahasia", () => {
    const line = formatLogKeamananJson({
      event: vektor.logJson.event as "SECURITY_CANARY",
      ip: vektor.logJson.ip,
      jalur: vektor.logJson.jalur,
      username: vektor.logJson.username,
      ts: vektor.logJson.ts,
    });
    expect(line).toBe(vektor.logJson.expected);
    expect(line).not.toContain("\n");
  });

  test("pesanKeamanan kembar", () => {
    for (const kasus of vektor.pesan) {
      expect(
        pesanKeamanan({
          jenis: kasus.jenis as (typeof KEJADIAN_KEAMANAN)[number],
          tingkat: kasus.tingkat as "kritis" | "tinggi" | "info",
          usernameTarget: kasus.usernameTarget,
          pelaku: kasus.pelaku,
          ipKlien: kasus.ipKlien,
          perangkat: kasus.perangkat,
          jalur: kasus.jalur,
          ringkasan: kasus.ringkasan,
        }),
      ).toBe(kasus.expected);
    }
  });
});
