import type { Client } from "@libsql/client";
import { evaluasiAksesPembahasan } from "@/lib/services/ujian-pembahasan";
import {
  adalahPenilaianUjianOnline,
  type ModeHasilUjian,
  type StatusJadwalUjian,
  type StatusKoreksiPeserta,
} from "@/lib/validations/ujian-pelaksanaan";

/**
 * Nilai anak untuk portal wali — HANYA BACA, dan hanya untuk satu `id_siswa`.
 *
 * `idSiswa` selalu datang dari SESI, tidak pernah dari permintaan. Lihat
 * `bacaSesiWali` untuk alasan lengkapnya.
 */

/**
 * Apakah database sekolah ini sudah punya modul nilai.
 *
 * Dipisahkan dari `REQUIRED_TABLES` global di `schema-readiness.ts` dengan
 * sengaja: daftar itu menjaga SELURUH situs, dan menaikkannya ke v28 akan
 * mematikan landing page beserta PMB pada sekolah yang databasenya masih v27 —
 * hanya karena satu tab di portal wali belum punya tabelnya. Yang benar adalah
 * halaman itu sendiri yang mengatakan "belum tersedia".
 */
export async function modulNilaiTersedia(client: Client): Promise<boolean> {
  const hasil = await client.execute(
    `SELECT COUNT(*) AS total FROM sqlite_master
      WHERE type = 'table' AND name IN ('nilai_penilaian', 'nilai_siswa');`,
  );
  return Number(hasil.rows[0]?.total ?? 0) === 2;
}

export interface NilaiAnakItem {
  idPenilaian: string;
  namaPenilaian: string;
  jenis: string;
  namaMapel: string;
  tanggal: string;
  kkm: number;
  nilaiMaks: number;
  /** `null` berarti BELUM DINILAI, bukan nol. */
  skor: number | null;
  keterangan: string | null;
  adalahUjianOnline: boolean;
  ujianDisembunyikan?: boolean;
  ujianPembahasan: {
    idJadwal: string;
    bisaLihatPembahasan: boolean;
    menungguTutup: boolean;
  } | null;
}

export interface NilaiPerMapel {
  namaMapel: string;
  item: NilaiAnakItem[];
}

export const JENIS_EFEKTIF_SQL = `COALESCE(NULLIF(TRIM(p.id_jenis), ''), CASE p.jenis
  WHEN 'Tugas' THEN 'jns-tugas'
  WHEN 'Ulangan Harian' THEN 'jns-uh'
  WHEN 'Praktik' THEN 'jns-praktik'
  WHEN 'UTS' THEN 'jns-uts'
  WHEN 'UAS' THEN 'jns-uas' END)`;

/**
 * Nilai anak, dikelompokkan per mata pelajaran.
 *
 * Yang TIDAK ikut, dan itu disengaja:
 *
 *   * Rata-rata kelas dan peringkat. Portal ini memperlihatkan satu anak kepada
 *     walinya, bukan posisinya terhadap teman-temannya. Angka pembanding
 *     mengubah percakapan di rumah dari "bagaimana kamu belajar" menjadi
 *     "kenapa kamu kalah", dan sekolah tidak bisa menariknya kembali.
 *   * Nilai akhir dan rapor. Keduanya menuntut pembobotan yang dibekukan, dan
 *     pembobotan itu kebijakan tiap sekolah — belum ada di sistem ini.
 *
 * `nilai_siswa` tumbuh per penilaian per siswa, jadi query-nya berbatas dua
 * kali: jendela tahun ajaran + semester, dan `LIMIT`.
 */
