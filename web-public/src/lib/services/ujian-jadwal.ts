import type { Client } from "@libsql/client";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import { UjianError } from "@/lib/services/ujian-error";
import {
  NILAI_CAKUPAN_SQL,
  PESAN_NILAI_DI_LUAR_TUGAS,
} from "@/lib/validations/cakupan-guru";
import {
  KUNCI_NILAI_TERKUNCI,
  PESAN_NILAI_TERKUNCI,
  semesterTerkunci,
} from "@/lib/validations/kunci-nilai";
import {
  hitungSkorIsianAngka,
  hitungSkorIsianSingkat,
  hitungSkorPg,
  hitungSkorUjian,
  idGambarUjianSah,
  idVideoUjianSah,
  type KunciIsianAngka,
  type KunciIsianSingkat,
  type KunciPg,
  type KunciUraian,
  type OpsiPgItem,
  type TipeButirUjian,
} from "@/lib/validations/ujian-bank-soal";
import {
  type AksiPelanggaranUjian,
  AWALAN_CATATAN_UJIAN_ONLINE,
  type BuatJadwalUjianInput,
  type BuatRemedialUjianInput,
  buatTokenRuang,
  hitungSkorSetelahRemedial,
  idNilaiSiswaUjian,
  idPenilaianUjian,
  jenisWarisanUjian,
  type KebijakanRemedial,
  type KonfigurasiKeamananUjian,
  type ModeHasilUjian,
  type ModeKeamananUjian,
  type NilaiKoreksiButirInput,
  normalisasiTokenRuang,
  PRESET_KEAMANAN_UJIAN,
  type RalatButirUjianInput,
  type StatusJadwalUjian,
  type StatusKoreksiPeserta,
  type UbahJadwalUjianInput,
  validasiPelonggaranKeamananUjian,
  validateBobotPenilaianUjian,
  wibInputKeUtcSqlite,
} from "@/lib/validations/ujian-pelaksanaan";

export const JENIS_EFEKTIF_SQL = `COALESCE(NULLIF(TRIM(p.id_jenis), ''), CASE p.jenis
  WHEN 'Tugas' THEN 'jns-tugas'
  WHEN 'Ulangan Harian' THEN 'jns-uh'
  WHEN 'Praktik' THEN 'jns-praktik'
  WHEN 'UTS' THEN 'jns-uts'
  WHEN 'UAS' THEN 'jns-uas' END)`;

export interface JadwalUjianRingkas {
  idJadwal: string;
  idPaket: string;
  judulPaket: string;
  idTahunAjaran: string;
  semester: "Ganjil" | "Genap";
  idRombel: string;
  namaRombel: string;
  tingkat: number;
  idMapel: string;
  namaMapel: string;
  idJenis: string;
  namaJenis: string;
  idPenilaian: string | null;
  idJadwalInduk: string | null;
  kebijakanRemedial: KebijakanRemedial | null;
  adalahRemedial: boolean;
  namaPenilaian: string;
  tanggalNilai: string;
  bobotPenilaian: number;
  mulaiAt: string;
  selesaiAt: string;
  durasiMenit: number;
  nilaiMaks: number;
  kkm: number;
  acakSoal: boolean;
  acakOpsi: boolean;
  tokenRuang: string | null;
  modeHasil: ModeHasilUjian;
  status: StatusJadwalUjian;
  modeKeamanan: ModeKeamananUjian;
  batasPelanggaran: number;
  aksiPelanggaran: AksiPelanggaranUjian;
  wajibFullscreen: boolean;
  kunciPerangkat: boolean;
  blokirSalinTempel: boolean;
  watermarkLayar: boolean;
  jumlahSiswaRombel: number;
  jumlahPesertaMulai: number;
  jumlahTerkunci: number;
  jumlahSelesai: number;
  jumlahMenungguUraian: number;
  jumlahTersinkron: number;
  createdAt: string;
  updatedAt: string;
}

export interface ButirKoreksiItem {
  idButir: string;
  urutan: number;
  tipe: TipeButirUjian;
  pertanyaanTeks: string;
  idGambarSoal: string | null;
  idVideoSoal: string | null;
  opsi: OpsiPgItem[] | null;
  kunci: KunciPg | KunciIsianAngka | KunciIsianSingkat | KunciUraian;
  pembahasanTeks: string | null;
  bobotPoin: number;
  izinkanFotoJawaban: boolean;
  isAnulir: boolean;
}

export interface JawabanPesertaItem {
  idJawaban: string;
  idPeserta: string;
  idButir: string;
  pilihanPg: string | null;
  jawabanTeks: string | null;
  idGambarJawaban: string | null;
  skorPoin: number | null;
  dinilaiOtomatis: boolean;
  catatanGuru: string | null;
  updatedAt: string;
}

export interface PesertaKoreksiItem {
  idSiswa: string;
  namaSiswa: string;
  nis: string | null;
  nisn: string | null;
  idPeserta: string | null;
  mulaiAt: string | null;
  kumpulAt: string | null;
  batasAt: string | null;
  jumlahPindahTab: number;
  pelanggaranEfektif: number;
  isTerkunci: boolean;
  alasanTerkunci: string | null;
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
  disinkronNilaiAt: string | null;
}

export interface WorkspaceKoreksiData {
  jadwal: JadwalUjianRingkas;
  semesterTerkunci: boolean;
  butir: ButirKoreksiItem[];
  peserta: PesertaKoreksiItem[];
  jawaban: JawabanPesertaItem[];
}

function parseJsonAman<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Fallback aman bila isi JSON lama/korup; struktur tervalidasi ulang saat simpan.
    return fallback;
  }
}

