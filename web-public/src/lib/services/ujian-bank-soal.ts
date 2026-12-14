import type { Client } from "@libsql/client";
import { SchemaNotReadyError } from "@/lib/server/schema-readiness";
import {
  type ButirUjianInput,
  idGambarUjianSah,
  idVideoUjianSah,
  type KunciIsianAngka,
  type KunciIsianSingkat,
  type KunciPg,
  type KunciUraian,
  MAKS_BUTIR_PER_PAKET,
  MAKS_BYTE_VIDEO_UJIAN,
  MAKS_IMPOR_BUTIR_SEKALI,
  MAKS_POTONGAN_VIDEO_UJIAN,
  type MimeVideoUjian,
  type OpsiPgItem,
  type TipeButirUjian,
  tandaTanganVideoUjianCocok,
  UKURAN_POTONGAN_VIDEO_UJIAN,
  uraiGambarUjian,
} from "@/lib/validations/ujian-bank-soal";

export class BankSoalError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "BankSoalError";
    this.code = code;
    this.status = status;
  }
}

export interface MapelGuruItem {
  idMapel: string;
  kodeMapel: string;
  namaMapel: string;
  kkm: number;
  adaDiTahunAktif: boolean;
  tingkatTersedia: number[];
}

export interface PaketUjianRingkas {
  idPaket: string;
  idGuru: string;
  idMapel: string;
  kodeMapel: string;
  namaMapel: string;
  judul: string;
  deskripsi: string | null;
  tingkat: number | null;
  isArsip: boolean;
  jumlahButir: number;
  totalBobot: number;
  jumlahPg: number;
  jumlahIsianAngka: number;
  jumlahIsianSingkat: number;
  jumlahUraian: number;
  createdAt: string;
  updatedAt: string;
}

