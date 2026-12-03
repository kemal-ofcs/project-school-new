/**
 * Penentuan sesi `PENGGANTI` (backup) vs `NORMAL` ketika karyawan yang punya
 * penugasan backup aktif melakukan scan, dan sedang tidak ada sesi terbuka.
 *
 * Aturan ini dieja kembar di `pilih_sesi_backup_atau_normal` (`scanner.rs`)
 * dan dijaga bersama oleh vektor `validations/backup-sesi.vektor.json`.
 */

export interface KeadaanNormalUntukBackup {
  /** Sesi shift normal hari itu sudah selesai (pulang/expired/non-hadir). */
  selesai: boolean;
  /** Shift asal mengizinkan multi-sesi DAN ada shift lanjutan lain yang cocok. */
  ada_shift_lanjutan_cocok: boolean;
  /** Waktu scan berada di jendela masuk shift normal (fleksibel selalu true). */
  cocok_masuk: boolean;
  /** Waktu scan berada di jendela pulang tanpa masuk shift normal. */
  cocok_pulang_tanpa_masuk: boolean;
  /** Jarak absolut melingkar (0..720 menit) dari jam scan ke jam masuk normal. */
  jarak_masuk_menit: number;
}

export interface KandidatBackupSesi {
  /** Sesi `{id_backup}-PENGGANTI-{id_karyawan}` sudah selesai/tertutup. */
  selesai: boolean;
  /** `id_shift_backup === id_shift` normal karyawan. */
  sama_shift_normal: boolean;
  /** Waktu scan berada di jendela masuk shift backup (fleksibel selalu true). */
  cocok_masuk: boolean;
  /** Waktu scan berada di jendela pulang tanpa masuk shift backup. */
  cocok_pulang_tanpa_masuk: boolean;
  /** Jarak absolut melingkar (0..720 menit) dari jam scan ke jam masuk backup. */
  jarak_masuk_menit: number;
}

/**
 * Mengembalikan indeks kandidat backup yang dipilih (`0..n-1`), atau `null`
 * bila scan harus diarahkan ke jalur `NORMAL` (shift asal / multi-sesi).
 */
export function pilihSesiBackupAtauNormal(
  normal: KeadaanNormalUntukBackup,
  kandidat: readonly KandidatBackupSesi[],
): number | null {
  if (kandidat.length === 0) return null;

  const cocokAktif = kandidat.findIndex(
    (k) => !k.selesai && (k.cocok_masuk || k.cocok_pulang_tanpa_masuk),
  );
  if (cocokAktif >= 0) return cocokAktif;

  const belumSelesai: number[] = [];
  for (let i = 0; i < kandidat.length; i++) {
    if (!kandidat[i].selesai) belumSelesai.push(i);
  }
  if (belumSelesai.length > 0) {
    if (normal.selesai) {
      return pilihTerdekat(belumSelesai, kandidat);
    }
    if (normal.cocok_masuk || normal.cocok_pulang_tanpa_masuk) {
      return null;
    }
    const terdekat = pilihTerdekat(belumSelesai, kandidat);
    return kandidat[terdekat].jarak_masuk_menit <= normal.jarak_masuk_menit
      ? terdekat
      : null;
  }

  const selesaiShiftSama = kandidat.findIndex(
    (k) => k.selesai && k.sama_shift_normal,
  );
  if (selesaiShiftSama >= 0) {
    return normal.ada_shift_lanjutan_cocok ? null : selesaiShiftSama;
  }

  // Dua shift berbeda dengan jam pulang sama/overlap: setelah pulang backup,
  // scan ulang di jendela pulang-tanpa-masuk normal ditolak sebagai sudah
  // pulang alih-alih membuat baris pulang-tanpa-masuk hantu.
  if (
    !normal.selesai &&
    !normal.cocok_masuk &&
    normal.cocok_pulang_tanpa_masuk
  ) {
    return 0;
  }

  return null;
}

function pilihTerdekat(
  indeks: readonly number[],
  kandidat: readonly KandidatBackupSesi[],
): number {
  let terbaik = indeks[0];
  for (let i = 1; i < indeks.length; i++) {
    const idx = indeks[i];
    if (kandidat[idx].jarak_masuk_menit < kandidat[terbaik].jarak_masuk_menit) {
      terbaik = idx;
    }
  }
  return terbaik;
}
