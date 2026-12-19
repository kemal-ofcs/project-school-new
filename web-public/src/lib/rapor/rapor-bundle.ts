/**
 * Kontrak data & normalizer Rapor Bundle lintas-platform (Fase 3C-3D).
 * Dipakai oleh Web/Desktop/Mobile (`/nilai` cetak PDF & Leger) dan disalin ke
 * `web-public` (`/wali/rapor` & `/siswa/rapor`).
 *
 * Murni TypeScript tanpa `server-only` maupun dependensi Node/browser.
 */

export interface RaporBundleSekolah {
  company_name: string;
  address: string | null;
  leader_name: string | null;
  leader_nip: string | null;
  logo_url?: string | null;
  yayasan_nama?: string | null;
  npsn?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  branch_name?: string | null;
}

export interface RaporBundleConfig {
  tempat_terbit: string;
  tanggal_rapor_sts: string;
  tanggal_rapor_akhir: string;
  nama_kepsek: string;
  nip_kepsek: string;
  tampil_qr_verifikasi: number;
  tampil_fisik_sd: number;
  kktp_ambang: number;
  kktp_intervals: Array<{ min: number; max: number; label: string }>;
}

export interface RaporBundleRombel {
  id_rombel: string;
  nama_rombel: string;
  tingkat: number;
  fase: string | null;
  id_unit: string | null;
  nama_unit: string | null;
  jenjang: string | null;
  id_wali_kelas: string | null;
  nama_wali_kelas: string | null;
  nip_wali_kelas?: string | null;
}

export interface RaporBundleSiswa {
  id_siswa: string;
  nis: string | null;
  nisn: string | null;
  nama_lengkap: string;
  jenis_kelamin: string | null;
}

export interface RaporBundleMapel {
  id_mapel: string;
  kode_mapel: string | null;
  kode_mapel_dapodik: string | null;
  nama_mapel_dapodik?: string | null;
  kelompok: string;
  urutan_cetak_rapor: number;
  nama_mapel: string;
  guru: string;
}

export interface RaporBundleNilaiMapel {
  id_mapel: string;
  id_siswa: string;
  nilai_akhir: number | null;
  predikat: string;
  rata_lm: number | null;
  sts: number | null;
  sas: number | null;
  kode_tp_max: string;
  kode_tp_min: string;
  deskripsi_tertinggi: string;
  deskripsi_terendah: string;
}

export interface RaporBundleKokurikuler {
  id_projek: string;
  tema: string;
  judul: string;
  deskripsi?: string | null;
  id_siswa: string | null;
  capaian_json: string | null;
  catatan_proses: string | null;
}

export interface RaporBundleEkskul {
  nama_ekskul: string | null;
  id_siswa: string;
  predikat: string | null;
  keterangan: string | null;
}

export interface RaporBundlePrestasi {
  id_siswa: string;
  kategori: string;
  tingkat: string;
  nama_prestasi: string;
  penyelenggara: string | null;
  tanggal: string | null;
  keterangan: string | null;
}

export interface RaporBundlePkl {
  id_siswa: string;
  mitra_dudi: string;
  lokasi: string | null;
  tanggal_mulai: string;
  tanggal_selesai: string;
  durasi_bulan: number;
  nilai_angka: number | null;
  predikat: string | null;
  keterangan: string | null;
}

export interface RaporBundleFisikSd {
  id_siswa: string;
  tinggi_cm: number | null;
  berat_kg: number | null;
  pendengaran: string | null;
  penglihatan: string | null;
  gigi: string | null;
  catatan: string | null;
}

export interface RaporBundleKehadiran {
  id_siswa: string;
  total_hari_efektif: number;
  hadir: number;
  sakit: number;
  izin: number;
  alfa: number;
  dispensasi: number;
}

export interface RaporBundleCatatanWali {
  id_siswa: string;
  catatan_wali: string | null;
  tanggapan_ortu: string | null;
  keputusan: string | null;
  tujuan_kelas: string | null;
}

