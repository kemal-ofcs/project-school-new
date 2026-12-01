import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BATAS_TANGGAL_PRESENSI_SQL,
  IZIN_JURNAL_SEMUA_GURU,
  idGuruEfektif,
  NILAI_CAKUPAN_SQL,
  PESAN_ATAS_NAMA_SENDIRI,
  PESAN_GURU_BELUM_TERTAUT,
  PESAN_HAPUS_JURNAL_SENDIRI,
  PESAN_HAPUS_PRESENSI_SENDIRI,
  PESAN_JURNAL_SENDIRI,
  PESAN_JURNAL_SESI_TIDAK_COCOK,
  PESAN_NILAI_DI_LUAR_TUGAS,
  PESAN_SUNTING_PRESENSI_SENDIRI,
  PESAN_TANGGAL_JURNAL_MASA_DEPAN,
  PESAN_TANGGAL_JURNAL_TERLALU_LAMA,
  PESAN_TANGGAL_MASA_DEPAN,
  PESAN_TANGGAL_TERLALU_LAMA,
  parafNamaEfektif,
  pemilikSesiDitolak,
  SESI_LUAR_JADWAL_SQL,
  tanggalJurnalDitolak,
  tanggalPresensiDitolak,
} from "./cakupan-guru";

// Vektor kembar `id_guru_efektif_kembar` di `class_attendance.rs`.
describe("idGuruEfektif", () => {
  const kasus: Array<[string, boolean, string | null, string | null]> = [
    // isian, semuaGuru, sesi, hasil (null = ditolak)
    ["G2", true, "G1", "G2"],
    ["", true, null, ""],
    ["", false, "G1", "G1"],
    ["G1", false, "G1", "G1"],
    [" G1 ", false, " G1", "G1"],
    ["G2", false, "G1", null],
    ["G1", false, null, null],
    ["", false, "  ", null],
  ];
  for (const [isian, semua, sesi, hasil] of kasus) {
    test(`${JSON.stringify(isian)}/${semua}/${JSON.stringify(sesi)}`, () => {
      const r = idGuruEfektif({
        idGuruIsian: isian,
        semuaGuru: semua,
        idKaryawanSesi: sesi,
      });
      if (hasil === null) {
        expect(r.ok).toBe(false);
      } else {
        expect(r).toEqual({ ok: true, idGuru: hasil });
      }
    });
  }
});

// Vektor kembar `tanggal_presensi_ditolak_kembar` di `class_attendance.rs`.
describe("tanggalPresensiDitolak", () => {
  const H = "2026-11-29";
  const B = "2026-11-22";
  const kasus: Array<[string, boolean, string | null]> = [
    [H, false, null],
    [B, false, null],
    [" 2026-11-25 ", false, null],
    ["2026-11-30", false, PESAN_TANGGAL_MASA_DEPAN],
    ["2026-11-21", false, PESAN_TANGGAL_TERLALU_LAMA],
    ["2026-01-01", true, null],
    ["2027-01-01", true, null],
  ];
  for (const [tanggal, semua, hasil] of kasus) {
    test(`${tanggal}/${semua}`, () => {
      expect(
        tanggalPresensiDitolak({
          tanggal,
          semuaGuru: semua,
          hariIni: H,
          batasAwal: B,
        }),
      ).toBe(hasil);
    });
  }
});

// Vektor kembar `pemilik_sesi_ditolak_kembar` di `class_attendance.rs`.
describe("pemilikSesiDitolak", () => {
  const kasus: Array<[string, boolean, string | null, string | null]> = [
    ["G2", true, "G1", null],
    ["G2", true, null, null],
    ["G1", false, "G1", null],
    [" G1 ", false, "G1 ", null],
    ["G2", false, "G1", PESAN_JURNAL_SENDIRI],
    ["G1", false, null, PESAN_GURU_BELUM_TERTAUT],
    ["G1", false, "   ", PESAN_GURU_BELUM_TERTAUT],
  ];
  for (const [pemilik, semua, sesi, hasil] of kasus) {
    test(`${JSON.stringify(pemilik)}/${semua}/${JSON.stringify(sesi)}`, () => {
      expect(
        pemilikSesiDitolak({
          idGuruPemilik: pemilik,
          semuaGuru: semua,
          idKaryawanSesi: sesi,
          pesanBukanPemilik: PESAN_JURNAL_SENDIRI,
        }),
      ).toBe(hasil);
    });
  }
});

