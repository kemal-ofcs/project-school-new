import {
  isValidOperatorEmail,
  normalizeOperatorEmail,
} from "@/lib/operators/contact";

interface EmployeeDraft {
  divisi: string;
  id_shift: number;
  id_unik: string;
  kode_karyawan: string;
  nama: string;
  email?: string;
  tanggal_daftar?: string;
  tanggal_mulai_aktif?: string;
  tanggal_selesai_aktif?: string;
}

/** Cermin pesan `validasi_tanggal_karyawan` di `operational.rs`. */
export const PESAN_TANGGAL_DAFTAR_SETELAH_TMT =
  "Tanggal daftar tidak boleh sesudah TMT (Tanggal Mulai Tugas).";

/** Cermin pesan `validasi_tanggal_karyawan` di `operational.rs`. */
export const PESAN_TMT_SETELAH_SELESAI_AKTIF =
  "TMT (Tanggal Mulai Tugas) tidak boleh sesudah Tanggal Selesai Aktif.";

const TANGGAL_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validasi urutan tanggal daftar, TMT, dan selesai aktif karyawan.
 * Cerminan `validasi_tanggal_karyawan` di `operational.rs`; diuji dengan vektor
 * yang sama. Hari yang sama diperbolehkan (`<=`).
 */
export function validateEmployeeDates(dates: {
  tanggal_daftar?: string;
  tanggal_mulai_aktif?: string;
  tanggal_selesai_aktif?: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const daftar = (dates.tanggal_daftar ?? "").trim();
  const tmt = (dates.tanggal_mulai_aktif ?? "").trim();
  const selesai = (dates.tanggal_selesai_aktif ?? "").trim();

  if (TANGGAL_ISO.test(daftar) && TANGGAL_ISO.test(tmt) && daftar > tmt) {
    errors.tanggal_daftar = PESAN_TANGGAL_DAFTAR_SETELAH_TMT;
    errors.tanggal_mulai_aktif = PESAN_TANGGAL_DAFTAR_SETELAH_TMT;
  }
  if (TANGGAL_ISO.test(tmt) && TANGGAL_ISO.test(selesai) && tmt > selesai) {
    errors.tanggal_selesai_aktif = PESAN_TMT_SETELAH_SELESAI_AKTIF;
  }
  return errors;
}

interface ShiftDraft {
  kode_shift: number;
  nama_shift: string;
  jam_masuk: string;
  jam_pulang: string;
  awal_absen_menit?: number;
  batas_masuk_menit?: number;
  toleransi_masuk_menit?: number;
  jam_kerja_normal_menit?: number;
  istirahat_menit?: number;
  batas_pulang_menit?: number;
  offset_istirahat_mulai?: number;
  offset_generate_alfa?: number;
  buffer_shift_malam_menit?: number;
  izinkan_multi_sesi?: number | boolean;
  shift_lanjutan_id?: number;
}

export function createEmployeeIdentifiers(uuid: string) {
  const compactUuid = uuid.replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (compactUuid.length < 12) {
    throw new Error("UUID tidak valid untuk membuat identitas karyawan.");
  }

  return {
    idUnik: `EMP_${compactUuid.slice(0, 12)}`,
    kodeKaryawan: `K${compactUuid.slice(-8)}`,
  };
}

export function validateEmployeeDraft(data: EmployeeDraft) {
  const errors: Record<string, string> = {};

  if (!data.id_unik.trim()) errors.id_unik = "ID unik wajib diisi.";
  if (!data.kode_karyawan.trim()) {
    errors.kode_karyawan = "Kode karyawan wajib diisi.";
  }
  if (data.nama.trim().length < 2) {
    errors.nama = "Nama karyawan minimal 2 karakter.";
  }
  if (!data.divisi.trim()) errors.divisi = "Divisi wajib diisi.";
  if (!Number.isInteger(data.id_shift) || data.id_shift < 1) {
    errors.id_shift = "Pilih shift kerja yang valid.";
  }
  if (data.email?.trim() && !isValidOperatorEmail(data.email)) {
    errors.email = PESAN_EMAIL_TIDAK_VALID;
  }
  Object.assign(
    errors,
    validateEmployeeDates({
      tanggal_daftar: data.tanggal_daftar,
      tanggal_mulai_aktif: data.tanggal_mulai_aktif,
      tanggal_selesai_aktif: data.tanggal_selesai_aktif,
    }),
  );

  return errors;
}

/** Sama persis dengan pesan `email_personil` di `turso.rs`. */
export const PESAN_EMAIL_TIDAK_VALID = "Format email tidak valid.";

/**
 * Email guru/karyawan dari draft. `undefined` = tidak dikirim, jadi email
 * tersimpan tidak diubah; "" = dikosongkan. Formatnya sama dengan email
 * operator. Cerminan `email_personil` di `turso.rs`.
 */
export function emailPersonil(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const email = normalizeOperatorEmail(typeof value === "string" ? value : "");
  if (email && !isValidOperatorEmail(email)) {
    throw new Error(PESAN_EMAIL_TIDAK_VALID);
  }
  return email;
}

export function isValidTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function validateShiftDraft(data: ShiftDraft) {
  const errors: Record<string, string> = {};

  if (!Number.isInteger(data.kode_shift) || data.kode_shift < 1) {
    errors.kode_shift = "Kode shift harus berupa angka positif.";
  }

  if (data.nama_shift.trim().length < 2) {
    errors.nama_shift = "Nama shift minimal 2 karakter.";
  }
  if (!isValidTime(data.jam_masuk)) {
    errors.jam_masuk = "Gunakan format jam 24 jam, misalnya 07:00.";
  }
  if (!isValidTime(data.jam_pulang)) {
    errors.jam_pulang = "Gunakan format jam 24 jam, misalnya 15:00.";
  }
  if (
    isValidTime(data.jam_masuk) &&
    isValidTime(data.jam_pulang) &&
    data.jam_masuk === data.jam_pulang
  ) {
    errors.jam_pulang = "Jam pulang harus berbeda dari jam masuk.";
  }

  const numericRules: Array<
    [
      keyof Pick<
        ShiftDraft,
        | "awal_absen_menit"
        | "batas_masuk_menit"
        | "toleransi_masuk_menit"
        | "jam_kerja_normal_menit"
        | "istirahat_menit"
        | "batas_pulang_menit"
        | "offset_istirahat_mulai"
        | "offset_generate_alfa"
        | "buffer_shift_malam_menit"
      >,
      number,
      number,
      string,
    ]
  > = [
    ["awal_absen_menit", 0, 1440, "Awal Absen"],
    ["batas_masuk_menit", 0, 1440, "Batas Masuk"],
    ["toleransi_masuk_menit", 0, 1440, "Toleransi Terlambat"],
    ["jam_kerja_normal_menit", 1, 1440, "Durasi Kerja Normal"],
    ["istirahat_menit", 0, 1440, "Durasi Istirahat"],
    ["batas_pulang_menit", 0, 1440, "Batas Pulang"],
    ["offset_istirahat_mulai", 0, 1440, "Offset Istirahat Mulai"],
    ["offset_generate_alfa", 0, 1440, "Offset Generate Alfa"],
    ["buffer_shift_malam_menit", 0, 1440, "Buffer Deteksi Shift Malam"],
  ];

  for (const [field, minimum, maximum, label] of numericRules) {
    const value = data[field];
    if (
      value !== undefined &&
      (!Number.isFinite(value) || value < minimum || value > maximum)
    ) {
      errors[field] = `${label} harus antara ${minimum}–${maximum} menit.`;
    }
  }

  return errors;
}

export function firstValidationMessage(errors: Record<string, string>) {
  return Object.values(errors)[0] ?? null;
}