function buatIdAcak(awalan: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${awalan}-${Math.floor(Date.now() / 1000)}-${hex}`;
}

export async function cekSkemaPelaksanaanUjian(client: Client): Promise<void> {
  const hasil = await client.execute(
    `SELECT COUNT(*) AS total
       FROM sqlite_master
      WHERE type = 'table'
        AND name IN (
          'ujian_paket', 'ujian_butir', 'ujian_gambar',
          'ujian_jadwal', 'ujian_peserta', 'ujian_jawaban',
          'ujian_pelanggaran'
        );`,
  );
  if (Number(hasil.rows[0]?.total ?? 0) < 7) {
    throw new SchemaNotReadyError(
      "tabel pelaksanaan ujian (v84) belum tersedia",
    );
  }
}

export async function cekSemesterTerkunciCloud(
  client: Client,
  idTahunAjaran: string,
  semester: string,
): Promise<boolean> {
  const res = await client.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
    args: [KUNCI_NILAI_TERKUNCI],
  });
  const raw = res.rows[0]?.value ? String(res.rows[0].value) : null;
  return semesterTerkunci(raw, idTahunAjaran, semester);
}

function mapBarisJadwal(baris: Record<string, unknown>): JadwalUjianRingkas {
  const idInduk = baris.id_jadwal_induk ? String(baris.id_jadwal_induk) : null;
  const keb = baris.kebijakan_remedial
    ? (String(baris.kebijakan_remedial) as KebijakanRemedial)
    : null;
  return {
    idJadwal: String(baris.id_jadwal),
    idPaket: String(baris.id_paket),
    judulPaket: String(baris.judul_paket ?? ""),
    idTahunAjaran: String(baris.id_tahun_ajaran),
    semester: String(baris.semester) === "Genap" ? "Genap" : "Ganjil",
    idRombel: String(baris.id_rombel),
    namaRombel: String(baris.nama_rombel ?? ""),
    tingkat: Number(baris.tingkat ?? 0),
    idMapel: String(baris.id_mapel),
    namaMapel: String(baris.nama_mapel ?? ""),
    idJenis: String(baris.id_jenis),
    namaJenis: String(baris.nama_jenis ?? ""),
    idPenilaian: baris.id_penilaian ? String(baris.id_penilaian) : null,
    idJadwalInduk: idInduk,
    kebijakanRemedial: keb,
    adalahRemedial: Boolean(idInduk),
    namaPenilaian: String(baris.nama_penilaian ?? ""),
    tanggalNilai: String(baris.tanggal_nilai ?? ""),
    bobotPenilaian: Number(baris.bobot_penilaian ?? 10),
    mulaiAt: String(baris.mulai_at ?? ""),
    selesaiAt: String(baris.selesai_at ?? ""),
    durasiMenit: Number(baris.durasi_menit ?? 60),
    nilaiMaks: Number(baris.nilai_maks ?? 100),
    kkm: Number(baris.kkm ?? 75),
    acakSoal: Number(baris.acak_soal ?? 1) === 1,
    acakOpsi: Number(baris.acak_opsi ?? 1) === 1,
    tokenRuang: baris.token_ruang ? String(baris.token_ruang) : null,
    modeHasil: String(baris.mode_hasil ?? "skor_saja") as ModeHasilUjian,
    status: String(baris.status ?? "Draf") as StatusJadwalUjian,
    modeKeamanan: (String(baris.mode_keamanan ?? "standar") === "ketat"
      ? "ketat"
      : "standar") as ModeKeamananUjian,
    batasPelanggaran: Number(baris.batas_pelanggaran ?? 3),
    aksiPelanggaran: String(
      baris.aksi_pelanggaran ?? "peringatan",
    ) as AksiPelanggaranUjian,
    wajibFullscreen: Number(baris.wajib_fullscreen ?? 0) === 1,
    kunciPerangkat: Number(baris.kunci_perangkat ?? 0) === 1,
    blokirSalinTempel: Number(baris.blokir_salin_tempel ?? 0) === 1,
    watermarkLayar: Number(baris.watermark_layar ?? 0) === 1,
    jumlahSiswaRombel: Number(baris.jumlah_siswa_rombel ?? 0),
    jumlahPesertaMulai: Number(baris.jumlah_peserta_mulai ?? 0),
    jumlahTerkunci: Number(baris.jumlah_terkunci ?? 0),
    jumlahSelesai: Number(baris.jumlah_selesai ?? 0),
    jumlahMenungguUraian: Number(baris.jumlah_menunggu_uraian ?? 0),
    jumlahTersinkron: Number(baris.jumlah_tersinkron ?? 0),
    createdAt: String(baris.created_at ?? ""),
    updatedAt: String(baris.updated_at ?? ""),
  };
}

async function wajibDalamCakupanJadwal(
  client: Client,
  idGuru: string,
  idMapel: string,
  idRombel: string,
): Promise<void> {
  const cakupanRes = await client.execute({
    sql: NILAI_CAKUPAN_SQL,
    args: [idGuru, idMapel, idRombel],
  });
  if (Number(cakupanRes.rows[0]?.boleh ?? 0) !== 1) {
    throw new UjianError("DI_LUAR_CAKUPAN", PESAN_NILAI_DI_LUAR_TUGAS, 403);
  }
}

export async function daftarJadwalUjianGuru(
  client: Client,
  idGuru: string,
  filter?: { status?: string; idMapel?: string },
): Promise<JadwalUjianRingkas[]> {
  const statusFilter = filter?.status?.trim() || null;
  const mapelFilter = filter?.idMapel?.trim() || null;

  const res = await client.execute({
    sql: `SELECT j.*,
                 COALESCE(pk.judul, '') AS judul_paket,
                 COALESCE(r.nama_rombel, '') AS nama_rombel,
                 COALESCE(r.tingkat, 0) AS tingkat,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(nj.nama, j.id_jenis) AS nama_jenis,
                 (SELECT COUNT(*) FROM siswa_data sd
                   WHERE sd.id_rombel = j.id_rombel AND sd.status = 'Aktif') AS jumlah_siswa_rombel,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi <> 'Belum_Mulai') AS jumlah_peserta_mulai,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi = 'Mengerjakan' AND ps.is_terkunci = 1) AS jumlah_terkunci,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi = 'Selesai') AS jumlah_selesai,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi = 'Menunggu_Uraian') AS jumlah_menunggu_uraian,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.disinkron_nilai_at IS NOT NULL) AS jumlah_tersinkron
            FROM ujian_jadwal j
       LEFT JOIN ujian_paket pk ON pk.id_paket = j.id_paket
       LEFT JOIN akademik_rombel r ON r.id_rombel = j.id_rombel
       LEFT JOIN akademik_mapel m ON m.id_mapel = j.id_mapel
       LEFT JOIN nilai_jenis nj ON nj.id_jenis = j.id_jenis
           WHERE j.id_guru = ?
             AND EXISTS (
               SELECT 1 FROM akademik_guru_mapel gm
                WHERE gm.id_guru = j.id_guru
                  AND gm.id_mapel = j.id_mapel
                  AND gm.id_rombel = j.id_rombel
             )
             AND (? IS NULL OR j.status = ?)
             AND (? IS NULL OR j.id_mapel = ?)
        ORDER BY j.mulai_at DESC, j.created_at DESC
           LIMIT 200;`,
    args: [idGuru, statusFilter, statusFilter, mapelFilter, mapelFilter],
  });

  return res.rows.map((row) =>
    mapBarisJadwal(row as unknown as Record<string, unknown>),
  );
}

export async function ambilJadwalUjianGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
): Promise<JadwalUjianRingkas> {
  const res = await client.execute({
    sql: `SELECT j.*,
                 COALESCE(pk.judul, '') AS judul_paket,
                 COALESCE(r.nama_rombel, '') AS nama_rombel,
                 COALESCE(r.tingkat, 0) AS tingkat,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(nj.nama, j.id_jenis) AS nama_jenis,
                 (SELECT COUNT(*) FROM siswa_data sd
                   WHERE sd.id_rombel = j.id_rombel AND sd.status = 'Aktif') AS jumlah_siswa_rombel,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi <> 'Belum_Mulai') AS jumlah_peserta_mulai,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi = 'Mengerjakan' AND ps.is_terkunci = 1) AS jumlah_terkunci,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi = 'Selesai') AS jumlah_selesai,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.status_koreksi = 'Menunggu_Uraian') AS jumlah_menunggu_uraian,
                 (SELECT COUNT(*) FROM ujian_peserta ps
                   WHERE ps.id_jadwal = j.id_jadwal AND ps.disinkron_nilai_at IS NOT NULL) AS jumlah_tersinkron
            FROM ujian_jadwal j
       LEFT JOIN ujian_paket pk ON pk.id_paket = j.id_paket
       LEFT JOIN akademik_rombel r ON r.id_rombel = j.id_rombel
       LEFT JOIN akademik_mapel m ON m.id_mapel = j.id_mapel
       LEFT JOIN nilai_jenis nj ON nj.id_jenis = j.id_jenis
           WHERE j.id_jadwal = ?
             AND j.id_guru = ?
           LIMIT 1;`,
    args: [idJadwal, idGuru],
  });
  const baris = res.rows[0];
  if (!baris) {
    throw new UjianError(
      "JADWAL_TIDAK_DITEMUKAN",
      "Jadwal ujian tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  const hasil = mapBarisJadwal(baris as unknown as Record<string, unknown>);
  await wajibDalamCakupanJadwal(client, idGuru, hasil.idMapel, hasil.idRombel);
  return hasil;
}

async function validasiPenugasanDanKuota(
  client: Client,
  params: {
    idGuru: string;
    idTahunAjaran: string;
    semester: string;
    idRombel: string;
    idMapel: string;
    idJenis: string;
    namaPenilaian: string;
    bobotPenilaian: number;
    idPenilaianKecuali?: string | null;
  },
): Promise<void> {
  const cakupanRes = await client.execute({
    sql: NILAI_CAKUPAN_SQL,
    args: [params.idGuru, params.idMapel, params.idRombel],
  });
  if (Number(cakupanRes.rows[0]?.boleh ?? 0) !== 1) {
    throw new UjianError("DI_LUAR_CAKUPAN", PESAN_NILAI_DI_LUAR_TUGAS, 403);
  }

  const terpakaiRes = await client.execute({
    sql: `SELECT COALESCE(SUM(p.bobot), 0) AS terpakai
            FROM nilai_penilaian p
           WHERE p.id_tahun_ajaran = ?1
             AND p.semester = ?2
             AND p.id_rombel = ?3
             AND p.id_mapel = ?4
             AND ${JENIS_EFEKTIF_SQL} = ?5
             AND p.id_penilaian <> ?6;`,
    args: [
      params.idTahunAjaran,
      params.semester,
      params.idRombel,
      params.idMapel,
      params.idJenis,
      params.idPenilaianKecuali ?? "",
    ],
  });
  const terpakaiLain = Number(terpakaiRes.rows[0]?.terpakai ?? 0);
  const validBobot = validateBobotPenilaianUjian(
    params.bobotPenilaian,
    terpakaiLain,
  );
  if (!validBobot.ok) {
    throw new UjianError("KUOTA_BOBOT_PENUH", validBobot.error, 400);
  }

  const bentrokRes = await client.execute({
    sql: `SELECT p.nama_penilaian
            FROM nilai_penilaian p
           WHERE p.id_tahun_ajaran = ?1
             AND p.semester = ?2
             AND p.id_rombel = ?3
             AND p.id_mapel = ?4
             AND LOWER(TRIM(p.nama_penilaian)) = LOWER(TRIM(?5))
             AND p.id_penilaian <> ?6
           LIMIT 1;`,
    args: [
      params.idTahunAjaran,
      params.semester,
      params.idRombel,
      params.idMapel,
      params.namaPenilaian,
      params.idPenilaianKecuali ?? "",
    ],
  });
  if (bentrokRes.rows[0]) {
    throw new UjianError(
      "NAMA_PENILAIAN_BENTROK",
      `Penilaian bernama '${String(bentrokRes.rows[0].nama_penilaian)}' sudah ada pada rombel dan mapel ini di semester yang sama.`,
      409,
    );
  }
}

export async function buatJadwalUjianGuru(
  client: Client,
  idGuru: string,
  input: BuatJadwalUjianInput,
): Promise<{ jadwalIds: string[] }> {
  const paketRes = await client.execute({
    sql: `SELECT p.id_paket, p.id_mapel, p.judul,
                 (SELECT COUNT(*) FROM ujian_butir b
                   WHERE b.id_paket = p.id_paket AND b.is_anulir = 0) AS jumlah_butir_aktif
            FROM ujian_paket p
           WHERE p.id_paket = ? AND p.id_guru = ?
           LIMIT 1;`,
    args: [input.idPaket, idGuru],
  });
  const paket = paketRes.rows[0];
  if (!paket) {
    throw new UjianError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  if (Number(paket.jumlah_butir_aktif ?? 0) < 1) {
    throw new UjianError(
      "PAKET_KOSONG",
      "Paket soal belum memiliki butir soal aktif.",
      400,
    );
  }

  const taRes = await client.execute(
    "SELECT id_tahun_ajaran, semester FROM akademik_tahun_ajaran WHERE is_aktif = 1 LIMIT 1;",
  );
  const ta = taRes.rows[0];
  if (!ta) {
    throw new UjianError(
      "TAHUN_AJARAN_TIDAK_ADA",
      "Belum ada tahun ajaran aktif yang ditetapkan admin.",
      400,
    );
  }
  const idTahunAjaran = String(ta.id_tahun_ajaran);
  const semester = String(ta.semester) === "Genap" ? "Genap" : "Ganjil";

  const jenisRes = await client.execute({
    sql: "SELECT id_jenis, is_aktif FROM nilai_jenis WHERE id_jenis = ? LIMIT 1;",
    args: [input.idJenis],
  });
  const jenis = jenisRes.rows[0];
  if (!jenis || Number(jenis.is_aktif ?? 0) !== 1) {
    throw new UjianError(
      "JENIS_NILAI_TIDAK_AKTIF",
      "Jenis penilaian tidak ditemukan atau sudah dinonaktifkan.",
      400,
    );
  }

  const idMapel = String(paket.id_mapel);
  const judulPaket = String(paket.judul ?? "");
  const mulaiAt = wibInputKeUtcSqlite(input.mulaiWib);
  const selesaiAt = wibInputKeUtcSqlite(input.selesaiWib);
  if (!mulaiAt || !selesaiAt || selesaiAt <= mulaiAt) {
    throw new UjianError(
      "WAKTU_TIDAK_VALID",
      "Waktu selesai ujian harus lebih akhir dari waktu mulai.",
      400,
    );
  }

  if (input.terbitkanLangsung) {
    const terkunci = await cekSemesterTerkunciCloud(
      client,
      idTahunAjaran,
      semester,
    );
    if (terkunci) {
      throw new UjianError("SEMESTER_TERKUNCI", PESAN_NILAI_TERKUNCI, 403);
    }
  }

  for (const idRombel of input.rombelIds) {
    if (input.terbitkanLangsung) {
      await validasiPenugasanDanKuota(client, {
        idGuru,
        idTahunAjaran,
        semester,
        idRombel,
        idMapel,
        idJenis: input.idJenis,
        namaPenilaian: input.namaPenilaian,
        bobotPenilaian: input.bobotPenilaian,
      });
    } else {
      const cakupanRes = await client.execute({
        sql: NILAI_CAKUPAN_SQL,
        args: [idGuru, idMapel, idRombel],
      });
      if (Number(cakupanRes.rows[0]?.boleh ?? 0) !== 1) {
        throw new UjianError("DI_LUAR_CAKUPAN", PESAN_NILAI_DI_LUAR_TUGAS, 403);
      }
    }
  }

  const token = input.pakaiToken
    ? (normalisasiTokenRuang(input.tokenRuang) ?? buatTokenRuang())
    : null;
  const statusAwal: StatusJadwalUjian = input.terbitkanLangsung
    ? "Terbit"
    : "Draf";
  const jenisLegacy = jenisWarisanUjian(input.idJenis);
  const presetKeamanan = PRESET_KEAMANAN_UJIAN[input.modeKeamanan ?? "standar"];
  const keamanan: KonfigurasiKeamananUjian = {
    modeKeamanan: input.modeKeamanan ?? presetKeamanan.modeKeamanan,
    batasPelanggaran: input.batasPelanggaran ?? presetKeamanan.batasPelanggaran,
    aksiPelanggaran: input.aksiPelanggaran ?? presetKeamanan.aksiPelanggaran,
    wajibFullscreen: input.wajibFullscreen ?? presetKeamanan.wajibFullscreen,
    kunciPerangkat: input.kunciPerangkat ?? presetKeamanan.kunciPerangkat,
    blokirSalinTempel:
      input.blokirSalinTempel ?? presetKeamanan.blokirSalinTempel,
    watermarkLayar: input.watermarkLayar ?? presetKeamanan.watermarkLayar,
  };
  const jadwalIds: string[] = [];

  const tx = await client.transaction("write");
  try {
    for (const idRombel of input.rombelIds) {
      const idJadwal = buatIdAcak("jdw");
      const idPenilaian = input.terbitkanLangsung
        ? idPenilaianUjian(idJadwal)
        : null;

      await tx.execute({
        sql: `INSERT INTO ujian_jadwal (
                id_jadwal, id_paket, id_tahun_ajaran, semester, id_rombel,
                id_mapel, id_guru, id_jenis, id_penilaian, id_jadwal_induk,
                kebijakan_remedial, nama_penilaian, tanggal_nilai, bobot_penilaian,
                mulai_at, selesai_at, durasi_menit, nilai_maks, kkm,
                acak_soal, acak_opsi, token_ruang, mode_hasil, status,
                mode_keamanan, batas_pelanggaran, aksi_pelanggaran,
                wajib_fullscreen, kunci_perangkat, blokir_salin_tempel, watermark_layar,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'));`,
        args: [
          idJadwal,
          input.idPaket,
          idTahunAjaran,
          semester,
          idRombel,
          idMapel,
          idGuru,
          input.idJenis,
          idPenilaian,
          input.namaPenilaian.trim(),
          input.tanggalNilai,
          input.bobotPenilaian,
          mulaiAt,
          selesaiAt,
          input.durasiMenit,
          input.nilaiMaks,
          input.kkm,
          input.acakSoal ? 1 : 0,
          input.acakOpsi ? 1 : 0,
          token,
          input.modeHasil,
          statusAwal,
          keamanan.modeKeamanan,
          keamanan.batasPelanggaran,
          keamanan.aksiPelanggaran,
          keamanan.wajibFullscreen ? 1 : 0,
          keamanan.kunciPerangkat ? 1 : 0,
          keamanan.blokirSalinTempel ? 1 : 0,
          keamanan.watermarkLayar ? 1 : 0,
        ],
      });

      if (idPenilaian) {
        await tx.execute({
          sql: `INSERT INTO nilai_penilaian (
                  id_penilaian, id_tahun_ajaran, semester, id_rombel, id_mapel,
                  id_guru, jenis, id_jenis, nama_penilaian, tanggal, bobot,
                  kkm, nilai_maks, catatan, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'));`,
          args: [
            idPenilaian,
            idTahunAjaran,
            semester,
            idRombel,
            idMapel,
            idGuru,
            jenisLegacy,
            input.idJenis,
            input.namaPenilaian.trim(),
            input.tanggalNilai,
            input.bobotPenilaian,
            input.kkm,
            input.nilaiMaks,
            `${AWALAN_CATATAN_UJIAN_ONLINE} ${judulPaket}`,
          ],
        });
      }

      jadwalIds.push(idJadwal);
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return { jadwalIds };
}

