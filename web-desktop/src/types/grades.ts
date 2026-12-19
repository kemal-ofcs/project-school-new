/**
 * Tipe bersama modul nilai akademik (v28).
 *
 * Berbeda dari PMB: kedua tabelnya IKUT SINKRONISASI, sehingga fitur ini
 * bekerja penuh tanpa jaringan. Guru menilai di kelas, dan kelas tidak selalu
 * punya sinyal.
 */

import type {
  PeranKurikulum,
  StatusFormatif,
  StatusVerifikasiDeskripsi,
} from "@/lib/validations/intrakurikuler";
import type { HariSekolah } from "@/lib/validations/nilai-akhir";
import type {
  KktpInterval,
  KurikulumModeAgregasi,
  ModeHitungNilai,
  PenilaianConfigDraftInput,
  PenilaianConfigRow,
} from "@/lib/validations/penilaian-config";

export type { KktpInterval, KurikulumModeAgregasi, ModeHitungNilai };
export type PenilaianConfigItem = PenilaianConfigRow;
export type PenilaianConfigDraft = PenilaianConfigDraftInput;

/**
 * Dieja sama persis dengan CHECK constraint `nilai_penilaian.jenis`. Sejak
 * N2a ini hanya nilai WARISAN kolom `jenis`; jenis yang sesungguhnya adalah
 * `id_jenis` (tabel `nilai_jenis`).
 */
export const JENIS_PENILAIAN = [
  "Tugas",
  "Ulangan Harian",
  "Praktik",
  "UTS",
  "UAS",
] as const;

export type JenisPenilaian = (typeof JENIS_PENILAIAN)[number];

export const SEMESTER_LIST = ["Ganjil", "Genap"] as const;
export type Semester = (typeof SEMESTER_LIST)[number];

export interface PenilaianItem {
  id_penilaian: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
  id_guru: string;
  jenis: JenisPenilaian;
  nama_penilaian: string;
  tanggal: string;
  bobot: number;
  kkm: number;
  nilai_maks: number;
  catatan: string | null;
  created_at: string;
  updated_at: string;
  nama_mapel: string;
  nama_rombel: string;
  jumlah_siswa: number;
  jumlah_dinilai: number;
  /**
   * `null` berarti belum ada satu pun skor — bukan rata-rata nol.
   *
   * Dihitung `AVG(skor)` yang mengabaikan NULL, sehingga rata-ratanya berasal
   * dari anak yang SUDAH dinilai. Memakai `COALESCE(skor, 0)` akan menurunkan
   * angka seluruh kelas hanya karena gurunya belum selesai.
   */
  rata_rata: number | null;
  /** Jenis efektif: `id_jenis`, atau turunan nama jenis lama. */
  id_jenis: string | null;
  nama_jenis: string;
  peran_kurikulum?: PeranKurikulum | null;
  tp_ids?: string[];
}

export interface PenilaianDraft {
  id_penilaian?: string | null;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
  id_guru: string;
  /** Klien lama hanya mengirim `jenis`; klien baru mengirim `id_jenis`. */
  jenis?: JenisPenilaian;
  id_jenis?: string | null;
  nama_penilaian: string;
  tanggal: string;
  bobot: number;
  /** Hanya dipakai saat penilaian BARU dibuat; sesudahnya dibekukan. */
  kkm?: number;
  nilai_maks: number;
  catatan?: string | null;
  peran_kurikulum?: PeranKurikulum | null;
  tp_ids?: string[];
}

export interface NilaiSiswaItem {
  id_siswa: string;
  nama_lengkap: string;
  nis: string;
  id_nilai: string | null;
  /** `null` berarti BELUM DINILAI, bukan nol. */
  skor: number | null;
  keterangan: string | null;
}

export interface PenilaianDetail {
  penilaian: PenilaianItem;
  items: NilaiSiswaItem[];
}

export interface SimpanNilaiDraft {
  id_penilaian: string;
  items: Array<{
    id_siswa: string;
    skor: number | null;
    keterangan?: string | null;
  }>;
}

/**
 * Batas baris daftar penilaian. Cermin `LIMIT 300` di `listAssessments`
 * (`services/grades.ts`) dan `assessment_list_query` (`grades.rs`); dipakai UI
 * untuk memberi tahu bahwa daftarnya terpotong.
 */