export interface RaporBundleData {
  is_beku: boolean;
  versi: number | null;
  status: string;
  sha256_hash: string | null;
  dibekukan_at: string | null;
  dipublikasikan_at: string | null;
  id_tahun_ajaran: string;
  nama_tahun: string;
  semester: "Ganjil" | "Genap";
  jenjang: string;
  sekolah: RaporBundleSekolah;
  config: RaporBundleConfig;
  rombel: RaporBundleRombel;
  siswa: RaporBundleSiswa[];
  mapel: RaporBundleMapel[];
  nilai_mapel: RaporBundleNilaiMapel[];
  kokurikuler: RaporBundleKokurikuler[];
  ekskul: RaporBundleEkskul[];
  prestasi: RaporBundlePrestasi[];
  pkl: RaporBundlePkl[];
  fisik_sd: RaporBundleFisikSd[];
  kehadiran: RaporBundleKehadiran[];
  catatan_wali: RaporBundleCatatanWali[];
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function asArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.map(asRecord) : [];
}

function str(v: unknown, fallback = ""): string {
  return v === null || v === undefined ? fallback : String(v);
}

function optStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

function optNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Menormalkan `payload_json` dari `rapor_snapshot` (baik `payload_version: 1`
 * dari Fase 2 maupun `payload_version: 2` dari Fase 3) menjadi `RaporBundleData`.
 */
