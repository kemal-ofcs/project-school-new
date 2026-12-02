import "server-only";

import { randomBytes } from "node:crypto";
import type { Client, Transaction } from "@libsql/client";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import {
  assertAkunBayar,
  type BarisTulis,
  balikJurnalTx,
  tulisJurnalTx,
} from "@/lib/services/accounting";
import { formatRupiah, idPembalik } from "@/lib/validations/accounting";
import {
  AKUN_KAS,
  AKUN_PIUTANG_KARYAWAN,
  aturanKeputusan,
  type ItemPayroll,
  idAngsuranGaji,
  idJurnalPayroll,
  idJurnalPencairan,
  idPembatalanPinjaman,
  idPencairan,
  idTunda,
  isValidPeriode,
  MAKS_KETERANGAN_PINJAMAN,
  type PinjamanAktif,
  pelakuKasbonSendiriDitolak,
  pemutusKasbonDitolak,
  pinjamanDraftSchema,
  type StatusPinjaman,
  susunJurnalPayroll,
  validatePelunasan,
  validatePinjaman,
} from "@/lib/validations/loan";
import type { DetailPinjaman, OrangPeminjam, PinjamanItem } from "@/types/loan";

/**
 * Sisi Web kasbon karyawan, cermin `desktop/loan.rs`. Pesan galat wajib sama
 * dengan Rust. Web menulis langsung ke database cloud; trigger `sync_pulse`
 * membuat setiap perangkat menarik perubahannya.
 */

type Executor = Client | Transaction;

function newId(prefix: string): string {
  return `${prefix}${randomBytes(16).toString("hex")}`;
}

