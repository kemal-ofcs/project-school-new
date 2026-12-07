import type { Client } from "@libsql/client";
import { UjianError } from "@/lib/services/ujian-error";
import {
  ambilJadwalUjianGuru,
  autoFinalisasiPesertaJadwal,
  finalisasiPesertaUjian,
  type JadwalUjianRingkas,
} from "@/lib/services/ujian-jadwal";
import {
  type AksiPelanggaranUjian,
  type BukaKunciPesertaInput,
  type JenisPelanggaranClient,
  type JenisPelanggaranUjian,
  type ModeHasilUjian,
  type StatusKoreksiPeserta,
  selisihDetikUtc,
  type TingkatPelanggaranUjian,
  tingkatPelanggaranUjian,
} from "@/lib/validations/ujian-pelaksanaan";

function buatIdAcak(awalan: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${awalan}-${Math.floor(Date.now() / 1000)}-${hex}`;
}

export async function hitungHashPerangkatUjian(
  tokenPerangkat: string,
  idPeserta: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${tokenPerangkat}:${idPeserta}`),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function catatAksesPerangkatLain(
  client: Client,
  idPeserta: string,
  idJadwal: string,
): Promise<void> {
  const cekRes = await client.execute({
    sql: `SELECT 1
            FROM ujian_pelanggaran
           WHERE id_peserta = ?
             AND jenis = 'akses_perangkat_lain'
             AND created_at >= datetime('now', '-1 minute')
           LIMIT 1;`,
    args: [idPeserta],
  });
  if (cekRes.rows[0]) return;

  await client.execute({
    sql: `INSERT INTO ujian_pelanggaran (
            id_pelanggaran, id_peserta, id_jadwal, jenis, tingkat, detail, created_at
          ) VALUES (?, ?, ?, 'akses_perangkat_lain', 'berat', ?, datetime('now'));`,
    args: [
      buatIdAcak("upl"),
      idPeserta,
      idJadwal,
      "Percobaan akses dari perangkat atau browser lain.",
    ],
  });
}

export async function verifikasiDanIkatPerangkat(
  client: Client,
  params: {
    idPeserta: string;
    idJadwal: string;
    kunciPerangkat: boolean;
    tokenHashDb: string | null;
    tokenPerangkat?: string | null;
    izinkanKlaimBaru: boolean;
  },
): Promise<{ perluIkatPerangkat: boolean }> {
  if (!params.kunciPerangkat) {
    return { perluIkatPerangkat: false };
  }

  const token = params.tokenPerangkat?.trim() || null;

  if (!params.tokenHashDb) {
    if (token && params.izinkanKlaimBaru) {
      const hashBaru = await hitungHashPerangkatUjian(token, params.idPeserta);
      const upd = await client.execute({
        sql: `UPDATE ujian_peserta
                 SET token_perangkat_hash = ?,
                     updated_at = datetime('now')
               WHERE id_peserta = ?
                 AND token_perangkat_hash IS NULL;`,
        args: [hashBaru, params.idPeserta],
      });
      if (upd.rowsAffected === 0) {
        const cekUlang = await client.execute({
          sql: "SELECT token_perangkat_hash FROM ujian_peserta WHERE id_peserta = ? LIMIT 1;",
          args: [params.idPeserta],
        });
        const hashSekarang = cekUlang.rows[0]?.token_perangkat_hash
          ? String(cekUlang.rows[0].token_perangkat_hash)
          : null;
        if (hashSekarang && hashSekarang !== hashBaru) {
          await catatAksesPerangkatLain(
            client,
            params.idPeserta,
            params.idJadwal,
          );
          throw new UjianError(
            "PERANGKAT_BERBEDA",
            "Ujian ini sedang aktif di perangkat lain. Jika perangkat Anda sebelumnya bermasalah, minta pengawas melakukan Reset Perangkat.",
            409,
          );
        }
      }
      return { perluIkatPerangkat: false };
    }
    return { perluIkatPerangkat: true };
  }

  if (!token) {
    await catatAksesPerangkatLain(client, params.idPeserta, params.idJadwal);
    throw new UjianError(
      "PERANGKAT_BERBEDA",
      "Ujian ini sedang aktif di perangkat lain. Jika perangkat Anda sebelumnya bermasalah, minta pengawas melakukan Reset Perangkat.",
      409,
    );
  }

  const hashKlien = await hitungHashPerangkatUjian(token, params.idPeserta);
  if (hashKlien !== params.tokenHashDb) {
    await catatAksesPerangkatLain(client, params.idPeserta, params.idJadwal);
    throw new UjianError(
      "PERANGKAT_BERBEDA",
      "Ujian ini sedang aktif di perangkat lain. Jika perangkat Anda sebelumnya bermasalah, minta pengawas melakukan Reset Perangkat.",
      409,
    );
  }

  return { perluIkatPerangkat: false };
}