export function normalisasiPayloadRapor(
  rawPayload: unknown,
  meta: {
    is_beku: boolean;
    versi: number | null;
    status: string;
    sha256_hash: string | null;
    dibekukan_at: string | null;
    dipublikasikan_at: string | null;
  },
): RaporBundleData {
  const p = asRecord(rawPayload);
  const sek = asRecord(p.sekolah);
  const cfg = asRecord(p.config);
  const rmb = asRecord(p.rombel);

  const mapel: RaporBundleMapel[] = asArray(p.mapel).map((m) => ({
    id_mapel: str(m.id_mapel),
    kode_mapel: optStr(m.kode_mapel),
    kode_mapel_dapodik: optStr(m.kode_mapel_dapodik),
    nama_mapel_dapodik: optStr(m.nama_mapel_dapodik),
    kelompok: str(m.kelompok, "Wajib"),
    urutan_cetak_rapor: Number(m.urutan_cetak_rapor ?? 0),
    nama_mapel: str(m.nama_mapel, str(m.id_mapel)),
    guru: str(m.guru),
  }));

  // Kompatibilitas v1: v1 hanya menyimpan `deskripsi_mapel` tanpa `nilai_mapel` & `mapel`.
  const nilaiMapelRaw = asArray(p.nilai_mapel);
  const nilai_mapel: RaporBundleNilaiMapel[] =
    nilaiMapelRaw.length > 0
      ? nilaiMapelRaw.map((n) => ({
          id_mapel: str(n.id_mapel),
          id_siswa: str(n.id_siswa),
          nilai_akhir: optNum(n.nilai_akhir),
          predikat: str(n.predikat),
          rata_lm: optNum(n.rata_lm),
          sts: optNum(n.sts),
          sas: optNum(n.sas),
          kode_tp_max: str(n.kode_tp_max),
          kode_tp_min: str(n.kode_tp_min),
          deskripsi_tertinggi: str(n.deskripsi_tertinggi),
          deskripsi_terendah: str(n.deskripsi_terendah),
        }))
      : asArray(p.deskripsi_mapel).map((d) => ({
          id_mapel: str(d.id_mapel),
          id_siswa: str(d.id_siswa),
          nilai_akhir: null,
          predikat: "",
          rata_lm: null,
          sts: null,
          sas: null,
          kode_tp_max: "",
          kode_tp_min: "",
          deskripsi_tertinggi: str(d.deskripsi_tertinggi),
          deskripsi_terendah: str(d.deskripsi_terendah),
        }));

  if (mapel.length === 0 && nilai_mapel.length > 0) {
    const seen = new Set<string>();
    for (const n of nilai_mapel) {
      if (n.id_mapel && !seen.has(n.id_mapel)) {
        seen.add(n.id_mapel);
        mapel.push({
          id_mapel: n.id_mapel,
          kode_mapel: null,
          kode_mapel_dapodik: null,
          kelompok: "Wajib",
          urutan_cetak_rapor: 0,
          nama_mapel: n.id_mapel,
          guru: "",
        });
      }
    }
  }

  return {
    is_beku: meta.is_beku,
    versi: meta.versi,
    status: meta.status,
    sha256_hash: meta.sha256_hash,
    dibekukan_at: meta.dibekukan_at,
    dipublikasikan_at: meta.dipublikasikan_at,
    id_tahun_ajaran: str(p.id_tahun_ajaran),
    nama_tahun: str(p.nama_tahun, str(p.id_tahun_ajaran)),
    semester: str(p.semester) === "Genap" ? "Genap" : "Ganjil",
    jenjang: str(p.jenjang, optStr(rmb.jenjang) ?? ""),
    sekolah: {
      company_name: str(sek.company_name, "Sekolah"),
      address: optStr(sek.address),
      leader_name: optStr(sek.leader_name),
      leader_nip: optStr(sek.leader_nip),
      logo_url: optStr(sek.logo_url),
      yayasan_nama: optStr(sek.yayasan_nama),
      npsn: optStr(sek.npsn),
      phone: optStr(sek.phone),
      email: optStr(sek.email),
      website: optStr(sek.website),
      branch_name: optStr(sek.branch_name),
    },
    config: {
      tempat_terbit: str(cfg.tempat_terbit),
      tanggal_rapor_sts: str(cfg.tanggal_rapor_sts),
      tanggal_rapor_akhir: str(cfg.tanggal_rapor_akhir),
      nama_kepsek: str(cfg.nama_kepsek, optStr(sek.leader_name) ?? ""),
      nip_kepsek: str(cfg.nip_kepsek, optStr(sek.leader_nip) ?? ""),
      tampil_qr_verifikasi: Number(cfg.tampil_qr_verifikasi ?? 1),
      tampil_fisik_sd: Number(cfg.tampil_fisik_sd ?? 0),
      kktp_ambang: Number(cfg.kktp_ambang ?? 75),
      kktp_intervals: Array.isArray(cfg.kktp_intervals)
        ? (cfg.kktp_intervals as RaporBundleConfig["kktp_intervals"])
        : [],
    },
    rombel: {
      id_rombel: str(rmb.id_rombel),
      nama_rombel: str(rmb.nama_rombel),
      tingkat: Number(rmb.tingkat ?? 0),
      fase: optStr(rmb.fase),
      id_unit: optStr(rmb.id_unit),
      nama_unit: optStr(rmb.nama_unit),
      jenjang: optStr(rmb.jenjang),
      id_wali_kelas: optStr(rmb.id_wali_kelas),
      nama_wali_kelas: optStr(rmb.nama_wali_kelas),
      nip_wali_kelas: optStr(rmb.nip_wali_kelas),
    },
    siswa: asArray(p.siswa).map((s) => ({
      id_siswa: str(s.id_siswa),
      nis: optStr(s.nis),
      nisn: optStr(s.nisn),
      nama_lengkap: str(s.nama_lengkap),
      jenis_kelamin: optStr(s.jenis_kelamin),
    })),
    mapel,
    nilai_mapel,
    kokurikuler: asArray(p.kokurikuler).map((k) => ({
      id_projek: str(k.id_projek),
      tema: str(k.tema),
      judul: str(k.judul),
      deskripsi: optStr(k.deskripsi),
      id_siswa: optStr(k.id_siswa),
      capaian_json: optStr(k.capaian_json),
      catatan_proses: optStr(k.catatan_proses),
    })),
    ekskul: asArray(p.ekskul).map((e) => ({
      nama_ekskul: optStr(e.nama_ekskul),
      id_siswa: str(e.id_siswa),
      predikat: optStr(e.predikat),
      keterangan: optStr(e.keterangan),
    })),
    prestasi: asArray(p.prestasi).map((pr) => ({
      id_siswa: str(pr.id_siswa),
      kategori: str(pr.kategori),
      tingkat: str(pr.tingkat),
      nama_prestasi: str(pr.nama_prestasi),
      penyelenggara: optStr(pr.penyelenggara),
      tanggal: optStr(pr.tanggal),
      keterangan: optStr(pr.keterangan),
    })),
    pkl: asArray(p.pkl).map((pk) => ({
      id_siswa: str(pk.id_siswa),
      mitra_dudi: str(pk.mitra_dudi),
      lokasi: optStr(pk.lokasi),
      tanggal_mulai: str(pk.tanggal_mulai),
      tanggal_selesai: str(pk.tanggal_selesai),
      durasi_bulan: Number(pk.durasi_bulan ?? 0),
      nilai_angka: optNum(pk.nilai_angka),
      predikat: optStr(pk.predikat),
      keterangan: optStr(pk.keterangan),
    })),
    fisik_sd: asArray(p.fisik_sd).map((f) => ({
      id_siswa: str(f.id_siswa),
      tinggi_cm: optNum(f.tinggi_cm),
      berat_kg: optNum(f.berat_kg),
      pendengaran: optStr(f.pendengaran),
      penglihatan: optStr(f.penglihatan),
      gigi: optStr(f.gigi),
      catatan: optStr(f.catatan),
    })),
    kehadiran: asArray(p.kehadiran).map((h) => ({
      id_siswa: str(h.id_siswa),
      total_hari_efektif: Number(h.total_hari_efektif ?? 0),
      hadir: Number(h.hadir ?? 0),
      sakit: Number(h.sakit ?? 0),
      izin: Number(h.izin ?? 0),
      alfa: Number(h.alfa ?? 0),
      dispensasi: Number(h.dispensasi ?? 0),
    })),
    catatan_wali: asArray(p.catatan_wali).map((c) => ({
      id_siswa: str(c.id_siswa),
      catatan_wali: optStr(c.catatan_wali),
      tanggapan_ortu: optStr(c.tanggapan_ortu),
      keputusan: optStr(c.keputusan),
      tujuan_kelas: optStr(c.tujuan_kelas),
    })),
  };
}

