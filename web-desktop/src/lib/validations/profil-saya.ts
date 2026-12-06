export type StatusTautanProfil =
  | "tertaut"
  | "belum_tertaut"
  | "belum_tersinkron";

export interface ProfilAkun {
  id: number;
  kodeOperator: string;
  namaOperator: string;
  username: string;
  role: string;
  roleKey: string;
  isSuperadmin: boolean;
  totpEnabled: boolean;
  loginAt: string | null;
}

export interface ProfilPersonil {
  idUnik: string;
  kodeKaryawan: string;
  nama: string;
  namaTampil: string;
  jenisPersonil: string;
  statusAktif: string;
  sudahKeluar: boolean;
  unit: string | null;
  bagian: string | null;
  divisi: string;
  jabatan: string | null;
  statusKepegawaian: string | null;
  atasanNama: string | null;
  noHp: string | null;
  email: string | null;
  jenisKelamin: string | null;
  tanggalDaftar: string | null;
}

export interface ProfilShift {
  namaShift: string;
  jamMasuk: string;
  jamPulang: string;
  hariKerja: string;
}

export interface ProfilGuru {
  nip: string | null;
  nuptk: string | null;
  gelar: string | null;
  spesialisasiMapel: string | null;
}

export interface ProfilTugasTambahan {
  namaTugas: string;
  unit: string | null;
  keterangan: string | null;
}

export interface ProfilWajah {
  terdaftar: boolean;
  jumlahSampel: number;
  updatedAt: string | null;
}

export interface ProfilFoto {
  fotoMime: string;
  fotoBase64: string;
  updatedAt: string;
}

export interface ProfilAbsensiHariIni {
  tanggal: string;
  jamMasuk: string | null;
  jamPulang: string | null;
  statusKehadiran: string;
  menitTerlambat: number;
}

export interface ProfilMengajar {
  idMapel: string;
  namaMapel: string;
  kodeMapel: string;
  bebanJam: number;
  namaRombel: string;
  tingkat: number;
  namaTahun: string;
  semester: string;
}

export interface ProfilSaya {
  akun: ProfilAkun;
  statusTautan: StatusTautanProfil;
  idKaryawanTertaut: string | null;
  personil: ProfilPersonil | null;
  shift: ProfilShift | null;
  guru: ProfilGuru | null;
  tugasTambahan: ProfilTugasTambahan[];
  mengajar: ProfilMengajar[];
  wajah: ProfilWajah;
  foto: ProfilFoto | null;
  absensiHariIni: ProfilAbsensiHariIni | null;
}

// Cerminan harfiah di `desktop/profil_saya.rs` (diperiksa oleh `profil-saya.test.ts`).
export const PROFIL_PERSONIL_SQL =
  "SELECT m.id_unik, COALESCE(m.kode_karyawan, '') AS kode_karyawan, m.nama, COALESCE(m.jenis_personil, '') AS jenis_personil, COALESCE(m.status_aktif, 'Aktif') AS status_aktif, COALESCE(m.id_keluar, '') AS id_keluar, COALESCE(m.unit, '') AS unit, COALESCE(m.divisi, '') AS divisi, COALESCE(b.nama, '') AS nama_bagian, COALESCE(m.jabatan_status, '') AS jabatan_status, COALESCE(j.nama, '') AS nama_jabatan, COALESCE(atasan.nama, '') AS atasan_nama, COALESCE(m.no_hp, '') AS no_hp, COALESCE(m.email, '') AS email, COALESCE(m.lp, '') AS lp, COALESCE(m.tanggal_daftar, '') AS tanggal_daftar, COALESCE(s.nama_shift, '') AS nama_shift, COALESCE(s.jam_masuk, '') AS jam_masuk, COALESCE(s.jam_pulang, '') AS jam_pulang, COALESCE(s.hari_kerja, '1,2,3,4,5,6,7') AS hari_kerja, COALESCE(g.id_guru, '') AS id_guru, COALESCE(g.nip, '') AS nip, COALESCE(g.nuptk, '') AS nuptk, COALESCE(g.gelar, '') AS gelar, COALESCE(g.spesialisasi_mapel, '') AS spesialisasi_mapel, COALESCE((SELECT k.status FROM hr_kontrak k WHERE k.id_karyawan = m.id_unik AND k.status <> 'Pembatalan' AND k.tanggal_mulai <= date('now', '+7 hours') AND NOT EXISTS (SELECT 1 FROM hr_kontrak kb WHERE kb.status = 'Pembatalan' AND kb.id_ref = k.id_kontrak) ORDER BY k.tanggal_mulai DESC, k.id_kontrak DESC LIMIT 1), g.status_kepegawaian, '') AS status_kepegawaian FROM master_data m LEFT JOIN tbl_shift s ON s.id_shift = m.id_shift LEFT JOIN hr_bagian b ON b.id_bagian = m.id_bagian LEFT JOIN hr_jabatan j ON j.id_jabatan = m.id_jabatan LEFT JOIN master_data atasan ON atasan.id_unik = m.id_atasan LEFT JOIN guru_data g ON g.id_guru = m.id_unik WHERE m.id_unik = ?1 LIMIT 1;";