export interface HasilCatatPelanggaran {
  tercatat: boolean;
  tingkat: TingkatPelanggaranUjian;
  pelanggaranEfektif: number;
  batasPelanggaran: number;
  isTerkunci: boolean;
  alasanTerkunci: string | null;
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
}

export async function catatPelanggaranSiswa(
  client: Client,
  params: {
    idSiswa: string;
    idRombel: string;
    idJadwal: string;
    jenis: JenisPelanggaranClient;
    detail?: string | null;
    tokenPerangkat?: string | null;
  },
): Promise<HasilCatatPelanggaran> {
  const res = await client.execute({
    sql: `SELECT ps.id_peserta, ps.status_koreksi, ps.batas_at,
                 ps.pelanggaran_efektif, ps.is_terkunci, ps.alasan_terkunci,
                 ps.token_perangkat_hash, ps.skor_akhir,
                 j.status AS status_jadwal, j.batas_pelanggaran, j.aksi_pelanggaran,
                 j.kunci_perangkat, j.mode_hasil,
                 datetime('now') AS server_now
            FROM ujian_peserta ps
            JOIN ujian_jadwal j ON j.id_jadwal = ps.id_jadwal
           WHERE ps.id_jadwal = ? AND ps.id_siswa = ? AND j.id_rombel = ?
           LIMIT 1;`,
    args: [params.idJadwal, params.idSiswa, params.idRombel],
  });
  const row = res.rows[0];
  if (!row) {
    throw new UjianError("BELUM_MULAI", "Sesi ujian tidak ditemukan.", 403);
  }

  const idPeserta = String(row.id_peserta);
  const batasPelanggaran = Number(row.batas_pelanggaran ?? 3);
  const aksiPelanggaran = String(
    row.aksi_pelanggaran ?? "peringatan",
  ) as AksiPelanggaranUjian;
  const kunciPerangkat = Number(row.kunci_perangkat ?? 0) === 1;
  const modeHasil = String(row.mode_hasil ?? "skor_saja") as ModeHasilUjian;
  const tingkat = tingkatPelanggaranUjian(params.jenis);

  await verifikasiDanIkatPerangkat(client, {
    idPeserta,
    idJadwal: params.idJadwal,
    kunciPerangkat,
    tokenHashDb: row.token_perangkat_hash
      ? String(row.token_perangkat_hash)
      : null,
    tokenPerangkat: params.tokenPerangkat,
    izinkanKlaimBaru: false,
  });

  const statusKoreksiAwal = String(row.status_koreksi) as StatusKoreksiPeserta;
  if (statusKoreksiAwal !== "Mengerjakan") {
    return {
      tercatat: false,
      tingkat,
      pelanggaranEfektif: Number(row.pelanggaran_efektif ?? 0),
      batasPelanggaran,
      isTerkunci: Number(row.is_terkunci ?? 0) === 1,
      alasanTerkunci: row.alasan_terkunci ? String(row.alasan_terkunci) : null,
      statusKoreksi: statusKoreksiAwal,
      skorAkhir:
        statusKoreksiAwal === "Selesai" &&
        modeHasil !== "sembunyikan" &&
        row.skor_akhir !== null &&
        row.skor_akhir !== undefined
          ? Number(row.skor_akhir)
          : null,
    };
  }

  const serverNow = String(row.server_now ?? "");
  const batasAt = row.batas_at ? String(row.batas_at) : null;
  if (
    String(row.status_jadwal) === "Ditutup" ||
    (batasAt !== null && serverNow > batasAt)
  ) {
    const fin = await finalisasiPesertaUjian(client, idPeserta);
    return {
      tercatat: false,
      tingkat,
      pelanggaranEfektif: Number(row.pelanggaran_efektif ?? 0),
      batasPelanggaran,
      isTerkunci: false,
      alasanTerkunci: null,
      statusKoreksi: fin.statusKoreksi,
      skorAkhir:
        fin.statusKoreksi === "Selesai" && modeHasil !== "sembunyikan"
          ? fin.skorAkhir
          : null,
    };
  }

  let wasTerkunci = false;
  let pelanggaranEfektifBaru = Number(row.pelanggaran_efektif ?? 0);
  let isTerkunciBaru = Number(row.is_terkunci ?? 0) === 1;
  let alasanTerkunciBaru = row.alasan_terkunci
    ? String(row.alasan_terkunci)
    : null;
  let perluAutoKumpul = false;

  const tx = await client.transaction("write");
  try {
    const cekTx = await tx.execute({
      sql: `SELECT status_koreksi, is_terkunci, pelanggaran_efektif, alasan_terkunci
              FROM ujian_peserta
             WHERE id_peserta = ?
             LIMIT 1;`,
      args: [idPeserta],
    });
    const txRow = cekTx.rows[0];
    const statusTx = String(
      txRow?.status_koreksi ?? "",
    ) as StatusKoreksiPeserta;
    if (statusTx !== "Mengerjakan") {
      await tx.rollback();
      return {
        tercatat: false,
        tingkat,
        pelanggaranEfektif: Number(txRow?.pelanggaran_efektif ?? 0),
        batasPelanggaran,
        isTerkunci: false,
        alasanTerkunci: null,
        statusKoreksi: statusTx || "Selesai",
        skorAkhir: null,
      };
    }

    wasTerkunci = Number(txRow?.is_terkunci ?? 0) === 1;
    const efektifLama = Number(txRow?.pelanggaran_efektif ?? 0);
    pelanggaranEfektifBaru = efektifLama;
    isTerkunciBaru = wasTerkunci;
    alasanTerkunciBaru = txRow?.alasan_terkunci
      ? String(txRow.alasan_terkunci)
      : null;

    if (tingkat === "ringan") {
      const dupRes = await tx.execute({
        sql: `SELECT 1
                FROM ujian_pelanggaran
               WHERE id_peserta = ?
                 AND jenis = ?
                 AND created_at >= datetime('now', '-8 seconds')
               LIMIT 1;`,
        args: [idPeserta, params.jenis],
      });
      if (dupRes.rows[0]) {
        await tx.rollback();
        return {
          tercatat: false,
          tingkat,
          pelanggaranEfektif: efektifLama,
          batasPelanggaran,
          isTerkunci: wasTerkunci,
          alasanTerkunci: alasanTerkunciBaru,
          statusKoreksi: "Mengerjakan",
          skorAkhir: null,
        };
      }
    }

    const detailBersih = params.detail?.trim() || null;
    await tx.execute({
      sql: `INSERT INTO ujian_pelanggaran (
              id_pelanggaran, id_peserta, id_jadwal, jenis, tingkat, detail, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'));`,
      args: [
        buatIdAcak("upl"),
        idPeserta,
        params.idJadwal,
        params.jenis,
        tingkat,
        detailBersih,
      ],
    });

    if (tingkat === "berat" && !wasTerkunci) {
      pelanggaranEfektifBaru = efektifLama + 1;
      if (
        pelanggaranEfektifBaru >= batasPelanggaran &&
        aksiPelanggaran === "kunci_pengawas"
      ) {
        isTerkunciBaru = true;
        alasanTerkunciBaru = params.jenis;
        await tx.execute({
          sql: `UPDATE ujian_peserta
                   SET pelanggaran_efektif = ?,
                       jumlah_pindah_tab = jumlah_pindah_tab + 1,
                       is_terkunci = 1,
                       terkunci_at = datetime('now'),
                       alasan_terkunci = ?,
                       updated_at = datetime('now')
                 WHERE id_peserta = ?;`,
          args: [pelanggaranEfektifBaru, params.jenis, idPeserta],
        });
      } else {
        await tx.execute({
          sql: `UPDATE ujian_peserta
                   SET pelanggaran_efektif = ?,
                       jumlah_pindah_tab = jumlah_pindah_tab + 1,
                       updated_at = datetime('now')
                 WHERE id_peserta = ?;`,
          args: [pelanggaranEfektifBaru, idPeserta],
        });
        if (
          pelanggaranEfektifBaru >= batasPelanggaran &&
          aksiPelanggaran === "auto_kumpul"
        ) {
          perluAutoKumpul = true;
        }
      }
    }

    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  if (perluAutoKumpul && !wasTerkunci) {
    const fin = await finalisasiPesertaUjian(client, idPeserta);
    return {
      tercatat: true,
      tingkat,
      pelanggaranEfektif: pelanggaranEfektifBaru,
      batasPelanggaran,
      isTerkunci: false,
      alasanTerkunci: null,
      statusKoreksi: fin.statusKoreksi,
      skorAkhir:
        fin.statusKoreksi === "Selesai" && modeHasil !== "sembunyikan"
          ? fin.skorAkhir
          : null,
    };
  }

  return {
    tercatat: true,
    tingkat,
    pelanggaranEfektif: pelanggaranEfektifBaru,
    batasPelanggaran,
    isTerkunci: isTerkunciBaru,
    alasanTerkunci: alasanTerkunciBaru,
    statusKoreksi: "Mengerjakan",
    skorAkhir: null,
  };
}

export interface StatusKunciSiswaData {
  isTerkunci: boolean;
  alasanTerkunci: string | null;
  terkunciAt: string | null;
  pelanggaranEfektif: number;
  batasPelanggaran: number;
  statusKoreksi: StatusKoreksiPeserta;
  sisaDetik: number;
  serverNow: string;
  skorAkhir: number | null;
}

export async function cekStatusKunciSiswa(
  client: Client,
  idSiswa: string,
  idRombel: string,
  idJadwal: string,
  tokenPerangkat?: string | null,
): Promise<StatusKunciSiswaData> {
  const res = await client.execute({
    sql: `SELECT ps.id_peserta, ps.status_koreksi, ps.batas_at, ps.skor_akhir,
                 ps.pelanggaran_efektif, ps.is_terkunci, ps.terkunci_at, ps.alasan_terkunci,
                 ps.token_perangkat_hash,
                 j.status AS status_jadwal, j.selesai_at, j.batas_pelanggaran,
                 j.kunci_perangkat, j.mode_hasil,
                 datetime('now') AS server_now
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
  const kunciPerangkat = Number(row.kunci_perangkat ?? 0) === 1;
  await verifikasiDanIkatPerangkat(client, {
    idPeserta,
    idJadwal,
    kunciPerangkat,
    tokenHashDb: row.token_perangkat_hash
      ? String(row.token_perangkat_hash)
      : null,
    tokenPerangkat,
    izinkanKlaimBaru: false,
  });

  const serverNow = String(row.server_now ?? "");
  const batasAt = String(row.batas_at ?? row.selesai_at ?? "");
  const modeHasil = String(row.mode_hasil ?? "skor_saja") as ModeHasilUjian;
  let statusKoreksi = String(row.status_koreksi) as StatusKoreksiPeserta;
  let skorAkhir =
    row.skor_akhir === null || row.skor_akhir === undefined
      ? null
      : Number(row.skor_akhir);
  let isTerkunci = Number(row.is_terkunci ?? 0) === 1;

  if (
    statusKoreksi === "Mengerjakan" &&
    (String(row.status_jadwal) === "Ditutup" || serverNow > batasAt)
  ) {
    const fin = await finalisasiPesertaUjian(client, idPeserta);
    statusKoreksi = fin.statusKoreksi;
    skorAkhir = fin.skorAkhir;
    isTerkunci = false;
  }

  return {
    isTerkunci,
    alasanTerkunci:
      isTerkunci && row.alasan_terkunci ? String(row.alasan_terkunci) : null,
    terkunciAt: isTerkunci && row.terkunci_at ? String(row.terkunci_at) : null,
    pelanggaranEfektif: Number(row.pelanggaran_efektif ?? 0),
    batasPelanggaran: Number(row.batas_pelanggaran ?? 3),
    statusKoreksi,
    sisaDetik:
      statusKoreksi === "Mengerjakan" ? selisihDetikUtc(serverNow, batasAt) : 0,
    serverNow,
    skorAkhir:
      statusKoreksi === "Selesai" && modeHasil !== "sembunyikan"
        ? skorAkhir
        : null,
  };
}

export interface LogPelanggaranItem {
  idPelanggaran: string;
  jenis: JenisPelanggaranUjian;
  tingkat: TingkatPelanggaranUjian;
  detail: string | null;
  createdAt: string;
}

export interface PesertaPengawasanItem {
  idSiswa: string;
  namaSiswa: string;
  nis: string | null;
  nisn: string | null;
  idPeserta: string | null;
  statusKoreksi: StatusKoreksiPeserta;
  mulaiAt: string | null;
  batasAt: string | null;
  kumpulAt: string | null;
  sisaDetik: number;
  jumlahTerjawab: number;
  pelanggaranEfektif: number;
  isTerkunci: boolean;
  terkunciAt: string | null;
  alasanTerkunci: string | null;
  jumlahBukaKunci: number;
  perangkatTerikat: boolean;
  jumlahResetPerangkat: number;
  totalPelanggaranBerat: number;
  totalPelanggaranRingan: number;
  pelanggaranTerakhir: LogPelanggaranItem | null;
  logPelanggaran: LogPelanggaranItem[];
}

export interface DataPengawasanUjian {
  serverNow: string;
  totalButir: number;
  jadwal: JadwalUjianRingkas;
  ringkasan: {
    totalPeserta: number;
    sedangMengerjakan: number;
    terkunci: number;
    sudahKumpul: number;
    totalPelanggaranBerat: number;
  };
  peserta: PesertaPengawasanItem[];
}

export async function muatDataPengawasanGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
): Promise<DataPengawasanUjian> {
  const jadwal = await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  await autoFinalisasiPesertaJadwal(client, idJadwal);

  const [nowRes, butirRes, siswaRes, logRes] = await Promise.all([
    client.execute("SELECT datetime('now') AS server_now;"),
    client.execute({
      sql: `SELECT COUNT(*) AS total
              FROM ujian_butir
             WHERE id_paket = ? AND is_anulir = 0;`,
      args: [jadwal.idPaket],
    }),
    client.execute({
      sql: `SELECT sd.id_siswa, sd.nama_lengkap, sd.nis, sd.nisn,
                   ps.id_peserta, ps.status_koreksi, ps.mulai_at, ps.batas_at, ps.kumpul_at,
                   ps.pelanggaran_efektif, ps.is_terkunci, ps.terkunci_at, ps.alasan_terkunci,
                   ps.jumlah_buka_kunci, ps.token_perangkat_hash, ps.jumlah_reset_perangkat,
                   (SELECT COUNT(*)
                      FROM ujian_jawaban uj
                     WHERE uj.id_peserta = ps.id_peserta
                       AND (
                         uj.id_gambar_jawaban IS NOT NULL
                         OR (uj.jawaban_json IS NOT NULL AND uj.jawaban_json <> '{}' AND uj.jawaban_json <> '{"pilihanPg":null,"jawabanTeks":null}')
                       )) AS jumlah_terjawab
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
      sql: `SELECT id_pelanggaran, id_peserta, jenis, tingkat, detail, created_at
              FROM ujian_pelanggaran
             WHERE id_jadwal = ?
          ORDER BY created_at DESC, rowid DESC
             LIMIT 1000;`,
      args: [idJadwal],
    }),
  ]);

  const serverNow = String(nowRes.rows[0]?.server_now ?? "");
  const totalButir = Number(butirRes.rows[0]?.total ?? 0);

  const logPerPeserta = new Map<
    string,
    {
      items: LogPelanggaranItem[];
      berat: number;
      ringan: number;
    }
  >();

  for (const row of logRes.rows) {
    const idP = String(row.id_peserta);
    let bucket = logPerPeserta.get(idP);
    if (!bucket) {
      bucket = { items: [], berat: 0, ringan: 0 };
      logPerPeserta.set(idP, bucket);
    }
    const tingkat = (
      String(row.tingkat) === "ringan" ? "ringan" : "berat"
    ) as TingkatPelanggaranUjian;
    if (tingkat === "berat") bucket.berat++;
    else bucket.ringan++;

    if (bucket.items.length < 50) {
      bucket.items.push({
        idPelanggaran: String(row.id_pelanggaran),
        jenis: String(row.jenis) as JenisPelanggaranUjian,
        tingkat,
        detail: row.detail ? String(row.detail) : null,
        createdAt: String(row.created_at ?? ""),
      });
    }
  }

  let sedangMengerjakan = 0;
  let terkunci = 0;
  let sudahKumpul = 0;
  let totalPelanggaranBerat = 0;

  const peserta: PesertaPengawasanItem[] = siswaRes.rows.map((row) => {
    const idPeserta = row.id_peserta ? String(row.id_peserta) : null;
    const statusKoreksi = (
      row.status_koreksi ? String(row.status_koreksi) : "Belum_Mulai"
    ) as StatusKoreksiPeserta;
    const isTerkunci =
      statusKoreksi === "Mengerjakan" && Number(row.is_terkunci ?? 0) === 1;
    const batasAt = row.batas_at ? String(row.batas_at) : null;
    const sisaDetik =
      statusKoreksi === "Mengerjakan" && batasAt
        ? selisihDetikUtc(serverNow, batasAt)
        : 0;

    const logInfo = idPeserta ? logPerPeserta.get(idPeserta) : undefined;
    const berat = logInfo?.berat ?? 0;
    const ringan = logInfo?.ringan ?? 0;
    totalPelanggaranBerat += berat;

    if (statusKoreksi === "Mengerjakan") {
      sedangMengerjakan++;
      if (isTerkunci) terkunci++;
    } else if (
      statusKoreksi === "Menunggu_Uraian" ||
      statusKoreksi === "Selesai"
    ) {
      sudahKumpul++;
    }

    return {
      idSiswa: String(row.id_siswa),
      namaSiswa: String(row.nama_lengkap ?? ""),
      nis: row.nis ? String(row.nis) : null,
      nisn: row.nisn ? String(row.nisn) : null,
      idPeserta,
      statusKoreksi,
      mulaiAt: row.mulai_at ? String(row.mulai_at) : null,
      batasAt,
      kumpulAt: row.kumpul_at ? String(row.kumpul_at) : null,
      sisaDetik,
      jumlahTerjawab: Number(row.jumlah_terjawab ?? 0),
      pelanggaranEfektif: Number(row.pelanggaran_efektif ?? 0),
      isTerkunci,
      terkunciAt: row.terkunci_at ? String(row.terkunci_at) : null,
      alasanTerkunci: row.alasan_terkunci ? String(row.alasan_terkunci) : null,
      jumlahBukaKunci: Number(row.jumlah_buka_kunci ?? 0),
      perangkatTerikat: Boolean(row.token_perangkat_hash),
      jumlahResetPerangkat: Number(row.jumlah_reset_perangkat ?? 0),
      totalPelanggaranBerat: berat,
      totalPelanggaranRingan: ringan,
      pelanggaranTerakhir: logInfo?.items[0] ?? null,
      logPelanggaran: logInfo?.items ?? [],
    };
  });

  return {
    serverNow,
    totalButir,
    jadwal,
    ringkasan: {
      totalPeserta: peserta.length,
      sedangMengerjakan,
      terkunci,
      sudahKumpul,
      totalPelanggaranBerat,
    },
    peserta,
  };
}

