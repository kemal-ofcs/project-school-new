import { z } from "zod";
import {
  parseUnitKeterangan,
  type TingkatItem,
} from "@/lib/constants/academic-levels";
import type { JenjangUnit } from "@/lib/validations/jenjang";

/**
 * Validasi dan aturan murni Transisi Tahun Ajaran & Kenaikan Kelas.
 *
 * Kembaran Rust: `web-desktop/src-tauri/src/desktop/academic_transition.rs`.
 * Vektor uji bersama: `academic-transition.vektor.json`.
 */

export const TRANSITION_MODES = ["lanjut_semester", "ganti_tahun"] as const;
export type TransitionMode = (typeof TRANSITION_MODES)[number];

export const TRANSITION_STUDENT_ACTIONS = [
  "naik_kelas",
  "tetap_semester",
  "tinggal_kelas",
  "lulus",
  "pindah",
  "keluar",
  "drop_out",
  "lewati_arsip",
] as const;
export type TransitionStudentAction =
  (typeof TRANSITION_STUDENT_ACTIONS)[number];

export const ACTIVE_TRANSITION_ACTIONS = new Set<TransitionStudentAction>([
  "naik_kelas",
  "tetap_semester",
  "tinggal_kelas",
]);

export const INACTIVE_TRANSITION_ACTIONS = new Set<TransitionStudentAction>([
  "lulus",
  "pindah",
  "keluar",
  "drop_out",
]);

export const REVOKED_PORTAL_ACTIONS = new Set<TransitionStudentAction>([
  "pindah",
  "keluar",
  "drop_out",
]);

export const RIWAYAT_STATUS_AKHIR = [
  "Aktif",
  "Naik Kelas",
  "Tinggal Kelas",
  "Lulus",
  "Pindah",
  "Keluar",
  "Drop Out",
] as const;
export type RiwayatStatusAkhir = (typeof RIWAYAT_STATUS_AKHIR)[number];

export const ACTION_TO_STUDENT_STATUS: Record<
  Exclude<TransitionStudentAction, "lewati_arsip">,
  "Aktif" | "Lulus" | "Pindah" | "Keluar" | "Drop Out"
> = {
  naik_kelas: "Aktif",
  tetap_semester: "Aktif",
  tinggal_kelas: "Aktif",
  lulus: "Lulus",
  pindah: "Pindah",
  keluar: "Keluar",
  drop_out: "Drop Out",
};

export const ACTION_TO_RIWAYAT_STATUS: Record<
  Exclude<TransitionStudentAction, "lewati_arsip">,
  RiwayatStatusAkhir
> = {
  naik_kelas: "Naik Kelas",
  tetap_semester: "Aktif",
  tinggal_kelas: "Tinggal Kelas",
  lulus: "Lulus",
  pindah: "Pindah",
  keluar: "Keluar",
  drop_out: "Drop Out",
};

export const TransitionModeSchema = z.enum(TRANSITION_MODES);
export const TransitionStudentActionSchema = z.enum(TRANSITION_STUDENT_ACTIONS);

export const PreviewTransitionInputSchema = z
  .object({
    id_tahun_asal: z.string().trim().min(1).max(100),
    id_tahun_tujuan: z.string().trim().min(1).max(100),
    mode: TransitionModeSchema.optional(),
  })
  .strict();

export const CloneStructureInputSchema = z
  .object({
    id_tahun_asal: z.string().trim().min(1).max(100),
    id_tahun_tujuan: z.string().trim().min(1).max(100),
    mode: TransitionModeSchema,
    salin_wali_kelas: z.boolean().default(true),
    salin_guru_mapel: z.boolean().default(false),
    salin_jadwal: z.boolean().default(false),
  })
  .strict();

export const TransitionItemInputSchema = z
  .object({
    id_siswa: z.string().trim().min(1).max(100),
    aksi: TransitionStudentActionSchema,
    id_rombel_tujuan: z.string().trim().min(1).max(100).nullable().optional(),
    alasan: z.string().trim().max(300).nullable().optional(),
    tanggal_efektif: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.")
      .nullable()
      .optional(),
  })
  .strict();

