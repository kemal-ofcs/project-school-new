import { describe, expect, test } from "bun:test";
import {
  adalahHalamanPortal,
  adalahHalamanRuangUjianSiswa,
} from "./rute-fokus-ujian";

describe("adalahHalamanRuangUjianSiswa", () => {
  test("mengembalikan true untuk rute ruang ujian aktif siswa", () => {
    expect(adalahHalamanRuangUjianSiswa("/siswa/ujian/jdw-123")).toBe(true);
    expect(adalahHalamanRuangUjianSiswa("/siswa/ujian/jdw-123/")).toBe(true);
  });

  test("mengembalikan false untuk rute lain termasuk pembahasan, daftar siswa, dan portal guru", () => {
    expect(
      adalahHalamanRuangUjianSiswa("/siswa/ujian/jdw-123/pembahasan"),
    ).toBe(false);
    expect(adalahHalamanRuangUjianSiswa("/siswa")).toBe(false);
    expect(adalahHalamanRuangUjianSiswa("/siswa/riwayat")).toBe(false);
    expect(adalahHalamanRuangUjianSiswa("/siswa/ujian")).toBe(false);
    expect(adalahHalamanRuangUjianSiswa("/guru/ujian")).toBe(false);
    expect(adalahHalamanRuangUjianSiswa("/")).toBe(false);
    expect(adalahHalamanRuangUjianSiswa("")).toBe(false);
    expect(adalahHalamanRuangUjianSiswa(null)).toBe(false);
    expect(adalahHalamanRuangUjianSiswa(undefined)).toBe(false);
  });
});

describe("adalahHalamanPortal", () => {
  test("mengembalikan true untuk rute portal guru, siswa, dan wali", () => {
    expect(adalahHalamanPortal("/guru")).toBe(true);
    expect(adalahHalamanPortal("/guru/ujian/1/koreksi")).toBe(true);
    expect(adalahHalamanPortal("/siswa")).toBe(true);
    expect(adalahHalamanPortal("/siswa/riwayat")).toBe(true);
    expect(adalahHalamanPortal("/wali")).toBe(true);
    expect(adalahHalamanPortal("/wali/kehadiran")).toBe(true);
  });

  test("mengembalikan false untuk rute publik situs sekolah", () => {
    expect(adalahHalamanPortal("/")).toBe(false);
    expect(adalahHalamanPortal("/profil")).toBe(false);
    expect(adalahHalamanPortal("/pmb/daftar")).toBe(false);
    expect(adalahHalamanPortal("/berita")).toBe(false);
    expect(adalahHalamanPortal("/guruku")).toBe(false);
    expect(adalahHalamanPortal(null)).toBe(false);
  });
});
