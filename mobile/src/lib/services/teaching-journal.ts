import "server-only";

import { db, ensureDbInitialized } from "@/lib/db";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { PESAN_JURNAL_SESI_TIDAK_COCOK } from "@/lib/validations/cakupan-guru";
import {
  type BarisSesiGabunganJurnal,
  pilihSemuaSesiGabungan,
  SESI_GABUNGAN_SEMUA_SQL,
} from "@/lib/validations/class-attendance";
import { parseTpIdsJson, validateTpIds } from "@/lib/validations/master-tp";

export interface TeachingJournalRecord {
  id_jurnal: string;
  id_presensi_mapel: string;
  materi_disampaikan: string | null;
  kendala: string | null;
  tindak_lanjut: string | null;
  paraf_nama: string | null;
  paraf_operator: string;
  paraf_at: string;
  created_at: string;
  updated_at: string;
  tanggal?: string;
  jam_ke?: string;
  materi_pokok?: string;
  id_rombel?: string;
  id_mapel?: string;
  id_guru?: string;
  nama_mapel?: string;
  nama_rombel?: string;
  nama_guru?: string;
  tp_ids?: string[];
}

export async function getTeachingJournal(
  idPresensiMapel: string,
): Promise<TeachingJournalRecord | null> {
  await ensureDbInitialized();
  const cleanId = String(idPresensiMapel || "").trim();
  if (!cleanId) return null;

  const result = await db.execute({
    sql: `
      SELECT j.id_jurnal, j.id_presensi_mapel, j.materi_disampaikan, j.kendala,
             j.tindak_lanjut, j.paraf_nama, j.paraf_operator, j.paraf_at,
             j.created_at, j.updated_at,
             p.tanggal, p.jam_ke, p.materi_pokok,
             m.nama_mapel, r.nama_rombel, g.nama as nama_guru, j.tp_ids
      FROM jurnal_mengajar j
      JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
      LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
      LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
      LEFT JOIN master_data g ON g.id_unik = p.id_guru
      WHERE j.id_presensi_mapel = ?
      LIMIT 1;
    `,
    args: [cleanId],
  });

  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return {
    id_jurnal: String(row.id_jurnal),
    id_presensi_mapel: String(row.id_presensi_mapel),
    materi_disampaikan: row.materi_disampaikan
      ? String(row.materi_disampaikan)
      : null,
    kendala: row.kendala ? String(row.kendala) : null,
    tindak_lanjut: row.tindak_lanjut ? String(row.tindak_lanjut) : null,
    paraf_nama: row.paraf_nama ? String(row.paraf_nama) : null,
    paraf_operator: String(row.paraf_operator),
    paraf_at: String(row.paraf_at),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    tanggal: row.tanggal ? String(row.tanggal) : undefined,
    jam_ke: row.jam_ke ? String(row.jam_ke) : undefined,
    materi_pokok: row.materi_pokok ? String(row.materi_pokok) : undefined,
    nama_mapel: row.nama_mapel ? String(row.nama_mapel) : undefined,
    nama_rombel: row.nama_rombel ? String(row.nama_rombel) : undefined,
    nama_guru: row.nama_guru ? String(row.nama_guru) : undefined,
    tp_ids: parseTpIdsJson(row.tp_ids ? String(row.tp_ids) : null),
  };
}

