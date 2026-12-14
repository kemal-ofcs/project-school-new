import { describe, expect, test } from "bun:test";
import {
  dimensiKokurikulerBawaan,
  idKokurikulerNilai,
  semuaKodeSubElemenSah,
  validasiCapaianJson,
  validasiSubElemenProjek,
} from "./kokurikuler";

describe("kokurikuler validations (vektor kembar kokurikuler.rs)", () => {
  test("dimensi bawaan terdiri dari 6 dimensi P5", () => {
    const dims = dimensiKokurikulerBawaan();
    expect(dims).toHaveLength(6);
    const sah = semuaKodeSubElemenSah();
    expect(sah.has("D1.E1.S1")).toBe(true);
    expect(sah.has("D6.E2.S2")).toBe(true);
  });

  test("validasi sub-elemen dan capaian vektor kembar", () => {
    const valid = validasiSubElemenProjek(["D1.E1.S1", "D3.E1.S1", "D1.E1.S1"]);
    expect(valid).toEqual({ ok: true, value: ["D1.E1.S1", "D3.E1.S1"] });

    expect(validasiSubElemenProjek(["D9.E9.S9"]).ok).toBe(false);
    expect(validasiSubElemenProjek([]).ok).toBe(false);

    const target = ["D1.E1.S1", "D3.E1.S1"];
    expect(
      validasiCapaianJson({ "D1.E1.S1": "BSH", "D3.E1.S1": "SAB" }, target),
    ).toEqual({
      ok: true,
      value: { "D1.E1.S1": "BSH", "D3.E1.S1": "SAB" },
    });

    expect(validasiCapaianJson({ "D1.E1.S1": "A+" }, target).ok).toBe(false);
    expect(validasiCapaianJson({ "D6.E1.S1": "MB" }, target).ok).toBe(false);
    expect(idKokurikulerNilai("kkp-1", "sis-2")).toBe("kkn-kkp-1-sis-2");
  });
});
