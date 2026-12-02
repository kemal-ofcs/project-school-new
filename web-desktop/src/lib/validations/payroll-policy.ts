import { normalizePersonnelRole } from "@/lib/contracts/scanner";
import { isValidDate } from "@/lib/validations/accounting";
import { PILIHAN_STATUS_TIDAK_TETAP } from "@/lib/validations/pajak";

/**
 * Kebijakan payroll yang dibaca DUA sisi: layar (Web/Desktop/Mobile) dan mesin
 * penggajian. Modul ini sengaja netral — tanpa `server-only` dan tanpa akses
 * database — supaya satu-satunya ejaan kuncinya dipakai halaman konfigurasi,
 * route handler Web, dan cerminan Rust-nya sekaligus.
 */

/**
 * Sakelar lembur untuk personil berjenis Guru.
 *
 * Kunci yang BELUM ADA berarti MENYALA, sama seperti `auto_alfa_aktif` dan
 * berbeda dari sakelar fitur baru yang bawaannya mati. Alasannya: lembur guru
 * sudah terhitung sejak sebelum sakelar ini ada, dan pemasangan yang berjalan
 * tidak boleh diam-diam kehilangan komponen gaji hanya karena aplikasinya
 * diperbarui. Yang mematikan harus menjadi keputusan sadar sekolahnya.
 *
 * Ia hidup di `setting_gex_system` yang ikut sinkronisasi — ini kebijakan
 * sekolah, bukan setelan perangkat, jadi TIDAK boleh masuk
 * `sync::DEVICE_LOCAL_SETTING_KEYS`.
 */
export const TEACHER_OVERTIME_SETTING_KEY = "payroll_lembur_guru_aktif";

/**
 * Membaca nilai sakelar lembur guru dari `setting_gex_system`.
 *
 * Bentuknya sama persis dengan pembacaan `auto_alfa_aktif` di Rust: baris yang
 * ada dibandingkan dengan "true" tanpa memandang huruf besar-kecil, baris yang
 * tidak ada berarti menyala. Cerminan `teacher_overtime_enabled` di
 * `payroll/engine.rs`; keduanya diuji dengan vektor yang sama.
 */
export function parseTeacherOvertimeSetting(
  raw: string | null | undefined,
): boolean {
  if (raw === null || raw === undefined) return true;
  return raw.trim().toLowerCase() === "true";
}

/**
 * Apakah personil ini seorang siswa?
 *
 * `master_data.jenis_personil` tersimpan dengan ejaan berbeda-beda ('SISWA'
 * dari alur akademik, 'Siswa' dari normalisasi, 'Pegawai' dari impor Excel),
 * jadi ia tidak pernah boleh dibandingkan mentah.
 */
export function isStudentPersonnel(jenisPersonil: unknown): boolean {
  return normalizePersonnelRole(String(jenisPersonil ?? "")) === "Siswa";
}

/** Apakah personil ini seorang guru? Dasar sakelar lembur guru. */
export function isTeacherPersonnel(jenisPersonil: unknown): boolean {
  return normalizePersonnelRole(String(jenisPersonil ?? "")) === "Guru";
}

/** Nilai `payroll_components.applies_to` untuk komponen yang berlaku umum. */
export const APPLIES_TO_ALL = "ALL";

/**
 * Bentuk kanonik `payroll_components.applies_to`.
 *
 * Kosong berarti berlaku untuk semua, dan itu HARUS menjadi "ALL" yang literal:
 * `calculate_components` membandingkan kolom ini dengan "ALL" persis, sehingga
 * string kosong akan membuat komponennya tidak pernah berlaku untuk siapa pun
 * dan tidak terlihat salah di layar mana pun.
 */
export function normalizeAppliesTo(raw: unknown): string {
  const value = String(raw ?? "").trim();
  if (value === "" || value.toUpperCase() === APPLIES_TO_ALL) {
    return APPLIES_TO_ALL;
  }
  const pisah = value.indexOf(":");
  if (pisah > 0) {
    const prefix = value.slice(0, pisah).trim().toUpperCase();
    const isi = value.slice(pisah + 1).trim();
    if (APPLIES_TO_GROUP_PREFIXES.includes(prefix as AppliesToGroupPrefix)) {
      // Isi kelompok TIDAK diseragamkan huruf besar-kecilnya: nama divisi
      // ditulis manusia ("Tata Usaha"), dan menampilkannya kembali sebagai
      // "TATA USAHA" membuat layar terasa bukan miliknya. Perbandingannya yang
      // mengabaikan huruf besar-kecil, bukan penyimpanannya.
      return isi === "" ? APPLIES_TO_ALL : `${prefix}:${isi}`;
    }
  }
  return value;
}