export async function listTeachingJournals(filter?: {
  idRombel?: string;
  idMapel?: string;
  idGuru?: string;
  tanggalMulai?: string;
  tanggalSelesai?: string;
  limit?: number;
}): Promise<TeachingJournalRecord[]> {
  await ensureDbInitialized();
  // Setiap filter di sini opsional, sehingga pemanggilan tanpa filter berarti
  // "seluruh jurnal mengajar yang pernah dicatat" — satu baris per kelas per
  // jam pelajaran per hari, bertambah selamanya. Batasnya dijepit di sini,
  // pola yang sama dengan `getRiwayatScan` dan `listWaNotifications`.
  //
  // Bawaannya sama dengan pagar maksimumnya: 30 rombel × 8 jam × 20 hari
  // sekolah sudah ±4.800 baris sebulan, jadi bawaan yang lebih kecil akan
  // memotong tampilan sebulan tanpa memberi tahu siapa pun. Angka ini pagar
  // terhadap bencana, bukan ukuran halaman.
  const limit = Math.min(1000, Math.max(1, filter?.limit || 1000));
  const idRombel = filter?.idRombel?.trim() || null;
  const idMapel = filter?.idMapel?.trim() || null;
  const idGuru = filter?.idGuru?.trim() || null;
  const tanggalMulai = filter?.tanggalMulai?.trim() || null;
  const tanggalSelesai = filter?.tanggalSelesai?.trim() || null;

  const result = await db.execute({
    sql: `
      SELECT j.id_jurnal, j.id_presensi_mapel, j.materi_disampaikan, j.kendala,
             j.tindak_lanjut, j.paraf_nama, j.paraf_operator, j.paraf_at,
             j.created_at, j.updated_at,
             p.tanggal, p.jam_ke, p.materi_pokok, p.id_rombel, p.id_mapel, p.id_guru,
             m.nama_mapel, r.nama_rombel, g.nama as nama_guru, j.tp_ids
      FROM jurnal_mengajar j
      JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
      LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
      LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
      LEFT JOIN master_data g ON g.id_unik = p.id_guru
      WHERE (? IS NULL OR p.id_rombel = ?)
        AND (? IS NULL OR p.id_mapel = ?)
        AND (? IS NULL OR p.id_guru = ?)
        AND (? IS NULL OR p.tanggal >= ?)
        AND (? IS NULL OR p.tanggal <= ?)
      ORDER BY p.tanggal DESC, CAST(p.jam_ke AS INTEGER) DESC, p.jam_ke DESC, j.id_jurnal DESC
      LIMIT ?;
    `,
    args: [
      idRombel,
      idRombel,
      idMapel,
      idMapel,
      idGuru,
      idGuru,
      tanggalMulai,
      tanggalMulai,
      tanggalSelesai,
      tanggalSelesai,
      limit,
    ],
  });

  return result.rows.map((row) => ({
    id_jurnal: String(row.id_jurnal),
    id_presensi_mapel: String(row.id_presensi_mapel),
    materi_disampaikan: row.materi_disampaikan
      ? String(row.materi_disampaikan)
      : null,
    kendala: row.kendala ? String(row.kendala) : null,
    tindak_lanjut: row.tindak_lanjut ? String(row.tindak_lanjut) : null,
    paraf_nama: row.paraf_nama ? String(row.paraf_nama) : null,
    paraf_operator: String(row.paraf_operator),
    paraf_at: String(row.paraf_at),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    tanggal: row.tanggal ? String(row.tanggal) : undefined,
    jam_ke: row.jam_ke ? String(row.jam_ke) : undefined,
    materi_pokok: row.materi_pokok ? String(row.materi_pokok) : undefined,
    id_rombel: row.id_rombel ? String(row.id_rombel) : undefined,
    id_mapel: row.id_mapel ? String(row.id_mapel) : undefined,
    id_guru: row.id_guru ? String(row.id_guru) : undefined,
    nama_mapel: row.nama_mapel ? String(row.nama_mapel) : undefined,
    nama_rombel: row.nama_rombel ? String(row.nama_rombel) : undefined,
    nama_guru: row.nama_guru ? String(row.nama_guru) : undefined,
    tp_ids: parseTpIdsJson(row.tp_ids ? String(row.tp_ids) : null),
  }));
}

