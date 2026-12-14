import type { Client } from "@libsql/client";
import { formatKunciRingkas } from "@/lib/ujian/statistik-ujian";
import type {
  HurufOpsiPg,
  KunciIsianAngka,
  KunciIsianSingkat,
  KunciPg,
  KunciUraian,
  OpsiPgItem,
  TipeButirUjian,
} from "@/lib/validations/ujian-bank-soal";
import type {
  ModeHasilUjian,
  StatusJadwalUjian,
  StatusKoreksiPeserta,
} from "@/lib/validations/ujian-pelaksanaan";

export interface EvaluasiPembahasanResult {
  boleh: boolean;
  menungguTutup: boolean;
  alasan?: string;
}

export function evaluasiAksesPembahasan(params: {
  modeHasil: ModeHasilUjian;
  statusJadwal: StatusJadwalUjian;
  selesaiAt: string;
  serverNow: string;
  statusKoreksi: StatusKoreksiPeserta;
}): EvaluasiPembahasanResult {
  if (params.modeHasil !== "skor_pembahasan") {
    return {
      boleh: false,
      menungguTutup: false,
      alasan: "Pembahasan tidak diaktifkan oleh guru untuk ujian ini.",
    };
  }
  if (params.statusKoreksi !== "Selesai") {
    return {
      boleh: false,
      menungguTutup: false,
      alasan:
        params.statusKoreksi === "Menunggu_Uraian"
          ? "Pembahasan tersedia setelah guru selesai mengoreksi jawaban uraian."
          : "Pembahasan hanya tersedia setelah ujian selesai dinilai.",
    };
  }
  const sudahDitutup =
    params.statusJadwal === "Ditutup" ||
    (params.selesaiAt !== "" && params.serverNow >= params.selesaiAt);
  if (!sudahDitutup) {
    return {
      boleh: false,
      menungguTutup: true,
      alasan: "Pembahasan akan terbuka setelah waktu ujian ditutup.",
    };
  }
  return { boleh: true, menungguTutup: false };
}

export type StatusJawabanButir =
  | "benar"
  | "sebagian"
  | "salah"
  | "anulir"
  | "kosong";

export interface ButirPembahasanItem {
  idButir: string;
  urutan: number;
  tipe: TipeButirUjian;
  pertanyaanTeks: string;
  idGambarSoal: string | null;
  idVideoSoal: string | null;
  bobotPoin: number;
  isAnulir: boolean;
  opsi: OpsiPgItem[] | null;
  kunciPgJawaban: HurufOpsiPg | null;
  kunciRingkas: string;
  pembahasanTeks: string | null;
  pilihanPg: string | null;
  jawabanTeks: string | null;
  idGambarJawaban: string | null;
  skorPoin: number | null;
  catatanGuru: string | null;
  statusJawaban: StatusJawabanButir;
}

export interface DataPembahasanUjian {
  idJadwal: string;
  namaPenilaian: string;
  namaMapel: string;
  namaJenis: string;
  namaGuru: string;
  adalahRemedial: boolean;
  kumpulAt: string | null;
  nilaiMaks: number;
  kkm: number;
  skorAkhir: number | null;
  butir: ButirPembahasanItem[];
}

export type HasilPembahasanUjian =
  | { status: "tersedia"; data: DataPembahasanUjian }
  | {
      status: "tertutup";
      alasan: string;
      menungguTutup: boolean;
      namaPenilaian: string;
      namaMapel: string;
      selesaiAt: string;
    }
  | { status: "tidak_ditemukan" }
  | { status: "tidak_tersedia" };

function parseJsonAman<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Fallback aman bila JSON tidak valid.
    return fallback;
  }
}