/**
 * Menyaring `RaporBundleData` agar hanya memuat data milik 1 `idSiswa`.
 * Wajib dipakai di Portal Wali & Portal Siswa (`web-public`) agar data anak lain
 * tidak pernah bocor ke klien.
 */
export function ekstrakBundleSatuSiswa(
  bundle: RaporBundleData,
  idSiswa: string,
): RaporBundleData | null {
  const siswa = bundle.siswa.filter((s) => s.id_siswa === idSiswa);
  if (siswa.length === 0) return null;
  return {
    ...bundle,
    siswa,
    nilai_mapel: bundle.nilai_mapel.filter((n) => n.id_siswa === idSiswa),
    kokurikuler: bundle.kokurikuler.filter(
      (k) => k.id_siswa === idSiswa || k.id_siswa === null,
    ),
    ekskul: bundle.ekskul.filter((e) => e.id_siswa === idSiswa),
    prestasi: bundle.prestasi.filter((p) => p.id_siswa === idSiswa),
    pkl: bundle.pkl.filter((p) => p.id_siswa === idSiswa),
    fisik_sd: bundle.fisik_sd.filter((f) => f.id_siswa === idSiswa),
    kehadiran: bundle.kehadiran.filter((h) => h.id_siswa === idSiswa),
    catatan_wali: bundle.catatan_wali.filter((c) => c.id_siswa === idSiswa),
  };
}