function text(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

async function withTransaction<T>(
  client: Client,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const tx = await client.transaction("write");
  try {
    const result = await work(tx);
    await tx.commit();
    return result;
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

async function hariIni(tx: Executor): Promise<string> {
  const result = await tx.execute("SELECT date('now', '+7 hours') AS hari;");
  return String(result.rows[0]?.hari ?? "");
}

/** Cermin `PENDING_SQL`: potongan di proses gaji yang belum dibayar/ditolak. */
const PENDING_SQL = `COALESCE((
        SELECT SUM(CAST(json_extract(k.value, '$.jumlah') AS INTEGER))
        FROM payroll_items i
        JOIN payroll_runs r ON r.id = i.payroll_run_id,
             json_each(CASE WHEN json_valid(i.breakdown_snapshot) THEN i.breakdown_snapshot ELSE '{}' END, '$.kasbon') k
        WHERE r.status NOT IN ('PAID', 'REJECTED')
          AND json_extract(k.value, '$.id_pinjaman') = p.id_pinjaman
    ), 0)`;

const BAYAR_SQL = `COALESCE((
        SELECT SUM(m.jumlah) FROM keu_pinjaman_mutasi m
        WHERE m.id_pinjaman = p.id_pinjaman
          AND m.jenis IN ('Angsuran Gaji', 'Pelunasan Tunai')
    ), 0)`;

export interface KonteksPelakuKasbon {
  idKaryawan?: string | null;
  isSuperadmin?: boolean;
}

// ── Pembacaan ───────────────────────────────────────────────────────────────

export async function listLoans(
  client: Client,
): Promise<{ items: PinjamanItem[] }> {
  const result = await client.execute(
    `SELECT p.id_pinjaman, p.id_karyawan, p.nama_karyawan, p.pokok, p.cicilan,
            p.mulai_potong, p.keterangan, p.status, p.tanggal_pengajuan, p.tanggal_cair,
            ${BAYAR_SQL} AS bayar,
            ${PENDING_SQL} AS pending,
            (SELECT group_concat(t.periode, ',') FROM keu_pinjaman_tunda t
              WHERE t.id_pinjaman = p.id_pinjaman) AS tunda
     FROM keu_pinjaman p
     ORDER BY CASE p.status WHEN 'Diajukan' THEN 0 WHEN 'Disetujui' THEN 1 ELSE 2 END,
              p.created_at DESC, p.id_pinjaman
     LIMIT 1000;`,
  );
  return {
    items: result.rows.map((row) => {
      const pokok = Number(row.pokok);
      const bayar = Number(row.bayar);
      const status = String(row.status) as StatusPinjaman;
      const sisa = pokok - bayar;
      return {
        id_pinjaman: String(row.id_pinjaman),
        id_karyawan: String(row.id_karyawan),
        nama_karyawan: String(row.nama_karyawan),
        pokok,
        cicilan: Number(row.cicilan),
        mulai_potong: String(row.mulai_potong),
        keterangan: text(row.keterangan),
        lebih_potong:
          (status === "Disetujui" && sisa < 0) ||
          (status === "Dibatalkan" && bayar > 0),
        status,
        tanggal_pengajuan: String(row.tanggal_pengajuan),
        tanggal_cair: text(row.tanggal_cair),
        terbayar: bayar,
        sisa,
        potongan_tertunda: Number(row.pending),
        tunda: row.tunda ? String(row.tunda).split(",") : [],
      };
    }),
  };
}

export async function loanDetail(
  client: Client,
  idPinjaman: string,
): Promise<DetailPinjaman> {
  const pinjaman = await client.execute({
    sql: `SELECT p.id_pinjaman, p.id_karyawan, p.nama_karyawan, p.pokok, p.cicilan, p.mulai_potong,
                 p.keterangan, p.status, p.tanggal_pengajuan, p.diajukan_oleh, p.diputuskan_oleh,
                 p.tanggal_cair, p.id_akun_kas, p.created_at, p.updated_at,
                 ${BAYAR_SQL} AS bayar,
                 ${PENDING_SQL} AS pending
          FROM keu_pinjaman p WHERE p.id_pinjaman = ?;`,
    args: [idPinjaman],
  });
  const row = pinjaman.rows[0];
  if (!row) throw new Error("Pinjaman tidak ditemukan.");
  const mutasi = await client.execute({
    sql: `SELECT id_mutasi, jenis, jumlah, tanggal, id_ref, id_jurnal, dicatat_oleh, created_at
          FROM keu_pinjaman_mutasi WHERE id_pinjaman = ?
          ORDER BY tanggal, created_at, id_mutasi
          LIMIT 500;`,
    args: [idPinjaman],
  });
  const tunda = await client.execute({
    sql: `SELECT id_tunda, periode, alasan, dibuat_oleh FROM keu_pinjaman_tunda
          WHERE id_pinjaman = ? ORDER BY periode LIMIT 200;`,
    args: [idPinjaman],
  });
  const pokok = Number(row.pokok);
  const bayar = Number(row.bayar);
  const pending = Number(row.pending);
  const status = String(row.status) as StatusPinjaman;
  const sisa = pokok - bayar;
  return {
    pinjaman: {
      id_pinjaman: String(row.id_pinjaman),
      id_karyawan: String(row.id_karyawan),
      nama_karyawan: String(row.nama_karyawan),
      pokok,
      cicilan: Number(row.cicilan),
      mulai_potong: String(row.mulai_potong),
      keterangan: text(row.keterangan),
      status,
      tanggal_pengajuan: String(row.tanggal_pengajuan),
      diajukan_oleh: String(row.diajukan_oleh),
      diputuskan_oleh: text(row.diputuskan_oleh),
      tanggal_cair: text(row.tanggal_cair),
      id_akun_kas: text(row.id_akun_kas),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    },
    mutasi: mutasi.rows.map((item) => ({
      id_mutasi: String(item.id_mutasi),
      jenis: String(item.jenis) as DetailPinjaman["mutasi"][number]["jenis"],
      jumlah: Number(item.jumlah),
      tanggal: String(item.tanggal),
      id_ref: text(item.id_ref),
      id_jurnal: text(item.id_jurnal),
      dicatat_oleh: String(item.dicatat_oleh),
      created_at: String(item.created_at),
    })),
    tunda: tunda.rows.map((item) => ({
      id_tunda: String(item.id_tunda),
      periode: String(item.periode),
      alasan: text(item.alasan),
      dibuat_oleh: String(item.dibuat_oleh),
    })),
    ringkas: {
      terbayar: bayar,
      sisa,
      potongan_tertunda: pending,
      lebih_potong:
        (status === "Disetujui" && sisa < 0) ||
        (status === "Dibatalkan" && bayar > 0),
    },
  };
}

/** Cermin `BUKAN_SISWA_SQL`: siswa tidak punya gaji tempat kasbon dipotong. */
const BUKAN_SISWA_SQL = "LOWER(TRIM(COALESCE(jenis_personil, ''))) <> 'siswa'";

/** Cermin `loan_people`: personil aktif selain siswa, dengan izin kasbon. */
export async function loanPeople(
  client: Client,
): Promise<{ items: OrangPeminjam[] }> {
  const result = await client.execute(
    `SELECT id_unik, nama, divisi FROM master_data
     WHERE COALESCE(status_aktif, 'Aktif') = 'Aktif' AND ${BUKAN_SISWA_SQL}
     ORDER BY nama, id_unik
     LIMIT 3000;`,
  );
  return {
    items: result.rows.map((row) => ({
      id_karyawan: String(row.id_unik),
      nama: String(row.nama),
      divisi: String(row.divisi),
    })),
  };
}

// ── Penulisan ───────────────────────────────────────────────────────────────

export async function saveLoan(
  client: Client,
  operator: string,
  rawDraft: unknown,
): Promise<{ sukses: true; id_pinjaman: string }> {
  const parsed = pinjamanDraftSchema.safeParse(rawDraft);
  if (!parsed.success) throw new Error("Data pinjaman tidak valid.");
  const hasil = validatePinjaman(parsed.data);
  if (!hasil.ok) throw new Error(hasil.error);
  const valid = hasil.value;

  return withTransaction(client, async (tx) => {
    const orang = await tx.execute({
      sql: `SELECT nama, COALESCE(status_aktif, 'Aktif') AS status_aktif FROM master_data
            WHERE id_unik = ? AND ${BUKAN_SISWA_SQL};`,
      args: [valid.id_karyawan],
    });
    if (!orang.rows[0]) throw new Error("Karyawan tidak ditemukan.");
    if (String(orang.rows[0].status_aktif) !== "Aktif") {
      throw new Error(
        "Karyawan sudah nonaktif; tidak dapat mengajukan kasbon.",
      );
    }
    let idPinjaman = parsed.data.id_pinjaman?.trim() ?? "";
    if (idPinjaman) {
      const lama = await tx.execute({
        sql: "SELECT status FROM keu_pinjaman WHERE id_pinjaman = ?;",
        args: [idPinjaman],
      });
      if (!lama.rows[0]) throw new Error("Pinjaman tidak ditemukan.");
      if (String(lama.rows[0].status) !== "Diajukan") {
        throw new Error("Hanya pengajuan yang bisa diubah.");
      }
    } else {
      idPinjaman = newId("pjm-");
    }
    await tx.execute({
      sql: `INSERT INTO keu_pinjaman (
              id_pinjaman, id_karyawan, nama_karyawan, pokok, cicilan, mulai_potong,
              keterangan, status, tanggal_pengajuan, diajukan_oleh, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Diajukan', ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(id_pinjaman) DO UPDATE SET
              id_karyawan = excluded.id_karyawan,
              nama_karyawan = excluded.nama_karyawan,
              pokok = excluded.pokok,
              cicilan = excluded.cicilan,
              mulai_potong = excluded.mulai_potong,
              keterangan = excluded.keterangan,
              diajukan_oleh = excluded.diajukan_oleh,
              updated_at = excluded.updated_at;`,
      args: [
        idPinjaman,
        valid.id_karyawan,
        String(orang.rows[0].nama),
        valid.pokok,
        valid.cicilan,
        valid.mulai_potong,
        valid.keterangan,
        await hariIni(tx),
        operator,
      ],
    });
    return { sukses: true as const, id_pinjaman: idPinjaman };
  });
}

/** Cermin `catat_mutasi_tx`: `OR IGNORE` untuk id deterministik. */
async function catatMutasiTx(
  tx: Transaction,
  data: {
    id_mutasi: string;
    id_pinjaman: string;
    jenis: string;
    jumlah: number;
    tanggal: string;
    id_ref: string | null;
    id_jurnal: string | null;
    dicatat_oleh: string;
  },
) {
  await tx.execute({
    sql: `INSERT OR IGNORE INTO keu_pinjaman_mutasi (
            id_mutasi, id_pinjaman, jenis, jumlah, tanggal, id_ref, id_jurnal,
            dicatat_oleh, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'));`,
    args: [
      data.id_mutasi,
      data.id_pinjaman,
      data.jenis,
      data.jumlah,
      data.tanggal,
      data.id_ref,
      data.id_jurnal,
      data.dicatat_oleh,
    ],
  });
}

function barisDua(
  debitAkun: string,
  kreditAkun: string,
  jumlah: number,
  prefix: string,
): BarisTulis[] {
  return [
    {
      id_baris: `${prefix}-1`,
      id_akun: debitAkun,
      debit: jumlah,
      kredit: 0,
      keterangan: null,
      urutan: 1,
    },
    {
      id_baris: `${prefix}-2`,
      id_akun: kreditAkun,
      debit: 0,
      kredit: jumlah,
      keterangan: null,
      urutan: 2,
    },
  ];
}

async function sisaEfektif(tx: Executor, idPinjaman: string) {
  const result = await tx.execute({
    sql: `SELECT p.pokok - ${BAYAR_SQL} - ${PENDING_SQL} AS sisa
          FROM keu_pinjaman p WHERE p.id_pinjaman = ?;`,
    args: [idPinjaman],
  });
  return Number(result.rows[0]?.sisa ?? 0);
}

export async function decideLoan(
  client: Client,
  operator: string,
  idPinjaman: string,
  aksi: string,
  idAkunKas: string | null,
  pelaku: KonteksPelakuKasbon = {},
): Promise<{ sukses: true; status: StatusPinjaman }> {
  return withTransaction(client, async (tx) => {
    const lama = await tx.execute({
      sql: `SELECT status, pokok, id_karyawan, nama_karyawan, diajukan_oleh, diputuskan_oleh
            FROM keu_pinjaman WHERE id_pinjaman = ?;`,
      args: [idPinjaman],
    });
    const row = lama.rows[0];
    if (!row) throw new Error("Pinjaman tidak ditemukan.");
    const ditolak = pemutusKasbonDitolak({
      aksi,
      pemutus: operator,
      pemutusIdKaryawan: pelaku.idKaryawan ?? null,
      superadmin: Boolean(pelaku.isSuperadmin),
      diajukanOleh: String(row.diajukan_oleh ?? ""),
      idKaryawanPinjaman: String(row.id_karyawan ?? ""),
      diputuskanOleh: text(row.diputuskan_oleh),
    });
    if (ditolak) throw new AuthorizationError(ditolak, 403);
    const statusLama = String(row.status);
    const angsuran = await tx.execute({
      sql: `SELECT EXISTS(SELECT 1 FROM keu_pinjaman_mutasi
                          WHERE id_pinjaman = ? AND jenis IN ('Angsuran Gaji', 'Pelunasan Tunai')) AS ada;`,
      args: [idPinjaman],
    });
    const potongan = await tx.execute({
      sql: `SELECT ${PENDING_SQL} > 0 AS ada FROM keu_pinjaman p WHERE p.id_pinjaman = ?;`,
      args: [idPinjaman],
    });
    const keputusan = aturanKeputusan(
      statusLama,
      aksi,
      Number(angsuran.rows[0]?.ada) === 1,
      Number(potongan.rows[0]?.ada) === 1,
    );
    if (!keputusan.ok) throw new Error(keputusan.error);
    const statusBaru = keputusan.value;
    const pokok = Number(row.pokok);
    const nama = String(row.nama_karyawan);
    const idKaryawan = String(row.id_karyawan);
    const tanggal = await hariIni(tx);

    if (aksi === "setujui") {
      const aktif = await tx.execute({
        sql: `SELECT EXISTS(
                SELECT 1 FROM master_data
                WHERE id_unik = ? AND COALESCE(status_aktif, 'Aktif') = 'Aktif'
                  AND ${BUKAN_SISWA_SQL}
              ) AS ok;`,
        args: [idKaryawan],
      });
      if (Number(aktif.rows[0]?.ok) !== 1) {
        throw new Error(
          "Karyawan sudah nonaktif; kasbon tidak dapat dicairkan.",
        );
      }
      const akun = idAkunKas?.trim() || AKUN_KAS;
      await assertAkunBayar(tx, akun);
      const updated = await tx.execute({
        sql: `UPDATE keu_pinjaman SET status = ?, diputuskan_oleh = ?, tanggal_cair = ?,
                     id_akun_kas = ?, updated_at = datetime('now')
              WHERE id_pinjaman = ? AND status = ?;`,
        args: [statusBaru, operator, tanggal, akun, idPinjaman, statusLama],
      });
      if (updated.rowsAffected !== 1) {
        throw new Error(
          "Status pinjaman baru saja berubah. Muat ulang lalu ulangi.",
        );
      }
      const idJurnal = idJurnalPencairan(idPinjaman);
      await tulisJurnalTx(
        tx,
        {
          id_jurnal: idJurnal,
          tanggal,
          keterangan: `Pencairan kasbon ${nama}`,
          sumber: "Kasbon",
          id_sumber: idPinjaman,
          id_jurnal_batal: null,
          dibuat_oleh: operator,
        },
        barisDua(AKUN_PIUTANG_KARYAWAN, akun, pokok, idJurnal),
      );
      await catatMutasiTx(tx, {
        id_mutasi: idPencairan(idPinjaman),
        id_pinjaman: idPinjaman,
        jenis: "Pencairan",
        jumlah: pokok,
        tanggal,
        id_ref: null,
        id_jurnal: idJurnal,
        dicatat_oleh: operator,
      });
    } else if (aksi === "tolak") {
      const updated = await tx.execute({
        sql: `UPDATE keu_pinjaman SET status = ?, diputuskan_oleh = ?, updated_at = datetime('now')
              WHERE id_pinjaman = ? AND status = ?;`,
        args: [statusBaru, operator, idPinjaman, statusLama],
      });
      if (updated.rowsAffected !== 1) {
        throw new Error(
          "Status pinjaman baru saja berubah. Muat ulang lalu ulangi.",
        );
      }
    } else {
      const updated = await tx.execute({
        sql: `UPDATE keu_pinjaman SET status = ?, updated_at = datetime('now')
              WHERE id_pinjaman = ? AND status = ?;`,
        args: [statusBaru, idPinjaman, statusLama],
      });
      if (updated.rowsAffected !== 1) {
        throw new Error(
          "Status pinjaman baru saja berubah. Muat ulang lalu ulangi.",
        );
      }
      const idJurnal = idJurnalPencairan(idPinjaman);
      await balikJurnalTx(
        tx,
        idJurnal,
        `Pembatalan kasbon ${nama}`,
        operator,
        true,
      );
      await catatMutasiTx(tx, {
        id_mutasi: idPembatalanPinjaman(idPinjaman),
        id_pinjaman: idPinjaman,
        jenis: "Pembatalan",
        jumlah: pokok,
        tanggal,
        id_ref: null,
        id_jurnal: idPembalik(idJurnal),
        dicatat_oleh: operator,
      });
    }
    return { sukses: true as const, status: statusBaru };
  });
}

export async function payOffLoan(
  client: Client,
  operator: string,
  idPinjaman: string,
  jumlah: number,
  idAkunKas: string | null,
  pelaku: KonteksPelakuKasbon = {},
): Promise<{ sukses: true; id_mutasi: string }> {
  return withTransaction(client, async (tx) => {
    const lama = await tx.execute({
      sql: "SELECT status, id_karyawan, nama_karyawan FROM keu_pinjaman WHERE id_pinjaman = ?;",
      args: [idPinjaman],
    });
    const row = lama.rows[0];
    if (!row) throw new Error("Pinjaman tidak ditemukan.");
    const ditolak = pelakuKasbonSendiriDitolak({
      pelakuIdKaryawan: pelaku.idKaryawan ?? null,
      superadmin: Boolean(pelaku.isSuperadmin),
      idKaryawanPinjaman: String(row.id_karyawan ?? ""),
    });
    if (ditolak) throw new AuthorizationError(ditolak, 403);
    if (String(row.status) !== "Disetujui") {
      throw new Error(
        "Hanya pinjaman yang sudah disetujui yang bisa dilunasi.",
      );
    }
    const cek = validatePelunasan(jumlah, await sisaEfektif(tx, idPinjaman));
    if (!cek.ok) throw new Error(cek.error);
    const akun = idAkunKas?.trim() || AKUN_KAS;
    await assertAkunBayar(tx, akun);

    const tanggal = await hariIni(tx);
    const idMutasi = newId("lns-");
    const idJurnal = `jrn-${idMutasi}`;
    await tulisJurnalTx(
      tx,
      {
        id_jurnal: idJurnal,
        tanggal,
        keterangan: `Pelunasan kasbon ${String(row.nama_karyawan)}`,
        sumber: "Kasbon",
        id_sumber: idPinjaman,
        id_jurnal_batal: null,
        dibuat_oleh: operator,
      },
      barisDua(akun, AKUN_PIUTANG_KARYAWAN, jumlah, idJurnal),
    );
    await catatMutasiTx(tx, {
      id_mutasi: idMutasi,
      id_pinjaman: idPinjaman,
      jenis: "Pelunasan Tunai",
      jumlah,
      tanggal,
      id_ref: null,
      id_jurnal: idJurnal,
      dicatat_oleh: operator,
    });
    return { sukses: true as const, id_mutasi: idMutasi };
  });
}

export async function deferLoan(
  client: Client,
  operator: string,
  idPinjaman: string,
  periode: string,
  alasanMentah: string | null,
  pelaku: KonteksPelakuKasbon = {},
): Promise<{ sukses: true; id_tunda: string }> {
  if (!isValidPeriode(periode)) {
    throw new Error("Bulan penundaan tidak valid.");
  }
  const alasan = alasanMentah?.trim() || null;
  if (alasan && Array.from(alasan).length > MAKS_KETERANGAN_PINJAMAN) {
    throw new Error("Alasan penundaan maksimal 100 karakter.");
  }
  return withTransaction(client, async (tx) => {
    const info = await tx.execute({
      sql: `SELECT p.status, p.id_karyawan, p.mulai_potong, p.pokok - ${BAYAR_SQL} AS sisa
            FROM keu_pinjaman p WHERE p.id_pinjaman = ?;`,
      args: [idPinjaman],
    });
    const row = info.rows[0];
    if (!row || String(row.status) !== "Disetujui") {
      throw new Error("Hanya pinjaman yang sudah disetujui yang bisa ditunda.");
    }
    const idKaryawan = String(row.id_karyawan);
    const ditolak = pelakuKasbonSendiriDitolak({
      pelakuIdKaryawan: pelaku.idKaryawan ?? null,
      superadmin: Boolean(pelaku.isSuperadmin),
      idKaryawanPinjaman: idKaryawan,
    });
    if (ditolak) throw new AuthorizationError(ditolak, 403);
    if (Number(row.sisa) <= 0) {
      throw new Error("Pinjaman sudah lunas; tidak perlu ditunda.");
    }
    if (periode < String(row.mulai_potong)) {
      throw new Error(
        "Bulan penundaan tidak boleh sebelum bulan mulai potong.",
      );
    }
    const adaPayroll = await tx.execute({
      sql: `SELECT EXISTS(
              SELECT 1 FROM payroll_runs r
              JOIN payroll_items i ON i.payroll_run_id = r.id
              WHERE r.status <> 'REJECTED'
                AND substr(r.period_start, 1, 7) = ?
                AND i.id_karyawan = ?
            ) AS ada;`,
      args: [periode, idKaryawan],
    });
    if (Number(adaPayroll.rows[0]?.ada) === 1) {
      throw new Error(
        "Proses gaji bulan ini sudah dibuat atau dibayar; tidak bisa menunda cicilan bulan ini.",
      );
    }
    const id = idTunda(idPinjaman, periode);
    const inserted = await tx.execute({
      sql: `INSERT OR IGNORE INTO keu_pinjaman_tunda (id_tunda, id_pinjaman, periode, alasan, dibuat_oleh, created_at)
            VALUES (?, ?, ?, ?, ?, datetime('now'));`,
      args: [id, idPinjaman, periode, alasan, operator],
    });
    if (inserted.rowsAffected === 0) {
      throw new Error("Cicilan bulan ini sudah ditunda.");
    }
    return { sukses: true as const, id_tunda: id };
  });
}

export async function undeferLoan(
  client: Client,
  idTundaHapus: string,
  pelaku: KonteksPelakuKasbon = {},
): Promise<{ sukses: true }> {
  return withTransaction(client, async (tx) => {
    const info = await tx.execute({
      sql: `SELECT t.periode, p.status, p.id_karyawan
            FROM keu_pinjaman_tunda t
            JOIN keu_pinjaman p ON p.id_pinjaman = t.id_pinjaman
            WHERE t.id_tunda = ?;`,
      args: [idTundaHapus],
    });
    const row = info.rows[0];
    if (!row) throw new Error("Data penundaan tidak ditemukan.");
    const idKaryawan = String(row.id_karyawan);
    const ditolak = pelakuKasbonSendiriDitolak({
      pelakuIdKaryawan: pelaku.idKaryawan ?? null,
      superadmin: Boolean(pelaku.isSuperadmin),
      idKaryawanPinjaman: idKaryawan,
    });
    if (ditolak) throw new AuthorizationError(ditolak, 403);
    if (String(row.status) !== "Disetujui") {
      throw new Error("Hanya penundaan pada pinjaman aktif yang bisa dicabut.");
    }
    const sudahDibayar = await tx.execute({
      sql: `SELECT EXISTS(
              SELECT 1 FROM payroll_runs r
              JOIN payroll_items i ON i.payroll_run_id = r.id
              WHERE r.status = 'PAID'
                AND substr(r.period_start, 1, 7) = ?
                AND i.id_karyawan = ?
            ) AS ada;`,
      args: [String(row.periode), idKaryawan],
    });
    if (Number(sudahDibayar.rows[0]?.ada) === 1) {
      throw new Error(
        "Gaji bulan ini sudah dibayar; penundaan tidak bisa dicabut.",
      );
    }
    await tx.execute({
      sql: "DELETE FROM keu_pinjaman_tunda WHERE id_tunda = ?;",
      args: [idTundaHapus],
    });
    return { sukses: true as const };
  });
}

// ── Integrasi payroll ───────────────────────────────────────────────────────

/** Cermin `pinjaman_aktif`: per karyawan, pinjaman tertua lebih dulu, yang lunas tidak ikut. */
export async function pinjamanAktif(
  client: Executor,
  bulan: string,
): Promise<Map<string, PinjamanAktif[]>> {
  const result = await client.execute({
    sql: `SELECT p.id_karyawan, p.id_pinjaman, p.cicilan,
                 p.pokok - ${BAYAR_SQL} - ${PENDING_SQL} AS sisa_efektif
          FROM keu_pinjaman p
          WHERE p.status = 'Disetujui' AND p.mulai_potong <= ?1
            AND NOT EXISTS (SELECT 1 FROM keu_pinjaman_tunda t
                            WHERE t.id_pinjaman = p.id_pinjaman AND t.periode = ?1)
          ORDER BY p.id_karyawan, p.tanggal_cair, p.created_at, p.id_pinjaman
          LIMIT 5000;`,
    args: [bulan],
  });
  const hasil = new Map<string, PinjamanAktif[]>();
  for (const row of result.rows) {
    const sisa = Number(row.sisa_efektif);
    if (sisa <= 0) continue;
    const id = String(row.id_karyawan);
    const daftar = hasil.get(id) ?? [];
    daftar.push({
      id_pinjaman: String(row.id_pinjaman),
      cicilan: Number(row.cicilan),
      sisa_efektif: sisa,
    });
    hasil.set(id, daftar);
  }
  return hasil;
}

/** Cermin `catat_pembayaran_payroll_tx`: angsuran + jurnal payroll, di transaksi transisi PAID. */
export async function catatPembayaranPayrollTx(
  tx: Transaction,
  runId: string,
  idAkunBayar: string,
  operator: string,
): Promise<void> {
  const run = await tx.execute({
    sql: "SELECT period_start, period_end FROM payroll_runs WHERE id = ?;",
    args: [runId],
  });
  const periode = run.rows[0];
  const rows = await tx.execute({
    sql: `SELECT id, gross_salary, net_salary, pph21_amount, bpjs_employee_total,
                 bpjs_company_total, breakdown_snapshot
          FROM payroll_items WHERE payroll_run_id = ?
          ORDER BY id
          LIMIT 5000;`,
    args: [runId],
  });
  const tanggal = await hariIni(tx);
  const idJurnal = idJurnalPayroll(runId);
  const items: ItemPayroll[] = [];
  for (const row of rows.rows) {
    const idItem = String(row.id);
    let kasbon: Array<{ id_pinjaman: string; jumlah: number }> = [];
    try {
      const breakdown = JSON.parse(String(row.breakdown_snapshot ?? "{}"));
      if (Array.isArray(breakdown?.kasbon)) {
        kasbon = breakdown.kasbon
          .filter(
            (entri: { id_pinjaman?: unknown; jumlah?: unknown }) =>
              typeof entri?.id_pinjaman === "string" &&
              Number.isInteger(entri?.jumlah) &&
              Number(entri.jumlah) > 0,
          )
          .map((entri: { id_pinjaman: string; jumlah: number }) => ({
            id_pinjaman: entri.id_pinjaman,
            jumlah: entri.jumlah,
          }));
      }
    } catch {
      kasbon = [];
    }
    for (const entri of kasbon) {
      const idMutasi = idAngsuranGaji(idItem, entri.id_pinjaman);
      const sudahAda = await tx.execute({
        sql: "SELECT EXISTS(SELECT 1 FROM keu_pinjaman_mutasi WHERE id_mutasi = ?) AS ada;",
        args: [idMutasi],
      });
      if (Number(sudahAda.rows[0]?.ada) !== 1) {
        const cekPinjaman = await tx.execute({
          sql: `SELECT p.status, p.nama_karyawan, p.pokok - ${BAYAR_SQL} AS sisa
                FROM keu_pinjaman p WHERE p.id_pinjaman = ?;`,
          args: [entri.id_pinjaman],
        });
        const p = cekPinjaman.rows[0];
        if (!p || String(p.status) !== "Disetujui") {
          const label = p ? String(p.nama_karyawan) : entri.id_pinjaman;
          throw new Error(
            `Kasbon ${label} sudah dibatalkan atau tidak aktif. Tolak batch gaji ini lalu buat ulang.`,
          );
        }
        const sisaAktual = Number(p.sisa);
        if (sisaAktual < entri.jumlah) {
          throw new Error(
            `Sisa kasbon ${String(p.nama_karyawan)} (${formatRupiah(Math.max(0, sisaAktual))}) lebih kecil daripada potongan gaji (${formatRupiah(entri.jumlah)}). Tolak batch gaji ini lalu buat ulang.`,
          );
        }
        await catatMutasiTx(tx, {
          id_mutasi: idMutasi,
          id_pinjaman: entri.id_pinjaman,
          jenis: "Angsuran Gaji",
          jumlah: entri.jumlah,
          tanggal,
          id_ref: idItem,
          id_jurnal: idJurnal,
          dicatat_oleh: operator,
        });
      }
    }
    items.push({
      gross: Number(row.gross_salary),
      net: Number(row.net_salary),
      pph21: Number(row.pph21_amount),
      bpjs_karyawan: Number(row.bpjs_employee_total),
      bpjs_perusahaan: Number(row.bpjs_company_total),
      kasbon: kasbon.reduce((sum, entri) => sum + entri.jumlah, 0),
    });
  }

  const baris = susunJurnalPayroll(items, idAkunBayar).map((item, indeks) => ({
    id_baris: `${idJurnal}-${indeks + 1}`,
    id_akun: item.id_akun,
    debit: item.debit,
    kredit: item.kredit,
    keterangan: null,
    urutan: indeks + 1,
  }));
  if (baris.length >= 2) {
    await tulisJurnalTx(
      tx,
      {
        id_jurnal: idJurnal,
        tanggal,
        keterangan: `Pembayaran gaji periode ${String(periode?.period_start ?? "")} s.d. ${String(periode?.period_end ?? "")}`,
        sumber: "Payroll",
        id_sumber: runId,
        id_jurnal_batal: null,
        dibuat_oleh: operator,
      },
      baris,
    );
  }
}