export const ExecuteTransitionInputSchema = z
  .object({
    id_batch: z.string().trim().min(8).max(100),
    mode: TransitionModeSchema,
    id_tahun_asal: z.string().trim().min(1).max(100),
    id_tahun_tujuan: z.string().trim().min(1).max(100),
    items: z.array(TransitionItemInputSchema).min(1).max(5000),
    konfirmasi_frasa: z.string().trim().min(1).max(120),
    ack_preflight_warnings: z.boolean().default(false),
    reauth_password: z.string().min(1).max(256),
    reauth_totp: z.string().trim().max(16).nullable().optional(),
    aktifkan_tahun_tujuan: z.boolean().default(false),
  })
  .strict();

export const RollbackTransitionInputSchema = z
  .object({
    id_batch: z.string().trim().min(8).max(100),
    alasan_batal: z.string().trim().min(3).max(300),
    konfirmasi_frasa: z.string().trim().min(1).max(120),
    reauth_password: z.string().min(1).max(256),
    reauth_totp: z.string().trim().max(16).nullable().optional(),
  })
  .strict();

export type PreviewTransitionInput = z.infer<
  typeof PreviewTransitionInputSchema
>;
export type CloneStructureInput = z.infer<typeof CloneStructureInputSchema>;
export type TransitionItemInput = z.infer<typeof TransitionItemInputSchema>;
export type ExecuteTransitionInput = z.infer<
  typeof ExecuteTransitionInputSchema
>;
export type RollbackTransitionInput = z.infer<
  typeof RollbackTransitionInputSchema
>;

export interface TahunAjaranRingkas {
  nama_tahun: string;
  semester: string;
}

export interface RombelRingkas {
  id_rombel: string;
  id_tahun_ajaran: string;
  tingkat: number;
  nama_rombel: string;
  id_jurusan?: string | null;
  id_unit?: string | null;
  kapasitas?: number | null;
}

export interface HasilTingkatBerikutnya {
  aksiDefault: "naik_kelas" | "lulus" | "tetap_semester";
  tingkatTujuan: number | null;
}

export interface RingkasanBatch {
  naik_kelas: number;
  tetap_semester: number;
  tinggal_kelas: number;
  lulus: number;
  pindah: number;
  keluar: number;
  drop_out: number;
  lewati_arsip: number;
  total: number;
}