export const PROFIL_TUGAS_SQL =
  "SELECT COALESCE(j.nama, t.id_jenis) AS nama_tugas, COALESCE(t.unit, '') AS unit, COALESCE(t.nomor_sk, '') AS keterangan FROM hr_tugas_tambahan t LEFT JOIN hr_tugas_jenis j ON j.id_jenis = t.id_jenis WHERE t.id_karyawan = ?1 AND t.dibatalkan_pada IS NULL AND t.id_jenis <> 'tgs-wali-kelas' AND t.tanggal_mulai <= date('now', '+7 hours') AND (COALESCE(t.tanggal_selesai, '') = '' OR t.tanggal_selesai >= date('now', '+7 hours')) UNION ALL SELECT COALESCE(j.nama, 'Wali Kelas') AS nama_tugas, COALESCE(u.nama_unit, '') AS unit, COALESCE(r.nama_rombel, '') AS keterangan FROM akademik_rombel r JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = r.id_tahun_ajaran LEFT JOIN hr_tugas_jenis j ON j.id_jenis = 'tgs-wali-kelas' LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit WHERE r.id_wali_kelas = ?1 AND r.is_aktif = 1 AND ta.tanggal_mulai <= date('now', '+7 hours') AND ta.tanggal_selesai >= date('now', '+7 hours') ORDER BY 1, 3 LIMIT 50;";

export const PROFIL_WAJAH_SQL =
  "SELECT COALESCE(jumlah_sampel, 0) AS jumlah_sampel, COALESCE(updated_at, '') AS updated_at FROM personil_wajah WHERE id_unik = ?1 LIMIT 1;";

export const PROFIL_ABSENSI_HARI_INI_SQL =
  "SELECT tanggal, MIN(NULLIF(TRIM(jam_masuk), '')) AS jam_masuk, MAX(NULLIF(TRIM(jam_pulang), '')) AS jam_pulang, MAX(COALESCE(menit_terlambat, 0)) AS menit_terlambat, COALESCE((SELECT a2.status_kehadiran FROM absensi_harian a2 WHERE a2.id_karyawan = ?1 AND a2.tanggal = absensi_harian.tanggal ORDER BY CASE WHEN NULLIF(TRIM(a2.jam_masuk), '') IS NOT NULL THEN 0 ELSE 1 END, a2.id_absensi DESC LIMIT 1), '') AS status_kehadiran FROM absensi_harian WHERE id_karyawan = ?1 AND tanggal = date('now', '+7 hours') GROUP BY tanggal LIMIT 1;";

export const PROFIL_MENGAJAR_SQL =
  "SELECT gm.id_mapel, m.nama_mapel, COALESCE(m.kode_mapel, '') AS kode_mapel, COALESCE(m.beban_jam, 0) AS beban_jam, r.nama_rombel, COALESCE(r.tingkat, 0) AS tingkat, ta.nama_tahun, ta.semester FROM akademik_guru_mapel gm JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel JOIN akademik_rombel r ON r.id_rombel = gm.id_rombel JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = gm.id_tahun_ajaran WHERE gm.id_guru = ?1 AND ta.is_aktif = 1 ORDER BY m.nama_mapel ASC, r.tingkat ASC, r.nama_rombel ASC LIMIT 100;";