export interface ButirUjianItem {
  idButir: string;
  idPaket: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface DetailPaketUjian {
  paket: PaketUjianRingkas;
  butir: ButirUjianItem[];
}

function buatIdAcak(awalan: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${awalan}-${Math.floor(Date.now() / 1000)}-${hex}`;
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

function parseJsonAman<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    console.warn("[web-public] gagal parse JSON butir soal:", error);
    return fallback;
  }
}

export async function cekSkemaBankSoal(client: Client): Promise<void> {
  const hasil = await client.execute(
    `SELECT COUNT(*) AS total
       FROM sqlite_master
      WHERE type = 'table'
        AND name IN ('ujian_paket', 'ujian_butir', 'ujian_gambar');`,
  );
  if (Number(hasil.rows[0]?.total ?? 0) < 3) {
    throw new SchemaNotReadyError(
      "tabel [ujian_paket, ujian_butir, ujian_gambar] belum ada",
    );
  }
}

export async function cekSkemaVideoUjian(client: Client): Promise<void> {
  const hasil = await client.execute(
    `SELECT COUNT(*) AS total
       FROM sqlite_master
      WHERE type = 'table'
        AND name IN ('ujian_video', 'ujian_video_chunk');`,
  );
  if (Number(hasil.rows[0]?.total ?? 0) < 2) {
    throw new SchemaNotReadyError(
      "tabel [ujian_video, ujian_video_chunk] belum ada",
    );
  }
}

export async function daftarMapelGuru(
  client: Client,
  idGuru: string,
): Promise<MapelGuruItem[]> {
  const res = await client.execute({
    sql: `SELECT m.id_mapel, m.kode_mapel, m.nama_mapel, m.kkm,
                 MAX(CASE WHEN ta.is_aktif = 1 THEN 1 ELSE 0 END) AS ada_di_tahun_aktif,
                 GROUP_CONCAT(DISTINCT r.tingkat) AS tingkat_csv
            FROM akademik_guru_mapel gm
            JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel
            JOIN akademik_rombel r ON r.id_rombel = gm.id_rombel
       LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = gm.id_tahun_ajaran
           WHERE gm.id_guru = ?
             AND m.is_aktif = 1
             AND r.is_aktif = 1
        GROUP BY m.id_mapel, m.kode_mapel, m.nama_mapel, m.kkm
        ORDER BY ada_di_tahun_aktif DESC, m.nama_mapel ASC
           LIMIT 100;`,
    args: [idGuru],
  });

  return res.rows.map((baris) => {
    const tingkatCsv = String(baris.tingkat_csv ?? "");
    const tingkatSet = new Set<number>();
    for (const bagian of tingkatCsv.split(",")) {
      const angka = Number(bagian.trim());
      if (Number.isInteger(angka) && angka >= 1 && angka <= 12) {
        tingkatSet.add(angka);
      }
    }
    return {
      idMapel: String(baris.id_mapel),
      kodeMapel: String(baris.kode_mapel ?? ""),
      namaMapel: String(baris.nama_mapel ?? ""),
      kkm: Number(baris.kkm ?? 75),
      adaDiTahunAktif: Number(baris.ada_di_tahun_aktif ?? 0) === 1,
      tingkatTersedia: Array.from(tingkatSet).sort((a, b) => a - b),
    };
  });
}

async function verifikasiCakupanMapelGuru(
  client: Client,
  idGuru: string,
  idMapel: string,
): Promise<void> {
  const res = await client.execute({
    sql: `SELECT EXISTS(
            SELECT 1
              FROM akademik_guru_mapel gm
              JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel
             WHERE gm.id_guru = ?
               AND gm.id_mapel = ?
               AND m.is_aktif = 1
          ) AS boleh;`,
    args: [idGuru, idMapel],
  });
  if (Number(res.rows[0]?.boleh ?? 0) !== 1) {
    throw new BankSoalError(
      "MAPEL_DI_LUAR_PENUGASAN",
      "Anda hanya dapat mengelola bank soal untuk mata pelajaran yang ditugaskan kepada Anda.",
      403,
    );
  }
}

function kumpulkanIdGambarButir(input: ButirUjianInput): string[] {
  const ids = new Set<string>();
  if (input.idGambarSoal) ids.add(input.idGambarSoal);
  if (input.tipe === "pg") {
    for (const o of input.opsi) {
      if (o.idGambar) ids.add(o.idGambar);
    }
  }
  return Array.from(ids);
}

async function verifikasiKepemilikanGambar(
  client: Client,
  idGuru: string,
  idGambarList: string[],
): Promise<void> {
  if (idGambarList.length === 0) return;
  for (const idGambar of idGambarList) {
    const res = await client.execute({
      sql: `SELECT 1
              FROM ujian_gambar
             WHERE id_gambar = ?
               AND diunggah_oleh = ?
             LIMIT 1;`,
      args: [idGambar, idGuru],
    });
    if (!res.rows[0]) {
      throw new BankSoalError(
        "GAMBAR_TIDAK_DITEMUKAN",
        "Gambar soal tidak ditemukan atau bukan milik akun Anda.",
        403,
      );
    }
  }
}

async function verifikasiKepemilikanVideo(
  client: Client,
  idGuru: string,
  idVideoList: string[],
): Promise<void> {
  if (idVideoList.length === 0) return;
  for (const idVideo of idVideoList) {
    const res = await client.execute({
      sql: `SELECT 1
              FROM ujian_video
             WHERE id_video = ?
               AND diunggah_oleh = ?
               AND status = 'siap'
             LIMIT 1;`,
      args: [idVideo, idGuru],
    });
    if (!res.rows[0]) {
      throw new BankSoalError(
        "VIDEO_TIDAK_DITEMUKAN",
        "Video soal tidak ditemukan, belum selesai diunggah, atau bukan milik akun Anda.",
        403,
      );
    }
  }
}

export async function daftarPaketUjianGuru(
  client: Client,
  idGuru: string,
  opsi?: { idMapel?: string; sertakanArsip?: boolean },
): Promise<PaketUjianRingkas[]> {
  const idMapel = opsi?.idMapel?.trim() || null;
  const sertakanArsip = Boolean(opsi?.sertakanArsip);

  const syarat: string[] = [
    "p.id_guru = ?",
    `EXISTS (
      SELECT 1
        FROM akademik_guru_mapel gm
        JOIN akademik_mapel am ON am.id_mapel = gm.id_mapel
       WHERE gm.id_guru = p.id_guru
         AND gm.id_mapel = p.id_mapel
         AND am.is_aktif = 1
    )`,
  ];
  const args: Array<string | number> = [idGuru];

  if (idMapel) {
    syarat.push("p.id_mapel = ?");
    args.push(idMapel);
  }
  if (!sertakanArsip) {
    syarat.push("p.is_arsip = 0");
  }

  const res = await client.execute({
    sql: `SELECT p.id_paket, p.id_guru, p.id_mapel,
                 COALESCE(m.kode_mapel, '') AS kode_mapel,
                 COALESCE(m.nama_mapel, p.id_mapel) AS nama_mapel,
                 p.judul, p.deskripsi, p.tingkat, p.is_arsip,
                 p.created_at, p.updated_at,
                 COUNT(b.id_butir) AS jumlah_butir,
                 COALESCE(SUM(CASE WHEN b.is_anulir = 0 THEN b.bobot_poin ELSE 0 END), 0) AS total_bobot,
                 SUM(CASE WHEN b.tipe = 'pg' THEN 1 ELSE 0 END) AS jumlah_pg,
                 SUM(CASE WHEN b.tipe = 'isian_angka' THEN 1 ELSE 0 END) AS jumlah_isian_angka,
                 SUM(CASE WHEN b.tipe = 'isian_singkat' THEN 1 ELSE 0 END) AS jumlah_isian_singkat,
                 SUM(CASE WHEN b.tipe = 'uraian' THEN 1 ELSE 0 END) AS jumlah_uraian
            FROM ujian_paket p
       LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
       LEFT JOIN ujian_butir b ON b.id_paket = p.id_paket
           WHERE ${syarat.join(" AND ")}
        GROUP BY p.id_paket
        ORDER BY p.is_arsip ASC, p.updated_at DESC
           LIMIT 200;`,
    args,
  });

  return res.rows.map((baris) => ({
    idPaket: String(baris.id_paket),
    idGuru: String(baris.id_guru),
    idMapel: String(baris.id_mapel),
    kodeMapel: String(baris.kode_mapel ?? ""),
    namaMapel: String(baris.nama_mapel ?? ""),
    judul: String(baris.judul ?? ""),
    deskripsi: baris.deskripsi ? String(baris.deskripsi) : null,
    tingkat:
      baris.tingkat !== null && baris.tingkat !== undefined
        ? Number(baris.tingkat)
        : null,
    isArsip: Number(baris.is_arsip ?? 0) === 1,
    jumlahButir: Number(baris.jumlah_butir ?? 0),
    totalBobot: Number(baris.total_bobot ?? 0),
    jumlahPg: Number(baris.jumlah_pg ?? 0),
    jumlahIsianAngka: Number(baris.jumlah_isian_angka ?? 0),
    jumlahIsianSingkat: Number(baris.jumlah_isian_singkat ?? 0),
    jumlahUraian: Number(baris.jumlah_uraian ?? 0),
    createdAt: String(baris.created_at ?? ""),
    updatedAt: String(baris.updated_at ?? ""),
  }));
}

export async function ambilDetailPaketGuru(
  client: Client,
  idGuru: string,
  idPaket: string,
): Promise<DetailPaketUjian> {
  const paketRes = await client.execute({
    sql: `SELECT p.id_paket, p.id_guru, p.id_mapel,
                 COALESCE(m.kode_mapel, '') AS kode_mapel,
                 COALESCE(m.nama_mapel, p.id_mapel) AS nama_mapel,
                 p.judul, p.deskripsi, p.tingkat, p.is_arsip,
                 p.created_at, p.updated_at
            FROM ujian_paket p
       LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
           WHERE p.id_paket = ? AND p.id_guru = ?
           LIMIT 1;`,
    args: [idPaket, idGuru],
  });

  const paketRow = paketRes.rows[0];
  if (!paketRow) {
    throw new BankSoalError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(client, idGuru, String(paketRow.id_mapel));

  const butirRes = await client.execute({
    sql: `SELECT id_butir, id_paket, urutan, tipe, pertanyaan_teks,
                 id_gambar_soal, id_video_soal, opsi_json, kunci_json, pembahasan_teks,
                 bobot_poin, izinkan_foto_jawaban, is_anulir,
                 created_at, updated_at
            FROM ujian_butir
           WHERE id_paket = ?
        ORDER BY urutan ASC, created_at ASC
           LIMIT 300;`,
    args: [idPaket],
  });

  const butir: ButirUjianItem[] = butirRes.rows.map((baris) => {
    const tipe = String(baris.tipe) as TipeButirUjian;
    const opsi =
      tipe === "pg"
        ? parseJsonAman<OpsiPgItem[] | null>(baris.opsi_json, [])
        : null;
    const kunci = parseJsonAman<
      KunciPg | KunciIsianAngka | KunciIsianSingkat | KunciUraian
    >(baris.kunci_json, { jawaban: "A" });

    return {
      idButir: String(baris.id_butir),
      idPaket: String(baris.id_paket),
      urutan: Number(baris.urutan ?? 1),
      tipe,
      pertanyaanTeks: String(baris.pertanyaan_teks ?? ""),
      idGambarSoal: baris.id_gambar_soal ? String(baris.id_gambar_soal) : null,
      idVideoSoal: baris.id_video_soal ? String(baris.id_video_soal) : null,
      opsi,
      kunci,
      pembahasanTeks: baris.pembahasan_teks
        ? String(baris.pembahasan_teks)
        : null,
      bobotPoin: Number(baris.bobot_poin ?? 1),
      izinkanFotoJawaban: Number(baris.izinkan_foto_jawaban ?? 0) === 1,
      isAnulir: Number(baris.is_anulir ?? 0) === 1,
      createdAt: String(baris.created_at ?? ""),
      updatedAt: String(baris.updated_at ?? ""),
    };
  });

  let totalBobot = 0;
  let jumlahPg = 0;
  let jumlahIsianAngka = 0;
  let jumlahIsianSingkat = 0;
  let jumlahUraian = 0;
  for (const item of butir) {
    if (!item.isAnulir) totalBobot += item.bobotPoin;
    if (item.tipe === "pg") jumlahPg++;
    else if (item.tipe === "isian_angka") jumlahIsianAngka++;
    else if (item.tipe === "isian_singkat") jumlahIsianSingkat++;
    else if (item.tipe === "uraian") jumlahUraian++;
  }

  return {
    paket: {
      idPaket: String(paketRow.id_paket),
      idGuru: String(paketRow.id_guru),
      idMapel: String(paketRow.id_mapel),
      kodeMapel: String(paketRow.kode_mapel ?? ""),
      namaMapel: String(paketRow.nama_mapel ?? ""),
      judul: String(paketRow.judul ?? ""),
      deskripsi: paketRow.deskripsi ? String(paketRow.deskripsi) : null,
      tingkat:
        paketRow.tingkat !== null && paketRow.tingkat !== undefined
          ? Number(paketRow.tingkat)
          : null,
      isArsip: Number(paketRow.is_arsip ?? 0) === 1,
      jumlahButir: butir.length,
      totalBobot,
      jumlahPg,
      jumlahIsianAngka,
      jumlahIsianSingkat,
      jumlahUraian,
      createdAt: String(paketRow.created_at ?? ""),
      updatedAt: String(paketRow.updated_at ?? ""),
    },
    butir,
  };
}

export async function buatPaketUjian(
  client: Client,
  idGuru: string,
  input: {
    idMapel: string;
    judul: string;
    deskripsi?: string | null;
    tingkat?: number | null;
  },
): Promise<{ idPaket: string }> {
  await verifikasiCakupanMapelGuru(client, idGuru, input.idMapel);

  const idPaket = buatIdAcak("pkt");
  await client.execute({
    sql: `INSERT INTO ujian_paket (
            id_paket, id_guru, id_mapel, judul, deskripsi, tingkat, is_arsip, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'));`,
    args: [
      idPaket,
      idGuru,
      input.idMapel,
      input.judul.trim(),
      input.deskripsi?.trim() || null,
      input.tingkat ?? null,
    ],
  });