export const BATAS_DAFTAR_PENILAIAN = 300;

export interface PenilaianFilter {
  id_tahun_ajaran: string;
  semester: Semester;
  /** Kosong/`null` berarti semua rombel. */
  id_rombel?: string | null;
  id_mapel?: string | null;
  /** `id_jenis`, atau nama jenis lama. */
  jenis?: string | null;
}

// ── Nilai akhir (N2a) ───────────────────────────────────────────────────────

export interface JenisNilaiItem {
  id_jenis: string;
  nama: string;
  bobot: number;
  urutan: number;
  is_aktif: number;
  bawaan: boolean;
  /** Banyak penilaian yang memakai jenis ini. */
  dipakai: number;
}

export interface KonfigurasiNilai {
  jenis: JenisNilaiItem[];
  bobot_kehadiran: number;
  total_bobot: number;
  hari_sekolah: HariSekolah;
  unit: Array<{ id_unit: string; nama_unit: string; jenjang: string | null }>;
  unit_configs: PenilaianConfigItem[];
  rapor_npsn?: string;
  /** Periode terkunci, `"id_tahun_ajaran|semester"` (T-40). */
  kunci_nilai: string[];
  tahun_ajaran: Array<{ id_tahun_ajaran: string; nama_tahun: string }>;
}

export interface RekapNilaiAkhir {
  nama_mapel: string;
  rentang: { mulai: string; selesai: string };
  bobot_kehadiran: number;
  jenis: Array<{
    id_jenis: string;
    nama: string;
    bobot: number;
    jumlah_penilaian: number;
    /** Jumlah bobot (%) seluruh penilaian pada jenis ini (target 100%). */
    total_bobot_penilaian: number;
  }>;
  /** "<Mapel>: belum ada penilaian <Jenis>". */
  catatan: string[];
  /** Banyak skor kosong yang dihitung 0. */
  nilai_kosong: number;
  siswa: Array<{
    id_siswa: string;
    nama_lengkap: string;
    nis: string;
    komponen: Array<{
      id_jenis: string;
      rata: number | null;
      bobot_efektif: number | null;
      nilai_berbobot: number | null;
    }>;
    kehadiran: {
      hari_efektif: number;
      masuk: number;
      izin_sakit: number;
      tidak_masuk: number;
      persen: number | null;
      bobot_efektif: number | null;
      nilai_berbobot: number | null;
      bolos: Array<{ tanggal: string; mapel: string[] }>;
    };
    nilai_akhir: number | null;
    kosong: number;
  }>;
  /** Waktu cetak (WIB); rekap tidak dibekukan. */
  dicetak: string;
}

// ── Ekspor e-Rapor (N3) ─────────────────────────────────────────────────────

export interface BahanErapor {
  tahun_ajaran: string;
  semester: "Ganjil" | "Genap";
  rombel: string;
  tingkat: number;
  fase?: string | null;
  id_unit?: string | null;
  nama_unit?: string | null;
  jenjang?: string | null;
  maks_karakter_deskripsi?: number;
  kktp_ambang?: number;
  dicetak: string;
  jenis: Array<{ id_jenis: string; nama: string; is_aktif: number }>;
  siswa: Array<{ id_siswa: string; nama: string; nis: string; nisn: string }>;
  mapel: Array<{
    id_mapel: string;
    kode_mapel: string;
    kode_mapel_dapodik?: string;
    nama_mapel_dapodik?: string;
    kelompok?: string;
    urutan_cetak_rapor?: number;
    nama_mapel: string;
    /** Guru yang memberi penilaian, dipisah "; ". */
    guru: string;
    penilaian: Array<{
      id_penilaian: string;
      id_jenis: string;
      nama_penilaian: string;
      tanggal: string;
      nilai_maks: number;
      kkm: number;
    }>;
    /** Hanya skor yang sudah diisi. */
    skor: Array<{ id_penilaian: string; id_siswa: string; skor: number }>;
    /** Dari rekap nilai akhir N2. */
    rekap: Array<{
      id_siswa: string;
      nilai_akhir: number | null;
      rata: Record<string, number | null>;
    }>;
    /** Deskripsi capaian & kode TP max/min per siswa (Fase 3B). */
    deskripsi?: Array<{
      id_siswa: string;
      deskripsi_tertinggi: string;
      deskripsi_terendah: string;
      kode_tp_max: string;
      kode_tp_min: string;
    }>;
  }>;
}

