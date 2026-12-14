import { describe, expect, test } from "bun:test";
import {
  idDeskripsiMapel,
  idFormatifTp,
  idTautanPenilaianTp,
  parseGridPaste,
  potongUnicode,
  rakitDeskripsiCapaian,
  turunkanPeranKurikulum,
  validatePeranKurikulum,
  validateStatusFormatif,
  validateStatusVerifikasi,
} from "./intrakurikuler";
import { DEFAULT_KKTP_INTERVALS } from "./penilaian-config";

// Vektor kembar `engine_deskripsi_dan_peran_kurikulum_kembar` di `desktop/intrakurikuler.rs`.
describe("aturan intrakurikuler dan generator deskripsi capaian", () => {
  test("peran kurikulum, id deterministik, dan validator enum", () => {
    expect(idTautanPenilaianTp(" p1 ", " tp1 ")).toBe("ptp-p1__tp1");
    expect(idFormatifTp("ta1", "Ganjil", "r1", "mtk", "tp1", "s1")).toBe(
      "fmt-ta1|Ganjil|r1|mtk|tp1|s1",
    );
    expect(idDeskripsiMapel("ta1", "Ganjil", "r1", "mtk", "s1")).toBe(
      "dsk-ta1|Ganjil|r1|mtk|s1",
    );

    expect(turunkanPeranKurikulum(null, "jns-uh")).toBe("sumatif_lm");
    expect(turunkanPeranKurikulum(null, "jns-uts")).toBe("sts");
    expect(turunkanPeranKurikulum(null, "jns-uas")).toBe("sas");
    expect(turunkanPeranKurikulum(null, "jns-tugas")).toBe("lainnya");
    expect(turunkanPeranKurikulum("sts", "jns-uh")).toBe("sts");

    expect(validatePeranKurikulum("asal")).toEqual({
      ok: false,
      error: "Peran kurikulum penilaian tidak valid.",
    });
    expect(validateStatusFormatif("lulus")).toEqual({
      ok: false,
      error: "Status formatif harus tercapai, perlu_bimbingan, atau kosong.",
    });
    expect(validateStatusVerifikasi("")).toEqual({ ok: true, value: "draft" });
    expect(validateStatusVerifikasi("beku")).toEqual({
      ok: false,
      error: "Status verifikasi deskripsi tidak valid.",
    });
  });

  test("potongUnicode aman terhadap karakter multi-byte", () => {
    expect(potongUnicode("Halo dunia", 10)).toBe("Halo dunia");
    expect(potongUnicode("Halo dunia", 5)).toBe("Halo…");
    expect(potongUnicode("😀😁😂😃", 3)).toBe("😀😁…");
  });

  test("rakitDeskripsiCapaian menghasilkan deskripsi sumatif dan fallback formatif", () => {
    const campuran = rakitDeskripsiCapaian({
      tpScores: [
        {
          kode_tp: "TP-01",
          rumusan: "menyelesaikan persamaan linear.",
          urutan: 1,
          skor: 92,
        },
        {
          kode_tp: "TP-02",
          rumusan: "menggambar grafik fungsi",
          urutan: 2,
          skor: 65,
        },
      ],
      formatif: [],
      kktpAmbang: 75,
      kktpIntervals: DEFAULT_KKTP_INTERVALS,
      maksKarakter: 300,
    });
    expect(campuran).toEqual({
      deskripsi_tertinggi:
        "Menunjukkan penguasaan sangat baik dalam menyelesaikan persamaan linear.",
      deskripsi_terendah: "Perlu bimbingan dalam menggambar grafik fungsi.",
    });

    const semuaSangatBaik = rakitDeskripsiCapaian({
      tpScores: [
        { kode_tp: "TP-01", rumusan: "aljabar dasar", urutan: 1, skor: 95 },
        { kode_tp: "TP-02", rumusan: "geometri ruang", urutan: 2, skor: 90 },
      ],
      formatif: [],
      kktpAmbang: 75,
      kktpIntervals: DEFAULT_KKTP_INTERVALS,
      maksKarakter: 300,
    });
    expect(semuaSangatBaik).toEqual({
      deskripsi_tertinggi:
        "Menunjukkan penguasaan sangat baik dalam aljabar dasar dan geometri ruang.",
      deskripsi_terendah:
        "Dapat terus mengembangkan dan memperkaya penguasaan dalam geometri ruang.",
    });

    const fallbackFormatif = rakitDeskripsiCapaian({
      tpScores: [],
      formatif: [
        {
          kode_tp: "TP-01",
          rumusan: "membaca grafik",
          urutan: 1,
          status: "tercapai",
        },
        {
          kode_tp: "TP-02",
          rumusan: "menyusun tabel",
          urutan: 2,
          status: "perlu_bimbingan",
        },
      ],
      kktpAmbang: 75,
      kktpIntervals: DEFAULT_KKTP_INTERVALS,
      maksKarakter: 300,
    });
    expect(fallbackFormatif).toEqual({
      deskripsi_tertinggi: "Menunjukkan penguasaan baik dalam membaca grafik.",
      deskripsi_terendah: "Perlu bimbingan dalam menyusun tabel.",
    });
  });

  test("parseGridPaste menangani multi-baris Excel/Sheets dan validasi batas", () => {
    const hasil = parseGridPaste("85\t90\n-\t105\n", 0, 0, 2, 2, [100, 100]);
    expect(hasil.sel).toEqual([
      { row: 0, col: 0, skor: 85 },
      { row: 0, col: 1, skor: 90 },
      { row: 1, col: 0, skor: null },
    ]);
    expect(hasil.galat).toEqual([
      'Baris 2, Kolom 2: nilai "105" harus 0 sampai 100.',
    ]);
  });
});
