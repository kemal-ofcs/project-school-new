/**
 * Cakupan guru untuk presensi kelas dan nilai (audit keamanan Fase 3b, temuan
 * T-32 dan T-34).
 *
 * Tanpa izin "semua guru", presensi dicatat atas nama akun yang login
 * (`id_karyawan` = `id_guru`) dan nilai hanya untuk mapel/rombel yang
 * ditugaskan di `akademik_guru_mapel`. Honor JP dihitung dari presensi yang
 * jurnalnya berparaf, dan paraf dibubuhkan penyimpannya sendiri, jadi tanpa
 * aturan ini guru bisa membuat sesi fiktif atas namanya.
 *
 * Kembar: `id_guru_presensi` di `class_attendance.rs` dan `NILAI_CAKUPAN_SQL`
 * di `grades.rs`; vektor dan SQL diperiksa `cakupan-guru.test.ts`.
 */

export const IZIN_PRESENSI_SEMUA_GURU = "class_attendance.manage_all";
export const IZIN_NILAI_SEMUA_GURU = "grades.manage_all";

export const PESAN_GURU_BELUM_TERTAUT =
  "Akun ini belum tertaut ke data guru. Mintalah admin menautkannya, atau memberi izin mengisi untuk semua guru.";
export const PESAN_ATAS_NAMA_SENDIRI =
  "Presensi dan nilai hanya bisa dicatat atas nama Anda sendiri.";
export const PESAN_NILAI_DI_LUAR_TUGAS =
  "Nilai hanya bisa diisi untuk mapel dan rombel yang ditugaskan kepada Anda.";

/** `1` bila guru (`?` 1) ditugaskan mengajar mapel (`?` 2) di rombel (`?` 3). */
export const NILAI_CAKUPAN_SQL =
  "SELECT EXISTS(SELECT 1 FROM akademik_guru_mapel WHERE id_guru = ? AND id_mapel = ? AND id_rombel = ?) AS boleh;";

/**
 * Sesi berhonor (jurnal berparaf) yang perlu ditinjau penyetuju gaji: tidak
 * cocok dengan `jadwal_mengajar` dan bukan tugas pengganti (T-32), jatuh pada
 * hari libur, atau gurunya tidak punya scan masuk hari itu (T-36). Tidak
 * ditolak otomatis. Kembar `SESI_LUAR_JADWAL_SQL` di `payroll/commands.rs`.
 * Argumen: awal, akhir periode.
 */
export const SESI_LUAR_JADWAL_SQL =
  "SELECT pm.id_presensi_mapel, pm.id_guru, COALESCE(m.nama, pm.id_guru) AS nama_guru, pm.tanggal, pm.jam_ke, COALESCE(r.nama_rombel, pm.id_rombel) AS nama_rombel, COALESCE(mp.nama_mapel, pm.id_mapel) AS nama_mapel, CASE WHEN NOT EXISTS (SELECT 1 FROM jadwal_mengajar jd WHERE jd.id_guru = pm.id_guru AND jd.id_rombel = pm.id_rombel AND jd.id_mapel = pm.id_mapel AND jd.jam_ke = pm.jam_ke AND jd.id_tahun_ajaran = pm.id_tahun_ajaran AND jd.hari = (CASE WHEN strftime('%w', pm.tanggal) = '0' THEN 7 ELSE CAST(strftime('%w', pm.tanggal) AS INTEGER) END)) AND NOT EXISTS (SELECT 1 FROM hr_jp_penanganan h WHERE h.tanggal = pm.tanggal AND h.id_guru_pengganti = pm.id_guru AND h.jam_ke = pm.jam_ke AND COALESCE(h.id_rombel, pm.id_rombel) = pm.id_rombel) THEN 1 ELSE 0 END AS luar_jadwal, CASE WHEN EXISTS (SELECT 1 FROM tbl_hari_libur hl WHERE hl.tanggal = pm.tanggal AND COALESCE(hl.status_aktif, 1) = 1) THEN 1 ELSE 0 END AS hari_libur, CASE WHEN NOT EXISTS (SELECT 1 FROM absensi_harian ah WHERE ah.id_karyawan = pm.id_guru AND ah.tanggal = pm.tanggal AND COALESCE(TRIM(ah.jam_masuk), '') <> '') THEN 1 ELSE 0 END AS tanpa_scan_masuk FROM presensi_mapel pm LEFT JOIN master_data m ON m.id_unik = pm.id_guru LEFT JOIN akademik_rombel r ON r.id_rombel = pm.id_rombel LEFT JOIN akademik_mapel mp ON mp.id_mapel = pm.id_mapel WHERE pm.tanggal >= ? AND pm.tanggal <= ? AND EXISTS (SELECT 1 FROM jurnal_mengajar j WHERE j.id_presensi_mapel = pm.id_presensi_mapel AND j.paraf_at IS NOT NULL AND TRIM(j.paraf_at) <> '') AND ((NOT EXISTS (SELECT 1 FROM jadwal_mengajar jd WHERE jd.id_guru = pm.id_guru AND jd.id_rombel = pm.id_rombel AND jd.id_mapel = pm.id_mapel AND jd.jam_ke = pm.jam_ke AND jd.id_tahun_ajaran = pm.id_tahun_ajaran AND jd.hari = (CASE WHEN strftime('%w', pm.tanggal) = '0' THEN 7 ELSE CAST(strftime('%w', pm.tanggal) AS INTEGER) END)) AND NOT EXISTS (SELECT 1 FROM hr_jp_penanganan h WHERE h.tanggal = pm.tanggal AND h.id_guru_pengganti = pm.id_guru AND h.jam_ke = pm.jam_ke AND COALESCE(h.id_rombel, pm.id_rombel) = pm.id_rombel)) OR EXISTS (SELECT 1 FROM tbl_hari_libur hl WHERE hl.tanggal = pm.tanggal AND COALESCE(hl.status_aktif, 1) = 1) OR NOT EXISTS (SELECT 1 FROM absensi_harian ah WHERE ah.id_karyawan = pm.id_guru AND ah.tanggal = pm.tanggal AND COALESCE(TRIM(ah.jam_masuk), '') <> '')) ORDER BY pm.tanggal, nama_guru, CAST(pm.jam_ke AS INTEGER) ASC, pm.jam_ke ASC LIMIT 1000;";

