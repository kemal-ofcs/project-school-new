import { describe, expect, test } from "bun:test";
import {
  idCatatanWali,
  tentukanStatusSiklusRombel,
  validasiAlasanUnfreeze,
  validasiKeputusanSemester,
} from "./rapor-beku";

describe("rapor-beku validations (vektor kembar rapor_beku.rs)", () => {
  test("validasiKeputusanSemester, validasiAlasanUnfreeze & status siklus", () => {
    expect(idCatatanWali("ta-1", "Genap", "rmb-1", "sis-1")).toBe(
      "cwk-ta-1-Genap-rmb-1-sis-1",
    );
    expect(validasiKeputusanSemester("Ganjil", "Naik Kelas").ok).toBe(false);
    expect(validasiKeputusanSemester("Ganjil", null)).toEqual({
      ok: true,
      value: null,
    });
    expect(validasiKeputusanSemester("Genap", "Naik Kelas")).toEqual({
      ok: true,
      value: "Naik Kelas",
    });
    expect(validasiKeputusanSemester("Genap", "Bebas").ok).toBe(false);

    expect(validasiAlasanUnfreeze("kurang").ok).toBe(false);
    expect(validasiAlasanUnfreeze("Perbaikan nilai mapel matematika").ok).toBe(
      true,
    );

    expect(
      tentukanStatusSiklusRombel({
        snapshotStatus: "Dipublikasikan",
        semuaMapelSiap: true,
        adaCatatanTerverifikasiWali: true,
      }),
    ).toBe("Dipublikasikan");
    expect(
      tentukanStatusSiklusRombel({
        snapshotStatus: "Dibekukan",
        semuaMapelSiap: false,
        adaCatatanTerverifikasiWali: false,
      }),
    ).toBe("Dibekukan");
    expect(
      tentukanStatusSiklusRombel({
        snapshotStatus: "Dibatalkan",
        semuaMapelSiap: true,
        adaCatatanTerverifikasiWali: true,
      }),
    ).toBe("Terverifikasi Wali");
    expect(
      tentukanStatusSiklusRombel({
        snapshotStatus: null,
        semuaMapelSiap: true,
        adaCatatanTerverifikasiWali: false,
      }),
    ).toBe("Siap Verifikasi");
    expect(
      tentukanStatusSiklusRombel({
        snapshotStatus: null,
        semuaMapelSiap: false,
        adaCatatanTerverifikasiWali: false,
      }),
    ).toBe("Draft");
  });
});
