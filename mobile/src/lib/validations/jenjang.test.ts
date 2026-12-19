import { describe, expect, test } from "bun:test";
import {
  hitungSemesterIdDapodik,
  labelKelompokMapel,
  MAKS_KODE_DAPODIK,
  MAKS_NAMA_MAPEL_DAPODIK,
  turunkanFaseDariTingkat,
  validateFaseRombel,
  validateJenjangUnit,
  validateKodeMapelDapodik,
  validateNamaMapelDapodik,
  validateUrutanCetakRapor,
} from "./jenjang";

/**
 * Vektor pengujian kembar dengan `desktop/academic.rs` (`mod tests` jenjang).
 */
describe("jenjang & fase Kurikulum Nasional", () => {
  test("validateJenjangUnit menerima null/kosong/enum sah dan menolak nilai asing", () => {
    expect(validateJenjangUnit(null)).toEqual({ ok: true, value: null });
    expect(validateJenjangUnit(undefined)).toEqual({ ok: true, value: null });
    expect(validateJenjangUnit("   ")).toEqual({ ok: true, value: null });
    expect(validateJenjangUnit(" SD ")).toEqual({ ok: true, value: "SD" });
    expect(validateJenjangUnit("SMK")).toEqual({ ok: true, value: "SMK" });

    expect(validateJenjangUnit("sd")).toEqual({
      ok: false,
      error:
        "Jenjang unit tidak valid. Pilih salah satu dari: PAUD, SD, SMP, SMA, SMK, UMUM.",
    });
    expect(validateJenjangUnit("MA")).toEqual({
      ok: false,
      error:
        "Jenjang unit tidak valid. Pilih salah satu dari: PAUD, SD, SMP, SMA, SMK, UMUM.",
    });
  });

  test("validateFaseRombel menerima null/kosong/enum sah dan menolak nilai asing", () => {
    expect(validateFaseRombel(null)).toEqual({ ok: true, value: null });
    expect(validateFaseRombel("")).toEqual({ ok: true, value: null });
    expect(validateFaseRombel(" Fondasi ")).toEqual({
      ok: true,
      value: "Fondasi",
    });
    expect(validateFaseRombel("E")).toEqual({ ok: true, value: "E" });
    expect(validateFaseRombel("G")).toEqual({
      ok: false,
      error:
        "Fase rombel tidak valid. Pilih salah satu dari: Fondasi, A, B, C, D, E, F.",
    });
  });

  test("turunkanFaseDariTingkat memetakan jenjang dan tingkat secara deterministik", () => {
    expect(turunkanFaseDariTingkat("PAUD", 0)).toBe("Fondasi");
    expect(turunkanFaseDariTingkat("PAUD", null)).toBe("Fondasi");
    expect(turunkanFaseDariTingkat("SD", 1)).toBe("A");
    expect(turunkanFaseDariTingkat("SD", 2)).toBe("A");
    expect(turunkanFaseDariTingkat("SD", 3)).toBe("B");
    expect(turunkanFaseDariTingkat("SD", 4)).toBe("B");
    expect(turunkanFaseDariTingkat("SD", 5)).toBe("C");
    expect(turunkanFaseDariTingkat("SD", 6)).toBe("C");
    expect(turunkanFaseDariTingkat("SD", 7)).toBeNull();
    expect(turunkanFaseDariTingkat("SMP", 7)).toBe("D");
    expect(turunkanFaseDariTingkat("SMP", 9)).toBe("D");
    expect(turunkanFaseDariTingkat("SMP", 10)).toBeNull();
    expect(turunkanFaseDariTingkat("SMA", 10)).toBe("E");
    expect(turunkanFaseDariTingkat("SMA", 11)).toBe("F");
    expect(turunkanFaseDariTingkat("SMA", 12)).toBe("F");
    expect(turunkanFaseDariTingkat("SMA", 13)).toBeNull();
    expect(turunkanFaseDariTingkat("SMK", 10)).toBe("E");
    expect(turunkanFaseDariTingkat("SMK", 13)).toBe("F");
    expect(turunkanFaseDariTingkat("UMUM", 1)).toBeNull();
    expect(turunkanFaseDariTingkat(null, 10)).toBeNull();
  });

  test("validateKodeMapelDapodik menghitung panjang Unicode dan menolak melebihi batas", () => {
    expect(validateKodeMapelDapodik(null)).toEqual({ ok: true, value: null });
    expect(validateKodeMapelDapodik("  ")).toEqual({ ok: true, value: null });
    expect(validateKodeMapelDapodik(" MTK-UMUM ")).toEqual({
      ok: true,
      value: "MTK-UMUM",
    });

    const pas40Emoji = "🎓".repeat(MAKS_KODE_DAPODIK);
    expect(validateKodeMapelDapodik(pas40Emoji)).toEqual({
      ok: true,
      value: pas40Emoji,
    });

    const lebih41 = `${pas40Emoji}X`;
    expect(validateKodeMapelDapodik(lebih41)).toEqual({
      ok: false,
      error: "Kode mapel Dapodik maksimal 40 karakter.",
    });
  });

  test("validateUrutanCetakRapor memvalidasi bilangan bulat 0..999", () => {
    expect(validateUrutanCetakRapor(null)).toEqual({ ok: true, value: 0 });
    expect(validateUrutanCetakRapor(undefined)).toEqual({ ok: true, value: 0 });
    expect(validateUrutanCetakRapor(0)).toEqual({ ok: true, value: 0 });
    expect(validateUrutanCetakRapor(999)).toEqual({ ok: true, value: 999 });
    expect(validateUrutanCetakRapor(-1)).toEqual({
      ok: false,
      error: "Urutan cetak rapor harus bilangan bulat 0 sampai 999.",
    });
    expect(validateUrutanCetakRapor(1000)).toEqual({
      ok: false,
      error: "Urutan cetak rapor harus bilangan bulat 0 sampai 999.",
    });
    expect(validateUrutanCetakRapor(1.5)).toEqual({
      ok: false,
      error: "Urutan cetak rapor harus bilangan bulat 0 sampai 999.",
    });
  });

  test("labelKelompokMapel menyesuaikan label untuk SMA dan SMK", () => {
    expect(labelKelompokMapel("Wajib", "SMA")).toBe("Kelompok Umum");
    expect(labelKelompokMapel("Peminatan", "SMA")).toBe(
      "Mata Pelajaran Pilihan",
    );
    expect(labelKelompokMapel("Kejuruan", "SMK")).toBe(
      "Kelompok Kejuruan / Konsentrasi Keahlian",
    );
    expect(labelKelompokMapel("Wajib", "SD")).toBe("Wajib");
    expect(labelKelompokMapel("Wajib", null)).toBe("Wajib");
  });

  test("validateNamaMapelDapodik & hitungSemesterIdDapodik", () => {
    expect(validateNamaMapelDapodik(null)).toEqual({ ok: true, value: null });
    expect(validateNamaMapelDapodik("  ")).toEqual({ ok: true, value: null });
    expect(validateNamaMapelDapodik(" Pendidikan Pancasila ")).toEqual({
      ok: true,
      value: "Pendidikan Pancasila",
    });
    const pas120 = "A".repeat(MAKS_NAMA_MAPEL_DAPODIK);
    expect(validateNamaMapelDapodik(pas120)).toEqual({
      ok: true,
      value: pas120,
    });
    expect(validateNamaMapelDapodik(`${pas120}B`)).toEqual({
      ok: false,
      error: "Nama mapel Dapodik maksimal 120 karakter.",
    });

    expect(hitungSemesterIdDapodik("2026/2027", "Ganjil")).toBe("20261");
    expect(hitungSemesterIdDapodik("2026/2027", "Genap")).toBe("20262");
    expect(hitungSemesterIdDapodik("TA Baru", "Ganjil")).toBeNull();
    expect(hitungSemesterIdDapodik("2026/2027", "Pendek")).toBeNull();
  });
});