export async function bukaKunciPesertaGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
  input: BukaKunciPesertaInput,
): Promise<{
  idPeserta: string;
  pelanggaranEfektif: number;
  isTerkunci: boolean;
}> {
  const jadwal = await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  const res = await client.execute({
    sql: `SELECT id_peserta, status_koreksi, is_terkunci
            FROM ujian_peserta
           WHERE id_peserta = ? AND id_jadwal = ?
           LIMIT 1;`,
    args: [input.idPeserta, idJadwal],
  });
  const row = res.rows[0];
  if (!row) {
    throw new UjianError(
      "PESERTA_TIDAK_DITEMUKAN",
      "Peserta ujian tidak ditemukan pada jadwal ini.",
      404,
    );
  }
  if (String(row.status_koreksi) !== "Mengerjakan") {
    throw new UjianError(
      "PESERTA_SUDAH_SELESAI",
      "Ujian peserta ini sudah dikumpulkan sehingga tidak dapat dibuka kuncinya.",
      400,
    );
  }

  const pelanggaranEfektifBaru =
    input.mode === "reset_nol" ? 0 : Math.max(0, jadwal.batasPelanggaran - 1);

  await client.execute({
    sql: `UPDATE ujian_peserta
             SET is_terkunci = 0,
                 terkunci_at = NULL,
                 alasan_terkunci = NULL,
                 pelanggaran_efektif = ?,
                 jumlah_buka_kunci = jumlah_buka_kunci + 1,
                 updated_at = datetime('now')
           WHERE id_peserta = ? AND id_jadwal = ?;`,
    args: [pelanggaranEfektifBaru, input.idPeserta, idJadwal],
  });

  return {
    idPeserta: input.idPeserta,
    pelanggaranEfektif: pelanggaranEfektifBaru,
    isTerkunci: false,
  };
}