export async function buatRemedialUjianGuru(
  client: Client,
  idGuru: string,
  input: BuatRemedialUjianInput,
): Promise<{ idJadwal: string }> {
  const induk = await ambilJadwalUjianGuru(client, idGuru, input.idJadwalInduk);
  if (induk.adalahRemedial) {
    throw new UjianError(
      "REMEDIAL_BERTINGKAT",
      "Remedial hanya dapat dibuat dari jadwal ujian utama, bukan dari sesi remedial lain.",
      400,
    );
  }
  if (!induk.idPenilaian) {
    throw new UjianError(
      "INDUK_BELUM_TERBIT",
      "Jadwal utama belum diterbitkan ke buku nilai.",
      400,
    );
  }

  const paketRes = await client.execute({
    sql: `SELECT p.id_paket, p.id_mapel,
                 (SELECT COUNT(*) FROM ujian_butir b
                   WHERE b.id_paket = p.id_paket AND b.is_anulir = 0) AS jumlah_butir_aktif
            FROM ujian_paket p
           WHERE p.id_paket = ? AND p.id_guru = ?
           LIMIT 1;`,
    args: [input.idPaket, idGuru],
  });
  const paket = paketRes.rows[0];
  if (!paket) {
    throw new UjianError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal remedial tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  if (String(paket.id_mapel) !== induk.idMapel) {
    throw new UjianError(
      "MAPEL_TIDAK_COCOK",
      "Paket soal remedial harus berasal dari mata pelajaran yang sama.",
      400,
    );
  }
  if (Number(paket.jumlah_butir_aktif ?? 0) < 1) {
    throw new UjianError(
      "PAKET_KOSONG",
      "Paket soal remedial belum memiliki butir soal aktif.",
      400,
    );
  }

  const mulaiAt = wibInputKeUtcSqlite(input.mulaiWib);
  const selesaiAt = wibInputKeUtcSqlite(input.selesaiWib);
  if (!mulaiAt || !selesaiAt || selesaiAt <= mulaiAt) {
    throw new UjianError(
      "WAKTU_TIDAK_VALID",
      "Waktu selesai remedial harus lebih akhir dari waktu mulai.",
      400,
    );
  }

  if (input.terbitkanLangsung) {
    const terkunci = await cekSemesterTerkunciCloud(
      client,
      induk.idTahunAjaran,
      induk.semester,
    );
    if (terkunci) {
      throw new UjianError("SEMESTER_TERKUNCI", PESAN_NILAI_TERKUNCI, 403);
    }
  }

  const idJadwal = buatIdAcak("jdw");
  const token = input.pakaiToken
    ? (normalisasiTokenRuang(input.tokenRuang) ?? buatTokenRuang())
    : null;
  const namaRemedial =
    input.namaPenilaian?.trim() || `Remedial: ${induk.namaPenilaian}`;
  const statusAwal: StatusJadwalUjian = input.terbitkanLangsung
    ? "Terbit"
    : "Draf";
  const keamanan: KonfigurasiKeamananUjian = {
    modeKeamanan: input.modeKeamanan ?? induk.modeKeamanan,
    batasPelanggaran: input.batasPelanggaran ?? induk.batasPelanggaran,
    aksiPelanggaran: input.aksiPelanggaran ?? induk.aksiPelanggaran,
    wajibFullscreen: input.wajibFullscreen ?? induk.wajibFullscreen,
    kunciPerangkat: input.kunciPerangkat ?? induk.kunciPerangkat,
    blokirSalinTempel: input.blokirSalinTempel ?? induk.blokirSalinTempel,
    watermarkLayar: input.watermarkLayar ?? induk.watermarkLayar,
  };

  await client.execute({
    sql: `INSERT INTO ujian_jadwal (
            id_jadwal, id_paket, id_tahun_ajaran, semester, id_rombel,
            id_mapel, id_guru, id_jenis, id_penilaian, id_jadwal_induk,
            kebijakan_remedial, nama_penilaian, tanggal_nilai, bobot_penilaian,
            mulai_at, selesai_at, durasi_menit, nilai_maks, kkm,
            acak_soal, acak_opsi, token_ruang, mode_hasil, status,
            mode_keamanan, batas_pelanggaran, aksi_pelanggaran,
            wajib_fullscreen, kunci_perangkat, blokir_salin_tempel, watermark_layar,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'));`,
    args: [
      idJadwal,
      input.idPaket,
      induk.idTahunAjaran,
      induk.semester,
      induk.idRombel,
      induk.idMapel,
      idGuru,
      induk.idJenis,
      induk.idPenilaian,
      induk.idJadwal,
      input.kebijakanRemedial,
      namaRemedial,
      induk.tanggalNilai,
      induk.bobotPenilaian,
      mulaiAt,
      selesaiAt,
      input.durasiMenit,
      induk.nilaiMaks,
      induk.kkm,
      input.acakSoal ? 1 : 0,
      input.acakOpsi ? 1 : 0,
      token,
      input.modeHasil,
      statusAwal,
      keamanan.modeKeamanan,
      keamanan.batasPelanggaran,
      keamanan.aksiPelanggaran,
      keamanan.wajibFullscreen ? 1 : 0,
      keamanan.kunciPerangkat ? 1 : 0,
      keamanan.blokirSalinTempel ? 1 : 0,
      keamanan.watermarkLayar ? 1 : 0,
    ],
  });

  return { idJadwal };
}

export async function ubahJadwalUjianGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
  input: UbahJadwalUjianInput,
): Promise<JadwalUjianRingkas> {
  const lama = await ambilJadwalUjianGuru(client, idGuru, idJadwal);

  const adaEditInti =
    input.namaPenilaian !== undefined ||
    input.tanggalNilai !== undefined ||
    input.idJenis !== undefined ||
    input.bobotPenilaian !== undefined ||
    input.mulaiWib !== undefined ||
    input.durasiMenit !== undefined ||
    input.nilaiMaks !== undefined ||
    input.kkm !== undefined ||
    input.acakSoal !== undefined ||
    input.acakOpsi !== undefined;

  if (lama.status !== "Draf" && adaEditInti) {
    throw new UjianError(
      "JADWAL_SUDAH_TERBIT",
      "Jadwal yang sudah diterbitkan tidak dapat mengubah parameter soal atau bobot.",
      400,
    );
  }

  const adaEditKeamanan =
    input.modeKeamanan !== undefined ||
    input.batasPelanggaran !== undefined ||
    input.aksiPelanggaran !== undefined ||
    input.wajibFullscreen !== undefined ||
    input.kunciPerangkat !== undefined ||
    input.blokirSalinTempel !== undefined ||
    input.watermarkLayar !== undefined;

  if (lama.status === "Ditutup" && adaEditKeamanan) {
    throw new UjianError(
      "JADWAL_DITUTUP",
      "Pengaturan keamanan tidak dapat diubah setelah jadwal ditutup.",
      400,
    );
  }

  const keamananLama: KonfigurasiKeamananUjian = {
    modeKeamanan: lama.modeKeamanan,
    batasPelanggaran: lama.batasPelanggaran,
    aksiPelanggaran: lama.aksiPelanggaran,
    wajibFullscreen: lama.wajibFullscreen,
    kunciPerangkat: lama.kunciPerangkat,
    blokirSalinTempel: lama.blokirSalinTempel,
    watermarkLayar: lama.watermarkLayar,
  };
  const keamananBaru: KonfigurasiKeamananUjian = {
    modeKeamanan: input.modeKeamanan ?? lama.modeKeamanan,
    batasPelanggaran: input.batasPelanggaran ?? lama.batasPelanggaran,
    aksiPelanggaran: input.aksiPelanggaran ?? lama.aksiPelanggaran,
    wajibFullscreen: input.wajibFullscreen ?? lama.wajibFullscreen,
    kunciPerangkat: input.kunciPerangkat ?? lama.kunciPerangkat,
    blokirSalinTempel: input.blokirSalinTempel ?? lama.blokirSalinTempel,
    watermarkLayar: input.watermarkLayar ?? lama.watermarkLayar,
  };

  if (
    lama.status === "Terbit" &&
    lama.jumlahPesertaMulai > 0 &&
    adaEditKeamanan
  ) {
    const valid = validasiPelonggaranKeamananUjian(keamananLama, keamananBaru);
    if (!valid.ok) {
      throw new UjianError("KEAMANAN_TIDAK_BISA_DIPERKETAT", valid.error, 400);
    }
  }

  const namaPenilaian = input.namaPenilaian?.trim() ?? lama.namaPenilaian;
  const tanggalNilai = input.tanggalNilai ?? lama.tanggalNilai;
  const idJenis = input.idJenis ?? lama.idJenis;
  const bobotPenilaian = input.bobotPenilaian ?? lama.bobotPenilaian;
  const mulaiAt = input.mulaiWib
    ? (wibInputKeUtcSqlite(input.mulaiWib) ?? lama.mulaiAt)
    : lama.mulaiAt;
  const selesaiAt = input.selesaiWib
    ? (wibInputKeUtcSqlite(input.selesaiWib) ?? lama.selesaiAt)
    : lama.selesaiAt;
  if (selesaiAt <= mulaiAt) {
    throw new UjianError(
      "WAKTU_TIDAK_VALID",
      "Waktu selesai ujian harus lebih akhir dari waktu mulai.",
      400,
    );
  }

  const durasiMenit = input.durasiMenit ?? lama.durasiMenit;
  const nilaiMaks = input.nilaiMaks ?? lama.nilaiMaks;
  const kkm = input.kkm ?? lama.kkm;
  const acakSoal = input.acakSoal ?? lama.acakSoal;
  const acakOpsi = input.acakOpsi ?? lama.acakOpsi;
  const modeHasil = input.modeHasil ?? lama.modeHasil;

  let tokenRuang = lama.tokenRuang;
  if (input.acakUlangToken) {
    tokenRuang = buatTokenRuang();
  } else if (input.pakaiToken === false) {
    tokenRuang = null;
  } else if (input.pakaiToken === true) {
    tokenRuang =
      normalisasiTokenRuang(input.tokenRuang) ??
      lama.tokenRuang ??
      buatTokenRuang();
  }

  const statusBaru = input.status ?? lama.status;
  if (lama.status === "Ditutup" && statusBaru === "Terbit") {
    throw new UjianError(
      "TIDAK_BISA_BUKA_ULANG",
      "Jadwal yang sudah ditutup tidak dapat dibuka kembali. Buat sesi remedial bila diperlukan.",
      400,
    );
  }

  let idPenilaianBaru = lama.idPenilaian;
  const perluTerbitkanKeBukuNilai =
    lama.status === "Draf" && statusBaru === "Terbit" && !lama.adalahRemedial;

  if (lama.status === "Draf" && statusBaru === "Terbit") {
    const terkunci = await cekSemesterTerkunciCloud(
      client,
      lama.idTahunAjaran,
      lama.semester,
    );
    if (terkunci) {
      throw new UjianError("SEMESTER_TERKUNCI", PESAN_NILAI_TERKUNCI, 403);
    }
    if (!lama.adalahRemedial) {
      await validasiPenugasanDanKuota(client, {
        idGuru,
        idTahunAjaran: lama.idTahunAjaran,
        semester: lama.semester,
        idRombel: lama.idRombel,
        idMapel: lama.idMapel,
        idJenis,
        namaPenilaian,
        bobotPenilaian,
        idPenilaianKecuali: lama.idPenilaian,
      });
      idPenilaianBaru = lama.idPenilaian ?? idPenilaianUjian(lama.idJadwal);
    }
  }

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `UPDATE ujian_jadwal
               SET nama_penilaian = ?,
                   tanggal_nilai = ?,
                   id_jenis = ?,
                   bobot_penilaian = ?,
                   mulai_at = ?,
                   selesai_at = ?,
                   durasi_menit = ?,
                   nilai_maks = ?,
                   kkm = ?,
                   acak_soal = ?,
                   acak_opsi = ?,
                   token_ruang = ?,
                   mode_hasil = ?,
                   status = ?,
                   id_penilaian = ?,
                   mode_keamanan = ?,
                   batas_pelanggaran = ?,
                   aksi_pelanggaran = ?,
                   wajib_fullscreen = ?,
                   kunci_perangkat = ?,
                   blokir_salin_tempel = ?,
                   watermark_layar = ?,
                   updated_at = datetime('now')
             WHERE id_jadwal = ? AND id_guru = ?;`,
      args: [
        namaPenilaian,
        tanggalNilai,
        idJenis,
        bobotPenilaian,
        mulaiAt,
        selesaiAt,
        durasiMenit,
        nilaiMaks,
        kkm,
        acakSoal ? 1 : 0,
        acakOpsi ? 1 : 0,
        tokenRuang,
        modeHasil,
        statusBaru,
        idPenilaianBaru,
        keamananBaru.modeKeamanan,
        keamananBaru.batasPelanggaran,
        keamananBaru.aksiPelanggaran,
        keamananBaru.wajibFullscreen ? 1 : 0,
        keamananBaru.kunciPerangkat ? 1 : 0,
        keamananBaru.blokirSalinTempel ? 1 : 0,
        keamananBaru.watermarkLayar ? 1 : 0,
        idJadwal,
        idGuru,
      ],
    });

    if (perluTerbitkanKeBukuNilai && idPenilaianBaru) {
      await tx.execute({
        sql: `INSERT INTO nilai_penilaian (
                id_penilaian, id_tahun_ajaran, semester, id_rombel, id_mapel,
                id_guru, jenis, id_jenis, nama_penilaian, tanggal, bobot,
                kkm, nilai_maks, catatan, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
              ON CONFLICT(id_penilaian) DO UPDATE SET
                id_jenis = excluded.id_jenis,
                jenis = excluded.jenis,
                nama_penilaian = excluded.nama_penilaian,
                tanggal = excluded.tanggal,
                bobot = excluded.bobot,
                nilai_maks = excluded.nilai_maks,
                updated_at = datetime('now');`,
        args: [
          idPenilaianBaru,
          lama.idTahunAjaran,
          lama.semester,
          lama.idRombel,
          lama.idMapel,
          idGuru,
          jenisWarisanUjian(idJenis),
          idJenis,
          namaPenilaian,
          tanggalNilai,
          bobotPenilaian,
          kkm,
          nilaiMaks,
          `${AWALAN_CATATAN_UJIAN_ONLINE} ${lama.judulPaket}`,
        ],
      });
    }

    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  if (statusBaru === "Ditutup") {
    await autoFinalisasiPesertaJadwal(client, idJadwal);
  }

  return ambilJadwalUjianGuru(client, idGuru, idJadwal);
}