export async function saveTeachingJournal(
  sessionOperator: string,
  draft: {
    id_jurnal?: string;
    id_presensi_mapel: string;
    materi_disampaikan?: string | null;
    kendala?: string | null;
    tindak_lanjut?: string | null;
    paraf_nama?: string | null;
    /** Salin jurnal ini ke sesi kelas gabungan lain yang belum berjurnal. */
    terapkan_gabungan?: boolean;
    tp_ids?: string[] | null;
  },
) {
  await ensureDbInitialized();
  const idPresensi = String(draft.id_presensi_mapel || "").trim();
  if (!idPresensi) {
    throw new ApiRequestError("Tautan sesi presensi mapel wajib diisi.", 400);
  }

  const operator = String(sessionOperator || "").trim();
  if (!operator) {
    throw new ApiRequestError(
      "Sesi operator tidak valid untuk memaraf jurnal.",
      400,
    );
  }

  const tx = await db.transaction("write");
  try {
    const sessionCheck = await tx.execute({
      sql: "SELECT 1 FROM presensi_mapel WHERE id_presensi_mapel = ? LIMIT 1;",
      args: [idPresensi],
    });
    if (sessionCheck.rows.length === 0) {
      throw new ApiRequestError(
        "Sesi presensi pelajaran tidak ditemukan.",
        404,
      );
    }

    const draftId = draft.id_jurnal?.trim() || "";
    if (draftId) {
      const cekPemilikJurnal = await tx.execute({
        sql: "SELECT id_presensi_mapel FROM jurnal_mengajar WHERE id_jurnal = ? LIMIT 1;",
        args: [draftId],
      });
      const baris = cekPemilikJurnal.rows[0];
      if (baris && String(baris.id_presensi_mapel ?? "") !== idPresensi) {
        throw new ApiRequestError(PESAN_JURNAL_SESI_TIDAK_COCOK, 409);
      }
    }

    const existingRes = await tx.execute({
      sql: "SELECT id_jurnal FROM jurnal_mengajar WHERE id_presensi_mapel = ? LIMIT 1;",
      args: [idPresensi],
    });

    const existingId = existingRes.rows[0]?.id_jurnal
      ? String(existingRes.rows[0].id_jurnal)
      : null;

    const id =
      existingId || draftId || `jrn_${crypto.randomUUID().replace(/-/g, "")}`;

    const tpCheck = validateTpIds(draft.tp_ids);
    if (!tpCheck.ok) {
      throw new ApiRequestError(tpCheck.error, 400);
    }
    if (tpCheck.value.length > 0) {
      const placeholders = tpCheck.value.map(() => "?").join(", ");
      const adaRes = await tx.execute({
        sql: `SELECT COUNT(*) AS jumlah FROM master_tp WHERE id_tp IN (${placeholders});`,
        args: tpCheck.value,
      });
      if (Number(adaRes.rows[0]?.jumlah ?? 0) !== tpCheck.value.length) {
        throw new ApiRequestError(
          "Sebagian TP yang dipilih tidak ditemukan di Master TP.",
          400,
        );
      }
    }
    const tpIdsJson =
      tpCheck.value.length > 0 ? JSON.stringify(tpCheck.value) : null;

    const sqlSimpan = `
      INSERT INTO jurnal_mengajar (
        id_jurnal, id_presensi_mapel, materi_disampaikan, kendala, tindak_lanjut,
        paraf_nama, paraf_operator, paraf_at, tp_ids, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, datetime('now'), datetime('now'))
      ON CONFLICT(id_jurnal) DO UPDATE SET
        id_presensi_mapel = excluded.id_presensi_mapel,
        materi_disampaikan = excluded.materi_disampaikan,
        kendala = excluded.kendala,
        tindak_lanjut = excluded.tindak_lanjut,
        paraf_nama = excluded.paraf_nama,
        paraf_operator = excluded.paraf_operator,
        paraf_at = excluded.paraf_at,
        tp_ids = excluded.tp_ids,
        updated_at = excluded.updated_at;
    `;
    const isi = [
      draft.materi_disampaikan?.trim() || null,
      draft.kendala?.trim() || null,
      draft.tindak_lanjut?.trim() || null,
      draft.paraf_nama?.trim() || null,
      operator,
      tpIdsJson,
    ];

    // Kelas gabungan: jurnal berlaku 100% atomik untuk seluruh sesi serumpun
    // (termasuk yang sudah berjurnal agar suntingan selalu serempak).
    // Cerminan `save_teaching_journal` di `teaching_journal.rs`.
    const gabunganRes = await tx.execute({
      sql: SESI_GABUNGAN_SEMUA_SQL,
      args: [idPresensi],
    });
    const anggotaLain = pilihSemuaSesiGabungan(
      gabunganRes.rows.map(
        (row): BarisSesiGabunganJurnal => ({
          id_presensi_mapel: String(row.id_presensi_mapel ?? ""),
          jam_ke: String(row.jam_ke ?? ""),
          jam_utama: String(row.jam_utama ?? ""),
          id_jurnal: row.id_jurnal ? String(row.id_jurnal) : null,
        }),
      ),
    ).filter((row) => row.id_presensi_mapel !== idPresensi);

    await tx.execute({ sql: sqlSimpan, args: [id, idPresensi, ...isi] });
    for (const row of anggotaLain) {
      await tx.execute({
        sql: sqlSimpan,
        args: [
          row.id_jurnal || `jrn_${crypto.randomUUID().replace(/-/g, "")}`,
          row.id_presensi_mapel,
          ...isi,
        ],
      });
    }
    await tx.commit();

    return {
      sukses: true,
      id_jurnal: id,
      jumlah_gabungan: anggotaLain.length,
    };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

export async function deleteTeachingJournal(idJurnal: string) {
  await ensureDbInitialized();
  const cleanId = String(idJurnal || "").trim();
  if (!cleanId) {
    throw new ApiRequestError("ID Jurnal wajib diisi.", 400);
  }

  const tx = await db.transaction("write");
  try {
    const check = await tx.execute({
      sql: "SELECT id_presensi_mapel FROM jurnal_mengajar WHERE id_jurnal = ? LIMIT 1;",
      args: [cleanId],
    });
    if (check.rows.length === 0) {
      throw new ApiRequestError("Jurnal mengajar tidak ditemukan.", 404);
    }

    const idPresensiUtama = String(check.rows[0]?.id_presensi_mapel ?? "");
    const gabunganRes = await tx.execute({
      sql: SESI_GABUNGAN_SEMUA_SQL,
      args: [idPresensiUtama],
    });
    const anggota = pilihSemuaSesiGabungan(
      gabunganRes.rows.map(
        (row): BarisSesiGabunganJurnal => ({
          id_presensi_mapel: String(row.id_presensi_mapel ?? ""),
          jam_ke: String(row.jam_ke ?? ""),
          jam_utama: String(row.jam_utama ?? ""),
          id_jurnal: row.id_jurnal ? String(row.id_jurnal) : null,
        }),
      ),
    );

    const sesiIds = anggota.map((r) => r.id_presensi_mapel).filter(Boolean);
    const idSet = new Set<string>([cleanId]);
    if (sesiIds.length > 0) {
      const placeholders = sesiIds.map(() => "?").join(", ");
      const semuaJurnal = await tx.execute({
        sql: `SELECT id_jurnal FROM jurnal_mengajar WHERE id_presensi_mapel IN (${placeholders}) LIMIT 100;`,
        args: sesiIds,
      });
      for (const row of semuaJurnal.rows) {
        const jid = String(row.id_jurnal ?? "").trim();
        if (jid) idSet.add(jid);
      }
    }

    const idsToDelete = [...idSet];
    for (const jid of idsToDelete) {
      await tx.execute({
        sql: "DELETE FROM jurnal_mengajar WHERE id_jurnal = ?;",
        args: [jid],
      });
    }
    await tx.commit();

    return { sukses: true, jumlah_dihapus: idsToDelete.length };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}