export async function resetPerangkatPesertaGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
  idPeserta: string,
): Promise<{ idPeserta: string; jumlahResetPerangkat: number }> {
  await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  const res = await client.execute({
    sql: `SELECT id_peserta, status_koreksi, jumlah_reset_perangkat
            FROM ujian_peserta
           WHERE id_peserta = ? AND id_jadwal = ?
           LIMIT 1;`,
    args: [idPeserta, idJadwal],
  });
  const row = res.rows[0];
  if (!row) {
    throw new UjianError(
      "PESERTA_TIDAK_DITEMUKAN",
      "Peserta ujian tidak ditemukan pada jadwal ini.",
      404,
    );
  }
  if (String(row.status_koreksi) !== "Mengerjakan") {
    throw new UjianError(
      "PESERTA_SUDAH_SELESAI",
      "Reset perangkat hanya berlaku untuk peserta yang sedang mengerjakan ujian.",
      400,
    );
  }

  await client.execute({
    sql: `UPDATE ujian_peserta
             SET token_perangkat_hash = NULL,
                 jumlah_reset_perangkat = jumlah_reset_perangkat + 1,
                 updated_at = datetime('now')
           WHERE id_peserta = ? AND id_jadwal = ?;`,
    args: [idPeserta, idJadwal],
  });

  return {
    idPeserta,
    jumlahResetPerangkat: Number(row.jumlah_reset_perangkat ?? 0) + 1,
  };
}

