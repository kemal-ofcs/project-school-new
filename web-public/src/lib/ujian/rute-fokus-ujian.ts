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

/**
 * Menentukan apakah pathname termasuk salah satu portal pengguna
 * (`/guru`, `/siswa`, `/wali`) yang menggunakan App Shell / Auth Shell sendiri
 * sehingga navbar dan footer pemasaran situs publik disembunyikan.
 */
export function adalahHalamanPortal(
  pathname: string | null | undefined,
): boolean {
  if (typeof pathname !== "string") return false;
  return /^\/(guru|siswa|wali)(\/|$)/.test(pathname);
}
