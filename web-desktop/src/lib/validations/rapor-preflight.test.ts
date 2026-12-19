import { describe, expect, test } from "bun:test";
import {
  type PreflightRaporInput,
  validasiPreflightRapor,
} from "./rapor-preflight";

/**
 * Vektor uji kembar dengan `desktop/rapor_preflight.rs` (`mod tests`).
 * Perubahan pada salah satu wajib disamakan dengan pasangannya.
 */
function baseInput(): PreflightRaporInput {
  return {
    mode: "pembekuan",
    jenjang: "SD",
    semester: "Ganjil",
    maks_karakter_deskripsi: 300,
    siswa: [
      { id_siswa: "s1", nama_lengkap: "Ani", nisn: "0123456789" },
      { id_siswa: "s2", nama_lengkap: "Budi", nisn: "9876543210" },
    ],
    mapel_wajib_ids: ["m1"],
    nilai_siswa: [
      { id_mapel: "m1", id_siswa: "s1", nilai_akhir: 85 },
      { id_mapel: "m1", id_siswa: "s2", nilai_akhir: 90 },
    ],
    deskripsi: [
      {
        id_mapel: "m1",
        id_siswa: "s1",
        deskripsi_tertinggi: "Menguasai operasi hitung.",
        deskripsi_terendah: "Perlu penguatan pecahan.",
      },
    ],
    leger_kehadiran_tersedia: true,
    keputusan_siswa_ids: [],
    ekskul_siswa_ids: ["s1", "s2"],
    catatan_wali_terisi_ids: ["s1", "s2"],
    total_tp_aktif: 2,
    total_tp_formatif_terisi: 2,
    mapel_tanpa_sts_sas: [],
  };
}

describe("validasiPreflightRapor (vektor kembar Rust)", () => {
  test("vektor 1: lolos bersih tanpa error maupun warning", () => {
    const res = validasiPreflightRapor(baseInput());
    expect(res.lolos).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
  });

  test("vektor 2: jenjang belum diatur memblokir", () => {
    const res = validasiPreflightRapor({ ...baseInput(), jenjang: "  " });
    expect(res.lolos).toBe(false);
    expect(res.errors.map((e) => e.kode)).toContain("JENJANG_BELUM_DIATUR");
  });

  test("vektor 3: NISN tidak 10 digit memblokir", () => {
    const inp = baseInput();
    inp.siswa = [
      { id_siswa: "s1", nama_lengkap: "Ani", nisn: "12345" },
      { id_siswa: "s2", nama_lengkap: "Budi", nisn: "987654321A" },
    ];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(false);
    expect(res.errors[0]?.kode).toBe("NISN_TIDAK_VALID");
    expect(res.errors[0]?.jumlah).toBe(2);
  });

  test("vektor 4: nilai di luar rentang 0-100 memblokir", () => {
    const inp = baseInput();
    inp.nilai_siswa = [
      { id_mapel: "m1", id_siswa: "s1", nilai_akhir: 105 },
      { id_mapel: "m1", id_siswa: "s2", nilai_akhir: -1 },
    ];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(false);
    expect(res.errors.map((e) => e.kode)).toContain("NILAI_DI_LUAR_RENTANG");
  });

  test("vektor 5: nilai mapel wajib kosong memblokir", () => {
    const inp = baseInput();
    inp.nilai_siswa = [{ id_mapel: "m1", id_siswa: "s1", nilai_akhir: 85 }];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(false);
    const err = res.errors.find((e) => e.kode === "NILAI_MAPEL_WAJIB_KOSONG");
    expect(err?.jumlah).toBe(1);
    expect(err?.detail).toEqual(["m1:Budi"]);
  });

  test("vektor 6: batas karakter Unicode (emoji dihitung 1 karakter)", () => {
    const inp = baseInput();
    inp.maks_karakter_deskripsi = 5;
    inp.deskripsi = [
      {
        id_mapel: "m1",
        id_siswa: "s1",
        deskripsi_tertinggi: "Halo😊",
        deskripsi_terendah: "Ok",
      },
      {
        id_mapel: "m1",
        id_siswa: "s2",
        deskripsi_tertinggi: "Halo😊!",
        deskripsi_terendah: "Ok",
      },
    ];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(false);
    const err = res.errors.find((e) => e.kode === "DESKRIPSI_MELEBIHI_BATAS");
    expect(err?.jumlah).toBe(1);
    expect(err?.detail).toEqual(["m1:s2"]);
  });

  test("vektor 7: mode ekspor tidak memblokir leger & keputusan genap", () => {
    const inp = baseInput();
    inp.mode = "ekspor";
    inp.semester = "Genap";
    inp.leger_kehadiran_tersedia = false;
    inp.keputusan_siswa_ids = [];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(true);
    expect(res.errors).toEqual([]);
  });

  test("vektor 8: mode pembekuan Genap mewajibkan leger & keputusan semua siswa", () => {
    const inp = baseInput();
    inp.semester = "Genap";
    inp.leger_kehadiran_tersedia = false;
    inp.keputusan_siswa_ids = ["s1"];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(false);
    expect(res.errors.map((e) => e.kode)).toEqual([
      "LEGER_KEHADIRAN_BELUM_BEKU",
      "KEPUTUSAN_GENAP_KOSONG",
    ]);
  });

  test("vektor 9: 4 peringatan muncul namun lolos tetap true", () => {
    const inp = baseInput();
    inp.ekskul_siswa_ids = ["s1"];
    inp.catatan_wali_terisi_ids = [];
    inp.total_tp_aktif = 5;
    inp.total_tp_formatif_terisi = 3;
    inp.mapel_tanpa_sts_sas = ["Matematika"];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(true);
    expect(res.warnings.map((w) => w.kode)).toEqual([
      "EKSKUL_KOSONG",
      "CATATAN_WALI_KOSONG",
      "FORMATIF_TP_BELUM_DINILAI",
      "MAPEL_TANPA_STS_SAS",
    ]);
  });

  test("vektor 10: peringatan mapping Dapodik & Semester ID", () => {
    const inp = baseInput();
    inp.nama_tahun = "TA Baru";
    inp.mapel_belum_mapping_dapodik = ["Matematika"];
    const res = validasiPreflightRapor(inp);
    expect(res.lolos).toBe(true);
    expect(res.warnings.map((w) => w.kode)).toEqual([
      "MAPEL_BELUM_MAPPING_DAPODIK",
      "SEMESTER_ID_TIDAK_TERDETEKSI",
    ]);
  });
});