export async function hapusJadwalUjianGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
): Promise<void> {
  const lama = await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  if (lama.status !== "Draf" || lama.jumlahPesertaMulai > 0) {
    throw new UjianError(
      "JADWAL_TIDAK_BISA_DIHAPUS",
      "Hanya jadwal berstatus Draf yang belum dikerjakan siswa yang dapat dihapus.",
      409,
    );
  }
  await client.execute({
    sql: "DELETE FROM ujian_jadwal WHERE id_jadwal = ? AND id_guru = ?;",
    args: [idJadwal, idGuru],
  });
}

// ── Penilaian Otomatis, Finalisasi, & Jembatan Buku Nilai ───────────────────

async function hitungDanSimpanSkorPeserta(
  client: Client,
  idPeserta: string,
  opsi?: { paksaHitungUlangSemua?: boolean; idButirPaksaHitungUlang?: string },
): Promise<{
  idJadwal: string;
  idSiswa: string;
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
}> {
  const pesertaRes = await client.execute({
    sql: `SELECT ps.id_peserta, ps.id_jadwal, ps.id_siswa, ps.kumpul_at,
                 j.id_paket, j.nilai_maks
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
           WHERE ps.id_peserta = ?
           LIMIT 1;`,
    args: [idPeserta],
  });
  const pRow = pesertaRes.rows[0];
  if (!pRow) {
    throw new UjianError(
      "PESERTA_TIDAK_DITEMUKAN",
      "Data peserta ujian tidak ditemukan.",
      404,
    );
  }

  const idJadwal = String(pRow.id_jadwal);
  const idSiswa = String(pRow.id_siswa);
  const idPaket = String(pRow.id_paket);
  const nilaiMaks = Number(pRow.nilai_maks ?? 100);

  const [butirRes, jawabanRes] = await Promise.all([
    client.execute({
      sql: `SELECT id_butir, tipe, kunci_json, bobot_poin, is_anulir
              FROM ujian_butir
             WHERE id_paket = ?
          ORDER BY urutan ASC
             LIMIT 300;`,
      args: [idPaket],
    }),
    client.execute({
      sql: `SELECT id_jawaban, id_butir, jawaban_json, skor_poin, dinilai_otomatis
              FROM ujian_jawaban
             WHERE id_peserta = ?
             LIMIT 300;`,
      args: [idPeserta],
    }),
  ]);

  const jawabanMap = new Map<
    string,
    {
      idJawaban: string;
      jawabanJson: Record<string, unknown>;
      skorPoin: number | null;
      dinilaiOtomatis: boolean;
    }
  >();
  for (const row of jawabanRes.rows) {
    jawabanMap.set(String(row.id_butir), {
      idJawaban: String(row.id_jawaban),
      jawabanJson: parseJsonAman<Record<string, unknown>>(row.jawaban_json, {}),
      skorPoin:
        row.skor_poin === null || row.skor_poin === undefined
          ? null
          : Number(row.skor_poin),
      dinilaiOtomatis: Number(row.dinilai_otomatis ?? 0) === 1,
    });
  }

  const updateSkorStatements: Array<{
    sql: string;
    args: (string | number | null)[];
  }> = [];
  const ringkasButir: Array<{
    bobotPoin: number;
    isAnulir: boolean;
    skorPoin: number | null;
  }> = [];
  let adaUraianBelumDinilai = false;

  for (const bRow of butirRes.rows) {
    const idButir = String(bRow.id_butir);
    const tipe = String(bRow.tipe) as TipeButirUjian;
    const bobotPoin = Number(bRow.bobot_poin ?? 1);
    const isAnulir = Number(bRow.is_anulir ?? 0) === 1;
    const jwb = jawabanMap.get(idButir);

    if (tipe === "uraian") {
      const skor = jwb?.skorPoin ?? null;
      if (!isAnulir && skor === null) {
        adaUraianBelumDinilai = true;
      }
      ringkasButir.push({ bobotPoin, isAnulir, skorPoin: skor });
      continue;
    }

    // Jika guru pernah meng-override manual (dinilaiOtomatis === false dan skorPoin !== null),
    // pertahankan kecuali PG atau paksa hitung ulang.
    const paksaButirIni =
      Boolean(opsi?.paksaHitungUlangSemua) ||
      opsi?.idButirPaksaHitungUlang === idButir;
    const sudahOverrideManual =
      jwb &&
      jwb.skorPoin !== null &&
      !jwb.dinilaiOtomatis &&
      tipe !== "pg" &&
      !paksaButirIni;

    if (sudahOverrideManual) {
      ringkasButir.push({
        bobotPoin,
        isAnulir,
        skorPoin: jwb.skorPoin,
      });
      continue;
    }

    let skorBaru = 0;
    if (tipe === "pg") {
      const kunci = parseJsonAman<KunciPg>(bRow.kunci_json, { jawaban: "A" });
      const pilihan =
        typeof jwb?.jawabanJson.pilihanPg === "string"
          ? jwb.jawabanJson.pilihanPg
          : "";
      skorBaru = hitungSkorPg(pilihan, kunci, bobotPoin).skorPoin;
    } else if (tipe === "isian_angka") {
      const kunci = parseJsonAman<KunciIsianAngka>(bRow.kunci_json, {
        nilai: 0,
        toleransi: 0,
        izinkanPecahan: true,
      });
      const teks =
        typeof jwb?.jawabanJson.jawabanTeks === "string"
          ? jwb.jawabanJson.jawabanTeks
          : "";
      skorBaru = hitungSkorIsianAngka(teks, kunci, bobotPoin).skorPoin;
    } else if (tipe === "isian_singkat") {
      const kunci = parseJsonAman<KunciIsianSingkat>(bRow.kunci_json, {
        jawabanBenar: [],
      });
      const teks =
        typeof jwb?.jawabanJson.jawabanTeks === "string"
          ? jwb.jawabanJson.jawabanTeks
          : "";
      skorBaru = hitungSkorIsianSingkat(teks, kunci, bobotPoin).skorPoin;
    }

    const idJawaban = jwb?.idJawaban ?? `ujw-${idPeserta}-${idButir}`;
    updateSkorStatements.push({
      sql: `INSERT INTO ujian_jawaban (
              id_jawaban, id_peserta, id_butir, jawaban_json, skor_poin, dinilai_otomatis, updated_at
            ) VALUES (?, ?, ?, ?, ?, 1, datetime('now'))
            ON CONFLICT(id_jawaban) DO UPDATE SET
              skor_poin = excluded.skor_poin,
              dinilai_otomatis = 1,
              updated_at = datetime('now');`,
      args: [
        idJawaban,
        idPeserta,
        idButir,
        JSON.stringify(jwb?.jawabanJson ?? {}),
        skorBaru,
      ],
    });

    ringkasButir.push({ bobotPoin, isAnulir, skorPoin: skorBaru });
  }

  const statusKoreksi: StatusKoreksiPeserta = adaUraianBelumDinilai
    ? "Menunggu_Uraian"
    : "Selesai";
  const skorAkhir = adaUraianBelumDinilai
    ? null
    : hitungSkorUjian(ringkasButir, nilaiMaks);

  const tx = await client.transaction("write");
  try {
    for (const stmt of updateSkorStatements) {
      await tx.execute(stmt);
    }
    await tx.execute({
      sql: `UPDATE ujian_peserta
               SET kumpul_at = COALESCE(kumpul_at, datetime('now')),
                   status_koreksi = ?,
                   skor_akhir = ?,
                   updated_at = datetime('now')
             WHERE id_peserta = ?;`,
      args: [statusKoreksi, skorAkhir, idPeserta],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return { idJadwal, idSiswa, statusKoreksi, skorAkhir };
}

export async function sinkronNilaiPesertaKeBukuNilai(
  client: Client,
  idPeserta: string,
): Promise<{ tersinkron: boolean; alasan?: string }> {
  const res = await client.execute({
    sql: `SELECT ps.id_peserta, ps.id_jadwal, ps.id_siswa, ps.status_koreksi, ps.skor_akhir,
                 j.id_tahun_ajaran, j.semester, j.id_rombel, j.id_penilaian, j.id_jadwal_induk,
                 j.kebijakan_remedial, j.kkm, j.nilai_maks
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
           WHERE ps.id_peserta = ?
           LIMIT 1;`,
    args: [idPeserta],
  });
  const row = res.rows[0];
  if (!row) return { tersinkron: false, alasan: "Peserta tidak ditemukan." };
  if (
    String(row.status_koreksi) !== "Selesai" ||
    row.skor_akhir === null ||
    row.skor_akhir === undefined
  ) {
    return {
      tersinkron: false,
      alasan: "Menunggu seluruh butir soal selesai dikoreksi.",
    };
  }

  const idPenilaian = row.id_penilaian ? String(row.id_penilaian) : null;
  if (!idPenilaian) {
    return { tersinkron: false, alasan: "Penilaian belum terhubung." };
  }

  const terkunci = await cekSemesterTerkunciCloud(
    client,
    String(row.id_tahun_ajaran),
    String(row.semester),
  );
  if (terkunci) {
    return { tersinkron: false, alasan: PESAN_NILAI_TERKUNCI };
  }

  const cekBeku = await client.execute({
    sql: `SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'rapor_snapshot' LIMIT 1;`,
  });
  if (cekBeku.rows[0]) {
    const snapBeku = await client.execute({
      sql: `SELECT 1 FROM rapor_snapshot
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
              AND status IN ('Dibekukan', 'Dipublikasikan')
            LIMIT 1;`,
      args: [
        String(row.id_tahun_ajaran),
        String(row.semester),
        String(row.id_rombel),
      ],
    });
    if (snapBeku.rows[0]) {
      return {
        tersinkron: false,
        alasan:
          "Rapor rombel ini sudah dibekukan (Rapor Beku). Sinkronisasi nilai ujian tidak diizinkan.",
      };
    }
  }

  const cekPenilaian = await client.execute({
    sql: "SELECT id_penilaian FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
    args: [idPenilaian],
  });
  if (!cekPenilaian.rows[0]) {
    return {
      tersinkron: false,
      alasan: "Baris penilaian di buku nilai tidak ditemukan.",
    };
  }

  const idSiswa = String(row.id_siswa);
  const idJadwal = String(row.id_jadwal);
  const idJadwalInduk = row.id_jadwal_induk
    ? String(row.id_jadwal_induk)
    : null;
  const kkm = Number(row.kkm ?? 75);
  const nilaiMaks = Number(row.nilai_maks ?? 100);

  let skorFinal = Number(row.skor_akhir);
  let keterangan = "Ujian online";

  if (idJadwalInduk) {
    // Ini sesi remedial -> gabungkan dengan skor induk berdasarkan kebijakan remedial.
    const kebijakan = String(
      row.kebijakan_remedial ?? "maks_kkm",
    ) as KebijakanRemedial;
    const indukRes = await client.execute({
      sql: `SELECT skor_akhir
              FROM ujian_peserta
             WHERE id_jadwal = ? AND id_siswa = ? AND status_koreksi = 'Selesai'
             LIMIT 1;`,
      args: [idJadwalInduk, idSiswa],
    });
    const skorInduk =
      indukRes.rows[0]?.skor_akhir !== null &&
      indukRes.rows[0]?.skor_akhir !== undefined
        ? Number(indukRes.rows[0].skor_akhir)
        : null;
    skorFinal = hitungSkorSetelahRemedial(
      skorInduk,
      skorFinal,
      kkm,
      nilaiMaks,
      kebijakan,
    );
    keterangan = "Ujian online (Remedial)";
  } else {
    // Ini jadwal induk -> bila ada remedial yang sudah Selesai untuk siswa ini, hormati hasil remedialnya.
    const remRes = await client.execute({
      sql: `SELECT ps.skor_akhir, jr.kebijakan_remedial
              FROM ujian_jadwal jr
              JOIN ujian_peserta ps ON ps.id_jadwal = jr.id_jadwal
             WHERE jr.id_jadwal_induk = ?
               AND ps.id_siswa = ?
               AND ps.status_koreksi = 'Selesai'
               AND ps.skor_akhir IS NOT NULL
          ORDER BY jr.created_at DESC
             LIMIT 1;`,
      args: [idJadwal, idSiswa],
    });
    const remRow = remRes.rows[0];
    if (remRow) {
      const kebijakan = String(
        remRow.kebijakan_remedial ?? "maks_kkm",
      ) as KebijakanRemedial;
      skorFinal = hitungSkorSetelahRemedial(
        skorFinal,
        Number(remRow.skor_akhir),
        kkm,
        nilaiMaks,
        kebijakan,
      );
      keterangan = "Ujian online (Remedial)";
    }
  }

  const existingNilai = await client.execute({
    sql: "SELECT id_nilai FROM nilai_siswa WHERE id_penilaian = ? AND id_siswa = ? LIMIT 1;",
    args: [idPenilaian, idSiswa],
  });
  const idNilai = existingNilai.rows[0]
    ? String(existingNilai.rows[0].id_nilai)
    : idNilaiSiswaUjian(idJadwalInduk ?? idJadwal, idSiswa);

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `INSERT INTO nilai_siswa (
              id_nilai, id_penilaian, id_siswa, skor, keterangan, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(id_nilai) DO UPDATE SET
              skor = excluded.skor,
              keterangan = excluded.keterangan,
              updated_at = datetime('now');`,
      args: [idNilai, idPenilaian, idSiswa, skorFinal, keterangan],
    });
    await tx.execute({
      sql: "UPDATE ujian_peserta SET disinkron_nilai_at = datetime('now') WHERE id_peserta = ?;",
      args: [idPeserta],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return { tersinkron: true };
}

export async function finalisasiPesertaUjian(
  client: Client,
  idPeserta: string,
): Promise<{
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
  tersinkronNilai: boolean;
  alasanBelumSinkron?: string;
}> {
  const hasil = await hitungDanSimpanSkorPeserta(client, idPeserta);
  if (hasil.statusKoreksi === "Selesai") {
    const sync = await sinkronNilaiPesertaKeBukuNilai(client, idPeserta);
    return {
      statusKoreksi: hasil.statusKoreksi,
      skorAkhir: hasil.skorAkhir,
      tersinkronNilai: sync.tersinkron,
      alasanBelumSinkron: sync.alasan,
    };
  }
  return {
    statusKoreksi: hasil.statusKoreksi,
    skorAkhir: null,
    tersinkronNilai: false,
  };
}

export async function autoFinalisasiPesertaJadwal(
  client: Client,
  idJadwal: string,
): Promise<number> {
  const lewatRes = await client.execute({
    sql: `SELECT ps.id_peserta
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
           WHERE ps.id_jadwal = ?
             AND ps.status_koreksi = 'Mengerjakan'
             AND (j.status = 'Ditutup' OR (ps.batas_at IS NOT NULL AND ps.batas_at < datetime('now')))
           LIMIT 300;`,
    args: [idJadwal],
  });
  for (const row of lewatRes.rows) {
    await finalisasiPesertaUjian(client, String(row.id_peserta));
  }
  return lewatRes.rows.length;
}

export async function sinkronSemuaNilaiJadwalGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
): Promise<{ jumlahTersinkron: number }> {
  const jadwal = await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  const terkunci = await cekSemesterTerkunciCloud(
    client,
    jadwal.idTahunAjaran,
    jadwal.semester,
  );
  if (terkunci) {
    throw new UjianError("SEMESTER_TERKUNCI", PESAN_NILAI_TERKUNCI, 403);
  }
  if (!jadwal.idPenilaian) {
    throw new UjianError(
      "JADWAL_BELUM_TERBIT",
      "Jadwal ujian belum diterbitkan ke buku nilai.",
      400,
    );
  }

  await autoFinalisasiPesertaJadwal(client, idJadwal);

  const pesertaRes = await client.execute({
    sql: `SELECT id_peserta
            FROM ujian_peserta
           WHERE id_jadwal = ?
             AND status_koreksi = 'Selesai'
             AND skor_akhir IS NOT NULL
           LIMIT 300;`,
    args: [idJadwal],
  });

  let jumlahTersinkron = 0;
  for (const row of pesertaRes.rows) {
    const res = await sinkronNilaiPesertaKeBukuNilai(
      client,
      String(row.id_peserta),
    );
    if (res.tersinkron) jumlahTersinkron++;
  }
  return { jumlahTersinkron };
}

export async function muatWorkspaceKoreksiGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
): Promise<WorkspaceKoreksiData> {
  const jadwal = await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  await autoFinalisasiPesertaJadwal(client, idJadwal);
  const terkunci = await cekSemesterTerkunciCloud(
    client,
    jadwal.idTahunAjaran,
    jadwal.semester,
  );

  const [butirRes, siswaRes, jawabanRes] = await Promise.all([
    client.execute({
      sql: `SELECT id_butir, urutan, tipe, pertanyaan_teks, id_gambar_soal,
                   id_video_soal, opsi_json, kunci_json, pembahasan_teks, bobot_poin,
                   izinkan_foto_jawaban, is_anulir
              FROM ujian_butir
             WHERE id_paket = ?
          ORDER BY urutan ASC, created_at ASC
             LIMIT 300;`,
      args: [jadwal.idPaket],
    }),
    client.execute({
      sql: `SELECT sd.id_siswa, sd.nama_lengkap, sd.nis, sd.nisn,
                   ps.id_peserta, ps.mulai_at, ps.kumpul_at, ps.batas_at,
                   ps.jumlah_pindah_tab, ps.pelanggaran_efektif, ps.is_terkunci,
                   ps.alasan_terkunci, ps.status_koreksi, ps.skor_akhir,
                   ps.disinkron_nilai_at
              FROM siswa_data sd
         LEFT JOIN ujian_peserta ps
                ON ps.id_siswa = sd.id_siswa AND ps.id_jadwal = ?
             WHERE sd.id_rombel = ?
               AND sd.status = 'Aktif'
          ORDER BY sd.nama_lengkap ASC
             LIMIT 200;`,
      args: [idJadwal, jadwal.idRombel],
    }),
    client.execute({
      sql: `SELECT uj.id_jawaban, uj.id_peserta, uj.id_butir, uj.jawaban_json,
                   uj.id_gambar_jawaban, uj.skor_poin, uj.dinilai_otomatis,
                   uj.catatan_guru, uj.updated_at
              FROM ujian_jawaban uj
              JOIN ujian_peserta ps ON ps.id_peserta = uj.id_peserta
             WHERE ps.id_jadwal = ?
             LIMIT 10000;`,
      args: [idJadwal],
    }),
  ]);

  const butir: ButirKoreksiItem[] = butirRes.rows.map((row) => {
    const tipe = String(row.tipe) as TipeButirUjian;
    return {
      idButir: String(row.id_butir),
      urutan: Number(row.urutan ?? 1),
      tipe,
      pertanyaanTeks: String(row.pertanyaan_teks ?? ""),
      idGambarSoal: row.id_gambar_soal ? String(row.id_gambar_soal) : null,
      idVideoSoal: row.id_video_soal ? String(row.id_video_soal) : null,
      opsi:
        tipe === "pg" ? parseJsonAman<OpsiPgItem[]>(row.opsi_json, []) : null,
      kunci: parseJsonAman<
        KunciPg | KunciIsianAngka | KunciIsianSingkat | KunciUraian
      >(row.kunci_json, { jawaban: "A" }),
      pembahasanTeks: row.pembahasan_teks ? String(row.pembahasan_teks) : null,
      bobotPoin: Number(row.bobot_poin ?? 1),
      izinkanFotoJawaban: Number(row.izinkan_foto_jawaban ?? 0) === 1,
      isAnulir: Number(row.is_anulir ?? 0) === 1,
    };
  });

  const peserta: PesertaKoreksiItem[] = siswaRes.rows.map((row) => ({
    idSiswa: String(row.id_siswa),
    namaSiswa: String(row.nama_lengkap ?? ""),
    nis: row.nis ? String(row.nis) : null,
    nisn: row.nisn ? String(row.nisn) : null,
    idPeserta: row.id_peserta ? String(row.id_peserta) : null,
    mulaiAt: row.mulai_at ? String(row.mulai_at) : null,
    kumpulAt: row.kumpul_at ? String(row.kumpul_at) : null,
    batasAt: row.batas_at ? String(row.batas_at) : null,
    jumlahPindahTab: Number(row.jumlah_pindah_tab ?? 0),
    pelanggaranEfektif: Number(row.pelanggaran_efektif ?? 0),
    isTerkunci: Number(row.is_terkunci ?? 0) === 1,
    alasanTerkunci: row.alasan_terkunci ? String(row.alasan_terkunci) : null,
    statusKoreksi: (row.status_koreksi
      ? String(row.status_koreksi)
      : "Belum_Mulai") as StatusKoreksiPeserta,
    skorAkhir:
      row.skor_akhir === null || row.skor_akhir === undefined
        ? null
        : Number(row.skor_akhir),
    disinkronNilaiAt: row.disinkron_nilai_at
      ? String(row.disinkron_nilai_at)
      : null,
  }));

  const jawaban: JawabanPesertaItem[] = jawabanRes.rows.map((row) => {
    const json = parseJsonAman<Record<string, unknown>>(row.jawaban_json, {});
    return {
      idJawaban: String(row.id_jawaban),
      idPeserta: String(row.id_peserta),
      idButir: String(row.id_butir),
      pilihanPg: typeof json.pilihanPg === "string" ? json.pilihanPg : null,
      jawabanTeks:
        typeof json.jawabanTeks === "string" ? json.jawabanTeks : null,
      idGambarJawaban: row.id_gambar_jawaban
        ? String(row.id_gambar_jawaban)
        : null,
      skorPoin:
        row.skor_poin === null || row.skor_poin === undefined
          ? null
          : Number(row.skor_poin),
      dinilaiOtomatis: Number(row.dinilai_otomatis ?? 0) === 1,
      catatanGuru: row.catatan_guru ? String(row.catatan_guru) : null,
      updatedAt: String(row.updated_at ?? ""),
    };
  });

  return {
    jadwal,
    semesterTerkunci: terkunci,
    butir,
    peserta,
    jawaban,
  };
}

export async function simpanKoreksiButirGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
  input: NilaiKoreksiButirInput,
): Promise<{
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
  tersinkronNilai: boolean;
  alasanBelumSinkron?: string;
}> {
  const jadwal = await ambilJadwalUjianGuru(client, idGuru, idJadwal);

  const [pesertaRes, butirRes] = await Promise.all([
    client.execute({
      sql: "SELECT id_peserta, status_koreksi FROM ujian_peserta WHERE id_peserta = ? AND id_jadwal = ? LIMIT 1;",
      args: [input.idPeserta, idJadwal],
    }),
    client.execute({
      sql: "SELECT id_butir, bobot_poin FROM ujian_butir WHERE id_butir = ? AND id_paket = ? LIMIT 1;",
      args: [input.idButir, jadwal.idPaket],
    }),
  ]);

  const pRow = pesertaRes.rows[0];
  if (!pRow) {
    throw new UjianError(
      "PESERTA_TIDAK_DITEMUKAN",
      "Peserta ujian tidak ditemukan pada jadwal ini.",
      404,
    );
  }
  const bRow = butirRes.rows[0];
  if (!bRow) {
    throw new UjianError(
      "BUTIR_TIDAK_DITEMUKAN",
      "Butir soal tidak ditemukan pada paket jadwal ini.",
      404,
    );
  }
  const bobotPoin = Number(bRow.bobot_poin ?? 1);
  if (input.skorPoin < 0 || input.skorPoin > bobotPoin) {
    throw new UjianError(
      "SKOR_MELEBIHI_BOBOT",
      `Skor butir harus berada antara 0 sampai ${bobotPoin}.`,
      400,
    );
  }

  const idJawaban = `ujw-${input.idPeserta}-${input.idButir}`;
  await client.execute({
    sql: `INSERT INTO ujian_jawaban (
            id_jawaban, id_peserta, id_butir, jawaban_json, skor_poin,
            dinilai_otomatis, catatan_guru, updated_at
          ) VALUES (?, ?, ?, '{}', ?, 0, ?, datetime('now'))
          ON CONFLICT(id_jawaban) DO UPDATE SET
            skor_poin = excluded.skor_poin,
            dinilai_otomatis = 0,
            catatan_guru = excluded.catatan_guru,
            updated_at = datetime('now');`,
    args: [
      idJawaban,
      input.idPeserta,
      input.idButir,
      input.skorPoin,
      input.catatanGuru?.trim() || null,
    ],
  });

  if (
    String(pRow.status_koreksi) === "Menunggu_Uraian" ||
    String(pRow.status_koreksi) === "Selesai"
  ) {
    return finalisasiPesertaUjian(client, input.idPeserta);
  }

  return {
    statusKoreksi: String(pRow.status_koreksi) as StatusKoreksiPeserta,
    skorAkhir: null,
    tersinkronNilai: false,
  };
}

export async function ralatButirDanHitungUlangGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
  input: RalatButirUjianInput,
): Promise<{
  jumlahPesertaDihitungUlang: number;
  jumlahJadwalTersinkron: number;
  adaSemesterTerkunci: boolean;
}> {
  const jadwal = await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  const butirRes = await client.execute({
    sql: "SELECT id_butir, tipe, opsi_json, kunci_json, is_anulir FROM ujian_butir WHERE id_butir = ? AND id_paket = ? LIMIT 1;",
    args: [input.idButir, jadwal.idPaket],
  });
  const bRow = butirRes.rows[0];
  if (!bRow) {
    throw new UjianError(
      "BUTIR_TIDAK_DITEMUKAN",
      "Butir soal tidak ditemukan pada paket ujian ini.",
      404,
    );
  }

  const tipe = String(bRow.tipe) as TipeButirUjian;
  let kunciJsonBaru = bRow.kunci_json ? String(bRow.kunci_json) : "{}";

  if (input.kunciPg) {
    if (tipe !== "pg") {
      throw new UjianError(
        "TIPE_TIDAK_COCOK",
        "Butir bukan tipe Pilihan Ganda.",
        400,
      );
    }
    const opsi = parseJsonAman<OpsiPgItem[]>(bRow.opsi_json, []);
    if (!opsi.some((o) => o.kunci === input.kunciPg?.jawaban)) {
      throw new UjianError(
        "KUNCI_TIDAK_ADA_DI_OPSI",
        "Kunci PG tidak sesuai dengan opsi yang tersedia.",
        400,
      );
    }
    kunciJsonBaru = JSON.stringify(input.kunciPg);
  } else if (input.kunciIsianAngka) {
    if (tipe !== "isian_angka") {
      throw new UjianError(
        "TIPE_TIDAK_COCOK",
        "Butir bukan tipe Isian Angka.",
        400,
      );
    }
    kunciJsonBaru = JSON.stringify(input.kunciIsianAngka);
  } else if (input.kunciIsianSingkat) {
    if (tipe !== "isian_singkat") {
      throw new UjianError(
        "TIPE_TIDAK_COCOK",
        "Butir bukan tipe Isian Singkat.",
        400,
      );
    }
    kunciJsonBaru = JSON.stringify(input.kunciIsianSingkat);
  }

  const isAnulirBaru =
    input.isAnulir !== undefined
      ? input.isAnulir
        ? 1
        : 0
      : Number(bRow.is_anulir ?? 0);

  await client.execute({
    sql: `UPDATE ujian_butir
             SET kunci_json = ?, is_anulir = ?, updated_at = datetime('now')
           WHERE id_butir = ? AND id_paket = ?;`,
    args: [kunciJsonBaru, isAnulirBaru, input.idButir, jadwal.idPaket],
  });

  const jadwalTerkaitRes = await client.execute({
    sql: `SELECT id_jadwal
            FROM ujian_jadwal
           WHERE id_paket = ? AND id_guru = ?
           LIMIT 50;`,
    args: [jadwal.idPaket, idGuru],
  });

  let jumlahPesertaDihitungUlang = 0;
  let jumlahJadwalTersinkron = 0;
  let adaSemesterTerkunci = false;

  for (const jRow of jadwalTerkaitRes.rows) {
    const idJ = String(jRow.id_jadwal);
    const pesertaRes = await client.execute({
      sql: `SELECT id_peserta
              FROM ujian_peserta
             WHERE id_jadwal = ?
               AND status_koreksi IN ('Menunggu_Uraian', 'Selesai')
             LIMIT 300;`,
      args: [idJ],
    });
    let adaSyncJadwalIni = false;
    for (const pRow of pesertaRes.rows) {
      const idP = String(pRow.id_peserta);
      const hitung = await hitungDanSimpanSkorPeserta(client, idP, {
        idButirPaksaHitungUlang: input.idButir,
      });
      jumlahPesertaDihitungUlang++;
      if (hitung.statusKoreksi === "Selesai") {
        const sync = await sinkronNilaiPesertaKeBukuNilai(client, idP);
        if (sync.tersinkron) {
          adaSyncJadwalIni = true;
        } else if (sync.alasan === PESAN_NILAI_TERKUNCI) {
          adaSemesterTerkunci = true;
        }
      }
    }
    if (adaSyncJadwalIni) jumlahJadwalTersinkron++;
  }

  return {
    jumlahPesertaDihitungUlang,
    jumlahJadwalTersinkron,
    adaSemesterTerkunci,
  };
}

