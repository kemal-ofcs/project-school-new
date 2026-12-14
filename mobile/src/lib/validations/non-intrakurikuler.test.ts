import { describe, expect, test } from "bun:test";
import {
  hitungDurasiPklBulan,
  idEkskulAnggota,
  idFisikSd,
} from "./non-intrakurikuler";

describe("non-intrakurikuler validations (vektor kembar non_intrakurikuler.rs)", () => {
  test("hitungDurasiPklBulan vektor kembar", () => {
    expect(hitungDurasiPklBulan("2026-01-01", "2026-01-01")).toBe(0.1);
    expect(hitungDurasiPklBulan("2026-01-01", "2026-01-30")).toBe(1.0);
    expect(hitungDurasiPklBulan("2026-01-01", "2026-03-31")).toBe(3.0);
    expect(hitungDurasiPklBulan("2024-01-01", "2024-03-31")).toBe(3.0);
    expect(hitungDurasiPklBulan("2026-05-01", "2026-05-15")).toBe(0.5);

    expect(() => hitungDurasiPklBulan("2026-03-10", "2026-03-01")).toThrow();
    expect(() => hitungDurasiPklBulan("2026-02-30", "2026-03-01")).toThrow();
  });

  test("ID deterministik ekskul dan fisik SD", () => {
    expect(idEkskulAnggota("ta-1", "Ganjil", "eks-1", "sis-1")).toBe(
      "eka-ta-1-Ganjil-eks-1-sis-1",
    );
    expect(idFisikSd("ta-1", "Genap", "sis-1")).toBe("fsd-ta-1-Genap-sis-1");
  });
});
