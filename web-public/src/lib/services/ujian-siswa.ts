import type { Client } from "@libsql/client";
import { UjianError } from "@/lib/services/ujian-error";
import {
  cekSkemaPelaksanaanUjian,
  finalisasiPesertaUjian,
} from "@/lib/services/ujian-jadwal";
import {
  hitungHashPerangkatUjian,
  verifikasiDanIkatPerangkat,
} from "@/lib/services/ujian-keamanan";
import { evaluasiAksesPembahasan } from "@/lib/services/ujian-pembahasan";
import {
  HURUF_OPSI_PG,
  type HurufOpsiPg,
  type KunciIsianAngka,
  MAKS_BYTE_FOTO_JAWABAN_UJIAN,
  type OpsiPgItem,
  type TipeButirUjian,
  uraiGambarUjian,
} from "@/lib/validations/ujian-bank-soal";
import {
  type AksiPelanggaranUjian,
  acakUrutanDeterministik,
  idJawabanUjian,
  idPesertaUjian,
  type KebijakanRemedial,
  type KonfigurasiKeamananUjian,
  type ModeHasilUjian,
  type ModeKeamananUjian,
  normalisasiTokenRuang,
  type SimpanJawabanSiswaInput,
  type StatusJadwalUjian,
  type StatusKoreksiPeserta,
  selisihDetikUtc,
} from "@/lib/validations/ujian-pelaksanaan";

export { cekSkemaPelaksanaanUjian };

export interface JadwalUjianSiswaItem {
  idJadwal: string;
  judulPaket: string;
  namaPenilaian: string;
  namaMapel: string;
  namaJenis: string;
  namaGuru: string;
  adalahRemedial: boolean;
  kebijakanRemedial: KebijakanRemedial | null;
  mulaiAt: string;
  selesaiAt: string;
  durasiMenit: number;
  nilaiMaks: number;
  kkm: number;
  perluToken: boolean;
  modeHasil: ModeHasilUjian;
  modeKeamanan: ModeKeamananUjian;
  statusJadwal: StatusJadwalUjian;
  fase: "sedang_berlangsung" | "akan_datang" | "selesai";
  statusPeserta: StatusKoreksiPeserta;
  isTerkunci: boolean;
  batasAt: string | null;
  kumpulAt: string | null;
  skorAkhir: number | null;
  jumlahButir: number;
  bisaLihatPembahasan: boolean;
  pembahasanMenungguTutup: boolean;
}

export interface DaftarUjianSiswa {
  serverNow: string;
  sedangBerlangsung: JadwalUjianSiswaItem[];
  akanDatang: JadwalUjianSiswaItem[];
  selesai: JadwalUjianSiswaItem[];
}

export interface OpsiPgSiswa {
  labelTampil: HurufOpsiPg;
  nilai: HurufOpsiPg;
  teks: string;
  idGambar: string | null;
}

export interface ButirSoalSiswa {
  idButir: string;
  nomorTampil: number;
  tipe: TipeButirUjian;
  pertanyaanTeks: string;
  idGambarSoal: string | null;
  idVideoSoal: string | null;
  opsi: OpsiPgSiswa[] | null;
  satuan: string | null;
  izinkanFotoJawaban: boolean;
  bobotPoin: number;
}

export interface JawabanTersimpanSiswa {
  idButir: string;
  pilihanPg: string | null;
  jawabanTeks: string | null;
  idGambarJawaban: string | null;
}

export interface RuangUjianSiswaData {
  idJadwal: string;
  idPeserta: string;
  namaPenilaian: string;
  namaMapel: string;
  namaGuru: string;
  adalahRemedial: boolean;
  durasiMenit: number;
  nilaiMaks: number;
  kkm: number;
  modeHasil: ModeHasilUjian;
  serverNow: string;
  mulaiAtPeserta: string;
  batasAt: string;
  sisaDetik: number;
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
  jumlahPindahTab: number;
  keamanan: KonfigurasiKeamananUjian;
  pelanggaranEfektif: number;
  isTerkunci: boolean;
  terkunciAt: string | null;
  alasanTerkunci: string | null;
  perluIkatPerangkat: boolean;
  butir: ButirSoalSiswa[];
  jawabanTersimpan: JawabanTersimpanSiswa[];
}

function parseJsonAman<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Fallback aman bila JSON tidak valid; data asli tidak dimodifikasi.
    return fallback;
  }
}