  return { idPaket };
}

export async function ubahPaketUjian(
  client: Client,
  idGuru: string,
  idPaket: string,
  input: {
    idMapel?: string;
    judul?: string;
    deskripsi?: string | null;
    tingkat?: number | null;
    isArsip?: boolean;
  },
): Promise<void> {
  const cek = await client.execute({
    sql: "SELECT id_paket, id_mapel, judul, deskripsi, tingkat, is_arsip FROM ujian_paket WHERE id_paket = ? AND id_guru = ? LIMIT 1;",
    args: [idPaket, idGuru],
  });
  const lama = cek.rows[0];
  if (!lama) {
    throw new BankSoalError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }

  const idMapelBaru = input.idMapel ?? String(lama.id_mapel);
  await verifikasiCakupanMapelGuru(client, idGuru, idMapelBaru);

  const judulBaru =
    input.judul !== undefined ? input.judul.trim() : String(lama.judul);
  const deskripsiBaru =
    input.deskripsi !== undefined
      ? input.deskripsi?.trim() || null
      : lama.deskripsi !== null
        ? String(lama.deskripsi)
        : null;
  const tingkatBaru =
    input.tingkat !== undefined
      ? input.tingkat
      : lama.tingkat !== null && lama.tingkat !== undefined
        ? Number(lama.tingkat)
        : null;
  const isArsipBaru =
    input.isArsip !== undefined
      ? input.isArsip
        ? 1
        : 0
      : Number(lama.is_arsip ?? 0);

  await client.execute({
    sql: `UPDATE ujian_paket
             SET id_mapel = ?,
                 judul = ?,
                 deskripsi = ?,
                 tingkat = ?,
                 is_arsip = ?,
                 updated_at = datetime('now')
           WHERE id_paket = ? AND id_guru = ?;`,
    args: [
      idMapelBaru,
      judulBaru,
      deskripsiBaru,
      tingkatBaru,
      isArsipBaru,
      idPaket,
      idGuru,
    ],
  });
}