/**
 * Awalan kelompok yang dikenali `applies_to`, selain "ALL" dan satu id personil.
 *
 * Ketiganya dipilih karena bisa dijawab dari data yang SUDAH ada di setiap
 * baris rekap: jenis personil dan divisi hidup di `master_data`, status
 * kepegawaian di `guru_data`. Menambah awalan keempat berarti menambah kolom
 * yang harus ikut dibawa rekap — itu bukan penambahan pilihan, melainkan
 * penambahan query.
 */
export const APPLIES_TO_GROUP_PREFIXES = [
  "PERSONIL",
  "STATUS",
  "DIVISI",
  // HRIS Fase 1b (Q-29): id jenis tugas tambahan, dari `TUGAS_BERLAKU_SQL`.
  "TUGAS",
] as const;

export type AppliesToGroupPrefix = (typeof APPLIES_TO_GROUP_PREFIXES)[number];

/**
 * Status kepegawaian guru yang ditawarkan form Master Guru.
 *
 * Dipakai layar konfigurasi payroll untuk menyusun pilihan kelompok
 * `STATUS:…`. Kolomnya sendiri TEKS bebas, jadi daftar ini hanya memandu
 * pilihan — penilaiannya tetap membandingkan apa yang benar-benar tersimpan,
 * termasuk status lama yang tidak ada di daftar ini.
 */
export const TEACHER_EMPLOYMENT_STATUSES = PILIHAN_STATUS_TIDAK_TETAP;

/** Satu orang, dilihat dari sudut pandang penyaringan komponen payroll. */
export interface ComponentSubject {
  id_karyawan: string;
  /** `master_data.jenis_personil`, ejaan apa adanya. */
  jenis_personil: string;
  /** `guru_data.status_kepegawaian`; kosong untuk yang bukan guru. */
  status_kepegawaian: string;
  /** `master_data.divisi`. */
  divisi: string;
  /** Id jenis tugas tambahan yang berlaku pada periode run (`TUGAS:`). */
  tugas: readonly string[];
  /** JP mengajar terparaf pada periode ini; dasar komponen `PER_JP`. */
  total_teaching_jp: number;
  /** Hari hadir pada periode ini; dasar komponen `PER_HADIR`. */
  total_hadir: number;
}

/**
 * Jenis perhitungan komponen payroll.
 *
 * `PER_JP` dan `PER_HADIR` ditambahkan pada schema versi 25 dan menuntut CHECK
 * constraint `payroll_components.calc_type` dibangun ulang di ketiga jalur
 * provisioning — daftar ini WAJIB sama dengan ketiganya dan dengan enum Zod di
 * `sync-schema.ts`.
 */
export const PAYROLL_CALC_TYPES = [
  "FIXED",
  "PERCENTAGE",
  "PER_JP",
  "PER_HADIR",
] as const;

export type PayrollCalcType = (typeof PAYROLL_CALC_TYPES)[number];

/** Label jenis perhitungan yang dibaca manusia. */
export const PAYROLL_CALC_TYPE_LABEL: Record<PayrollCalcType, string> = {
  FIXED: "Nominal Tetap (Rp)",
  PERCENTAGE: "Persentase (%)",
  PER_JP: "Nominal × JP Mengajar",
  PER_HADIR: "Nominal × Hari Hadir",
};

/**
 * Basis pengali komponen bertipe `PERCENTAGE` (schema v78).
 *
 * `BASIC` = gaji pokok jam reguler (bawaan lama, sehingga komponen lama tidak
 * pernah berubah angka diam-diam). `GROSS` = penghasilan kotor sebelum potongan
 * (gaji pokok + lembur + honor JP + tunjangan tetap/non-persen-bruto + rapel),
 * sehingga potongan atau tunjangan persentase tetap berlaku walau gaji pokok
 * reguler Rp 0 (misal karyawan berhonor JP atau bertunjangan tetap).
 * Cerminan `PAYROLL_PERCENT_BASES` / `normalize_percent_basis` di Rust.
 */
export const PAYROLL_PERCENT_BASES = ["BASIC", "GROSS"] as const;