async function sha256Hex32(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

export async function daftarUjianSiswa(
  client: Client,
  idSiswa: string,
  idRombel: string,
): Promise<DaftarUjianSiswa> {
  const [nowRes, res] = await Promise.all([
    client.execute("SELECT datetime('now') AS server_now;"),
    client.execute({
      sql: `SELECT j.id_jadwal, j.nama_penilaian, j.mulai_at, j.selesai_at,
                   j.durasi_menit, j.nilai_maks, j.kkm, j.mode_hasil, j.status,
                   j.mode_keamanan,
                   j.id_jadwal_induk, j.kebijakan_remedial,
                   CASE WHEN j.token_ruang IS NOT NULL AND TRIM(j.token_ruang) <> '' THEN 1 ELSE 0 END AS perlu_token,
                   COALESCE(pk.judul, '') AS judul_paket,
                   COALESCE(m.nama_mapel, '') AS nama_mapel,
                   COALESCE(nj.nama, j.id_jenis) AS nama_jenis,
                   COALESCE(md.nama, '') AS nama_guru,
                   (SELECT COUNT(*) FROM ujian_butir b WHERE b.id_paket = j.id_paket AND b.is_anulir = 0) AS jumlah_butir,
                   ps.status_koreksi, ps.is_terkunci, ps.batas_at, ps.kumpul_at, ps.skor_akhir,
                   induk.status_koreksi AS induk_status, induk.skor_akhir AS induk_skor
              FROM ujian_jadwal j
         LEFT JOIN ujian_paket pk ON pk.id_paket = j.id_paket
         LEFT JOIN akademik_mapel m ON m.id_mapel = j.id_mapel
         LEFT JOIN nilai_jenis nj ON nj.id_jenis = j.id_jenis
         LEFT JOIN master_data md ON md.id_unik = j.id_guru
         LEFT JOIN ujian_peserta ps ON ps.id_jadwal = j.id_jadwal AND ps.id_siswa = ?
         LEFT JOIN ujian_peserta induk ON induk.id_jadwal = j.id_jadwal_induk AND induk.id_siswa = ?
             WHERE j.id_rombel = ?
               AND j.status IN ('Terbit', 'Ditutup')
          ORDER BY j.mulai_at DESC
             LIMIT 100;`,
      args: [idSiswa, idSiswa, idRombel],
    }),
  ]);

  const serverNow = String(nowRes.rows[0]?.server_now ?? "");
  const sedangBerlangsung: JadwalUjianSiswaItem[] = [];
  const akanDatang: JadwalUjianSiswaItem[] = [];
  const selesai: JadwalUjianSiswaItem[] = [];

  for (const row of res.rows) {
    const idJadwalInduk = row.id_jadwal_induk
      ? String(row.id_jadwal_induk)
      : null;
    const kkm = Number(row.kkm ?? 75);
    const indukStatus = row.induk_status ? String(row.induk_status) : null;
    const indukSudahTuntas =
      idJadwalInduk !== null &&
      indukStatus === "Selesai" &&
      row.induk_skor !== null &&
      row.induk_skor !== undefined &&
      Number(row.induk_skor) >= kkm;
    const indukSedangMenunggu =
      idJadwalInduk !== null &&
      (indukStatus === "Mengerjakan" || indukStatus === "Menunggu_Uraian");

    const statusPeserta = (
      row.status_koreksi ? String(row.status_koreksi) : "Belum_Mulai"
    ) as StatusKoreksiPeserta;

    // Siswa yang sudah Tuntas di jadwal induk atau masih menunggu koreksi uraian
    // belum perlu/tidak boleh mengikuti remedial.
    if (
      (indukSudahTuntas || indukSedangMenunggu) &&
      statusPeserta === "Belum_Mulai"
    ) {
      continue;
    }

    const statusJadwal = String(row.status) as StatusJadwalUjian;
    const mulaiAt = String(row.mulai_at ?? "");
    const selesaiAt = String(row.selesai_at ?? "");
    const batasAt = row.batas_at ? String(row.batas_at) : null;
    const modeHasil = String(row.mode_hasil ?? "skor_saja") as ModeHasilUjian;

    const sudahSelesaiPeserta =
      statusPeserta === "Menunggu_Uraian" || statusPeserta === "Selesai";
    const lewatWaktu =
      statusJadwal === "Ditutup" ||
      serverNow >= selesaiAt ||
      (statusPeserta === "Mengerjakan" &&
        batasAt !== null &&
        serverNow > batasAt);

    let fase: JadwalUjianSiswaItem["fase"];
    if (sudahSelesaiPeserta || lewatWaktu) {
      fase = "selesai";
    } else if (serverNow < mulaiAt) {
      fase = "akan_datang";
    } else {
      fase = "sedang_berlangsung";
    }

    const tampilSkor =
      statusPeserta === "Selesai" &&
      modeHasil !== "sembunyikan" &&
      row.skor_akhir !== null &&
      row.skor_akhir !== undefined
        ? Number(row.skor_akhir)
        : null;

    const aksesPembahasan = evaluasiAksesPembahasan({
      modeHasil,
      statusJadwal,
      selesaiAt,
      serverNow,
      statusKoreksi: statusPeserta,
    });

    const item: JadwalUjianSiswaItem = {
      idJadwal: String(row.id_jadwal),
      judulPaket: String(row.judul_paket ?? ""),
      namaPenilaian: String(row.nama_penilaian ?? ""),
      namaMapel: String(row.nama_mapel ?? ""),
      namaJenis: String(row.nama_jenis ?? ""),
      namaGuru: String(row.nama_guru ?? ""),
      adalahRemedial: Boolean(idJadwalInduk),
      kebijakanRemedial: row.kebijakan_remedial
        ? (String(row.kebijakan_remedial) as KebijakanRemedial)
        : null,
      mulaiAt,
      selesaiAt,
      durasiMenit: Number(row.durasi_menit ?? 60),
      nilaiMaks: Number(row.nilai_maks ?? 100),
      kkm,
      perluToken: Number(row.perlu_token ?? 0) === 1,
      modeHasil,
      modeKeamanan: (String(row.mode_keamanan ?? "standar") === "ketat"
        ? "ketat"
        : "standar") as ModeKeamananUjian,
      statusJadwal,
      fase,
      statusPeserta,
      isTerkunci:
        statusPeserta === "Mengerjakan" && Number(row.is_terkunci ?? 0) === 1,
      batasAt,
      kumpulAt: row.kumpul_at ? String(row.kumpul_at) : null,
      skorAkhir: tampilSkor,
      jumlahButir: Number(row.jumlah_butir ?? 0),
      bisaLihatPembahasan: aksesPembahasan.boleh,
      pembahasanMenungguTutup: aksesPembahasan.menungguTutup,
    };

    if (fase === "sedang_berlangsung") sedangBerlangsung.push(item);
    else if (fase === "akan_datang") akanDatang.push(item);
    else selesai.push(item);
  }

  return { serverNow, sedangBerlangsung, akanDatang, selesai };
}

export async function mulaiUjianSiswa(
  client: Client,
  idSiswa: string,
  idRombel: string,
  idJadwal: string,
  tokenInput?: string | null,
  tokenPerangkat?: string | null,
): Promise<{ idPeserta: string; statusKoreksi: StatusKoreksiPeserta }> {
  const res = await client.execute({
    sql: `SELECT j.id_jadwal, j.id_rombel, j.status, j.mulai_at, j.selesai_at,
                 j.durasi_menit, j.token_ruang, j.id_jadwal_induk, j.kkm,
                 j.kunci_perangkat,
                 datetime('now') AS server_now,
                 ps.id_peserta, ps.status_koreksi, ps.batas_at, ps.token_perangkat_hash
            FROM ujian_jadwal j
       LEFT JOIN ujian_peserta ps ON ps.id_jadwal = j.id_jadwal AND ps.id_siswa = ?
           WHERE j.id_jadwal = ?
             AND j.id_rombel = ?
           LIMIT 1;`,
    args: [idSiswa, idJadwal, idRombel],
  });
  const row = res.rows[0];
  if (!row) {
    throw new UjianError(
      "UJIAN_TIDAK_DITEMUKAN",
      "Jadwal ujian tidak ditemukan untuk kelas Anda.",
      404,
    );
  }

  const serverNow = String(row.server_now ?? "");
  const statusJadwal = String(row.status);
  const mulaiAt = String(row.mulai_at ?? "");
  const selesaiAt = String(row.selesai_at ?? "");
  const durasiMenit = Number(row.durasi_menit ?? 60);
  const kunciPerangkat = Number(row.kunci_perangkat ?? 0) === 1;

  if (row.id_peserta) {
    const idPeserta = String(row.id_peserta);
    const statusPeserta = String(row.status_koreksi) as StatusKoreksiPeserta;
    const batasAt = row.batas_at ? String(row.batas_at) : null;
    if (
      statusPeserta === "Mengerjakan" &&
      (statusJadwal === "Ditutup" ||
        serverNow >= selesaiAt ||
        (batasAt !== null && serverNow > batasAt))
    ) {
      const fin = await finalisasiPesertaUjian(client, idPeserta);
      return { idPeserta, statusKoreksi: fin.statusKoreksi };
    }
    if (statusPeserta === "Mengerjakan") {
      await verifikasiDanIkatPerangkat(client, {
        idPeserta,
        idJadwal,
        kunciPerangkat,
        tokenHashDb: row.token_perangkat_hash
          ? String(row.token_perangkat_hash)
          : null,
        tokenPerangkat,
        izinkanKlaimBaru: true,
      });
    }
    if (statusPeserta !== "Belum_Mulai") {
      return { idPeserta, statusKoreksi: statusPeserta };
    }
  }

  if (statusJadwal !== "Terbit") {
    throw new UjianError(
      "UJIAN_BELUM_TERBIT",
      "Ujian ini belum dibuka atau sudah ditutup oleh guru.",
      403,
    );
  }
  if (serverNow < mulaiAt) {
    throw new UjianError(
      "UJIAN_BELUM_DIMULAI",
      "Waktu mulai ujian belum tiba.",
      403,
    );
  }
  if (serverNow >= selesaiAt) {
    throw new UjianError(
      "UJIAN_SUDAH_BERAKHIR",
      "Jendela waktu pengerjaan ujian sudah berakhir.",
      403,
    );
  }

  if (row.id_jadwal_induk) {
    const indukRes = await client.execute({
      sql: `SELECT status_koreksi, skor_akhir
              FROM ujian_peserta
             WHERE id_jadwal = ? AND id_siswa = ?
             LIMIT 1;`,
      args: [String(row.id_jadwal_induk), idSiswa],
    });
    const induk = indukRes.rows[0];
    if (
      induk &&
      (String(induk.status_koreksi) === "Mengerjakan" ||
        String(induk.status_koreksi) === "Menunggu_Uraian")
    ) {
      throw new UjianError(
        "MENUNGGU_KOREKSI_INDUK",
        "Hasil ujian utama Anda masih menunggu koreksi uraian dari guru. Remedial hanya tersedia bila nilai ujian utama belum mencapai KKTP.",
        403,
      );
    }
    if (
      induk &&
      String(induk.status_koreksi) === "Selesai" &&
      induk.skor_akhir !== null &&
      induk.skor_akhir !== undefined &&
      Number(induk.skor_akhir) >= Number(row.kkm ?? 75)
    ) {
      throw new UjianError(
        "SUDAH_TUNTAS",
        "Anda sudah mencapai KKTP pada ujian utama sehingga tidak perlu mengikuti remedial.",
        403,
      );
    }
  }

  const tokenWajib = row.token_ruang ? String(row.token_ruang).trim() : null;
  if (tokenWajib) {
    const tokenBersih = normalisasiTokenRuang(tokenInput);
    if (!tokenBersih || tokenBersih !== tokenWajib) {
      throw new UjianError(
        "TOKEN_SALAH",
        "Token ruang tidak sesuai. Periksa kembali token dari guru/pengawas.",
        403,
      );
    }
  }

  const idPeserta = idPesertaUjian(idJadwal, idSiswa);
  const tokenHash =
    kunciPerangkat && tokenPerangkat
      ? await hitungHashPerangkatUjian(tokenPerangkat, idPeserta)
      : null;

  await client.execute({
    sql: `INSERT INTO ujian_peserta (
            id_peserta, id_jadwal, id_siswa, mulai_at, batas_at,
            jumlah_pindah_tab, status_koreksi, token_perangkat_hash, updated_at
          ) VALUES (
            ?, ?, ?, datetime('now'),
            CASE
              WHEN datetime('now', '+' || ? || ' minutes') < ?
              THEN datetime('now', '+' || ? || ' minutes')
              ELSE ?
            END,
            0, 'Mengerjakan', ?, datetime('now')
          )
          ON CONFLICT(id_peserta) DO NOTHING;`,
    args: [
      idPeserta,
      idJadwal,
      idSiswa,
      durasiMenit,
      selesaiAt,
      durasiMenit,
      selesaiAt,
      tokenHash,
    ],
  });

  return { idPeserta, statusKoreksi: "Mengerjakan" };
}

export async function muatRuangUjianSiswa(
  client: Client,
  idSiswa: string,
  idRombel: string,
  idJadwal: string,
  tokenPerangkat?: string | null,
): Promise<RuangUjianSiswaData> {
  const res = await client.execute({
    sql: `SELECT j.id_jadwal, j.id_paket, j.nama_penilaian, j.durasi_menit,
                 j.nilai_maks, j.kkm, j.acak_soal, j.acak_opsi, j.mode_hasil,
                 j.status, j.selesai_at, j.id_jadwal_induk,
                 j.mode_keamanan, j.batas_pelanggaran, j.aksi_pelanggaran,
                 j.wajib_fullscreen, j.kunci_perangkat, j.blokir_salin_tempel, j.watermark_layar,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(md.nama, '') AS nama_guru,
                 datetime('now') AS server_now,
                 ps.id_peserta, ps.mulai_at, ps.batas_at, ps.jumlah_pindah_tab,
                 ps.pelanggaran_efektif, ps.is_terkunci, ps.terkunci_at, ps.alasan_terkunci,
                 ps.token_perangkat_hash,
                 ps.status_koreksi, ps.skor_akhir
            FROM ujian_jadwal j
       LEFT JOIN akademik_mapel m ON m.id_mapel = j.id_mapel
       LEFT JOIN master_data md ON md.id_unik = j.id_guru
       LEFT JOIN ujian_peserta ps ON ps.id_jadwal = j.id_jadwal AND ps.id_siswa = ?
           WHERE j.id_jadwal = ?
             AND j.id_rombel = ?
           LIMIT 1;`,
    args: [idSiswa, idJadwal, idRombel],
  });
  const row = res.rows[0];
  if (!row || !row.id_peserta || String(row.status_koreksi) === "Belum_Mulai") {
    throw new UjianError(
      "BELUM_MULAI",
      "Silakan mulai ujian terlebih dahulu dari halaman daftar ujian.",
      403,
    );
  }

  const idPeserta = String(row.id_peserta);
  let statusKoreksi = String(row.status_koreksi) as StatusKoreksiPeserta;
  let skorAkhir =
    row.skor_akhir === null || row.skor_akhir === undefined
      ? null
      : Number(row.skor_akhir);
  const serverNow = String(row.server_now ?? "");
  const batasAt = String(row.batas_at ?? row.selesai_at ?? "");

  const keamanan: KonfigurasiKeamananUjian = {
    modeKeamanan: (String(row.mode_keamanan ?? "standar") === "ketat"
      ? "ketat"
      : "standar") as ModeKeamananUjian,
    batasPelanggaran: Number(row.batas_pelanggaran ?? 3),
    aksiPelanggaran: String(
      row.aksi_pelanggaran ?? "peringatan",
    ) as AksiPelanggaranUjian,
    wajibFullscreen: Number(row.wajib_fullscreen ?? 0) === 1,
    kunciPerangkat: Number(row.kunci_perangkat ?? 0) === 1,
    blokirSalinTempel: Number(row.blokir_salin_tempel ?? 0) === 1,
    watermarkLayar: Number(row.watermark_layar ?? 0) === 1,
  };

  if (
    statusKoreksi === "Mengerjakan" &&
    (String(row.status) === "Ditutup" || serverNow > batasAt)
  ) {
    const fin = await finalisasiPesertaUjian(client, idPeserta);
    statusKoreksi = fin.statusKoreksi;
    skorAkhir = fin.skorAkhir;
  }

  let perluIkatPerangkat = false;
  if (statusKoreksi === "Mengerjakan") {
    const cekPerangkat = await verifikasiDanIkatPerangkat(client, {
      idPeserta,
      idJadwal,
      kunciPerangkat: keamanan.kunciPerangkat,
      tokenHashDb: row.token_perangkat_hash
        ? String(row.token_perangkat_hash)
        : null,
      tokenPerangkat,
      izinkanKlaimBaru: Boolean(tokenPerangkat),
    });
    perluIkatPerangkat = cekPerangkat.perluIkatPerangkat;
  }

  const isTerkunci =
    statusKoreksi === "Mengerjakan" && Number(row.is_terkunci ?? 0) === 1;
  const modeHasil = String(row.mode_hasil ?? "skor_saja") as ModeHasilUjian;
  const sisaDetik =
    statusKoreksi === "Mengerjakan" ? selisihDetikUtc(serverNow, batasAt) : 0;

  if (statusKoreksi === "Mengerjakan" && (isTerkunci || perluIkatPerangkat)) {
    return {
      idJadwal,
      idPeserta,
      namaPenilaian: String(row.nama_penilaian ?? ""),
      namaMapel: String(row.nama_mapel ?? ""),
      namaGuru: String(row.nama_guru ?? ""),
      adalahRemedial: Boolean(row.id_jadwal_induk),
      durasiMenit: Number(row.durasi_menit ?? 60),
      nilaiMaks: Number(row.nilai_maks ?? 100),
      kkm: Number(row.kkm ?? 75),
      modeHasil,
      serverNow,
      mulaiAtPeserta: String(row.mulai_at ?? ""),
      batasAt,
      sisaDetik,
      statusKoreksi,
      skorAkhir: null,
      jumlahPindahTab: Number(row.jumlah_pindah_tab ?? 0),
      keamanan,
      pelanggaranEfektif: Number(row.pelanggaran_efektif ?? 0),
      isTerkunci,
      terkunciAt: row.terkunci_at ? String(row.terkunci_at) : null,
      alasanTerkunci: row.alasan_terkunci ? String(row.alasan_terkunci) : null,
      perluIkatPerangkat,
      butir: [],
      jawabanTersimpan: [],
    };
  }

  const [butirRes, jawabanRes] = await Promise.all([
    client.execute({
      sql: `SELECT id_butir, urutan, tipe, pertanyaan_teks, id_gambar_soal,
                   id_video_soal, opsi_json, kunci_json, bobot_poin, izinkan_foto_jawaban
              FROM ujian_butir
             WHERE id_paket = ?
               AND is_anulir = 0
          ORDER BY urutan ASC, created_at ASC
             LIMIT 300;`,
      args: [String(row.id_paket)],
    }),
    client.execute({
      sql: `SELECT id_butir, jawaban_json, id_gambar_jawaban
              FROM ujian_jawaban
             WHERE id_peserta = ?
             LIMIT 300;`,
      args: [idPeserta],
    }),
  ]);

  const acakSoal = Number(row.acak_soal ?? 1) === 1;
  const acakOpsi = Number(row.acak_opsi ?? 1) === 1;
  const rowsTerurut = acakSoal
    ? await acakUrutanDeterministik(
        butirRes.rows,
        `${idJadwal}:${idSiswa}`,
        (b) => String(b.id_butir),
      )
    : [...butirRes.rows];

  const butir: ButirSoalSiswa[] = [];
  for (let i = 0; i < rowsTerurut.length; i++) {
    const b = rowsTerurut[i];
    if (!b) continue;
    const idButir = String(b.id_butir);
    const tipe = String(b.tipe) as TipeButirUjian;

    let opsiSiswa: OpsiPgSiswa[] | null = null;
    if (tipe === "pg") {
      const opsiAsli = parseJsonAman<OpsiPgItem[]>(b.opsi_json, []);
      const opsiUrut = acakOpsi
        ? await acakUrutanDeterministik(
            opsiAsli,
            `${idJadwal}:${idSiswa}:${idButir}`,
            (o) => o.kunci,
          )
        : opsiAsli;
      opsiSiswa = opsiUrut.map((o, idx) => ({
        labelTampil: HURUF_OPSI_PG[idx] ?? "A",
        nilai: o.kunci,
        teks: o.teks,
        idGambar: o.idGambar ?? null,
      }));
    }

    let satuan: string | null = null;
    if (tipe === "isian_angka") {
      const kunci = parseJsonAman<Partial<KunciIsianAngka>>(b.kunci_json, {});
      satuan =
        typeof kunci.satuan === "string" && kunci.satuan.trim()
          ? kunci.satuan.trim()
          : null;
    }

    butir.push({
      idButir,
      nomorTampil: i + 1,
      tipe,
      pertanyaanTeks: String(b.pertanyaan_teks ?? ""),
      idGambarSoal: b.id_gambar_soal ? String(b.id_gambar_soal) : null,
      idVideoSoal: b.id_video_soal ? String(b.id_video_soal) : null,
      opsi: opsiSiswa,
      satuan,
      izinkanFotoJawaban: Number(b.izinkan_foto_jawaban ?? 0) === 1,
      bobotPoin: Number(b.bobot_poin ?? 1),
    });
  }

  const jawabanTersimpan: JawabanTersimpanSiswa[] = jawabanRes.rows.map(
    (jRow) => {
      const json = parseJsonAman<Record<string, unknown>>(
        jRow.jawaban_json,
        {},
      );
      return {
        idButir: String(jRow.id_butir),
        pilihanPg: typeof json.pilihanPg === "string" ? json.pilihanPg : null,
        jawabanTeks:
          typeof json.jawabanTeks === "string" ? json.jawabanTeks : null,
        idGambarJawaban: jRow.id_gambar_jawaban
          ? String(jRow.id_gambar_jawaban)
          : null,
      };
    },
  );

  return {
    idJadwal,
    idPeserta,
    namaPenilaian: String(row.nama_penilaian ?? ""),
    namaMapel: String(row.nama_mapel ?? ""),
    namaGuru: String(row.nama_guru ?? ""),
    adalahRemedial: Boolean(row.id_jadwal_induk),
    durasiMenit: Number(row.durasi_menit ?? 60),
    nilaiMaks: Number(row.nilai_maks ?? 100),
    kkm: Number(row.kkm ?? 75),
    modeHasil,
    serverNow,
    mulaiAtPeserta: String(row.mulai_at ?? ""),
    batasAt,
    sisaDetik,
    statusKoreksi,
    skorAkhir:
      statusKoreksi === "Selesai" && modeHasil !== "sembunyikan"
        ? skorAkhir
        : null,
    jumlahPindahTab: Number(row.jumlah_pindah_tab ?? 0),
    keamanan,
    pelanggaranEfektif: Number(row.pelanggaran_efektif ?? 0),
    isTerkunci,
    terkunciAt: row.terkunci_at ? String(row.terkunci_at) : null,
    alasanTerkunci: row.alasan_terkunci ? String(row.alasan_terkunci) : null,
    perluIkatPerangkat,
    butir,
    jawabanTersimpan,
  };
}

export async function simpanJawabanSiswa(
  client: Client,
  idSiswa: string,
  idRombel: string,
  idJadwal: string,
  input: SimpanJawabanSiswaInput,
  tokenPerangkat?: string | null,
): Promise<{
  tersimpan: number;
  sudahSelesai: boolean;
  statusKoreksi: StatusKoreksiPeserta;
}> {
  const res = await client.execute({
    sql: `SELECT ps.id_peserta, ps.status_koreksi, ps.batas_at,
                 ps.is_terkunci, ps.token_perangkat_hash,
                 j.id_paket, j.status, j.kunci_perangkat,
                 CASE WHEN datetime('now') <= datetime(ps.batas_at, '+15 seconds') THEN 1 ELSE 0 END AS masih_dalam_batas
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
           WHERE ps.id_jadwal = ? AND ps.id_siswa = ? AND j.id_rombel = ?
           LIMIT 1;`,
    args: [idJadwal, idSiswa, idRombel],
  });
  const row = res.rows[0];
  if (!row) {
    throw new UjianError("BELUM_MULAI", "Sesi ujian tidak ditemukan.", 403);
  }

  const idPeserta = String(row.id_peserta);
  await verifikasiDanIkatPerangkat(client, {
    idPeserta,
    idJadwal,
    kunciPerangkat: Number(row.kunci_perangkat ?? 0) === 1,
    tokenHashDb: row.token_perangkat_hash
      ? String(row.token_perangkat_hash)
      : null,
    tokenPerangkat,
    izinkanKlaimBaru: false,
  });

  const statusKoreksi = String(row.status_koreksi) as StatusKoreksiPeserta;
  if (statusKoreksi !== "Mengerjakan") {
    return { tersimpan: 0, sudahSelesai: true, statusKoreksi };
  }
  if (Number(row.is_terkunci ?? 0) === 1) {
    throw new UjianError(
      "UJIAN_TERKUNCI",
      "Ujian Anda sedang dikunci karena pelanggaran. Minta pengawas membuka kunci.",
      423,
    );
  }

  if (
    String(row.status) === "Ditutup" ||
    Number(row.masih_dalam_batas ?? 0) !== 1
  ) {
    const fin = await finalisasiPesertaUjian(client, idPeserta);
    return {
      tersimpan: 0,
      sudahSelesai: true,
      statusKoreksi: fin.statusKoreksi,
    };
  }

  const butirRes = await client.execute({
    sql: "SELECT id_butir, tipe, izinkan_foto_jawaban FROM ujian_butir WHERE id_paket = ? LIMIT 300;",
    args: [String(row.id_paket)],
  });
  const petaButir = new Map<string, { tipe: string; izinkanFoto: boolean }>();
  for (const b of butirRes.rows) {
    petaButir.set(String(b.id_butir), {
      tipe: String(b.tipe),
      izinkanFoto: Number(b.izinkan_foto_jawaban ?? 0) === 1,
    });
  }

  for (const item of input.items) {
    const info = petaButir.get(item.idButir);
    if (!info) {
      throw new UjianError(
        "BUTIR_TIDAK_SAH",
        "Butir soal tidak termasuk dalam paket ujian ini.",
        400,
      );
    }
    if (item.idGambarJawaban) {
      if (info.tipe !== "uraian" || !info.izinkanFoto) {
        throw new UjianError(
          "FOTO_TIDAK_DIIZINKAN",
          "Soal ini tidak mengizinkan unggahan foto jawaban.",
          400,
        );
      }
      const cekImg = await client.execute({
        sql: "SELECT 1 FROM ujian_gambar WHERE id_gambar = ? AND diunggah_oleh = ? LIMIT 1;",
        args: [item.idGambarJawaban, `siswa:${idSiswa}`],
      });
      if (!cekImg.rows[0]) {
        throw new UjianError(
          "GAMBAR_TIDAK_DITEMUKAN",
          "Foto jawaban tidak ditemukan atau bukan milik Anda.",
          403,
        );
      }
    }
  }

  const tx = await client.transaction("write");
  try {
    const cekTx = await tx.execute({
      sql: "SELECT status_koreksi, is_terkunci FROM ujian_peserta WHERE id_peserta = ? LIMIT 1;",
      args: [idPeserta],
    });
    const statusTx = String(
      cekTx.rows[0]?.status_koreksi ?? "",
    ) as StatusKoreksiPeserta;
    if (statusTx !== "Mengerjakan") {
      await tx.rollback();
      return {
        tersimpan: 0,
        sudahSelesai: true,
        statusKoreksi: statusTx || "Selesai",
      };
    }
    if (Number(cekTx.rows[0]?.is_terkunci ?? 0) === 1) {
      await tx.rollback();
      throw new UjianError(
        "UJIAN_TERKUNCI",
        "Ujian Anda sedang dikunci karena pelanggaran. Minta pengawas membuka kunci.",
        423,
      );
    }
    for (const item of input.items) {
      const idJawaban = idJawabanUjian(idPeserta, item.idButir);
      const jawabanJson = JSON.stringify({
        pilihanPg: item.pilihanPg ?? null,
        jawabanTeks: item.jawabanTeks ?? null,
      });
      await tx.execute({
        sql: `INSERT INTO ujian_jawaban (
                id_jawaban, id_peserta, id_butir, jawaban_json,
                id_gambar_jawaban, updated_at
              ) VALUES (?, ?, ?, ?, ?, datetime('now'))
              ON CONFLICT(id_jawaban) DO UPDATE SET
                jawaban_json = excluded.jawaban_json,
                id_gambar_jawaban = COALESCE(excluded.id_gambar_jawaban, ujian_jawaban.id_gambar_jawaban),
                updated_at = datetime('now');`,
        args: [
          idJawaban,
          idPeserta,
          item.idButir,
          jawabanJson,
          item.idGambarJawaban ?? null,
        ],
      });
    }

    if ((input.tambahPindahTab ?? 0) > 0) {
      await tx.execute({
        sql: `UPDATE ujian_peserta
                 SET jumlah_pindah_tab = jumlah_pindah_tab + ?,
                     updated_at = datetime('now')
               WHERE id_peserta = ?;`,
        args: [input.tambahPindahTab ?? 0, idPeserta],
      });
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return {
    tersimpan: input.items.length,
    sudahSelesai: false,
    statusKoreksi: "Mengerjakan",
  };
}

export async function simpanGambarJawabanSiswa(
  client: Client,
  idSiswa: string,
  idRombel: string,
  idJadwal: string,
  idButir: string,
  dataUrl: string,
  tokenPerangkat?: string | null,
): Promise<{ idGambar: string; url: string }> {
  const res = await client.execute({
    sql: `SELECT ps.id_peserta, ps.status_koreksi, ps.batas_at,
                 ps.is_terkunci, ps.token_perangkat_hash,
                 j.status AS status_jadwal, j.kunci_perangkat,
                 datetime('now') AS server_now,
                 b.tipe, b.izinkan_foto_jawaban
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
            JOIN ujian_butir b ON b.id_paket = j.id_paket AND b.id_butir = ?
           WHERE ps.id_jadwal = ? AND ps.id_siswa = ? AND j.id_rombel = ?
           LIMIT 1;`,
    args: [idButir, idJadwal, idSiswa, idRombel],
  });
  const row = res.rows[0];
  if (!row || String(row.status_koreksi) !== "Mengerjakan") {
    throw new UjianError(
      "SESI_TIDAK_AKTIF",
      "Foto jawaban hanya dapat diunggah saat ujian sedang berlangsung.",
      403,
    );
  }
  await verifikasiDanIkatPerangkat(client, {
    idPeserta: String(row.id_peserta),
    idJadwal,
    kunciPerangkat: Number(row.kunci_perangkat ?? 0) === 1,
    tokenHashDb: row.token_perangkat_hash
      ? String(row.token_perangkat_hash)
      : null,
    tokenPerangkat,
    izinkanKlaimBaru: false,
  });
  if (Number(row.is_terkunci ?? 0) === 1) {
    throw new UjianError(
      "UJIAN_TERKUNCI",
      "Ujian Anda sedang dikunci karena pelanggaran. Minta pengawas membuka kunci.",
      423,
    );
  }
  if (String(row.status_jadwal) === "Ditutup") {
    throw new UjianError(
      "UJIAN_DITUTUP",
      "Ujian sudah ditutup oleh guru.",
      403,
    );
  }
  if (row.batas_at && String(row.server_now) > String(row.batas_at)) {
    throw new UjianError(
      "WAKTU_HABIS",
      "Waktu pengerjaan ujian telah habis.",
      403,
    );
  }
  if (
    String(row.tipe) !== "uraian" ||
    Number(row.izinkan_foto_jawaban ?? 0) !== 1
  ) {
    throw new UjianError(
      "FOTO_TIDAK_DIIZINKAN",
      "Butir soal ini tidak mengizinkan unggahan foto jawaban.",
      400,
    );
  }

  const hasil = uraiGambarUjian(
    dataUrl,
    (b64) => Uint8Array.from(Buffer.from(b64, "base64")),
    MAKS_BYTE_FOTO_JAWABAN_UJIAN,
  );
  if (!hasil.ok) {
    throw new UjianError("GAMBAR_TIDAK_SAH", hasil.pesan, 400);
  }

  const pengunggah = `siswa:${idSiswa}`;
  const prefix = new TextEncoder().encode(`${pengunggah}:`);
  const rawBytes = Uint8Array.from(Buffer.from(hasil.base64, "base64"));
  const gabungan = new Uint8Array(prefix.length + rawBytes.length);
  gabungan.set(prefix, 0);
  gabungan.set(rawBytes, prefix.length);
  const idGambar = await sha256Hex32(gabungan);

  const idPeserta = String(row.id_peserta);
  const idJawaban = idJawabanUjian(idPeserta, idButir);

  const tx = await client.transaction("write");
  try {
    const cekTx = await tx.execute({
      sql: "SELECT status_koreksi, is_terkunci FROM ujian_peserta WHERE id_peserta = ? LIMIT 1;",
      args: [idPeserta],
    });
    if (String(cekTx.rows[0]?.status_koreksi ?? "") !== "Mengerjakan") {
      await tx.rollback();
      throw new UjianError(
        "SESI_TIDAK_AKTIF",
        "Foto jawaban hanya dapat diunggah saat ujian sedang berlangsung.",
        403,
      );
    }
    if (Number(cekTx.rows[0]?.is_terkunci ?? 0) === 1) {
      await tx.rollback();
      throw new UjianError(
        "UJIAN_TERKUNCI",
        "Ujian Anda sedang dikunci karena pelanggaran. Minta pengawas membuka kunci.",
        423,
      );
    }
    await tx.execute({
      sql: `INSERT OR IGNORE INTO ujian_gambar (
              id_gambar, mime_type, ukuran_byte, data_base64, diunggah_oleh, created_at
            ) VALUES (?, ?, ?, ?, ?, datetime('now'));`,
      args: [
        idGambar,
        hasil.mimeType,
        hasil.ukuranByte,
        hasil.base64,
        pengunggah,
      ],
    });
    await tx.execute({
      sql: `INSERT INTO ujian_jawaban (
              id_jawaban, id_peserta, id_butir, jawaban_json, id_gambar_jawaban, updated_at
            ) VALUES (?, ?, ?, '{}', ?, datetime('now'))
            ON CONFLICT(id_jawaban) DO UPDATE SET
              id_gambar_jawaban = excluded.id_gambar_jawaban,
              updated_at = datetime('now');`,
      args: [idJawaban, idPeserta, idButir, idGambar],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return { idGambar, url: `/api/ujian/gambar/${idGambar}` };
}

export async function kumpulUjianSiswa(
  client: Client,
  idSiswa: string,
  idRombel: string,
  idJadwal: string,
  tambahPindahTab = 0,
  tokenPerangkat?: string | null,
): Promise<{
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
  modeHasil: ModeHasilUjian;
}> {
  const res = await client.execute({
    sql: `SELECT ps.id_peserta, ps.status_koreksi, ps.skor_akhir,
                 ps.is_terkunci, ps.token_perangkat_hash,
                 j.mode_hasil, j.kunci_perangkat
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
           WHERE ps.id_jadwal = ? AND ps.id_siswa = ? AND j.id_rombel = ?
           LIMIT 1;`,
    args: [idJadwal, idSiswa, idRombel],
  });
  const row = res.rows[0];
  if (!row) {
    throw new UjianError("BELUM_MULAI", "Sesi ujian tidak ditemukan.", 403);
  }

  const idPeserta = String(row.id_peserta);
  await verifikasiDanIkatPerangkat(client, {
    idPeserta,
    idJadwal,
    kunciPerangkat: Number(row.kunci_perangkat ?? 0) === 1,
    tokenHashDb: row.token_perangkat_hash
      ? String(row.token_perangkat_hash)
      : null,
    tokenPerangkat,
    izinkanKlaimBaru: false,
  });

  const modeHasil = String(row.mode_hasil ?? "skor_saja") as ModeHasilUjian;
  const statusLama = String(row.status_koreksi) as StatusKoreksiPeserta;

  if (statusLama !== "Mengerjakan") {
    const skor =
      statusLama === "Selesai" &&
      modeHasil !== "sembunyikan" &&
      row.skor_akhir !== null &&
      row.skor_akhir !== undefined
        ? Number(row.skor_akhir)
        : null;
    return { statusKoreksi: statusLama, skorAkhir: skor, modeHasil };
  }
  if (Number(row.is_terkunci ?? 0) === 1) {
    throw new UjianError(
      "UJIAN_TERKUNCI",
      "Ujian Anda sedang dikunci karena pelanggaran. Minta pengawas membuka kunci.",
      423,
    );
  }

  if (tambahPindahTab > 0) {
    await client.execute({
      sql: "UPDATE ujian_peserta SET jumlah_pindah_tab = jumlah_pindah_tab + ? WHERE id_peserta = ?;",
      args: [tambahPindahTab, idPeserta],
    });
  }

  const fin = await finalisasiPesertaUjian(client, idPeserta);
  return {
    statusKoreksi: fin.statusKoreksi,
    skorAkhir:
      fin.statusKoreksi === "Selesai" && modeHasil !== "sembunyikan"
        ? fin.skorAkhir
        : null,
    modeHasil,
  };
}

export interface RiwayatUjianSiswaItem {
  idJadwal: string;
  namaPenilaian: string;
  namaMapel: string;
  namaJenis: string;
  adalahRemedial: boolean;
  kumpulAt: string | null;
  nilaiMaks: number;
  kkm: number;
  modeHasil: ModeHasilUjian;
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
  bisaLihatPembahasan: boolean;
  pembahasanMenungguTutup: boolean;
}

export async function daftarRiwayatUjianSiswa(
  client: Client,
  idSiswa: string,
): Promise<RiwayatUjianSiswaItem[]> {
  const res = await client.execute({
    sql: `SELECT j.id_jadwal, j.nama_penilaian, j.nilai_maks, j.kkm,
                 j.mode_hasil, j.status AS status_jadwal, j.selesai_at,
                 j.id_jadwal_induk,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(nj.nama, j.id_jenis) AS nama_jenis,
                 ps.kumpul_at, ps.status_koreksi, ps.skor_akhir,
                 datetime('now') AS server_now
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
       LEFT JOIN akademik_mapel m ON m.id_mapel = j.id_mapel
       LEFT JOIN nilai_jenis nj ON nj.id_jenis = j.id_jenis
           WHERE ps.id_siswa = ?
             AND ps.status_koreksi IN ('Menunggu_Uraian', 'Selesai')
        ORDER BY ps.kumpul_at DESC, ps.updated_at DESC
           LIMIT 100;`,
    args: [idSiswa],
  });

  return res.rows.map((row) => {
    const modeHasil = String(row.mode_hasil ?? "skor_saja") as ModeHasilUjian;
    const statusKoreksi = String(row.status_koreksi) as StatusKoreksiPeserta;
    const statusJadwal = String(
      row.status_jadwal ?? "Draf",
    ) as StatusJadwalUjian;
    const selesaiAt = String(row.selesai_at ?? "");
    const serverNow = String(row.server_now ?? "");
    const aksesPembahasan = evaluasiAksesPembahasan({
      modeHasil,
      statusJadwal,
      selesaiAt,
      serverNow,
      statusKoreksi,
    });
    const skor =
      statusKoreksi === "Selesai" &&
      modeHasil !== "sembunyikan" &&
      row.skor_akhir !== null &&
      row.skor_akhir !== undefined
        ? Number(row.skor_akhir)
        : null;
    return {
      idJadwal: String(row.id_jadwal),
      namaPenilaian: String(row.nama_penilaian ?? ""),
      namaMapel: String(row.nama_mapel ?? ""),
      namaJenis: String(row.nama_jenis ?? ""),
      adalahRemedial: Boolean(row.id_jadwal_induk),
      kumpulAt: row.kumpul_at ? String(row.kumpul_at) : null,
      nilaiMaks: Number(row.nilai_maks ?? 100),
      kkm: Number(row.kkm ?? 75),
      modeHasil,
      statusKoreksi,
      skorAkhir: skor,
      bisaLihatPembahasan: aksesPembahasan.boleh,
      pembahasanMenungguTutup: aksesPembahasan.menungguTutup,
    };
  });
}