export interface SesiLuarJadwal {
  id_presensi_mapel: string;
  id_guru: string;
  nama_guru: string;
  tanggal: string;
  jam_ke: string;
  nama_rombel: string;
  nama_mapel: string;
  luar_jadwal: boolean;
  hari_libur: boolean;
  tanpa_scan_masuk: boolean;
}

/** Hari ini dan batas paling lama (7 hari lalu), WIB, dari jam database. */
export const BATAS_TANGGAL_PRESENSI_SQL =
  "SELECT date('now', '+7 hours') AS hari_ini, date('now', '+7 hours', '-7 days') AS batas_awal;";
export const PESAN_TANGGAL_MASA_DEPAN =
  "Presensi tidak bisa dicatat untuk tanggal yang belum tiba.";
export const PESAN_TANGGAL_TERLALU_LAMA =
  "Presensi lebih dari 7 hari lalu hanya bisa dicatat pemegang izin untuk semua guru.";

/**
 * Tanpa izin semua guru, tanggal presensi tidak boleh di masa depan dan tidak
 * lebih lama dari 7 hari (T-36). Tanggal dibandingkan sebagai teks ISO;
 * aritmetikanya di SQL (`BATAS_TANGGAL_PRESENSI_SQL`). Cermin
 * `tanggal_presensi_ditolak` di `class_attendance.rs`, vektor sama.
 */
export function tanggalPresensiDitolak(input: {
  tanggal: string;
  semuaGuru: boolean;
  hariIni: string;
  batasAwal: string;
}): string | null {
  if (input.semuaGuru) return null;
  const tanggal = input.tanggal.trim();
  if (tanggal > input.hariIni) return PESAN_TANGGAL_MASA_DEPAN;
  if (tanggal < input.batasAwal) return PESAN_TANGGAL_TERLALU_LAMA;
  return null;
}

export type HasilIdGuru =
  | { ok: true; idGuru: string }
  | { ok: false; pesan: string };

/**
 * `id_guru` yang dipakai menyimpan. Pemegang izin semua guru memakai isian
 * apa adanya; selain itu isian harus kosong atau sama dengan akun sendiri.
 */
export function idGuruEfektif(input: {
  idGuruIsian: string;
  semuaGuru: boolean;
  idKaryawanSesi: string | null;
}): HasilIdGuru {
  const isian = input.idGuruIsian.trim();
  if (input.semuaGuru) return { ok: true, idGuru: isian };
  const sesi = (input.idKaryawanSesi ?? "").trim();
  if (!sesi) return { ok: false, pesan: PESAN_GURU_BELUM_TERTAUT };
  if (isian && isian !== sesi) {
    return { ok: false, pesan: PESAN_ATAS_NAMA_SENDIRI };
  }
  return { ok: true, idGuru: sesi };
}
