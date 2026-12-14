import { describe, expect, test } from "bun:test";
import {
  evaluasiPanjangRumusanTp,
  parseBarisImporTp,
  parseTpIdsJson,
  validateMasterTpDraft,
  validateTpIds,
} from "./master-tp";

// Vektor kembar `aturan_master_tp_dan_tp_ids_kembar` di `desktop/master_tp.rs`.
describe("aturan Master TP dan tp_ids jurnal", () => {
  test("evaluasi panjang rumusan TP sesuai ambang FR-09", () => {
    expect(evaluasiPanjangRumusanTp("a".repeat(100)).status).toBe("aman");
    expect(evaluasiPanjangRumusanTp("a".repeat(101)).status).toBe(
      "peringatan_lunak",
    );
    expect(evaluasiPanjangRumusanTp("a".repeat(150)).status).toBe(
      "peringatan_lunak",
    );
    expect(evaluasiPanjangRumusanTp("a".repeat(151)).status).toBe(
      "peringatan_keras",
    );
    expect(evaluasiPanjangRumusanTp("a".repeat(250)).status).toBe(
      "peringatan_keras",
    );
    expect(evaluasiPanjangRumusanTp("a".repeat(251)).status).toBe(
      "melebihi_batas",
    );
    expect(evaluasiPanjangRumusanTp("😀".repeat(101))).toEqual({
      panjang: 101,
      status: "peringatan_lunak",
      pesan:
        "Rumusan TP di atas 100 karakter; disarankan singkat diawali kata kerja operasional.",
    });
  });

  test("validasi draft Master TP", () => {
    const sah = validateMasterTpDraft({
      id_tahun_ajaran: "ta1",
      semester: "Ganjil",
      id_unit: " u1 ",
      fase: "D",
      tingkat: 7,
      id_mapel: "mtk",
      kode_tp: " TP-01 ",
      rumusan: " Menyelesaikan persamaan linear satu variabel ",
      urutan: 1,
      is_aktif: true,
    });
    expect(sah).toEqual({
      ok: true,
      value: {
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_unit: "u1",
        fase: "D",
        tingkat: 7,
        id_mapel: "mtk",
        kode_tp: "TP-01",
        rumusan: "Menyelesaikan persamaan linear satu variabel",
        urutan: 1,
        is_aktif: 1,
      },
    });

    expect(
      validateMasterTpDraft({
        id_tahun_ajaran: "ta1",
        semester: "Pendek",
        id_mapel: "mtk",
        kode_tp: "TP-01",
        rumusan: "Uji",
      }),
    ).toEqual({ ok: false, error: "Semester harus Ganjil atau Genap." });

    expect(
      validateMasterTpDraft({
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        fase: "Z",
        id_mapel: "mtk",
        kode_tp: "TP-01",
        rumusan: "Uji",
      }),
    ).toEqual({ ok: false, error: "Fase tidak valid." });

    expect(
      validateMasterTpDraft({
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        tingkat: 14,
        id_mapel: "mtk",
        kode_tp: "TP-01",
        rumusan: "Uji",
      }),
    ).toEqual({
      ok: false,
      error: "Tingkat kelas harus bilangan bulat 0 sampai 13.",
    });

    expect(
      validateMasterTpDraft({
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_mapel: "mtk",
        kode_tp: "",
        rumusan: "Uji",
      }),
    ).toEqual({
      ok: false,
      error: "Kode TP wajib diisi (maksimal 40 karakter).",
    });

    expect(
      validateMasterTpDraft({
        id_tahun_ajaran: "ta1",
        semester: "Ganjil",
        id_mapel: "mtk",
        kode_tp: "TP-01",
        rumusan: "😀".repeat(251),
      }),
    ).toEqual({ ok: false, error: "Rumusan TP maksimal 250 karakter." });
  });

  test("validasi dan parse tp_ids jurnal", () => {
    expect(validateTpIds(null)).toEqual({ ok: true, value: [] });
    expect(validateTpIds([" tp1 ", "tp2", "tp1"])).toEqual({
      ok: true,
      value: ["tp1", "tp2"],
    });
    expect(validateTpIds([""])).toEqual({
      ok: false,
      error: "ID TP pada jurnal tidak valid.",
    });
    expect(
      validateTpIds(Array.from({ length: 51 }, (_, i) => `tp-${i}`)),
    ).toEqual({
      ok: false,
      error: "Daftar TP jurnal tidak valid (maksimal 50 TP).",
    });
    expect(parseTpIdsJson('["tp1","tp2","tp1"]')).toEqual(["tp1", "tp2"]);
    expect(parseTpIdsJson("rusak")).toEqual([]);
  });

  test("parse baris impor Excel/CSV TP", () => {
    const hasil = parseBarisImporTp([
      ["Kode", "Tujuan Pembelajaran", "Urutan", "Fase", "Tingkat"],
      ["TP-01", "Menjelaskan bilangan bulat", "1", "D", "7"],
      ["", "", "", "", ""],
      ["TP-02", "", "2", "D", "7"],
    ]);
    expect(hasil.items).toEqual([
      {
        kode_tp: "TP-01",
        rumusan: "Menjelaskan bilangan bulat",
        urutan: 1,
        fase: "D",
        tingkat: 7,
      },
    ]);
    expect(hasil.galatBaris).toEqual(["Baris 4: rumusan kosong."]);

    const tanpaKolom = parseBarisImporTp([
      ["Nama", "Nilai"],
      ["Ani", "80"],
    ]);
    expect(tanpaKolom.items).toEqual([]);
    expect(tanpaKolom.galatBaris.length).toBe(1);
  });
});
