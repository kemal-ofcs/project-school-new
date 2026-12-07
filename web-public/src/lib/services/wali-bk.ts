import type { Client } from "@libsql/client";

/**
 * Ringkasan & riwayat Bimbingan Konseling (BK) anak untuk Portal Wali: HANYA BACA,
 * dan hanya untuk satu `id_siswa` yang datang dari SESI.
 *
 * Demi kode etik konseling dan privasi siswa lain, kolom `kronologi` dan
 * `catatan_konseling` internal TIDAK PERNAH di-SELECT ataupun dikembalikan ke
 * Portal Wali.
 */

export const PORTAL_WALI_BK_KEY = "portal_wali_bk";

const TABEL_BK = ["bk_kasus", "bk_sesi"];

export interface SesiBkAnak {
  idSesi: string;
  tanggal: string;
  konselor: string;
  tindakLanjut: string | null;
}

export interface KasusBkAnak {
  idKasus: string;
  idTahunAjaran: string;
  namaTahun: string;
  semester: string | null;
  tanggal: string;
  kategori: string;
  ringkasan: string;
  status: string;
  konselor: string[];
  sesi: SesiBkAnak[];
}

export interface RingkasanBk {
  namaTahunAktif: string | null;
  totalKasus: number;
  totalSesi: number;
  kasusBerjalan: number;
  perKategori: {
    kedisiplinan: number;
    akademik: number;
    kehadiran: number;
    sosial: number;
  };
  perStatus: {
    terbuka: number;
    dalamBimbingan: number;
    selesai: number;
  };
}

export interface BkAnakData {
  ringkasan: RingkasanBk;
  kasusAktif: KasusBkAnak[];
  kasusRiwayat: KasusBkAnak[];
}

export interface RingkasanBkSingkat {
  namaTahunAktif: string | null;
  totalKasus: number;
  totalSesi: number;
  kasusBerjalan: number;
}

export function labelKategoriBk(kategori: string): string {
  switch (kategori) {
    case "kedisiplinan":
      return "Kedisiplinan";
    case "akademik":
      return "Akademik";
    case "kehadiran":
      return "Kehadiran";
    case "sosial":
      return "Sosial";
    default:
      return kategori;
  }
}