// ── Master Tujuan Pembelajaran (Fase 1C, FR-08..FR-10) ──────────────────────

export interface MasterTpItem {
  id_tp: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_unit: string | null;
  fase: string | null;
  tingkat: number | null;
  id_mapel: string;
  kode_tp: string;
  rumusan: string;
  urutan: number;
  is_aktif: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  nama_mapel?: string;
  nama_unit?: string;
}

export interface MasterTpDraft {
  id_tp?: string | null;
  id_tahun_ajaran: string;
  semester: Semester;
  id_unit?: string | null;
  fase?: string | null;
  tingkat?: number | null;
  id_mapel: string;
  kode_tp: string;
  rumusan: string;
  urutan?: number;
  is_aktif?: boolean | number;
}

export interface MasterTpFilter {
  id_tahun_ajaran?: string | null;
  semester?: Semester | null;
  id_unit?: string | null;
  fase?: string | null;
  id_mapel?: string | null;
  hanya_aktif?: boolean;
}

export interface SalinMasterTpDraft {
  sumber_id_tahun_ajaran: string;
  sumber_semester: Semester;
  target_id_tahun_ajaran: string;
  target_semester: Semester;
  id_unit?: string | null;
  fase?: string | null;
  id_mapel?: string | null;
  hanya_aktif?: boolean;
}

export interface ImporMasterTpDraft {
  id_tahun_ajaran: string;
  semester: Semester;
  id_unit?: string | null;
  fase?: string | null;
  tingkat?: number | null;
  id_mapel: string;
  items: Array<{
    kode_tp: string;
    rumusan: string;
    urutan?: number;
    fase?: string | null;
    tingkat?: number | null;
    is_aktif?: boolean | number;
  }>;
}

// ── Penilaian Intrakurikuler & Deskripsi (Fase 1D, FR-12..FR-14) ───────────

export type { PeranKurikulum, StatusFormatif, StatusVerifikasiDeskripsi };

export interface NilaiFormatifItem {
  id_formatif: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
  id_tp: string;
  id_siswa: string;
  id_guru: string;
  status: StatusFormatif | null;
  catatan: string | null;
  created_at: string;
  updated_at: string;
}

export interface FormatifMatrixData {
  siswa: Array<{ id_siswa: string; nama_lengkap: string; nis: string }>;
  tp: MasterTpItem[];
  items: NilaiFormatifItem[];
}

export interface SimpanFormatifBatchDraft {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
  items: Array<{
    id_tp: string;
    id_siswa: string;
    status: StatusFormatif | null;
    catatan?: string | null;
  }>;
}

export interface DeskripsiMapelItem {
  id_deskripsi: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
  id_siswa: string;
  deskripsi_tertinggi: string | null;
  deskripsi_terendah: string | null;
  is_manual_tertinggi: number;
  is_manual_terendah: number;
  status_verifikasi: StatusVerifikasiDeskripsi;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CapaianSiswaWorkspace {
  id_siswa: string;
  nama_lengkap: string;
  nis: string;
  nilai_akhir: number | null;
  predikat: string;
  skor_penilaian: Record<string, number | null>;
  auto_tertinggi: string;
  auto_terendah: string;
  deskripsi: DeskripsiMapelItem | null;
}

export interface WorkspacePenilaianKelas {
  id_unit: string | null;
  nama_rombel: string;
  fase: string | null;
  config: PenilaianConfigItem;
  penilaian: PenilaianItem[];
  tp: MasterTpItem[];
  siswa: CapaianSiswaWorkspace[];
}

export interface SimpanDeskripsiBatchDraft {
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_mapel: string;
  items: Array<{
    id_siswa: string;
    deskripsi_tertinggi?: string | null;
    deskripsi_terendah?: string | null;
    is_manual_tertinggi?: boolean | number;
    is_manual_terendah?: boolean | number;
    status_verifikasi?: StatusVerifikasiDeskripsi;
  }>;
}
