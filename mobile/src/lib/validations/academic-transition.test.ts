import { describe, expect, test } from "bun:test";
import {
  bangunFrasaBatal,
  bangunFrasaKonfirmasi,
  cocokkanRombelTujuan,
  deteksiModeTransisi,
  ExecuteTransitionInputSchema,
  hitungRingkasanBatch,
  type TransitionMode,
  type TransitionStudentAction,
  tentukanTingkatBerikutnya,
  validasiBatchTransisi,
} from "./academic-transition";
import vektor from "./academic-transition.vektor.json";

describe("academic-transition vektor kembar", () => {
  test("deteksiModeTransisi cocok dengan semua vektor", () => {
    for (const v of vektor.deteksi_mode) {
      expect(deteksiModeTransisi(v.asal, v.tujuan)).toBe(
        v.expected as TransitionMode,
      );
    }
  });

  test("tentukanTingkatBerikutnya cocok untuk TK, SD, SMP, SMA, SMK 4 tahun, dan lanjut semester", () => {
    for (const v of vektor.tingkat_berikutnya) {
      const hasil = tentukanTingkatBerikutnya(
        v.tingkat,
        v.daftar_tingkat,
        v.jenjang,
        v.mode as TransitionMode,
      );
      expect(hasil.aksiDefault).toBe(
        v.expected_aksi as "naik_kelas" | "lulus" | "tetap_semester",
      );
      expect(hasil.tingkatTujuan).toBe(v.expected_tingkat);
    }
  });

  test("cocokkanRombelTujuan memilih rombel paralel terbaik", () => {
    for (const v of vektor.cocokkan_rombel) {
      expect(cocokkanRombelTujuan(v.asal, v.tingkat_tujuan, v.tujuan)).toBe(
        v.expected_id,
      );
    }
  });

  test("validasiBatchTransisi menolak duplikat, tahun sama, frasa salah, dan rombel lintas tahun", () => {
    for (const v of vektor.validasi_batch) {
      const hasil = validasiBatchTransisi(
        {
          ...v.input,
          mode: v.input.mode as TransitionMode,
          items: v.input.items.map((i) => ({
            ...i,
            aksi: i.aksi as TransitionStudentAction,
          })),
        },
        {
          namaTahunTujuan: v.nama_tahun_tujuan,
          rombelTujuanIds: new Set(v.rombel_tujuan_ids),
          preflightWarningCount: v.preflight_warning_count,
        },
      );
      expect(hasil.ok).toBe(v.expected_ok);
      if (!hasil.ok) {
        expect(hasil.kode).toBe(v.expected_kode ?? "");
      }
    }
  });

  test("frasa konfirmasi & batal cocok vektor", () => {
    expect(bangunFrasaKonfirmasi("ganti_tahun", vektor.frasa.nama_tahun)).toBe(
      vektor.frasa.expected_konfirmasi,
    );
    expect(bangunFrasaBatal(vektor.frasa.id_batch)).toBe(
      vektor.frasa.expected_batal,
    );
  });

  test("hitungRingkasanBatch & Zod strict", () => {
    const ringkasan = hitungRingkasanBatch([
      { aksi: "naik_kelas" },
      { aksi: "naik_kelas" },
      { aksi: "lulus" },
      { aksi: "lewati_arsip" },
    ]);
    expect(ringkasan.naik_kelas).toBe(2);
    expect(ringkasan.lulus).toBe(1);
    expect(ringkasan.lewati_arsip).toBe(1);
    expect(ringkasan.total).toBe(4);

    const unknownField = ExecuteTransitionInputSchema.safeParse({
      id_batch: "batch_12345678",
      mode: "ganti_tahun",
      id_tahun_asal: "ta1",
      id_tahun_tujuan: "ta2",
      items: [{ id_siswa: "s1", aksi: "lulus" }],
      konfirmasi_frasa: "TRANSISI 2027/2028",
      reauth_password: "secret",
      extra_field: true,
    });
    expect(unknownField.success).toBe(false);
  });
});
