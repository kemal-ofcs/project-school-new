/**
 * Menentukan apakah pathname saat ini adalah halaman ruang ujian aktif siswa
 * (`/siswa/ujian/[id]`), tempat header publik, footer, dan navigasi portal
 * disembunyikan agar siswa fokus mengerjakan ujian tanpa terdistraksi menu luar.
 */
export function adalahHalamanRuangUjianSiswa(
  pathname: string | null | undefined,
): boolean {
  if (typeof pathname !== "string") return false;
  return /^\/siswa\/ujian\/[^/]+\/?$/.test(pathname);
}