function teks(nilai: unknown): string {
  return String(nilai ?? "").trim();
}

function teksOpsional(nilai: unknown): string | null {
  const hasil = teks(nilai);
  return hasil === "" ? null : hasil;
}

export function klasifikasiTautanProfil(
  idKaryawan: string | null | undefined,
  personilAda: boolean,
): StatusTautanProfil {
  if (teks(idKaryawan) === "") return "belum_tertaut";
  return personilAda ? "tertaut" : "belum_tersinkron";
}

export function formatNamaTampil(
  nama: string,
  gelar: string | null | undefined,
): string {
  const namaBersih = teks(nama);
  const gelarBersih = teks(gelar);
  if (gelarBersih === "") return namaBersih;
  if (namaBersih === "") return gelarBersih;
  if (namaBersih.toLowerCase().includes(gelarBersih.toLowerCase())) {
    return namaBersih;
  }
  return `${namaBersih}, ${gelarBersih}`;
}

export function normalisasiJenisPersonil(
  raw: string | null | undefined,
  adaGuruData: boolean,
): string {
  const bersih = teks(raw);
  const kecil = bersih.toLowerCase();
  if (kecil === "guru" || adaGuruData) return "Guru";
  if (kecil === "siswa") return "Siswa";
  if (bersih !== "") return bersih;
  return "Karyawan";
}

export function rakitBagianPersonil(row: Record<string, unknown> | null): {
  personil: ProfilPersonil | null;
  shift: ProfilShift | null;
  guru: ProfilGuru | null;
} {
  if (!row) return { personil: null, shift: null, guru: null };

  const idGuru = teks(row.id_guru);
  const nip = teksOpsional(row.nip);
  const nuptk = teksOpsional(row.nuptk);
  const gelar = teksOpsional(row.gelar);
  const spesialisasiMapel = teksOpsional(row.spesialisasi_mapel);
  const adaGuruData =
    idGuru !== "" ||
    nip !== null ||
    nuptk !== null ||
    gelar !== null ||
    spesialisasiMapel !== null;

  const nama = teks(row.nama);
  const divisi = teks(row.divisi);
  const namaBagian = teksOpsional(row.nama_bagian);
  const namaJabatan = teksOpsional(row.nama_jabatan);
  const jabatanStatus = teksOpsional(row.jabatan_status);

  const personil: ProfilPersonil = {
    idUnik: teks(row.id_unik),
    kodeKaryawan: teks(row.kode_karyawan),
    nama,
    namaTampil: formatNamaTampil(nama, gelar),
    jenisPersonil: normalisasiJenisPersonil(
      teksOpsional(row.jenis_personil),
      adaGuruData,
    ),
    statusAktif: teks(row.status_aktif) || "Aktif",
    sudahKeluar: teks(row.id_keluar) !== "",
    unit: teksOpsional(row.unit),
    bagian: namaBagian ?? (divisi === "" ? null : divisi),
    divisi,
    jabatan: namaJabatan ?? jabatanStatus,
    statusKepegawaian: teksOpsional(row.status_kepegawaian),
    atasanNama: teksOpsional(row.atasan_nama),
    noHp: teksOpsional(row.no_hp),
    email: teksOpsional(row.email),
    jenisKelamin: teksOpsional(row.lp),
    tanggalDaftar: teksOpsional(row.tanggal_daftar),
  };

  const namaShift = teks(row.nama_shift);
  const shift: ProfilShift | null =
    namaShift === ""
      ? null
      : {
          namaShift,
          jamMasuk: teks(row.jam_masuk),
          jamPulang: teks(row.jam_pulang),
          hariKerja: teks(row.hari_kerja) || "1,2,3,4,5,6,7",
        };

  const guru: ProfilGuru | null = adaGuruData
    ? {
        nip,
        nuptk,
        gelar,
        spesialisasiMapel,
      }
    : null;

  return { personil, shift, guru };
}