export type PayrollPercentBase = (typeof PAYROLL_PERCENT_BASES)[number];

export const PAYROLL_PERCENT_BASIS_LABEL: Record<PayrollPercentBase, string> = {
  BASIC: "Gaji Pokok (Jam Reguler)",
  GROSS: "Penghasilan Kotor (Bruto)",
};

export function normalizePercentBasis(raw: unknown): PayrollPercentBase {
  return String(raw ?? "")
    .trim()
    .toUpperCase() === "GROSS"
    ? "GROSS"
    : "BASIC";
}

/** Membandingkan dua teks tanpa memandang huruf besar-kecil dan spasi tepi. */
function samaTeks(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Apakah komponen dengan `applies_to` ini berlaku untuk orang tersebut?
 *
 * "ALL" berlaku untuk semua; sebuah id berlaku untuk satu orang; dan ketiga
 * awalan kelompok menjawab dari kolom yang sudah dibawa rekap. Nilai yang tidak
 * dikenal diperlakukan sebagai id — bukan sebagai "berlaku untuk semua".
 * Salah arah di sini berarti tunjangan menyebar ke seluruh sekolah karena satu
 * salah ketik, dan itu tidak terlihat di layar mana pun sampai slip terbit.
 *
 * Cerminan `applies_to_subject` di `payroll/engine.rs`; keduanya diuji dengan
 * vektor yang sama.
 */
export function appliesToSubject(
  appliesTo: string,
  subject: ComponentSubject,
): boolean {
  // SENGAJA tidak lewat `normalizeAppliesTo`: normalisasi mengubah kelompok
  // berisi kosong (`PERSONIL:`) menjadi "ALL", dan di titik PENYIMPANAN itu
  // benar — formulir yang belum lengkap tidak boleh tersimpan sebagai kelompok
  // hantu. Di titik PENILAIAN artinya terbalik: nilai cacat yang terlanjur ada
  // di database akan membayar tunjangan itu kepada seluruh sekolah. Di sini
  // nilai yang tidak dikenali diperlakukan sebagai id, sehingga ia tidak cocok
  // dengan siapa pun. Cerminan `applies_to_subject` di `payroll/engine.rs`.
  const value = appliesTo.trim();
  if (value === "" || value.toUpperCase() === APPLIES_TO_ALL) return true;

  const pisah = value.indexOf(":");
  if (pisah > 0) {
    const prefix = value.slice(0, pisah).trim().toUpperCase();
    const isi = value.slice(pisah + 1).trim();
    if (isi !== "") {
      switch (prefix) {
        case "PERSONIL":
          return samaTeks(normalizePersonnelRole(subject.jenis_personil), isi);
        case "STATUS":
          return samaTeks(subject.status_kepegawaian, isi);
        case "DIVISI":
          return samaTeks(subject.divisi, isi);
        case "TUGAS":
          return subject.tugas.some((t) => samaTeks(t, isi));
        default:
          break;
      }
    }
  }
  return value === subject.id_karyawan;
}

/**
 * Label "Berlaku untuk" yang dibaca manusia.
 *
 * `namaPersonil` dipakai hanya untuk nilai berbentuk id; kelompok tidak
 * membutuhkannya. Dipakai tabel Desktop maupun Mobile supaya keduanya tidak
 * mengarang istilah sendiri untuk nilai yang sama.
 */
export function labelAppliesTo(
  appliesTo: string,
  namaPersonil?: (id: string) => string,
  namaTugas?: (idJenis: string) => string,
): string {
  const value = normalizeAppliesTo(appliesTo);
  if (value === APPLIES_TO_ALL) return "Semua Personil Digaji";

  const pisah = value.indexOf(":");
  if (pisah > 0) {
    const prefix = value.slice(0, pisah).toUpperCase();
    const isi = value.slice(pisah + 1);
    if (prefix === "PERSONIL") return `Semua ${isi}`;
    if (prefix === "STATUS") return `Berstatus ${isi}`;
    if (prefix === "DIVISI") return `Divisi ${isi}`;
    if (prefix === "TUGAS") return `Tugas ${namaTugas ? namaTugas(isi) : isi}`;
  }
  return namaPersonil ? namaPersonil(value) : value;
}

export const PESAN_PERIODE_PAYROLL_TIDAK_SAH =
  "Periode gaji harus berupa tanggal YYYY-MM-DD, dan tanggal mulai tidak boleh sesudah tanggal selesai.";

/** Cerminan `periode_payroll_sah` di `payroll/commands.rs`. */
export function periodePayrollSah(start: string, end: string): boolean {
  return isValidDate(start) && isValidDate(end) && start <= end;
}

/**
 * Proses gaji bukan-REJECTED yang periodenya beririsan dengan `[?1, ?2]`. Dua
 * run untuk hari yang sama membayar gaji, tunjangan tetap, kasbon, dan rapel
 * dua kali. SQL-nya sama persis dengan `RUN_BERIRISAN_SQL` di Rust.
 */
export const RUN_BERIRISAN_SQL =
  "SELECT id, period_start, period_end FROM payroll_runs WHERE status <> 'REJECTED' AND period_start <= ?2 AND period_end >= ?1 ORDER BY period_start, id LIMIT 1;";

/** Cerminan `pesan_run_beririsan` di `payroll/commands.rs`. */
export function pesanRunBeririsan(
  id: string,
  start: string,
  end: string,
): string {
  return `Periode ini beririsan dengan proses gaji ${id} (${start} s.d. ${end}). Tolak proses itu dulu bila ingin menghitung ulang.`;
}

export const PESAN_PENYETUJU_SAMA =
  "Proses gaji harus disetujui oleh pengguna selain pembuatnya.";

/**
 * Empat mata: pembuat run tidak boleh menyetujuinya sendiri. Cerminan
 * `penyetuju_sah` di `payroll/commands.rs`.
 */
export function penyetujuSah(createdBy: string, approver: string): boolean {
  return createdBy.trim().toLowerCase() !== approver.trim().toLowerCase();
}

/** Sama dengan CHECK `salary_configs.ptkp_status`. */
export const PTKP_STATUSES = [
  "TK/0",
  "TK/1",
  "TK/2",
  "TK/3",
  "K/0",
  "K/1",
  "K/2",
  "K/3",
];

/**
 * Pesan galat konfigurasi gaji, atau `null` bila sah. Cerminan
 * `pesan_konfigurasi_gaji_tidak_sah` di `payroll/commands.rs`.
 */
export function pesanKonfigurasiGajiTidakSah(draft: {
  rate_per_hour: unknown;
  rate_per_jp: unknown;
  ptkp_status: unknown;
  effective_date: unknown;
}): string | null {
  const tarifSah = (value: unknown) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  if (!tarifSah(draft.rate_per_hour) || !tarifSah(draft.rate_per_jp)) {
    return "Tarif per jam dan tarif per JP harus bilangan bulat, nol atau lebih.";
  }
  if (!PTKP_STATUSES.includes(String(draft.ptkp_status))) {
    return "Status PTKP tidak dikenal.";
  }
  if (!isValidDate(String(draft.effective_date))) {
    return "Tanggal berlaku harus berupa tanggal YYYY-MM-DD.";
  }
  return null;
}

/** Penerima gaji harus ada dan bukan siswa. Sama dengan `PENERIMA_GAJI_SQL`. */
export const PENERIMA_GAJI_SQL =
  "SELECT 1 FROM master_data WHERE id_unik = ?1 AND LOWER(TRIM(COALESCE(jenis_personil, ''))) <> 'siswa' LIMIT 1;";

export const PESAN_PENERIMA_GAJI_TIDAK_ADA =
  "Karyawan tidak ditemukan atau berstatus siswa.";

export const PESAN_BATCH_KOSONG =
  "Tidak ada pegawai yang memenuhi syarat penggajian untuk periode ini.";

const OVERTIME_RULE_TYPES = ["HARI_KERJA", "HARI_LIBUR"] as const;
const TAX_CATEGORIES = ["TER_A", "TER_B", "TER_C", "PASAL_17"] as const;

function persenDuaDesimalSah(rate: unknown): boolean {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return false;
  if (rate < 0 || rate > 100) return false;
  return Math.abs(rate * 100 - Math.round(rate * 100)) < 1e-6;
}

/** Cerminan `pesan_aturan_lembur_tidak_sah` di `payroll/commands.rs` (A2-53). */
export function pesanAturanLemburTidakSah(rule: {
  rule_type: unknown;
  tier_order: unknown;
  hour_start: unknown;
  hour_end: unknown;
  multiplier: unknown;
  is_active: unknown;
}): string | null {
  if (
    !OVERTIME_RULE_TYPES.includes(
      String(rule.rule_type) as (typeof OVERTIME_RULE_TYPES)[number],
    )
  ) {
    return "Jenis aturan lembur harus HARI_KERJA atau HARI_LIBUR.";
  }
  if (
    typeof rule.tier_order !== "number" ||
    !Number.isSafeInteger(rule.tier_order) ||
    rule.tier_order < 1
  ) {
    return "Urutan jenjang lembur harus bilangan bulat minimal 1.";
  }
  if (
    typeof rule.hour_start !== "number" ||
    !Number.isFinite(rule.hour_start) ||
    rule.hour_start < 0
  ) {
    return "Jam mulai lembur harus nol atau lebih.";
  }
  if (rule.hour_end !== null && rule.hour_end !== undefined) {
    if (
      typeof rule.hour_end !== "number" ||
      !Number.isFinite(rule.hour_end) ||
      rule.hour_end <= rule.hour_start
    ) {
      return "Jam selesai lembur harus lebih besar dari jam mulai.";
    }
  }
  if (
    typeof rule.multiplier !== "number" ||
    !Number.isFinite(rule.multiplier) ||
    rule.multiplier < 1
  ) {
    return "Pengali lembur (multiplier) minimal 1.0.";
  }
  if (rule.is_active !== 0 && rule.is_active !== 1) {
    return "Status aktif hanya boleh 0 atau 1.";
  }
  return null;
}

/** Cerminan `pesan_aturan_pajak_tidak_sah` di `payroll/commands.rs` (A2-53). */
export function pesanAturanPajakTidakSah(rule: {
  category: unknown;
  bracket_min: unknown;
  bracket_max: unknown;
  rate_percentage: unknown;
  effective_date: unknown;
}): string | null {
  if (
    !TAX_CATEGORIES.includes(
      String(rule.category) as (typeof TAX_CATEGORIES)[number],
    )
  ) {
    return "Kategori pajak harus TER_A, TER_B, TER_C, atau PASAL_17.";
  }
  if (
    typeof rule.bracket_min !== "number" ||
    !Number.isSafeInteger(rule.bracket_min) ||
    rule.bracket_min < 0
  ) {
    return "Batas bawah penghasilan harus bilangan bulat nol atau lebih.";
  }
  if (rule.bracket_max !== null && rule.bracket_max !== undefined) {
    if (
      typeof rule.bracket_max !== "number" ||
      !Number.isSafeInteger(rule.bracket_max) ||
      rule.bracket_max <= rule.bracket_min
    ) {
      return "Batas atas penghasilan harus bilangan bulat lebih besar dari batas bawah.";
    }
  }
  if (!persenDuaDesimalSah(rule.rate_percentage)) {
    return "Tarif pajak harus antara 0% sampai 100% dengan maksimal 2 angka desimal.";
  }
  if (!isValidDate(String(rule.effective_date ?? ""))) {
    return "Tanggal berlaku harus berupa tanggal YYYY-MM-DD.";
  }
  return null;
}

/** Cerminan `pesan_aturan_bpjs_tidak_sah` di `payroll/commands.rs` (A2-53). */
export function pesanAturanBpjsTidakSah(rule: {
  component_code: unknown;
  component_name: unknown;
  rate_percentage: unknown;
  wage_cap: unknown;
  effective_date: unknown;
}): string | null {
  if (
    typeof rule.component_code !== "string" ||
    rule.component_code.trim() === ""
  ) {
    return "Kode komponen BPJS wajib diisi.";
  }
  if (
    typeof rule.component_name !== "string" ||
    rule.component_name.trim() === ""
  ) {
    return "Nama komponen BPJS wajib diisi.";
  }
  if (!persenDuaDesimalSah(rule.rate_percentage)) {
    return "Tarif BPJS harus antara 0% sampai 100% dengan maksimal 2 angka desimal.";
  }
  if (rule.wage_cap !== null && rule.wage_cap !== undefined) {
    if (
      typeof rule.wage_cap !== "number" ||
      !Number.isSafeInteger(rule.wage_cap) ||
      rule.wage_cap < 0
    ) {
      return "Batas upah BPJS harus bilangan bulat nol atau lebih.";
    }
  }
  if (!isValidDate(String(rule.effective_date ?? ""))) {
    return "Tanggal berlaku harus berupa tanggal YYYY-MM-DD.";
  }
  return null;
}