const DEFAULT_TINGKAT_BY_JENJANG: Record<string, number[]> = {
  PAUD: [0, 1],
  SD: [1, 2, 3, 4, 5, 6],
  SMP: [7, 8, 9],
  SMA: [10, 11, 12],
  SMK: [10, 11, 12],
  UMUM: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

/** Cermin `deteksi_mode_transisi` di Rust. */
export function deteksiModeTransisi(
  tahunAsal: TahunAjaranRingkas,
  tahunTujuan: TahunAjaranRingkas,
): TransitionMode {
  const asalNama = tahunAsal.nama_tahun.trim().toUpperCase();
  const tujuanNama = tahunTujuan.nama_tahun.trim().toUpperCase();
  const asalSem = tahunAsal.semester.trim().toLowerCase();
  const tujuanSem = tahunTujuan.semester.trim().toLowerCase();

  if (
    asalNama === tujuanNama &&
    asalSem === "ganjil" &&
    tujuanSem === "genap"
  ) {
    return "lanjut_semester";
  }
  return "ganti_tahun";
}

/**
 * Mengambil urutan tingkat terurut unik dari `daftar_tingkat` unit,
 * dengan fallback standar berdasarkan `jenjang` unit.
 */
export function urutkanTingkatUnit(
  daftarTingkat: TingkatItem[] | number[],
  jenjangUnit?: JenjangUnit | string | null,
): number[] {
  const set = new Set<number>();
  for (const item of daftarTingkat) {
    const val = typeof item === "number" ? item : Number(item.tingkat);
    if (Number.isInteger(val) && val >= 0) {
      set.add(val);
    }
  }
  if (set.size > 0) {
    return [...set].sort((a, b) => a - b);
  }
  const key = (jenjangUnit ?? "").trim().toUpperCase();
  return [...(DEFAULT_TINGKAT_BY_JENJANG[key] ?? [10, 11, 12])];
}

export function bacaTingkatDariKeteranganUnit(
  keterangan?: string | null,
  jenjangUnit?: JenjangUnit | string | null,
): number[] {
  const meta = parseUnitKeterangan(keterangan);
  return urutkanTingkatUnit(meta.daftar_tingkat, jenjangUnit);
}

/**
 * Menentukan aksi bawaan dan tingkat tujuan seorang siswa.
 * Cermin `tentukan_tingkat_berikutnya` di Rust.
 */
export function tentukanTingkatBerikutnya(
  tingkatSekarang: number,
  daftarTingkatUnit: TingkatItem[] | number[],
  jenjangUnit: string | null | undefined,
  mode: TransitionMode,
): HasilTingkatBerikutnya {
  if (mode === "lanjut_semester") {
    return {
      aksiDefault: "tetap_semester",
      tingkatTujuan: tingkatSekarang,
    };
  }

  const urutan = urutkanTingkatUnit(daftarTingkatUnit, jenjangUnit);
  const idx = urutan.indexOf(tingkatSekarang);
  if (idx >= 0) {
    if (idx === urutan.length - 1) {
      return { aksiDefault: "lulus", tingkatTujuan: null };
    }
    return { aksiDefault: "naik_kelas", tingkatTujuan: urutan[idx + 1] };
  }

  // Fallback jika tingkat saat ini tidak terdaftar persis di konfigurasi unit
  const lebihTinggi = urutan.find((t) => t > tingkatSekarang);
  if (lebihTinggi !== undefined) {
    return { aksiDefault: "naik_kelas", tingkatTujuan: lebihTinggi };
  }
  return { aksiDefault: "lulus", tingkatTujuan: null };
}

/**
 * Mengekstrak akhiran paralel dari nama rombel agar `X RPL 1` cocok dengan
 * `XI RPL 1` dan `7A` cocok dengan `8A`.
 */
export function ekstrakAkhiranRombel(namaRombel: string): string {
  const normalized = namaRombel.trim().replace(/\s+/g, " ").toUpperCase();
  // Hapus awalan tingkat Romawi atau angka di depan (mis. XII, XI, X, IX, VIII, VII, 1-13)
  const tanpaAwalan = normalized
    .replace(/^(XIII|XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I|\d{1,2})\s*/, "")
    .trim();
  return tanpaAwalan || normalized;
}

/**
 * Mencocokkan rombel asal ke rombel tujuan terbaik berdasarkan
 * `(id_unit, id_jurusan, tingkatTujuan, akhiran nama rombel)`.
 * Cermin `cocokkan_rombel_tujuan` di Rust.
 */
export function cocokkanRombelTujuan(
  rombelAsal: RombelRingkas,
  tingkatTujuan: number | null,
  daftarRombelTujuan: RombelRingkas[],
): string | null {
  if (tingkatTujuan === null) return null;

  const asalUnit = (rombelAsal.id_unit ?? "").trim();
  const asalJurusan = (rombelAsal.id_jurusan ?? "").trim();
  const asalAkhiran = ekstrakAkhiranRombel(rombelAsal.nama_rombel);
  const asalNamaNorm = rombelAsal.nama_rombel
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();

  const kandidat = daftarRombelTujuan.filter(
    (r) => r.tingkat === tingkatTujuan,
  );
  if (kandidat.length === 0) return null;

  // Prioritas 1: unit + jurusan + nama persis (untuk lanjut semester)
  const exact = kandidat.find(
    (r) =>
      (r.id_unit ?? "").trim() === asalUnit &&
      (r.id_jurusan ?? "").trim() === asalJurusan &&
      r.nama_rombel.trim().replace(/\s+/g, " ").toUpperCase() === asalNamaNorm,
  );
  if (exact) return exact.id_rombel;

  // Prioritas 2: unit + jurusan + akhiran paralel cocok (mis. X RPL 1 -> XI RPL 1)
  const bySuffixStrict = kandidat.find(
    (r) =>
      (r.id_unit ?? "").trim() === asalUnit &&
      (r.id_jurusan ?? "").trim() === asalJurusan &&
      ekstrakAkhiranRombel(r.nama_rombel) === asalAkhiran,
  );
  if (bySuffixStrict) return bySuffixStrict.id_rombel;

  // Prioritas 3: jurusan + akhiran paralel cocok (abaikan unit jika kosong/berbeda)
  const bySuffixJurusan = kandidat.find(
    (r) =>
      (r.id_jurusan ?? "").trim() === asalJurusan &&
      ekstrakAkhiranRombel(r.nama_rombel) === asalAkhiran,
  );
  if (bySuffixJurusan) return bySuffixJurusan.id_rombel;

  // Prioritas 4: unit + jurusan cocok dan hanya ada satu kandidat
  const sameGroup = kandidat.filter(
    (r) =>
      (r.id_unit ?? "").trim() === asalUnit &&
      (r.id_jurusan ?? "").trim() === asalJurusan,
  );
  if (sameGroup.length === 1) return sameGroup[0].id_rombel;

  // Prioritas 5: hanya satu rombel pada tingkat tujuan
  if (kandidat.length === 1) return kandidat[0].id_rombel;

  return null;
}

/** Cermin `bangun_frasa_konfirmasi` di Rust. */
export function bangunFrasaKonfirmasi(
  _mode: TransitionMode,
  namaTahunTujuan: string,
): string {
  return `TRANSISI ${namaTahunTujuan.trim().toUpperCase()}`;
}

/** Cermin `bangun_frasa_batal` di Rust. */
export function bangunFrasaBatal(idBatch: string): string {
  const prefix = [...idBatch.trim()].slice(0, 8).join("").toUpperCase();
  return `BATAL ${prefix}`;
}

export interface KonteksValidasiBatch {
  namaTahunTujuan: string;
  rombelTujuanIds: Set<string>;
  preflightWarningCount: number;
}

export type HasilValidasiBatch =
  | { ok: true }
  | { ok: false; kode: string; pesan: string };

/**
 * Validasi penuh batch transisi sebelum menyentuh database.
 * Cermin `validasi_batch_transisi` di Rust.
 */
export function validasiBatchTransisi(
  input: Pick<
    ExecuteTransitionInput,
    | "mode"
    | "id_tahun_asal"
    | "id_tahun_tujuan"
    | "items"
    | "konfirmasi_frasa"
    | "ack_preflight_warnings"
  >,
  konteks: KonteksValidasiBatch,
): HasilValidasiBatch {
  if (input.id_tahun_asal.trim() === input.id_tahun_tujuan.trim()) {
    return {
      ok: false,
      kode: "SAME_ACADEMIC_YEAR",
      pesan: "Tahun ajaran asal dan tujuan tidak boleh sama.",
    };
  }

  const frasaWajib = bangunFrasaKonfirmasi(input.mode, konteks.namaTahunTujuan);
  if (input.konfirmasi_frasa.trim().toUpperCase() !== frasaWajib) {
    return {
      ok: false,
      kode: "CONFIRMATION_MISMATCH",
      pesan: `Frasa konfirmasi tidak cocok. Ketik persis: ${frasaWajib}`,
    };
  }

  if (konteks.preflightWarningCount > 0 && !input.ack_preflight_warnings) {
    return {
      ok: false,
      kode: "PREFLIGHT_ACK_REQUIRED",
      pesan:
        "Masih ada peringatan pre-flight. Centang pengakuan sadar risiko sebelum melanjutkan.",
    };
  }

  const seenSiswa = new Set<string>();
  for (const item of input.items) {
    if (seenSiswa.has(item.id_siswa)) {
      return {
        ok: false,
        kode: "DUPLICATE_STUDENT",
        pesan: `Siswa ${item.id_siswa} muncul lebih dari satu kali dalam batch.`,
      };
    }
    seenSiswa.add(item.id_siswa);

    if (ACTIVE_TRANSITION_ACTIONS.has(item.aksi)) {
      const targetId = (item.id_rombel_tujuan ?? "").trim();
      if (!targetId) {
        return {
          ok: false,
          kode: "TARGET_ROMBEL_REQUIRED",
          pesan: `Rombel tujuan wajib dipilih untuk siswa ${item.id_siswa}.`,
        };
      }
      if (!konteks.rombelTujuanIds.has(targetId)) {
        return {
          ok: false,
          kode: "INVALID_TARGET_ROMBEL",
          pesan: `Rombel tujuan ${targetId} bukan bagian dari tahun ajaran tujuan.`,
        };
      }
    }
  }

  return { ok: true };
}

/** Cermin `hitung_ringkasan_batch` di Rust. */
export function hitungRingkasanBatch(
  items: readonly Pick<TransitionItemInput, "aksi">[],
): RingkasanBatch {
  const ringkasan: RingkasanBatch = {
    naik_kelas: 0,
    tetap_semester: 0,
    tinggal_kelas: 0,
    lulus: 0,
    pindah: 0,
    keluar: 0,
    drop_out: 0,
    lewati_arsip: 0,
    total: items.length,
  };
  for (const item of items) {
    ringkasan[item.aksi] += 1;
  }
  return ringkasan;
}
