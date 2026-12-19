import type { SkalaKokurikuler } from "@/lib/validations/kokurikuler";
import type {
  KategoriPrestasi,
  PredikatNonIntra,
  TingkatPrestasi,
} from "@/lib/validations/non-intrakurikuler";
import type {
  AksiAuditRapor,
  KeputusanSemesterGenap,
  StatusSiklusRapor,
} from "@/lib/validations/rapor-beku";
import type { Semester } from "@/types/grades";

export interface KokurikulerProjekItem {
  id_projek: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_unit: string | null;
  id_rombel: string;
  fase: string | null;
  tema: string;
  judul: string;
  deskripsi: string | null;
  id_koordinator: string | null;
  sub_elemen: string[];
  urutan: number;
  is_aktif: number;
  jumlah_dinilai: number;
  created_at: string;
  updated_at: string;
}

export interface KokurikulerSiswaScoreItem {
  id_siswa: string;
  nis: string | null;
  nama_lengkap: string;
  id_nilai_projek: string | null;
  capaian: Record<string, SkalaKokurikuler>;
  catatan_proses: string | null;
  updated_at: string | null;
}

export interface KokurikulerProjectScoresData {
  projek: KokurikulerProjekItem;
  items: KokurikulerSiswaScoreItem[];
}

export interface EkskulMasterItem {
  id_ekskul: string;
  id_unit: string | null;
  nama_ekskul: string;
  id_pembina: string | null;
  nama_pembina: string | null;
  is_aktif: number;
  created_at: string;
  updated_at: string;
}

export interface EkskulAnggotaNilaiItem {
  id_anggota: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_ekskul: string;
  nama_ekskul: string;
  id_rombel: string;
  id_siswa: string;
  nis: string | null;
  nama_lengkap: string;
  predikat: PredikatNonIntra | null;
  keterangan: string | null;
  updated_at: string;
}

export interface PrestasiSiswaItem {
  id_prestasi: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_siswa: string;
  nis: string | null;
  nama_lengkap: string;
  kategori: KategoriPrestasi;
  tingkat: TingkatPrestasi;
  nama_prestasi: string;
  penyelenggara: string | null;
  tanggal: string | null;
  keterangan: string | null;
  updated_at: string;
}

export interface PklNilaiSmkItem {
  id_pkl: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_siswa: string;
  nis: string | null;
  nama_lengkap: string;
  id_pembimbing: string | null;
  mitra_dudi: string;
  lokasi: string | null;
  tanggal_mulai: string;
  tanggal_selesai: string;
  durasi_bulan: number;
  nilai_angka: number | null;
  predikat: PredikatNonIntra | null;
  keterangan: string | null;
  updated_at: string;
}

export interface FisikKesehatanSdItem {
  id_fisik: string | null;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  id_siswa: string;
  nis: string | null;
  nama_lengkap: string;
  tinggi_cm: number | null;
  berat_kg: number | null;
  pendengaran: string | null;
  penglihatan: string | null;
  gigi: string | null;
  catatan: string | null;
  sumber_uks_at: string | null;
  updated_at: string | null;
}

export interface ProgresMapelWali {
  id_mapel: string;
  nama_mapel: string;
  nama_guru: string | null;
  jumlah_siswa: number;
  jumlah_dinilai: number;
  jumlah_deskripsi: number;
  status_verifikasi: "draft" | "siap_verifikasi";
}

export interface LegerKehadiranWaliItem {
  id_siswa: string;
  nis: string | null;
  nama_lengkap: string;
  total_hari_efektif: number;
  hadir: number;
  sakit: number;
  izin: number;
  alfa: number;
  dispensasi: number;
}

export interface CatatanWaliItem {
  id_catatan: string | null;
  id_siswa: string;
  nis: string | null;
  nisn: string | null;
  nama_lengkap: string;
  catatan_wali: string | null;
  tanggapan_ortu: string | null;
  keputusan: KeputusanSemesterGenap | null;
  tujuan_kelas: string | null;
  status_verifikasi: "draft" | "terverifikasi_wali";
  updated_at: string | null;
}

export interface RaporSnapshotSummary {
  id_snapshot: string;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  versi: number;
  status: "Dibekukan" | "Dipublikasikan" | "Dibatalkan";
  sha256_hash: string;
  dibekukan_oleh: string;
  dibekukan_at: string;
  dipublikasikan_oleh: string | null;
  dipublikasikan_at: string | null;
  dibatalkan_oleh: string | null;
  dibatalkan_at: string | null;
  alasan_batal: string | null;
}

export interface RaporAuditLogItem {
  id_log: string;
  id_snapshot: string | null;
  id_tahun_ajaran: string;
  semester: Semester;
  id_rombel: string;
  versi: number | null;
  aksi: AksiAuditRapor;
  aktor: string;
  alasan: string | null;
  waktu_wib: string;
}

export interface HomeroomWorkspaceData {
  rombel: {
    id_rombel: string;
    nama_rombel: string;
    tingkat: number;
    fase: string | null;
    id_unit: string | null;
    nama_unit: string | null;
    jenjang: string | null;
    id_wali_kelas: string | null;
    nama_wali_kelas: string | null;
  };
  jumlah_siswa: number;
  progres_mapel: ProgresMapelWali[];
  ringkasan_non_intra: {
    jumlah_projek_kokurikuler: number;
    jumlah_nilai_kokurikuler: number;
    jumlah_nilai_ekskul: number;
    jumlah_prestasi: number;
    jumlah_pkl: number;
    jumlah_fisik_sd: number;
  };
  leger_kehadiran: {
    sudah_dibekukan: boolean;
    dibekukan_at: string | null;
    items: LegerKehadiranWaliItem[];
  };
  catatan_wali: CatatanWaliItem[];
  status_siklus: StatusSiklusRapor;
  cloud_offline: boolean;
  snapshot_aktif: RaporSnapshotSummary | null;
  riwayat_snapshot: RaporSnapshotSummary[];
  audit_log: RaporAuditLogItem[];
}

export interface BkSummarySiswaItem {
  id_siswa: string;
  total: number;
  terbuka: number;
  dalam_bimbingan: number;
  selesai: number;
  per_kategori: Record<string, number>;
}