export async function paksaKumpulPesertaGuru(
  client: Client,
  idGuru: string,
  idJadwal: string,
  idPeserta: string,
): Promise<{
  idPeserta: string;
  statusKoreksi: StatusKoreksiPeserta;
  skorAkhir: number | null;
  tersinkronNilai: boolean;
}> {
  await ambilJadwalUjianGuru(client, idGuru, idJadwal);
  const res = await client.execute({
    sql: `SELECT id_peserta, status_koreksi, skor_akhir, disinkron_nilai_at
            FROM ujian_peserta
           WHERE id_peserta = ? AND id_jadwal = ?
           LIMIT 1;`,
    args: [idPeserta, idJadwal],
  });
  const row = res.rows[0];
  if (!row) {
    throw new UjianError(
      "PESERTA_TIDAK_DITEMUKAN",
      "Peserta ujian tidak ditemukan pada jadwal ini.",
      404,
    );
  }

  const statusSaatIni = String(row.status_koreksi) as StatusKoreksiPeserta;
  if (statusSaatIni !== "Mengerjakan") {
    return {
      idPeserta,
      statusKoreksi: statusSaatIni,
      skorAkhir:
        row.skor_akhir === null || row.skor_akhir === undefined
          ? null
          : Number(row.skor_akhir),
      tersinkronNilai: Boolean(row.disinkron_nilai_at),
    };
  }

  await client.execute({
    sql: `UPDATE ujian_peserta
             SET is_terkunci = 0,
                 terkunci_at = NULL,
                 alasan_terkunci = NULL,
                 updated_at = datetime('now')
           WHERE id_peserta = ? AND id_jadwal = ?;`,
    args: [idPeserta, idJadwal],
  });

  const fin = await finalisasiPesertaUjian(client, idPeserta);
  return {
    idPeserta,
    statusKoreksi: fin.statusKoreksi,
    skorAkhir: fin.skorAkhir,
    tersinkronNilai: fin.tersinkronNilai,
  };
}
