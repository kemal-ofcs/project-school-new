import { describe, expect, test } from "bun:test";
import {
  KELOMPOK_PERSONIL_FILTER,
  kelompokKeJenisLaporan,
  klasifikasiJenisPersonil,
  labelJenisPersonil,
  parseKelompokPersonilFilter,
  sqlFilterKelompokM,
} from "./kelompok-personil";

describe("kelompok-personil classification & validation", () => {
  test("constants expose 4 canonical filter options", () => {
    expect([...KELOMPOK_PERSONIL_FILTER]).toEqual([
      "SEMUA",
      "PESERTA_DIDIK",
      "GURU",
      "KARYAWAN",
    ]);
  });

  test("klasifikasiJenisPersonil prioritizes Peserta Didik > Guru > Karyawan", () => {
    expect(klasifikasiJenisPersonil({ jenisPersonil: "Siswa" })).toBe(
      "PESERTA_DIDIK",
    );
    expect(klasifikasiJenisPersonil({ jabatanStatus: " siswa " })).toBe(
      "PESERTA_DIDIK",
    );
    expect(
      klasifikasiJenisPersonil({
        jenisPersonil: "Guru",
        adaDiSiswaData: true,
      }),
    ).toBe("PESERTA_DIDIK");
    expect(klasifikasiJenisPersonil({ jenisPersonil: "GURU" })).toBe("GURU");
    expect(klasifikasiJenisPersonil({ adaDiGuruData: true })).toBe("GURU");
    expect(
      klasifikasiJenisPersonil({
        jenisPersonil: "Pegawai",
        jabatanStatus: "Staff TU",
      }),
    ).toBe("KARYAWAN");
    expect(klasifikasiJenisPersonil({})).toBe("KARYAWAN");
  });

  test("parseKelompokPersonilFilter accepts empty/valid and rejects unknown", () => {
    expect(parseKelompokPersonilFilter(undefined)).toBe("SEMUA");
    expect(parseKelompokPersonilFilter(null)).toBe("SEMUA");
    expect(parseKelompokPersonilFilter("")).toBe("SEMUA");
    expect(parseKelompokPersonilFilter("PESERTA_DIDIK")).toBe("PESERTA_DIDIK");
    expect(parseKelompokPersonilFilter("GURU")).toBe("GURU");
    expect(parseKelompokPersonilFilter("KARYAWAN")).toBe("KARYAWAN");
    expect(() => parseKelompokPersonilFilter("GURU_PTK")).toThrow(
      "Kelompok personil tidak valid.",
    );
    expect(() => parseKelompokPersonilFilter("SISWA")).toThrow(
      "Kelompok personil tidak valid.",
    );
    expect(() => parseKelompokPersonilFilter(123)).toThrow(
      "Kelompok personil tidak valid.",
    );
  });

  test("labelJenisPersonil and kelompokKeJenisLaporan map consistently", () => {
    expect(labelJenisPersonil("PESERTA_DIDIK")).toBe("Peserta Didik");
    expect(labelJenisPersonil("GURU")).toBe("Guru");
    expect(labelJenisPersonil("KARYAWAN")).toBe("Karyawan");
    expect(labelJenisPersonil("Pegawai")).toBe("Karyawan");
    expect(kelompokKeJenisLaporan("SEMUA")).toBe("");
    expect(kelompokKeJenisLaporan("PESERTA_DIDIK")).toBe("Peserta Didik");
    expect(kelompokKeJenisLaporan("GURU")).toBe("Guru");
    expect(kelompokKeJenisLaporan("KARYAWAN")).toBe("Karyawan");
  });

  test("sqlFilterKelompokM produces non-overlapping clauses", () => {
    expect(sqlFilterKelompokM("SEMUA")).toBe("1=1");
    expect(sqlFilterKelompokM("PESERTA_DIDIK")).toContain("siswa_data");
    expect(sqlFilterKelompokM("GURU")).toContain("guru_data");
    expect(sqlFilterKelompokM("KARYAWAN")).toContain("NOT");
  });
});