// Vektor kembar `tanggal_jurnal_ditolak_kembar` di `class_attendance.rs`.
describe("tanggalJurnalDitolak", () => {
  const H = "2026-11-29";
  const B = "2026-11-22";
  const kasus: Array<[string, boolean, string | null]> = [
    [H, false, null],
    [B, false, null],
    [" 2026-11-25 ", false, null],
    ["2026-11-30", false, PESAN_TANGGAL_JURNAL_MASA_DEPAN],
    ["2026-11-21", false, PESAN_TANGGAL_JURNAL_TERLALU_LAMA],
    ["2026-01-01", true, null],
    ["2027-01-01", true, null],
  ];
  for (const [tanggal, semua, hasil] of kasus) {
    test(`${tanggal}/${semua}`, () => {
      expect(
        tanggalJurnalDitolak({
          tanggal,
          semuaGuru: semua,
          hariIni: H,
          batasAwal: B,
        }),
      ).toBe(hasil);
    });
  }
});

// Vektor kembar `paraf_nama_efektif_kembar` di `class_attendance.rs`.
describe("parafNamaEfektif", () => {
  const kasus: Array<
    [string | null, boolean, string | null, string | null, string | null]
  > = [
    ["Nama Bebas", true, "Budi", "Admin", "Nama Bebas"],
    ["  ", true, "Budi", "Admin", null],
    ["Nama Palsu", false, "Budi Santoso", "Operator Budi", "Budi Santoso"],
    ["Nama Palsu", false, "  ", "Operator Budi", "Operator Budi"],
    ["Nama Palsu", false, null, null, null],
  ];
  for (const [isian, semua, namaGuru, namaOp, hasil] of kasus) {
    test(`${JSON.stringify(isian)}/${semua}/${JSON.stringify(namaGuru)}`, () => {
      expect(
        parafNamaEfektif({
          isian,
          semuaGuru: semua,
          namaGuruSesi: namaGuru,
          namaOperatorSesi: namaOp,
        }),
      ).toBe(hasil);
    });
  }
});

// Salinan Mobile tidak membawa berkas Rust desktop; di sana dilewati.
const rust = (berkas: string) => {
  try {
    return readFileSync(
      join(import.meta.dir, `../../../src-tauri/src/desktop/${berkas}`),
      "utf8",
    );
  } catch {
    return "";
  }
};
const presensi = rust("class_attendance.rs");
const nilai = rust("grades.rs");

describe("kembaran Rust", () => {
  test.skipIf(!presensi || !nilai)("pesan dan SQL dieja sama persis", () => {
    for (const pesan of [
      IZIN_JURNAL_SEMUA_GURU,
      PESAN_GURU_BELUM_TERTAUT,
      PESAN_ATAS_NAMA_SENDIRI,
      PESAN_SUNTING_PRESENSI_SENDIRI,
      PESAN_HAPUS_PRESENSI_SENDIRI,
      PESAN_JURNAL_SENDIRI,
      PESAN_HAPUS_JURNAL_SENDIRI,
      PESAN_JURNAL_SESI_TIDAK_COCOK,
      PESAN_TANGGAL_MASA_DEPAN,
      PESAN_TANGGAL_TERLALU_LAMA,
      PESAN_TANGGAL_JURNAL_MASA_DEPAN,
      PESAN_TANGGAL_JURNAL_TERLALU_LAMA,
      BATAS_TANGGAL_PRESENSI_SQL,
    ]) {
      expect(presensi).toContain(`"${pesan}"`);
    }
    expect(nilai).toContain(`"${PESAN_NILAI_DI_LUAR_TUGAS}"`);
    expect(nilai).toContain(`"${NILAI_CAKUPAN_SQL}"`);
  });
  const payroll = rust("payroll/commands.rs");
  test.skipIf(!payroll)("SQL sesi di luar jadwal dieja sama persis", () => {
    expect(payroll).toContain(`"${SESI_LUAR_JADWAL_SQL}"`);
  });
});
