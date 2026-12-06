import { describe, expect, test } from "bun:test";
import type {
  SiswaCredentialStatus,
  SiswaSlipCredential,
} from "./siswa-credential";

describe("Kontrak Gateway Kredensial Ujian Siswa", () => {
  test("Tipe SiswaCredentialStatus dan SiswaSlipCredential terstruktur dengan benar", () => {
    const status: SiswaCredentialStatus = {
      idSiswa: "S-1",
      status: "terbit",
      updatedAt: "2026-12-07 01:00:00",
    };
    expect(status.status).toBe("terbit");

    const slip: SiswaSlipCredential = {
      idSiswa: "S-1",
      namaSiswa: "Budi Santoso",
      nis: "1001",
      nisn: "001001",
      rombel: "Kelas 7 - VII-A",
      unit: "SMP",
      password: null,
      status: "belum_ada",
    };
    expect(slip.password).toBeNull();
    expect(slip.status).toBe("belum_ada");
  });
});