// ── Pembacaan Gambar Terotorisasi (Guru & Siswa) ────────────────────────────

export type AktorGambarUjian =
  | { peran: "guru"; idGuru: string }
  | { peran: "siswa"; idSiswa: string; idRombel: string }
  | { peran: "wali"; idSiswa: string };

export async function bacaGambarUjianTerotorisasi(
  client: Client,
  aktor: AktorGambarUjian,
  idGambar: string,
): Promise<{ mimeType: string; bytes: Buffer } | null> {
  if (!idGambarUjianSah(idGambar)) return null;

  const imgRes = await client.execute({
    sql: "SELECT mime_type, data_base64, diunggah_oleh FROM ujian_gambar WHERE id_gambar = ? LIMIT 1;",
    args: [idGambar],
  });
  const img = imgRes.rows[0];
  if (!img) return null;

  const diunggahOleh = String(img.diunggah_oleh ?? "");
  let diizinkan = false;

  if (aktor.peran === "guru") {
    if (diunggahOleh === aktor.idGuru) {
      diizinkan = true;
    } else {
      const cekJawaban = await client.execute({
        sql: `SELECT EXISTS(
                SELECT 1
                  FROM ujian_jawaban uj
                  JOIN ujian_peserta ps ON ps.id_peserta = uj.id_peserta
                  JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
                 WHERE uj.id_gambar_jawaban = ?
                   AND j.id_guru = ?
              ) AS boleh;`,
        args: [idGambar, aktor.idGuru],
      });
      diizinkan = Number(cekJawaban.rows[0]?.boleh ?? 0) === 1;
    }
  } else if (aktor.peran === "siswa") {
    if (diunggahOleh === `siswa:${aktor.idSiswa}`) {
      diizinkan = true;
    } else {
      const cekSoal = await client.execute({
        sql: `SELECT EXISTS(
                SELECT 1
                  FROM ujian_butir b
                  JOIN ujian_jadwal j ON j.id_paket = b.id_paket
                  JOIN ujian_peserta ps ON ps.id_jadwal = j.id_jadwal
                 WHERE ps.id_siswa = ?
                   AND (
                     (j.id_rombel = ? AND ps.status_koreksi <> 'Belum_Mulai' AND COALESCE(ps.is_terkunci, 0) = 0)
                     OR (
                       ps.status_koreksi = 'Selesai'
                       AND j.mode_hasil = 'skor_pembahasan'
                       AND (j.status = 'Ditutup' OR datetime('now') >= j.selesai_at)
                     )
                   )
                   AND (
                     b.id_gambar_soal = ?
                     OR COALESCE(b.opsi_json, '') LIKE ?
                   )
              ) AS boleh;`,
        args: [aktor.idSiswa, aktor.idRombel, idGambar, `%${idGambar}%`],
      });
      diizinkan = Number(cekSoal.rows[0]?.boleh ?? 0) === 1;
    }
  } else {
    // Portal wali hanya boleh melihat gambar soal/opsi/jawaban pada ujian yang
    // sudah selesai dinilai, sudah ditutup, dan mengizinkan mode pembahasan.
    const cekWali = await client.execute({
      sql: `SELECT EXISTS(
              SELECT 1
                FROM ujian_peserta ps
                JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
                JOIN ujian_butir b ON b.id_paket = j.id_paket
           LEFT JOIN ujian_jawaban uj ON uj.id_peserta = ps.id_peserta AND uj.id_butir = b.id_butir
               WHERE ps.id_siswa = ?
                 AND ps.status_koreksi = 'Selesai'
                 AND j.mode_hasil = 'skor_pembahasan'
                 AND (j.status = 'Ditutup' OR datetime('now') >= j.selesai_at)
                 AND (
                   uj.id_gambar_jawaban = ?
                   OR b.id_gambar_soal = ?
                   OR COALESCE(b.opsi_json, '') LIKE ?
                 )
            ) AS boleh;`,
      args: [aktor.idSiswa, idGambar, idGambar, `%${idGambar}%`],
    });
    diizinkan = Number(cekWali.rows[0]?.boleh ?? 0) === 1;
  }

  if (!diizinkan) return null;
  const bytes = Buffer.from(String(img.data_base64 ?? ""), "base64");
  if (bytes.length === 0) return null;
  return {
    mimeType: String(img.mime_type),
    bytes,
  };
}

