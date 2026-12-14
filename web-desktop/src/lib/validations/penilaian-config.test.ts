import { describe, expect, test } from "bun:test";
import {
  DEFAULT_KKTP_INTERVALS,
  defaultPenilaianConfig,
  hitungNilaiAkhirKurikulumNasional,
  idConfigUnit,
  parseKktpIntervals,
  predikatKktp,
  validateKktpIntervals,
  validatePenilaianConfigDraft,
} from "./penilaian-config";

// Vektor kembar `konfigurasi_unit_dan_hitung_kurikulum_nasional_kembar` di `desktop/nilai_akhir.rs`.
describe("konfigurasi penilaian per unit dan Kurikulum Nasional", () => {
  test("validasi dan parse interval KKTP serta predikat", () => {
    expect(validateKktpIntervals(DEFAULT_KKTP_INTERVALS).ok).toBe(true);
    expect(
      validateKktpIntervals([
        { min: 0, max: 59, label: "Perlu Bimbingan" },
        { min: 60, max: 74, label: "Cukup" },
        { min: 75, max: 89, label: "Baik" },
        { min: 90, max: 100, label: "Sangat Baik" },
      ]).ok,
    ).toBe(true);

    expect(
      validateKktpIntervals([
        { min: 0, max: 50, label: "Kurang" },
        { min: 51, max: 100, label: "Baik" },
      ]),
    ).toEqual({
      ok: false,
      error: "Interval KKTP harus terdiri dari tepat 4 rentang.",
    });

    expect(
      validateKktpIntervals([
        { min: 0, max: 60, label: "A" },
        { min: 62, max: 75, label: "B" },
        { min: 76, max: 88, label: "C" },
        { min: 89, max: 100, label: "D" },
      ]),
    ).toEqual({
      ok: false,
      error:
        "Interval KKTP harus berurutan tanpa celah atau tumpang tindih dari 0 sampai 100.",
    });

    expect(
      validateKktpIntervals([
        { min: 0, max: 60, label: "😀".repeat(41) },
        { min: 61, max: 75, label: "B" },
        { min: 76, max: 88, label: "C" },
        { min: 89, max: 100, label: "D" },
      ]),
    ).toEqual({
      ok: false,
      error: "Label interval KKTP wajib diisi (maksimal 40 karakter).",
    });

    expect(parseKktpIntervals("bukan json")).toEqual([
      ...DEFAULT_KKTP_INTERVALS,
    ]);
    expect(predikatKktp(0)).toBe("Perlu Bimbingan");
    expect(predikatKktp(60)).toBe("Perlu Bimbingan");
    expect(predikatKktp(61)).toBe("Cukup");
    expect(predikatKktp(75)).toBe("Cukup");
    expect(predikatKktp(76)).toBe("Baik");
    expect(predikatKktp(88)).toBe("Baik");
    expect(predikatKktp(89)).toBe("Sangat Baik");
    expect(predikatKktp(100)).toBe("Sangat Baik");
    expect(predikatKktp(-5)).toBe("Perlu Bimbingan");
    expect(predikatKktp(105)).toBe("Sangat Baik");
  });

  test("validasi draft konfigurasi unit dan default aman", () => {
    const bawaan = defaultPenilaianConfig(" u1 ");
    expect(idConfigUnit(" u1 ")).toBe("cfg-u1");
    expect(bawaan.izinkan_siswa_lihat_rapor).toBe(0);
    expect(bawaan.tampil_qr_verifikasi).toBe(1);

    const rataMurni = validatePenilaianConfigDraft({
      id_unit: "u1",
      mode_hitung: "kurikulum_nasional",
      kurikulum_mode_agregasi: "rata_murni",
      bobot_lm: 60,
      bobot_sts: 15,
      bobot_sas: 25,
      bobot_kehadiran: 0,
      sertakan_sts: true,
      kktp_ambang: 75,
      kktp_intervals: [...DEFAULT_KKTP_INTERVALS],
      maks_karakter_deskripsi: 300,
      tempat_terbit: " Bandung ",
      tanggal_rapor_sts: "2024-02-29",
      tanggal_rapor_akhir: "2026-12-19",
      nama_kepsek: "Dr. Siti Aminah",
      nip_kepsek: "198001012005012001",
    });
    expect(rataMurni.ok).toBe(true);
    if (rataMurni.ok) {
      expect(rataMurni.value.izinkan_siswa_lihat_rapor).toBe(0);
      expect(rataMurni.value.tampil_qr_verifikasi).toBe(1);
      expect(rataMurni.value.tempat_terbit).toBe("Bandung");
    }

    // Ketika sertakan_sts = false, bobot_sts diabaikan saat cek total 100%.
    const tanpaSts = validatePenilaianConfigDraft({
      id_unit: "u1",
      mode_hitung: "kurikulum_nasional",
      kurikulum_mode_agregasi: "bobot_rasio",
      bobot_lm: 60,
      bobot_sts: 15,
      bobot_sas: 40,
      bobot_kehadiran: 0,
      sertakan_sts: false,
      kktp_ambang: 75,
      kktp_intervals: [...DEFAULT_KKTP_INTERVALS],
      maks_karakter_deskripsi: 300,
    });
    expect(tanpaSts.ok).toBe(true);

    expect(
      validatePenilaianConfigDraft({
        id_unit: "u1",
        mode_hitung: "kurikulum_nasional",
        kurikulum_mode_agregasi: "bobot_rasio",
        bobot_lm: 50,
        bobot_sts: 15,
        bobot_sas: 25,
        bobot_kehadiran: 0,
        sertakan_sts: true,
        kktp_ambang: 75,
        kktp_intervals: [...DEFAULT_KKTP_INTERVALS],
        maks_karakter_deskripsi: 300,
      }),
    ).toEqual({
      ok: false,
      error: "Total rasio bobot Kurikulum Nasional harus 100%, sekarang 90%.",
    });

    expect(
      validatePenilaianConfigDraft({
        id_unit: "u1",
        mode_hitung: "asal",
        kurikulum_mode_agregasi: "rata_murni",
        bobot_lm: 60,
        bobot_sts: 15,
        bobot_sas: 25,
        bobot_kehadiran: 0,
        sertakan_sts: true,
        kktp_ambang: 75,
        kktp_intervals: [...DEFAULT_KKTP_INTERVALS],
        maks_karakter_deskripsi: 300,
      }),
    ).toEqual({ ok: false, error: "Mode perhitungan nilai tidak valid." });

    expect(
      validatePenilaianConfigDraft({
        id_unit: "u1",
        mode_hitung: "bobot_internal",
        kurikulum_mode_agregasi: "rata_murni",
        bobot_lm: 60,
        bobot_sts: 15,
        bobot_sas: 25,
        bobot_kehadiran: 0,
        sertakan_sts: true,
        kktp_ambang: 75,
        kktp_intervals: [...DEFAULT_KKTP_INTERVALS],
        maks_karakter_deskripsi: 149,
      }),
    ).toEqual({
      ok: false,
      error: "Batas karakter deskripsi harus antara 150 sampai 500 karakter.",
    });

    expect(
      validatePenilaianConfigDraft({
        id_unit: "u1",
        mode_hitung: "bobot_internal",
        kurikulum_mode_agregasi: "rata_murni",
        bobot_lm: 60,
        bobot_sts: 15,
        bobot_sas: 25,
        bobot_kehadiran: 0,
        sertakan_sts: true,
        kktp_ambang: 75,
        kktp_intervals: [...DEFAULT_KKTP_INTERVALS],
        maks_karakter_deskripsi: 300,
        tanggal_rapor_sts: "2026-02-30",
      }),
    ).toEqual({
      ok: false,
      error: "Format tanggal rapor harus YYYY-MM-DD yang valid.",
    });
  });

  test("hitung nilai akhir Kurikulum Nasional (rata murni dan bobot rasio)", () => {
    expect(
      hitungNilaiAkhirKurikulumNasional({
        modeAgregasi: "rata_murni",
        sertakanSts: true,
        bobot: { lm: 60, sts: 15, sas: 25, kehadiran: 0 },
        skorSumatifLm: [],
        skorSts: null,
        skorSas: null,
        persenKehadiran: null,
      }),
    ).toBeNull();

    // (80 + 81) / 2 = 80.5 -> half-up 81
    expect(
      hitungNilaiAkhirKurikulumNasional({
        modeAgregasi: "rata_murni",
        sertakanSts: false,
        bobot: { lm: 60, sts: 15, sas: 25, kehadiran: 0 },
        skorSumatifLm: [80],
        skorSts: 50,
        skorSas: 81,
        persenKehadiran: 100,
      }),
    ).toBe(81);

    // Bobot rasio lengkap: LM rata (80,90)=85 * 60 + STS 70 * 15 + SAS 90 * 25 = 8400 / 100 = 84
    expect(
      hitungNilaiAkhirKurikulumNasional({
        modeAgregasi: "bobot_rasio",
        sertakanSts: true,
        bobot: { lm: 60, sts: 15, sas: 25, kehadiran: 0 },
        skorSumatifLm: [80, 90],
        skorSts: 70,
        skorSas: 90,
        persenKehadiran: null,
      }),
    ).toBe(84);

    // STS belum ada -> renormalisasi proporsional 60:25 => (80*60 + 97*25) / 85 = 85
    expect(
      hitungNilaiAkhirKurikulumNasional({
        modeAgregasi: "bobot_rasio",
        sertakanSts: true,
        bobot: { lm: 60, sts: 15, sas: 25, kehadiran: 0 },
        skorSumatifLm: [80],
        skorSts: null,
        skorSas: 97,
        persenKehadiran: null,
      }),
    ).toBe(85);
  });
});