export async function bacaPembahasanUjianSiswa(
  client: Client,
  idSiswa: string,
  idJadwal: string,
): Promise<HasilPembahasanUjian> {
  const cekTabel = await client.execute(
    `SELECT COUNT(*) AS total
       FROM sqlite_master
      WHERE type = 'table'
        AND name IN ('ujian_butir', 'ujian_jadwal', 'ujian_peserta', 'ujian_jawaban');`,
  );
  if (Number(cekTabel.rows[0]?.total ?? 0) < 4) {
    return { status: "tidak_tersedia" };
  }

  const headerRes = await client.execute({
    sql: `SELECT j.id_jadwal, j.id_paket, j.nama_penilaian, j.nilai_maks, j.kkm,
                 j.mode_hasil, j.status AS status_jadwal, j.selesai_at,
                 j.id_jadwal_induk,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(nj.nama, j.id_jenis) AS nama_jenis,
                 COALESCE(md.nama, '') AS nama_guru,
                 ps.id_peserta, ps.kumpul_at, ps.status_koreksi, ps.skor_akhir,
                 datetime('now') AS server_now
            FROM ujian_jadwal j
            JOIN ujian_peserta ps ON ps.id_jadwal = j.id_jadwal AND ps.id_siswa = ?
       LEFT JOIN akademik_mapel m ON m.id_mapel = j.id_mapel
       LEFT JOIN nilai_jenis nj ON nj.id_jenis = j.id_jenis
       LEFT JOIN master_data md ON md.id_unik = j.id_guru
           WHERE j.id_jadwal = ?
           LIMIT 1;`,
    args: [idSiswa, idJadwal],
  });

  const header = headerRes.rows[0];
  if (!header) {
    return { status: "tidak_ditemukan" };
  }

  const modeHasil = String(header.mode_hasil ?? "skor_saja") as ModeHasilUjian;
  const statusJadwal = String(
    header.status_jadwal ?? "Draf",
  ) as StatusJadwalUjian;
  const selesaiAt = String(header.selesai_at ?? "");
  const serverNow = String(header.server_now ?? "");
  const statusKoreksi = String(
    header.status_koreksi ?? "Belum_Mulai",
  ) as StatusKoreksiPeserta;

  const akses = evaluasiAksesPembahasan({
    modeHasil,
    statusJadwal,
    selesaiAt,
    serverNow,
    statusKoreksi,
  });

  if (!akses.boleh) {
    return {
      status: "tertutup",
      alasan: akses.alasan ?? "Pembahasan belum dapat dibuka untuk ujian ini.",
      menungguTutup: akses.menungguTutup,
      namaPenilaian: String(header.nama_penilaian ?? ""),
      namaMapel: String(header.nama_mapel ?? ""),
      selesaiAt,
    };
  }

  const idPaket = String(header.id_paket);
  const idPeserta = String(header.id_peserta);

  const [butirRes, jawabanRes] = await Promise.all([
    client.execute({
      sql: `SELECT id_butir, urutan, tipe, pertanyaan_teks, id_gambar_soal,
                   id_video_soal, opsi_json, kunci_json, pembahasan_teks, bobot_poin,
                   izinkan_foto_jawaban, is_anulir
              FROM ujian_butir
             WHERE id_paket = ?
          ORDER BY urutan ASC
             LIMIT 300;`,
      args: [idPaket],
    }),
    client.execute({
      sql: `SELECT id_butir, jawaban_json, id_gambar_jawaban, skor_poin, catatan_guru
              FROM ujian_jawaban
             WHERE id_peserta = ?
             LIMIT 300;`,
      args: [idPeserta],
    }),
  ]);

  const petaJawaban = new Map<
    string,
    {
      pilihanPg: string | null;
      jawabanTeks: string | null;
      idGambarJawaban: string | null;
      skorPoin: number | null;
      catatanGuru: string | null;
    }
  >();

  for (const row of jawabanRes.rows) {
    const json = parseJsonAman<Record<string, unknown>>(row.jawaban_json, {});
    petaJawaban.set(String(row.id_butir), {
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
      catatanGuru: row.catatan_guru ? String(row.catatan_guru) : null,
    });
  }

  const butir: ButirPembahasanItem[] = butirRes.rows.map((row) => {
    const idButir = String(row.id_butir);
    const tipe = String(row.tipe) as TipeButirUjian;
    const isAnulir = Number(row.is_anulir ?? 0) === 1;
    const bobotPoin = Number(row.bobot_poin ?? 1);
    const opsi =
      tipe === "pg" ? parseJsonAman<OpsiPgItem[]>(row.opsi_json, []) : null;
    const kunci = parseJsonAman<
      KunciPg | KunciIsianAngka | KunciIsianSingkat | KunciUraian
    >(row.kunci_json, { jawaban: "A" });
    const jwb = petaJawaban.get(idButir);
    const pilihanPg = jwb?.pilihanPg ?? null;
    const jawabanTeks = jwb?.jawabanTeks ?? null;
    const idGambarJawaban = jwb?.idGambarJawaban ?? null;
    const skorPoin = jwb?.skorPoin ?? null;

    const terisi =
      tipe === "pg"
        ? Boolean(pilihanPg)
        : tipe === "uraian"
          ? Boolean(jawabanTeks?.trim()) || Boolean(idGambarJawaban)
          : Boolean(jawabanTeks?.trim());

    let statusJawaban: StatusJawabanButir;
    if (isAnulir) {
      statusJawaban = "anulir";
    } else if (!terisi) {
      statusJawaban = "kosong";
    } else if (skorPoin !== null && skorPoin >= bobotPoin - 1e-6) {
      statusJawaban = "benar";
    } else if (skorPoin !== null && skorPoin > 0) {
      statusJawaban = "sebagian";
    } else {
      statusJawaban = "salah";
    }

    const idVideoSoal = row.id_video_soal ? String(row.id_video_soal) : null;
    const kunciRingkas = formatKunciRingkas({
      idButir,
      urutan: Number(row.urutan ?? 1),
      tipe,
      pertanyaanTeks: String(row.pertanyaan_teks ?? ""),
      idGambarSoal: row.id_gambar_soal ? String(row.id_gambar_soal) : null,
      idVideoSoal,
      opsi,
      kunci,
      pembahasanTeks: row.pembahasan_teks ? String(row.pembahasan_teks) : null,
      bobotPoin,
      izinkanFotoJawaban: Number(row.izinkan_foto_jawaban ?? 0) === 1,
      isAnulir,
    });

    return {
      idButir,
      urutan: Number(row.urutan ?? 1),
      tipe,
      pertanyaanTeks: String(row.pertanyaan_teks ?? ""),
      idGambarSoal: row.id_gambar_soal ? String(row.id_gambar_soal) : null,
      idVideoSoal,
      bobotPoin,
      isAnulir,
      opsi,
      kunciPgJawaban: tipe === "pg" ? (kunci as KunciPg).jawaban : null,
      kunciRingkas,
      pembahasanTeks: row.pembahasan_teks ? String(row.pembahasan_teks) : null,
      pilihanPg,
      jawabanTeks,
      idGambarJawaban,
      skorPoin,
      catatanGuru: jwb?.catatanGuru ?? null,
      statusJawaban,
    };
  });

  return {
    status: "tersedia",
    data: {
      idJadwal: String(header.id_jadwal),
      namaPenilaian: String(header.nama_penilaian ?? ""),
      namaMapel: String(header.nama_mapel ?? ""),
      namaJenis: String(header.nama_jenis ?? ""),
      namaGuru: String(header.nama_guru ?? ""),
      adalahRemedial: Boolean(header.id_jadwal_induk),
      kumpulAt: header.kumpul_at ? String(header.kumpul_at) : null,
      nilaiMaks: Number(header.nilai_maks ?? 100),
      kkm: Number(header.kkm ?? 75),
      skorAkhir:
        header.skor_akhir === null || header.skor_akhir === undefined
          ? null
          : Number(header.skor_akhir),
      butir,
    },
  };
}