export async function bacaMetaVideoUjianTerotorisasi(
  client: Client,
  aktor: AktorGambarUjian,
  idVideo: string,
): Promise<{
  idVideo: string;
  mimeType: string;
  ukuranByte: number;
  jumlahPotongan: number;
} | null> {
  if (!idVideoUjianSah(idVideo)) return null;

  const vidRes = await client.execute({
    sql: `SELECT id_video, mime_type, ukuran_byte, jumlah_potongan, diunggah_oleh
            FROM ujian_video
           WHERE id_video = ?
             AND status = 'siap'
           LIMIT 1;`,
    args: [idVideo],
  });
  const vid = vidRes.rows[0];
  if (!vid) return null;

  const diunggahOleh = String(vid.diunggah_oleh ?? "");
  let diizinkan = false;

  if (aktor.peran === "guru") {
    diizinkan = diunggahOleh === aktor.idGuru;
  } else if (aktor.peran === "siswa") {
    const cekSoal = await client.execute({
      sql: `SELECT EXISTS(
              SELECT 1
                FROM ujian_butir b
                JOIN ujian_jadwal j ON j.id_paket = b.id_paket
                JOIN ujian_peserta ps ON ps.id_jadwal = j.id_jadwal
               WHERE ps.id_siswa = ?
                 AND (
                   (j.id_rombel = ? AND ps.status_koreksi <> 'Belum_Mulai' AND COALESCE(ps.is_terkunci, 0) = 0)
                   OR (
                     ps.status_koreksi = 'Selesai'
                     AND j.mode_hasil = 'skor_pembahasan'
                     AND (j.status = 'Ditutup' OR datetime('now') >= j.selesai_at)
                   )
                 )
                 AND b.id_video_soal = ?
            ) AS boleh;`,
      args: [aktor.idSiswa, aktor.idRombel, idVideo],
    });
    diizinkan = Number(cekSoal.rows[0]?.boleh ?? 0) === 1;
  } else {
    const cekWali = await client.execute({
      sql: `SELECT EXISTS(
              SELECT 1
                FROM ujian_peserta ps
                JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
                JOIN ujian_butir b ON b.id_paket = j.id_paket
               WHERE ps.id_siswa = ?
                 AND ps.status_koreksi = 'Selesai'
                 AND j.mode_hasil = 'skor_pembahasan'
                 AND (j.status = 'Ditutup' OR datetime('now') >= j.selesai_at)
                 AND b.id_video_soal = ?
            ) AS boleh;`,
      args: [aktor.idSiswa, idVideo],
    });
    diizinkan = Number(cekWali.rows[0]?.boleh ?? 0) === 1;
  }

  if (!diizinkan) return null;
  return {
    idVideo: String(vid.id_video),
    mimeType: String(vid.mime_type),
    ukuranByte: Number(vid.ukuran_byte ?? 0),
    jumlahPotongan: Number(vid.jumlah_potongan ?? 0),
  };
}