export async function hapusPaketUjian(
  client: Client,
  idGuru: string,
  idPaket: string,
): Promise<void> {
  const cek = await client.execute({
    sql: "SELECT id_paket, id_mapel FROM ujian_paket WHERE id_paket = ? AND id_guru = ? LIMIT 1;",
    args: [idPaket, idGuru],
  });
  if (!cek.rows[0]) {
    throw new BankSoalError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(
    client,
    idGuru,
    String(cek.rows[0].id_mapel),
  );

  const tabelJadwalAda = await client.execute(
    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ujian_jadwal') AS ada;",
  );
  if (Number(tabelJadwalAda.rows[0]?.ada ?? 0) === 1) {
    const terpakai = await client.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM ujian_jadwal WHERE id_paket = ?) AS ada;",
      args: [idPaket],
    });
    if (Number(terpakai.rows[0]?.ada ?? 0) === 1) {
      throw new BankSoalError(
        "SUDAH_DIJADWALKAN",
        "Paket soal sudah pernah dijadwalkan untuk ujian dan tidak dapat dihapus. Anda dapat mengarsipkannya.",
        409,
      );
    }
  }

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: "DELETE FROM ujian_butir WHERE id_paket = ?;",
      args: [idPaket],
    });
    await tx.execute({
      sql: "DELETE FROM ujian_paket WHERE id_paket = ? AND id_guru = ?;",
      args: [idPaket, idGuru],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

async function wajibPaketBelumDiterbitkan(
  client: Client,
  idPaket: string,
  aksi: string,
): Promise<void> {
  const tabelJadwalAda = await client.execute(
    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ujian_jadwal') AS ada;",
  );
  if (Number(tabelJadwalAda.rows[0]?.ada ?? 0) !== 1) return;
  const terbit = await client.execute({
    sql: "SELECT EXISTS(SELECT 1 FROM ujian_jadwal WHERE id_paket = ? AND status IN ('Terbit', 'Ditutup')) AS ada;",
    args: [idPaket],
  });
  if (Number(terbit.rows[0]?.ada ?? 0) === 1) {
    throw new BankSoalError(
      "SUDAH_DIJADWALKAN",
      `Paket soal sudah diterbitkan untuk ujian dan butirnya tidak dapat ${aksi}. Gunakan fitur Ralat Kunci/Anulir di halaman koreksi atau buat paket soal baru.`,
      409,
    );
  }
}

export async function buatButirUjian(
  client: Client,
  idGuru: string,
  idPaket: string,
  input: ButirUjianInput,
): Promise<{ idButir: string }> {
  const paketCek = await client.execute({
    sql: "SELECT id_paket, id_mapel FROM ujian_paket WHERE id_paket = ? AND id_guru = ? LIMIT 1;",
    args: [idPaket, idGuru],
  });
  if (!paketCek.rows[0]) {
    throw new BankSoalError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(
    client,
    idGuru,
    String(paketCek.rows[0].id_mapel),
  );
  await wajibPaketBelumDiterbitkan(client, idPaket, "ditambah");

  await verifikasiKepemilikanGambar(
    client,
    idGuru,
    kumpulkanIdGambarButir(input),
  );
  if (input.idVideoSoal) {
    await verifikasiKepemilikanVideo(client, idGuru, [input.idVideoSoal]);
  }

  const maksRes = await client.execute({
    sql: "SELECT COALESCE(MAX(urutan), 0) AS maks FROM ujian_butir WHERE id_paket = ?;",
    args: [idPaket],
  });
  const urutan = Number(maksRes.rows[0]?.maks ?? 0) + 1;
  const idButir = buatIdAcak("btr");

  const opsiJson = input.tipe === "pg" ? JSON.stringify(input.opsi) : null;
  const kunciJson = JSON.stringify(input.kunci);
  const izinkanFoto =
    input.tipe === "uraian" && input.izinkanFotoJawaban ? 1 : 0;

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `INSERT INTO ujian_butir (
              id_butir, id_paket, urutan, tipe, pertanyaan_teks,
              id_gambar_soal, id_video_soal, opsi_json, kunci_json, pembahasan_teks,
              bobot_poin, izinkan_foto_jawaban, is_anulir, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'));`,
      args: [
        idButir,
        idPaket,
        urutan,
        input.tipe,
        input.pertanyaanTeks,
        input.idGambarSoal ?? null,
        input.idVideoSoal ?? null,
        opsiJson,
        kunciJson,
        input.pembahasanTeks?.trim() || null,
        input.bobotPoin,
        izinkanFoto,
      ],
    });
    await tx.execute({
      sql: "UPDATE ujian_paket SET updated_at = datetime('now') WHERE id_paket = ?;",
      args: [idPaket],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return { idButir };
}

export async function buatButirUjianMassal(
  client: Client,
  idGuru: string,
  idPaket: string,
  butirList: ReadonlyArray<ButirUjianInput>,
): Promise<{ jumlahTersimpan: number; idButirList: string[] }> {
  if (butirList.length < 1 || butirList.length > MAKS_IMPOR_BUTIR_SEKALI) {
    throw new BankSoalError(
      "BATAS_IMPOR_BUTIR",
      `Jumlah butir per sekali impor harus antara 1 sampai ${MAKS_IMPOR_BUTIR_SEKALI} soal.`,
      400,
    );
  }

  const paketCek = await client.execute({
    sql: "SELECT id_paket, id_mapel FROM ujian_paket WHERE id_paket = ? AND id_guru = ? LIMIT 1;",
    args: [idPaket, idGuru],
  });
  if (!paketCek.rows[0]) {
    throw new BankSoalError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(
    client,
    idGuru,
    String(paketCek.rows[0].id_mapel),
  );
  await wajibPaketBelumDiterbitkan(client, idPaket, "ditambah");

  const ringkasRes = await client.execute({
    sql: "SELECT COUNT(*) AS total, COALESCE(MAX(urutan), 0) AS maks FROM ujian_butir WHERE id_paket = ?;",
    args: [idPaket],
  });
  const jumlahEksisting = Number(ringkasRes.rows[0]?.total ?? 0);
  const maksUrutan = Number(ringkasRes.rows[0]?.maks ?? 0);

  if (jumlahEksisting + butirList.length > MAKS_BUTIR_PER_PAKET) {
    throw new BankSoalError(
      "BATAS_BUTIR_PAKET",
      `Total butir soal melebihi batas maksimal ${MAKS_BUTIR_PER_PAKET} soal per paket (tersedia ${Math.max(0, MAKS_BUTIR_PER_PAKET - jumlahEksisting)} slot lagi).`,
      400,
    );
  }

  const semuaGambar = new Set<string>();
  const semuaVideo = new Set<string>();
  for (const item of butirList) {
    for (const idGambar of kumpulkanIdGambarButir(item)) {
      semuaGambar.add(idGambar);
    }
    if (item.idVideoSoal) semuaVideo.add(item.idVideoSoal);
  }
  await verifikasiKepemilikanGambar(client, idGuru, Array.from(semuaGambar));
  await verifikasiKepemilikanVideo(client, idGuru, Array.from(semuaVideo));

  const idButirList: string[] = [];
  const tx = await client.transaction("write");
  try {
    for (let idx = 0; idx < butirList.length; idx++) {
      const item = butirList[idx];
      if (!item) continue;
      const idButir = buatIdAcak("btr");
      const urutan = maksUrutan + 1 + idx;
      const opsiJson = item.tipe === "pg" ? JSON.stringify(item.opsi) : null;
      const kunciJson = JSON.stringify(item.kunci);
      const izinkanFoto =
        item.tipe === "uraian" && item.izinkanFotoJawaban ? 1 : 0;

      await tx.execute({
        sql: `INSERT INTO ujian_butir (
                id_butir, id_paket, urutan, tipe, pertanyaan_teks,
                id_gambar_soal, id_video_soal, opsi_json, kunci_json, pembahasan_teks,
                bobot_poin, izinkan_foto_jawaban, is_anulir, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'));`,
        args: [
          idButir,
          idPaket,
          urutan,
          item.tipe,
          item.pertanyaanTeks,
          item.idGambarSoal ?? null,
          item.idVideoSoal ?? null,
          opsiJson,
          kunciJson,
          item.pembahasanTeks?.trim() || null,
          item.bobotPoin,
          izinkanFoto,
        ],
      });
      idButirList.push(idButir);
    }

    await tx.execute({
      sql: "UPDATE ujian_paket SET updated_at = datetime('now') WHERE id_paket = ?;",
      args: [idPaket],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return {
    jumlahTersimpan: idButirList.length,
    idButirList,
  };
}

export async function ubahButirUjian(
  client: Client,
  idGuru: string,
  idButir: string,
  input: ButirUjianInput,
): Promise<void> {
  const cek = await client.execute({
    sql: `SELECT b.id_butir, b.id_paket, p.id_mapel
            FROM ujian_butir b
            JOIN ujian_paket p ON p.id_paket = b.id_paket
           WHERE b.id_butir = ? AND p.id_guru = ?
           LIMIT 1;`,
    args: [idButir, idGuru],
  });
  const row = cek.rows[0];
  if (!row) {
    throw new BankSoalError(
      "BUTIR_TIDAK_DITEMUKAN",
      "Butir soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(client, idGuru, String(row.id_mapel));
  const idPaket = String(row.id_paket);
  await wajibPaketBelumDiterbitkan(client, idPaket, "diubah");

  const tabelJawabanAda = await client.execute(
    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ujian_jawaban') AS ada;",
  );
  if (Number(tabelJawabanAda.rows[0]?.ada ?? 0) === 1) {
    const terjawab = await client.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM ujian_jawaban WHERE id_butir = ?) AS ada;",
      args: [idButir],
    });
    if (Number(terjawab.rows[0]?.ada ?? 0) === 1) {
      throw new BankSoalError(
        "SUDAH_DIJADWALKAN",
        "Butir soal sudah memiliki jawaban siswa dan tidak dapat diubah. Gunakan opsi Anulir di halaman koreksi bila soal keliru.",
        409,
      );
    }
  }

  await verifikasiKepemilikanGambar(
    client,
    idGuru,
    kumpulkanIdGambarButir(input),
  );
  if (input.idVideoSoal) {
    await verifikasiKepemilikanVideo(client, idGuru, [input.idVideoSoal]);
  }

  const opsiJson = input.tipe === "pg" ? JSON.stringify(input.opsi) : null;
  const kunciJson = JSON.stringify(input.kunci);
  const izinkanFoto =
    input.tipe === "uraian" && input.izinkanFotoJawaban ? 1 : 0;

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `UPDATE ujian_butir
               SET tipe = ?,
                   pertanyaan_teks = ?,
                   id_gambar_soal = ?,
                   id_video_soal = ?,
                   opsi_json = ?,
                   kunci_json = ?,
                   pembahasan_teks = ?,
                   bobot_poin = ?,
                   izinkan_foto_jawaban = ?,
                   updated_at = datetime('now')
             WHERE id_butir = ?;`,
      args: [
        input.tipe,
        input.pertanyaanTeks,
        input.idGambarSoal ?? null,
        input.idVideoSoal ?? null,
        opsiJson,
        kunciJson,
        input.pembahasanTeks?.trim() || null,
        input.bobotPoin,
        izinkanFoto,
        idButir,
      ],
    });
    await tx.execute({
      sql: "UPDATE ujian_paket SET updated_at = datetime('now') WHERE id_paket = ?;",
      args: [idPaket],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function hapusButirUjian(
  client: Client,
  idGuru: string,
  idButir: string,
): Promise<void> {
  const cek = await client.execute({
    sql: `SELECT b.id_butir, b.id_paket, p.id_mapel
            FROM ujian_butir b
            JOIN ujian_paket p ON p.id_paket = b.id_paket
           WHERE b.id_butir = ? AND p.id_guru = ?
           LIMIT 1;`,
    args: [idButir, idGuru],
  });
  const row = cek.rows[0];
  if (!row) {
    throw new BankSoalError(
      "BUTIR_TIDAK_DITEMUKAN",
      "Butir soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(client, idGuru, String(row.id_mapel));
  const idPaket = String(row.id_paket);
  await wajibPaketBelumDiterbitkan(client, idPaket, "dihapus");

  const tabelJawabanAda = await client.execute(
    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ujian_jawaban') AS ada;",
  );
  if (Number(tabelJawabanAda.rows[0]?.ada ?? 0) === 1) {
    const terjawab = await client.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM ujian_jawaban WHERE id_butir = ?) AS ada;",
      args: [idButir],
    });
    if (Number(terjawab.rows[0]?.ada ?? 0) === 1) {
      throw new BankSoalError(
        "SUDAH_DIJADWALKAN",
        "Butir soal sudah memiliki jawaban siswa dan tidak dapat dihapus. Gunakan opsi Anulir di halaman koreksi bila soal keliru.",
        409,
      );
    }
  }

  const sisaRes = await client.execute({
    sql: `SELECT id_butir
            FROM ujian_butir
           WHERE id_paket = ? AND id_butir <> ?
        ORDER BY urutan ASC, created_at ASC
           LIMIT 300;`,
    args: [idPaket, idButir],
  });

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: "DELETE FROM ujian_butir WHERE id_butir = ?;",
      args: [idButir],
    });
    for (let i = 0; i < sisaRes.rows.length; i++) {
      await tx.execute({
        sql: "UPDATE ujian_butir SET urutan = ? WHERE id_butir = ?;",
        args: [i + 1, String(sisaRes.rows[i]?.id_butir)],
      });
    }
    await tx.execute({
      sql: "UPDATE ujian_paket SET updated_at = datetime('now') WHERE id_paket = ?;",
      args: [idPaket],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function duplikatButirUjian(
  client: Client,
  idGuru: string,
  idButir: string,
  override?: ButirUjianInput,
): Promise<{ idButir: string }> {
  const cek = await client.execute({
    sql: `SELECT b.id_butir, b.id_paket, b.urutan, b.tipe, b.pertanyaan_teks,
                 b.id_gambar_soal, b.id_video_soal, b.opsi_json, b.kunci_json, b.pembahasan_teks,
                 b.bobot_poin, b.izinkan_foto_jawaban, p.id_mapel
            FROM ujian_butir b
            JOIN ujian_paket p ON p.id_paket = b.id_paket
           WHERE b.id_butir = ? AND p.id_guru = ?
           LIMIT 1;`,
    args: [idButir, idGuru],
  });
  const asal = cek.rows[0];
  if (!asal) {
    throw new BankSoalError(
      "BUTIR_TIDAK_DITEMUKAN",
      "Butir soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(client, idGuru, String(asal.id_mapel));
  await wajibPaketBelumDiterbitkan(
    client,
    String(asal.id_paket),
    "diduplikasi",
  );

  if (override) {
    await verifikasiKepemilikanGambar(
      client,
      idGuru,
      kumpulkanIdGambarButir(override),
    );
    if (override.idVideoSoal) {
      await verifikasiKepemilikanVideo(client, idGuru, [override.idVideoSoal]);
    }
  }

  const idPaket = String(asal.id_paket);
  const urutanBaru = Number(asal.urutan ?? 1) + 1;
  const idBaru = buatIdAcak("btr");

  const tipe = override ? override.tipe : String(asal.tipe);
  const pertanyaanTeks = override
    ? override.pertanyaanTeks
    : String(asal.pertanyaan_teks ?? "");
  const idGambarSoal = override
    ? (override.idGambarSoal ?? null)
    : asal.id_gambar_soal
      ? String(asal.id_gambar_soal)
      : null;
  const idVideoSoal = override
    ? (override.idVideoSoal ?? null)
    : asal.id_video_soal
      ? String(asal.id_video_soal)
      : null;
  const opsiJson = override
    ? override.tipe === "pg"
      ? JSON.stringify(override.opsi)
      : null
    : asal.opsi_json !== null
      ? String(asal.opsi_json)
      : null;
  const kunciJson = override
    ? JSON.stringify(override.kunci)
    : String(asal.kunci_json ?? "{}");
  const pembahasanTeks = override
    ? override.pembahasanTeks?.trim() || null
    : asal.pembahasan_teks
      ? String(asal.pembahasan_teks)
      : null;
  const bobotPoin = override
    ? override.bobotPoin
    : Number(asal.bobot_poin ?? 1);
  const izinkanFoto = override
    ? override.tipe === "uraian" && override.izinkanFotoJawaban
      ? 1
      : 0
    : Number(asal.izinkan_foto_jawaban ?? 0);

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: "UPDATE ujian_butir SET urutan = urutan + 1 WHERE id_paket = ? AND urutan >= ?;",
      args: [idPaket, urutanBaru],
    });
    await tx.execute({
      sql: `INSERT INTO ujian_butir (
              id_butir, id_paket, urutan, tipe, pertanyaan_teks,
              id_gambar_soal, id_video_soal, opsi_json, kunci_json, pembahasan_teks,
              bobot_poin, izinkan_foto_jawaban, is_anulir, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'));`,
      args: [
        idBaru,
        idPaket,
        urutanBaru,
        tipe,
        pertanyaanTeks,
        idGambarSoal,
        idVideoSoal,
        opsiJson,
        kunciJson,
        pembahasanTeks,
        bobotPoin,
        izinkanFoto,
      ],
    });
    await tx.execute({
      sql: "UPDATE ujian_paket SET updated_at = datetime('now') WHERE id_paket = ?;",
      args: [idPaket],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return { idButir: idBaru };
}

export async function urutkanButirUjian(
  client: Client,
  idGuru: string,
  idPaket: string,
  urutanIds: string[],
): Promise<void> {
  const cek = await client.execute({
    sql: "SELECT id_paket, id_mapel FROM ujian_paket WHERE id_paket = ? AND id_guru = ? LIMIT 1;",
    args: [idPaket, idGuru],
  });
  if (!cek.rows[0]) {
    throw new BankSoalError(
      "PAKET_TIDAK_DITEMUKAN",
      "Paket soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  await verifikasiCakupanMapelGuru(
    client,
    idGuru,
    String(cek.rows[0].id_mapel),
  );

  const tabelJadwalAda = await client.execute(
    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ujian_jadwal') AS ada;",
  );
  if (Number(tabelJadwalAda.rows[0]?.ada ?? 0) === 1) {
    const terpakai = await client.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM ujian_jadwal WHERE id_paket = ?) AS ada;",
      args: [idPaket],
    });
    if (Number(terpakai.rows[0]?.ada ?? 0) === 1) {
      throw new BankSoalError(
        "SUDAH_DIJADWALKAN",
        "Paket soal sudah pernah dijadwalkan untuk ujian dan tidak dapat diubah urutannya.",
        409,
      );
    }
  }

  const existing = await client.execute({
    sql: "SELECT id_butir FROM ujian_butir WHERE id_paket = ? LIMIT 300;",
    args: [idPaket],
  });
  const existingIds = new Set(existing.rows.map((r) => String(r.id_butir)));
  if (
    existingIds.size !== urutanIds.length ||
    urutanIds.some((id) => !existingIds.has(id))
  ) {
    throw new BankSoalError(
      "URUTAN_TIDAK_COCOK",
      "Daftar urutan tidak cocok dengan butir soal dalam paket.",
      400,
    );
  }

  const tx = await client.transaction("write");
  try {
    for (let i = 0; i < urutanIds.length; i++) {
      await tx.execute({
        sql: "UPDATE ujian_butir SET urutan = ? WHERE id_butir = ? AND id_paket = ?;",
        args: [i + 1, urutanIds[i] ?? "", idPaket],
      });
    }
    await tx.execute({
      sql: "UPDATE ujian_paket SET updated_at = datetime('now') WHERE id_paket = ?;",
      args: [idPaket],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function simpanGambarUjian(
  client: Client,
  idGuru: string,
  dataUrl: string,
): Promise<{
  idGambar: string;
  mimeType: string;
  ukuranByte: number;
  url: string;
}> {
  const hasil = uraiGambarUjian(dataUrl, (b64) =>
    Uint8Array.from(Buffer.from(b64, "base64")),
  );
  if (!hasil.ok) {
    throw new BankSoalError("GAMBAR_TIDAK_SAH", hasil.pesan, 400);
  }

  // Sertakan idGuru dalam hash agar kepemilikan terisolasi per guru
  const prefix = new TextEncoder().encode(`${idGuru}:`);
  const rawBytes = Uint8Array.from(Buffer.from(hasil.base64, "base64"));
  const gabungan = new Uint8Array(prefix.length + rawBytes.length);
  gabungan.set(prefix, 0);
  gabungan.set(rawBytes, prefix.length);
  const idGambar = await sha256Hex32(gabungan);

  await client.execute({
    sql: `INSERT OR IGNORE INTO ujian_gambar (
            id_gambar, mime_type, ukuran_byte, data_base64, diunggah_oleh, created_at
          ) VALUES (?, ?, ?, ?, ?, datetime('now'));`,
    args: [idGambar, hasil.mimeType, hasil.ukuranByte, hasil.base64, idGuru],
  });

  return {
    idGambar,
    mimeType: hasil.mimeType,
    ukuranByte: hasil.ukuranByte,
    url: `/api/ujian/gambar/${idGambar}`,
  };
}

export async function bacaGambarUjianGuru(
  client: Client,
  idGuru: string,
  idGambar: string,
): Promise<{ mimeType: string; bytes: Buffer } | null> {
  if (!idGambarUjianSah(idGambar)) return null;
  const res = await client.execute({
    sql: `SELECT mime_type, data_base64
            FROM ujian_gambar
           WHERE id_gambar = ?
             AND diunggah_oleh = ?
           LIMIT 1;`,
    args: [idGambar, idGuru],
  });
  const baris = res.rows[0];
  if (!baris) return null;
  const bytes = Buffer.from(String(baris.data_base64 ?? ""), "base64");
  if (bytes.length === 0) return null;
  return {
    mimeType: String(baris.mime_type),
    bytes,
  };
}

function buatIdVideoAcak(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalisasiBlobBytes(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return new Uint8Array(0);
}

export async function mulaiUnggahVideoUjian(
  client: Client,
  idGuru: string,
  input: {
    mimeType: MimeVideoUjian;
    ukuranByte: number;
    jumlahPotongan: number;
  },
): Promise<{ idVideo: string; ukuranPotongan: number }> {
  if (
    input.ukuranByte <= 0 ||
    input.ukuranByte > MAKS_BYTE_VIDEO_UJIAN ||
    input.jumlahPotongan < 1 ||
    input.jumlahPotongan > MAKS_POTONGAN_VIDEO_UJIAN
  ) {
    throw new BankSoalError(
      "VIDEO_TIDAK_SAH",
      "Ukuran atau jumlah potongan video tidak sah.",
      400,
    );
  }

  // Bersihkan unggahan video yang terbengkalai lebih dari 2 jam.
  await client.execute({
    sql: `DELETE FROM ujian_video_chunk
           WHERE id_video IN (
             SELECT id_video FROM ujian_video
              WHERE status = 'unggah'
                AND created_at < datetime('now', '-2 hours')
              LIMIT 50
           );`,
    args: [],
  });
  await client.execute({
    sql: `DELETE FROM ujian_video
           WHERE status = 'unggah'
             AND created_at < datetime('now', '-2 hours');`,
    args: [],
  });

  const idVideo = buatIdVideoAcak();
  await client.execute({
    sql: `INSERT INTO ujian_video (
            id_video, mime_type, ukuran_byte, jumlah_potongan, status, diunggah_oleh, created_at
          ) VALUES (?, ?, ?, ?, 'unggah', ?, datetime('now'));`,
    args: [
      idVideo,
      input.mimeType,
      input.ukuranByte,
      input.jumlahPotongan,
      idGuru,
    ],
  });

  return { idVideo, ukuranPotongan: UKURAN_POTONGAN_VIDEO_UJIAN };
}

export async function simpanPotonganVideoUjian(
  client: Client,
  idGuru: string,
  idVideo: string,
  indeks: number,
  bytes: Uint8Array,
): Promise<void> {
  if (!idVideoUjianSah(idVideo)) {
    throw new BankSoalError("VIDEO_TIDAK_SAH", "ID video tidak valid.", 400);
  }
  if (
    !Number.isInteger(indeks) ||
    bytes.byteLength <= 0 ||
    bytes.byteLength > UKURAN_POTONGAN_VIDEO_UJIAN
  ) {
    throw new BankSoalError(
      "POTONGAN_VIDEO_TIDAK_SAH",
      "Indeks atau ukuran potongan video tidak sah.",
      400,
    );
  }

  const metaRes = await client.execute({
    sql: `SELECT mime_type, ukuran_byte, jumlah_potongan, status
            FROM ujian_video
           WHERE id_video = ?
             AND diunggah_oleh = ?
           LIMIT 1;`,
    args: [idVideo, idGuru],
  });
  const meta = metaRes.rows[0];
  if (!meta) {
    throw new BankSoalError(
      "VIDEO_TIDAK_DITEMUKAN",
      "Sesi unggah video tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }
  if (String(meta.status) !== "unggah") {
    throw new BankSoalError(
      "VIDEO_SUDAH_SELESAI",
      "Sesi unggah video sudah selesai dan tidak dapat diubah.",
      409,
    );
  }

  const totalPotongan = Number(meta.jumlah_potongan ?? 0);
  const totalByte = Number(meta.ukuran_byte ?? 0);
  if (indeks < 0 || indeks >= totalPotongan) {
    throw new BankSoalError(
      "POTONGAN_VIDEO_TIDAK_SAH",
      "Indeks potongan di luar jangkauan.",
      400,
    );
  }

  const sisaMaks = totalByte - indeks * UKURAN_POTONGAN_VIDEO_UJIAN;
  const batasPotonganIni = Math.min(UKURAN_POTONGAN_VIDEO_UJIAN, sisaMaks);
  if (bytes.byteLength > batasPotonganIni) {
    throw new BankSoalError(
      "POTONGAN_VIDEO_TIDAK_SAH",
      "Ukuran potongan melebihi kapasitas video yang didaftarkan.",
      400,
    );
  }

  if (indeks === 0) {
    const mimeType = String(meta.mime_type) as MimeVideoUjian;
    if (!tandaTanganVideoUjianCocok(mimeType, bytes.subarray(0, 16))) {
      throw new BankSoalError(
        "VIDEO_TIDAK_SAH",
        "Isi berkas video tidak sesuai dengan format MP4 atau WebM.",
        400,
      );
    }
  }

  await client.execute({
    sql: `INSERT OR REPLACE INTO ujian_video_chunk (
            id_video, indeks, ukuran_byte, data_blob
          ) VALUES (?, ?, ?, ?);`,
    args: [idVideo, indeks, bytes.byteLength, bytes],
  });
}

export async function selesaikanUnggahVideoUjian(
  client: Client,
  idGuru: string,
  idVideo: string,
): Promise<{
  idVideo: string;
  mimeType: string;
  ukuranByte: number;
  url: string;
}> {
  if (!idVideoUjianSah(idVideo)) {
    throw new BankSoalError("VIDEO_TIDAK_SAH", "ID video tidak valid.", 400);
  }

  const metaRes = await client.execute({
    sql: `SELECT mime_type, ukuran_byte, jumlah_potongan, status
            FROM ujian_video
           WHERE id_video = ?
             AND diunggah_oleh = ?
           LIMIT 1;`,
    args: [idVideo, idGuru],
  });
  const meta = metaRes.rows[0];
  if (!meta) {
    throw new BankSoalError(
      "VIDEO_TIDAK_DITEMUKAN",
      "Video soal tidak ditemukan atau bukan milik Anda.",
      404,
    );
  }

  const mimeType = String(meta.mime_type) as MimeVideoUjian;
  const totalByte = Number(meta.ukuran_byte ?? 0);
  const totalPotongan = Number(meta.jumlah_potongan ?? 0);

  if (String(meta.status) === "siap") {
    return {
      idVideo,
      mimeType,
      ukuranByte: totalByte,
      url: `/api/ujian/video/${idVideo}`,
    };
  }

  const chunksRes = await client.execute({
    sql: `SELECT indeks, ukuran_byte
            FROM ujian_video_chunk
           WHERE id_video = ?
        ORDER BY indeks ASC
           LIMIT 16;`,
    args: [idVideo],
  });
  if (chunksRes.rows.length !== totalPotongan) {
    throw new BankSoalError(
      "VIDEO_BELUM_LENGKAP",
      "Potongan video belum lengkap. Silakan unggah ulang.",
      400,
    );
  }

  let jumlahByteTerkumpul = 0;
  for (let i = 0; i < totalPotongan; i++) {
    const baris = chunksRes.rows[i];
    if (!baris || Number(baris.indeks) !== i) {
      throw new BankSoalError(
        "VIDEO_BELUM_LENGKAP",
        "Urutan potongan video tidak lengkap.",
        400,
      );
    }
    jumlahByteTerkumpul += Number(baris.ukuran_byte ?? 0);
  }
  if (jumlahByteTerkumpul !== totalByte) {
    throw new BankSoalError(
      "VIDEO_BELUM_LENGKAP",
      "Total ukuran potongan tidak sesuai dengan ukuran berkas video.",
      400,
    );
  }

  const chunk0Res = await client.execute({
    sql: `SELECT data_blob
            FROM ujian_video_chunk
           WHERE id_video = ?
             AND indeks = 0
           LIMIT 1;`,
    args: [idVideo],
  });
  const awalBytes = normalisasiBlobBytes(chunk0Res.rows[0]?.data_blob);
  if (!tandaTanganVideoUjianCocok(mimeType, awalBytes.subarray(0, 16))) {
    throw new BankSoalError(
      "VIDEO_TIDAK_SAH",
      "Isi berkas video tidak sesuai dengan format MP4 atau WebM.",
      400,
    );
  }

  await client.execute({
    sql: `UPDATE ujian_video
             SET status = 'siap'
           WHERE id_video = ?
             AND diunggah_oleh = ?;`,
    args: [idVideo, idGuru],
  });

  return {
    idVideo,
    mimeType,
    ukuranByte: totalByte,
    url: `/api/ujian/video/${idVideo}`,
  };
}

export async function batalkanUnggahVideoUjian(
  client: Client,
  idGuru: string,
  idVideo: string,
): Promise<void> {
  if (!idVideoUjianSah(idVideo)) return;

  const metaRes = await client.execute({
    sql: `SELECT status
            FROM ujian_video
           WHERE id_video = ?
             AND diunggah_oleh = ?
           LIMIT 1;`,
    args: [idVideo, idGuru],
  });
  const meta = metaRes.rows[0];
  if (!meta || String(meta.status) !== "unggah") {
    return;
  }

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: "DELETE FROM ujian_video_chunk WHERE id_video = ?;",
      args: [idVideo],
    });
    await tx.execute({
      sql: "DELETE FROM ujian_video WHERE id_video = ? AND diunggah_oleh = ? AND status = 'unggah';",
      args: [idVideo, idGuru],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function bacaMetaVideoUjianGuru(
  client: Client,
  idGuru: string,
  idVideo: string,
): Promise<{
  idVideo: string;
  mimeType: string;
  ukuranByte: number;
  jumlahPotongan: number;
} | null> {
  if (!idVideoUjianSah(idVideo)) return null;
  const res = await client.execute({
    sql: `SELECT id_video, mime_type, ukuran_byte, jumlah_potongan
            FROM ujian_video
           WHERE id_video = ?
             AND diunggah_oleh = ?
             AND status = 'siap'
           LIMIT 1;`,
    args: [idVideo, idGuru],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    idVideo: String(row.id_video),
    mimeType: String(row.mime_type),
    ukuranByte: Number(row.ukuran_byte ?? 0),
    jumlahPotongan: Number(row.jumlah_potongan ?? 0),
  };
}
