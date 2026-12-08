import { describe, expect, test } from "bun:test";
import { adalahHalamanRuangUjianSiswa } from "./rute-fokus-ujian";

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