export async function bacaNilaiAnak(
  client: Client,
  idSiswa: string,
  batas = 300,
): Promise<NilaiPerMapel[]> {
  const dukunganSkema = await client.execute(
    `SELECT
       EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'nilai_jenis') AS ada_tabel_jenis,
       EXISTS(SELECT 1 FROM pragma_table_info('nilai_penilaian') WHERE name = 'id_jenis') AS ada_kolom_jenis,
       EXISTS(SELECT 1 FROM pragma_table_info('nilai_penilaian') WHERE name = 'catatan') AS ada_kolom_catatan,
       EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ujian_jadwal') AS ada_ujian_jadwal,
       EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ujian_peserta') AS ada_ujian_peserta;`,
  );
  const barisDukungan = dukunganSkema.rows[0];
  const pakaiNilaiJenis =
    Number(barisDukungan?.ada_tabel_jenis ?? 0) === 1 &&
    Number(barisDukungan?.ada_kolom_jenis ?? 0) === 1;
  const adaKolomCatatan = Number(barisDukungan?.ada_kolom_catatan ?? 0) === 1;
  const adaUjianOnline =
    Number(barisDukungan?.ada_ujian_jadwal ?? 0) === 1 &&
    Number(barisDukungan?.ada_ujian_peserta ?? 0) === 1;

  const kolomCatatanSql = adaKolomCatatan ? "p.catatan" : "NULL AS catatan";

  const [hasil, ujianRes] = await Promise.all([
    pakaiNilaiJenis
      ? client.execute({
          sql: `SELECT p.id_penilaian, p.nama_penilaian, p.jenis,
                       COALESCE(NULLIF(TRIM(j.nama), ''), p.jenis) AS nama_jenis,
                       p.tanggal, p.kkm, p.nilai_maks, ${kolomCatatanSql},
                       COALESCE(m.nama_mapel, '') AS nama_mapel,
                       n.skor, n.keterangan
                  FROM nilai_siswa n
                  JOIN nilai_penilaian p ON p.id_penilaian = n.id_penilaian
                  LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
                  LEFT JOIN nilai_jenis j ON j.id_jenis = ${JENIS_EFEKTIF_SQL}
                 WHERE n.id_siswa = ?
              ORDER BY nama_mapel ASC, p.tanggal DESC
                 LIMIT ?;`,
          args: [idSiswa, batas],
        })
      : client.execute({
          sql: `SELECT p.id_penilaian, p.nama_penilaian, p.jenis, p.tanggal,
                       p.kkm, p.nilai_maks, ${kolomCatatanSql},
                       COALESCE(m.nama_mapel, '') AS nama_mapel,
                       n.skor, n.keterangan
                  FROM nilai_siswa n
                  JOIN nilai_penilaian p ON p.id_penilaian = n.id_penilaian
                  LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
                 WHERE n.id_siswa = ?
              ORDER BY nama_mapel ASC, p.tanggal DESC
                 LIMIT ?;`,
          args: [idSiswa, batas],
        }),
    adaUjianOnline
      ? client.execute({
          sql: `SELECT j.id_penilaian, j.id_jadwal, j.mode_hasil,
                       j.status AS status_jadwal, j.selesai_at,
                       ps.status_koreksi, datetime('now') AS server_now
                  FROM ujian_jadwal j
             LEFT JOIN ujian_peserta ps
                    ON ps.id_jadwal = j.id_jadwal AND ps.id_siswa = ?
                 WHERE j.id_penilaian IN (
                         SELECT id_penilaian FROM nilai_siswa WHERE id_siswa = ?
                       )
              ORDER BY CASE WHEN ps.status_koreksi = 'Selesai' THEN 0
                            WHEN ps.id_peserta IS NOT NULL THEN 1
                            ELSE 2 END,
                       ps.kumpul_at DESC, j.created_at DESC
                 LIMIT ?;`,
          args: [idSiswa, idSiswa, batas],
        })
      : Promise.resolve({ rows: [] }),
  ]);

  const petaUjian = new Map<
    string,
    {
      idJadwal: string;
      bisaLihatPembahasan: boolean;
      menungguTutup: boolean;
      disembunyikan: boolean;
    }
  >();

  for (const row of ujianRes.rows) {
    const idPenilaian = String(row.id_penilaian ?? "");
    if (!idPenilaian || petaUjian.has(idPenilaian)) continue;
    const modeHasil = String(row.mode_hasil ?? "skor_saja") as ModeHasilUjian;
    const akses = evaluasiAksesPembahasan({
      modeHasil,
      statusJadwal: String(row.status_jadwal ?? "Draf") as StatusJadwalUjian,
      selesaiAt: String(row.selesai_at ?? ""),
      serverNow: String(row.server_now ?? ""),
      statusKoreksi: String(
        row.status_koreksi ?? "Belum_Mulai",
      ) as StatusKoreksiPeserta,
    });
    petaUjian.set(idPenilaian, {
      idJadwal: String(row.id_jadwal),
      bisaLihatPembahasan: akses.boleh,
      menungguTutup: akses.menungguTutup,
      disembunyikan: modeHasil === "sembunyikan",
    });
  }

  const perMapel = new Map<string, NilaiAnakItem[]>();

  for (const baris of hasil.rows) {
    const idPenilaian = String(baris.id_penilaian);
    const catatan = baris.catatan ? String(baris.catatan) : null;
    const ujianInfo = petaUjian.get(idPenilaian) ?? null;
    const disembunyikan = Boolean(ujianInfo?.disembunyikan);
    const namaMapel = String(baris.nama_mapel ?? "").trim() || "Tanpa mapel";
    const item: NilaiAnakItem = {
      idPenilaian,
      namaPenilaian: String(baris.nama_penilaian ?? ""),
      jenis: String(baris.nama_jenis ?? baris.jenis ?? ""),
      namaMapel,
      tanggal: String(baris.tanggal ?? ""),
      kkm: Number(baris.kkm ?? 0),
      nilaiMaks: Number(baris.nilai_maks ?? 100),
      // `skor` dibaca apa adanya: NULL tetap null. `Number(null)` menghasilkan
      // 0, dan itulah cara paling mudah membuat anak yang belum dinilai tampak
      // mendapat nol di layar orang tuanya.
      skor: disembunyikan
        ? null
        : baris.skor === null || baris.skor === undefined
          ? null
          : Number(baris.skor),
      keterangan: String(baris.keterangan ?? "").trim() || null,
      adalahUjianOnline:
        Boolean(ujianInfo) || adalahPenilaianUjianOnline(idPenilaian, catatan),
      ujianDisembunyikan: disembunyikan,
      ujianPembahasan:
        disembunyikan || !ujianInfo
          ? null
          : {
              idJadwal: ujianInfo.idJadwal,
              bisaLihatPembahasan: ujianInfo.bisaLihatPembahasan,
              menungguTutup: ujianInfo.menungguTutup,
            },
    };

    const daftar = perMapel.get(namaMapel);
    if (daftar) daftar.push(item);
    else perMapel.set(namaMapel, [item]);
  }

  return [...perMapel.entries()].map(([namaMapel, item]) => ({
    namaMapel,
    item,
  }));
}