function normalisasiBlobPotongan(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return new Uint8Array(0);
}

export async function bacaPotonganRentangVideo(
  client: Client,
  idVideo: string,
  awalByte: number,
  akhirByte: number,
): Promise<Uint8Array | null> {
  if (!idVideoUjianSah(idVideo) || awalByte < 0 || akhirByte < awalByte) {
    return null;
  }

  const ukuranRes = await client.execute({
    sql: `SELECT indeks, ukuran_byte
            FROM ujian_video_chunk
           WHERE id_video = ?
        ORDER BY indeks ASC
           LIMIT 16;`,
    args: [idVideo],
  });
  if (ukuranRes.rows.length === 0) return null;

  const rentangPotongan: Array<{
    indeks: number;
    mulai: number;
    selesai: number;
  }> = [];
  let offset = 0;
  let indeksMin: number | null = null;
  let indeksMax: number | null = null;

  for (const row of ukuranRes.rows) {
    const indeks = Number(row.indeks ?? 0);
    const panjang = Number(row.ukuran_byte ?? 0);
    const mulai = offset;
    const selesai = offset + panjang - 1;
    offset += panjang;
    if (selesai >= awalByte && mulai <= akhirByte) {
      rentangPotongan.push({ indeks, mulai, selesai });
      if (indeksMin === null || indeks < indeksMin) indeksMin = indeks;
      if (indeksMax === null || indeks > indeksMax) indeksMax = indeks;
    }
  }

  if (
    indeksMin === null ||
    indeksMax === null ||
    akhirByte >= offset ||
    rentangPotongan.length === 0
  ) {
    return null;
  }

  const blobRes = await client.execute({
    sql: `SELECT indeks, data_blob
            FROM ujian_video_chunk
           WHERE id_video = ?
             AND indeks >= ?
             AND indeks <= ?
        ORDER BY indeks ASC
           LIMIT 16;`,
    args: [idVideo, indeksMin, indeksMax],
  });

  const petaBlob = new Map<number, Uint8Array>();
  for (const row of blobRes.rows) {
    petaBlob.set(
      Number(row.indeks ?? 0),
      normalisasiBlobPotongan(row.data_blob),
    );
  }

  const hasil = new Uint8Array(akhirByte - awalByte + 1);
  let posHasil = 0;
  for (const info of rentangPotongan) {
    const blob = petaBlob.get(info.indeks);
    if (!blob || blob.byteLength === 0) return null;
    const potongMulai = Math.max(0, awalByte - info.mulai);
    const potongAkhir = Math.min(blob.byteLength - 1, akhirByte - info.mulai);
    const irisan = blob.subarray(potongMulai, potongAkhir + 1);
    hasil.set(irisan, posHasil);
    posHasil += irisan.byteLength;
  }

  return hasil;
}