export async function portalBkAktif(client: Client): Promise<boolean> {
  const hasil = await client.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM sqlite_master
              WHERE type = 'table' AND name IN (?, ?)) AS tabel,
            (SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1) AS sakelar;`,
    args: [...TABEL_BK, PORTAL_WALI_BK_KEY],
  });
  const baris = hasil.rows[0];
  return (
    Number(baris?.tabel ?? 0) === TABEL_BK.length &&
    String(baris?.sakelar ?? "")
      .trim()
      .toLowerCase() === "true"
  );
}

async function bacaTahunAktif(
  client: Client,
): Promise<{ idTahun: string | null; namaTahun: string | null }> {
  const res = await client.execute(
    `SELECT id_tahun_ajaran, nama_tahun
       FROM akademik_tahun_ajaran
      WHERE is_aktif = 1
      ORDER BY id_tahun_ajaran DESC
      LIMIT 1;`,
  );
  const baris = res.rows[0];
  if (!baris) return { idTahun: null, namaTahun: null };
  return {
    idTahun: String(baris.id_tahun_ajaran ?? "").trim() || null,
    namaTahun: String(baris.nama_tahun ?? "").trim() || null,
  };
}

export async function bacaBkAnak(
  client: Client,
  idSiswa: string,
): Promise<BkAnakData> {
  const [tahunAktif, kasusRes, sesiRes] = await Promise.all([
    bacaTahunAktif(client),
    client.execute({
      sql: `SELECT k.id_kasus, k.id_tahun_ajaran, k.kategori, k.ringkasan,
                   k.status,
                   COALESCE(date(k.created_at, '+7 hours'), substr(k.created_at, 1, 10)) AS tanggal_wib,
                   COALESCE(ta.nama_tahun, '') AS nama_tahun,
                   COALESCE(ta.semester, '') AS semester
              FROM bk_kasus k
              LEFT JOIN akademik_tahun_ajaran ta
                     ON ta.id_tahun_ajaran = k.id_tahun_ajaran
             WHERE k.id_siswa = ?
          ORDER BY k.created_at DESC
             LIMIT 200;`,
      args: [idSiswa],
    }),
    client.execute({
      sql: `SELECT s.id_sesi, s.id_kasus, s.tanggal, s.tindak_lanjut, s.konselor
              FROM bk_sesi s
              JOIN bk_kasus k ON k.id_kasus = s.id_kasus
             WHERE k.id_siswa = ?
          ORDER BY s.tanggal ASC, s.created_at ASC
             LIMIT 500;`,
      args: [idSiswa],
    }),
  ]);

  const sesiPerKasus = new Map<string, SesiBkAnak[]>();
  for (const baris of sesiRes.rows) {
    const idKasus = String(baris.id_kasus ?? "");
    const item: SesiBkAnak = {
      idSesi: String(baris.id_sesi ?? ""),
      tanggal: String(baris.tanggal ?? ""),
      konselor: String(baris.konselor ?? "").trim(),
      tindakLanjut: String(baris.tindak_lanjut ?? "").trim() || null,
    };
    const daftar = sesiPerKasus.get(idKasus);
    if (daftar) daftar.push(item);
    else sesiPerKasus.set(idKasus, [item]);
  }

  const kasusAktif: KasusBkAnak[] = [];
  const kasusRiwayat: KasusBkAnak[] = [];

  for (const baris of kasusRes.rows) {
    const idKasus = String(baris.id_kasus ?? "");
    const idTahunAjaran = String(baris.id_tahun_ajaran ?? "");
    const sesi = sesiPerKasus.get(idKasus) ?? [];
    const konselor = [...new Set(sesi.map((s) => s.konselor).filter(Boolean))];
    const namaTahun = String(baris.nama_tahun ?? "").trim();
    const semester = String(baris.semester ?? "").trim() || null;
    const item: KasusBkAnak = {
      idKasus,
      idTahunAjaran,
      namaTahun: namaTahun || "—",
      semester,
      tanggal: String(baris.tanggal_wib ?? "").slice(0, 10),
      kategori: String(baris.kategori ?? ""),
      ringkasan: String(baris.ringkasan ?? ""),
      status: String(baris.status ?? ""),
      konselor,
      sesi,
    };

    const cocokTahunAktif =
      !tahunAktif.idTahun ||
      idTahunAjaran === tahunAktif.idTahun ||
      (tahunAktif.namaTahun !== null && namaTahun === tahunAktif.namaTahun);
    if (cocokTahunAktif) {
      kasusAktif.push(item);
    } else {
      kasusRiwayat.push(item);
    }
  }

  const ringkasan: RingkasanBk = {
    namaTahunAktif: tahunAktif.namaTahun,
    totalKasus: kasusAktif.length,
    totalSesi: kasusAktif.reduce((acc, k) => acc + k.sesi.length, 0),
    kasusBerjalan: kasusAktif.filter(
      (k) => k.status === "Terbuka" || k.status === "Dalam Bimbingan",
    ).length,
    perKategori: {
      kedisiplinan: kasusAktif.filter((k) => k.kategori === "kedisiplinan")
        .length,
      akademik: kasusAktif.filter((k) => k.kategori === "akademik").length,
      kehadiran: kasusAktif.filter((k) => k.kategori === "kehadiran").length,
      sosial: kasusAktif.filter((k) => k.kategori === "sosial").length,
    },
    perStatus: {
      terbuka: kasusAktif.filter((k) => k.status === "Terbuka").length,
      dalamBimbingan: kasusAktif.filter((k) => k.status === "Dalam Bimbingan")
        .length,
      selesai: kasusAktif.filter((k) => k.status === "Selesai").length,
    },
  };

  return {
    ringkasan,
    kasusAktif,
    kasusRiwayat,
  };
}

export async function bacaRingkasanBkSingkat(
  client: Client,
  idSiswa: string,
): Promise<RingkasanBkSingkat> {
  const tahunAktif = await bacaTahunAktif(client);
  const filterTahun =
    tahunAktif.idTahun && tahunAktif.namaTahun
      ? " AND (ta.nama_tahun = ? OR k.id_tahun_ajaran = ?)"
      : tahunAktif.idTahun
        ? " AND k.id_tahun_ajaran = ?"
        : "";
  const args =
    tahunAktif.idTahun && tahunAktif.namaTahun
      ? [idSiswa, tahunAktif.namaTahun, tahunAktif.idTahun]
      : tahunAktif.idTahun
        ? [idSiswa, tahunAktif.idTahun]
        : [idSiswa];

  const [kasusAgg, sesiAgg] = await Promise.all([
    client.execute({
      sql: `SELECT COUNT(*) AS total_kasus,
                   SUM(CASE WHEN k.status IN ('Terbuka', 'Dalam Bimbingan') THEN 1 ELSE 0 END) AS kasus_berjalan
              FROM bk_kasus k
         LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = k.id_tahun_ajaran
             WHERE k.id_siswa = ?${filterTahun}
             -- batas: agregat, selalu satu baris
             ;`,
      args,
    }),
    client.execute({
      sql: `SELECT COUNT(*) AS total_sesi
              FROM bk_sesi s
              JOIN bk_kasus k ON k.id_kasus = s.id_kasus
         LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = k.id_tahun_ajaran
             WHERE k.id_siswa = ?${filterTahun}
             -- batas: agregat, selalu satu baris
             ;`,
      args,
    }),
  ]);

  return {
    namaTahunAktif: tahunAktif.namaTahun,
    totalKasus: Number(kasusAgg.rows[0]?.total_kasus ?? 0),
    totalSesi: Number(sesiAgg.rows[0]?.total_sesi ?? 0),
    kasusBerjalan: Number(kasusAgg.rows[0]?.kasus_berjalan ?? 0),
  };
}
