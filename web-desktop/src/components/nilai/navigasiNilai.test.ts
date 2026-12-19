import { describe, expect, test } from "bun:test";
import {
  DOMAIN_NILAI,
  filterKontekstualUntukTab,
  jumlahFilterAktif,
} from "./aturanNavigasiNilai";

describe("navigasiNilai", () => {
  test("memetakan seluruh 8 tab eksisting ke dalam 4 domain 2-Tier tanpa kehilangan tab", () => {
    expect(DOMAIN_NILAI).toHaveLength(4);
    const semuaTab = DOMAIN_NILAI.flatMap((d) => d.tabs.map((t) => t.kunci));
    expect(semuaTab).toHaveLength(8);
    expect(new Set(semuaTab)).toEqual(
      new Set([
        "penilaian",
        "master-tp",
        "kokurikuler",
        "non-intra",
        "rekap",
        "rekap-wali",
        "jembatan-erapor",
        "pengaturan",
      ]),
    );
  });

  test("filterKontekstualUntukTab menampilkan 5 filter hanya pada penilaian sumatif daftar", () => {
    const f = filterKontekstualUntukTab("penilaian", "sumatif", "daftar");
    expect(f).toEqual({
      tahunAjaran: true,
      semester: true,
      rombel: true,
      mapel: true,
      jenisPenilaian: true,
    });
    expect(jumlahFilterAktif(f)).toBe(5);
  });

  test("filterKontekstualUntukTab menyembunyikan jenisPenilaian pada grid, formatif, deskripsi, dan rekap", () => {
    for (const [tab, sub, mode] of [
      ["penilaian", "sumatif", "grid"],
      ["penilaian", "formatif", "daftar"],
      ["penilaian", "deskripsi", "daftar"],
      ["rekap", "sumatif", "daftar"],
    ] as const) {
      const f = filterKontekstualUntukTab(tab, sub, mode);
      expect(f).toEqual({
        tahunAjaran: true,
        semester: true,
        rombel: true,
        mapel: true,
        jenisPenilaian: false,
      });
      expect(jumlahFilterAktif(f)).toBe(4);
    }
  });

  test("filterKontekstualUntukTab master-tp hanya menampilkan tahunAjaran, semester, mapel", () => {
    const f = filterKontekstualUntukTab("master-tp");
    expect(f).toEqual({
      tahunAjaran: true,
      semester: true,
      rombel: false,
      mapel: true,
      jenisPenilaian: false,
    });
    expect(jumlahFilterAktif(f)).toBe(3);
  });

  test("filterKontekstualUntukTab tab tingkat rombel hanya menampilkan tahunAjaran, semester, rombel", () => {
    for (const tab of [
      "kokurikuler",
      "non-intra",
      "rekap-wali",
      "jembatan-erapor",
    ] as const) {
      const f = filterKontekstualUntukTab(tab);
      expect(f).toEqual({
        tahunAjaran: true,
        semester: true,
        rombel: true,
        mapel: false,
        jenisPenilaian: false,
      });
      expect(jumlahFilterAktif(f)).toBe(3);
    }
  });

  test("filterKontekstualUntukTab pengaturan menyembunyikan seluruh filter", () => {
    const f = filterKontekstualUntukTab("pengaturan");
    expect(f).toEqual({
      tahunAjaran: false,
      semester: false,
      rombel: false,
      mapel: false,
      jenisPenilaian: false,
    });
    expect(jumlahFilterAktif(f)).toBe(0);
  });
});
