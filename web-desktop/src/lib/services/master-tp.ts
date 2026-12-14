import "server-only";

import { randomBytes } from "node:crypto";
import type { Client, Transaction } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { PESAN_GURU_BELUM_TERTAUT } from "@/lib/validations/cakupan-guru";
import { FASE_ROMBEL, type FaseRombel } from "@/lib/validations/jenjang";
import {
  BATAS_IMPOR_TP,
  imporMasterTpSchema,
  masterTpDraftSchema,
  PESAN_CAKUPAN_TP_MAPEL,
  salinMasterTpSchema,
  validateMasterTpDraft,
} from "@/lib/validations/master-tp";
import type { MasterTpFilter, MasterTpItem } from "@/types/grades";

/**
 * Layanan Web Master Tujuan Pembelajaran (Fase 1C, FR-08..FR-10),
 * cermin `desktop/master_tp.rs`.
 */

function galat(
  pesan: string,
  status: 400 | 403 | 404 | 409 | 413 | 415 = 400,
): never {
  throw new ApiRequestError(pesan, status);
}

function newId(prefix: string): string {
  return `${prefix}${randomBytes(8).toString("hex")}`;
}

function bolehSemuaMapelTp(actor: OperatorUser): boolean {
  return (
    actor.isSuperadmin ||
    actor.permissions.includes("grades.manage_all") ||
    actor.permissions.includes("grades.configure")
  );
}

async function periksaCakupanMapelTp(
  client: Client | Transaction,
  actor: OperatorUser,
  idMapel: string,
  idTahunAjaran: string,
): Promise<void> {
  if (bolehSemuaMapelTp(actor)) return;
  const idGuru = actor.idKaryawan?.trim() || "";
  if (!idGuru) {
    throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
  }
  const res = await client.execute({
    sql: `SELECT EXISTS(
            SELECT 1 FROM akademik_guru_mapel
            WHERE id_guru = ? AND id_mapel = ? AND (? = '' OR id_tahun_ajaran = ?)
          ) AS boleh;`,
    args: [idGuru, idMapel.trim(), idTahunAjaran.trim(), idTahunAjaran.trim()],
  });
  if (Number(res.rows[0]?.boleh) !== 1) {
    throw new AuthorizationError(PESAN_CAKUPAN_TP_MAPEL, 403);
  }
}

async function verifikasiReferensiTp(
  tx: Transaction,
  idTahunAjaran: string,
  idMapel: string,
  idUnit: string | null,
): Promise<void> {
  const taRes = await tx.execute({
    sql: "SELECT EXISTS(SELECT 1 FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?) AS ada;",
    args: [idTahunAjaran],
  });
  if (Number(taRes.rows[0]?.ada) !== 1) {
    galat("Tahun ajaran tidak ditemukan.");
  }
  const mapelRes = await tx.execute({
    sql: "SELECT EXISTS(SELECT 1 FROM akademik_mapel WHERE id_mapel = ?) AS ada;",
    args: [idMapel],
  });
  if (Number(mapelRes.rows[0]?.ada) !== 1) {
    galat("Mata pelajaran tidak ditemukan.");
  }
  if (idUnit) {
    const unitRes = await tx.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM akademik_unit WHERE id_unit = ?) AS ada;",
      args: [idUnit],
    });
    if (Number(unitRes.rows[0]?.ada) !== 1) {
      galat("Unit tidak ditemukan.");
    }
  }
}

/** Cermin `list_master_tp`. */
export async function listMasterTp(
  client: Client,
  filter?: MasterTpFilter | null,
): Promise<{ items: MasterTpItem[] }> {
  const ta = filter?.id_tahun_ajaran?.trim() || null;
  const sem = filter?.semester?.trim() || null;
  const unit = filter?.id_unit?.trim() || null;
  const fase = filter?.fase?.trim() || null;
  const mapel = filter?.id_mapel?.trim() || null;
  const hanyaAktif = filter?.hanya_aktif === true ? 1 : 0;

  const res = await client.execute({
    sql: `SELECT t.id_tp, t.id_tahun_ajaran, t.semester, t.id_unit, t.fase, t.tingkat,
                 t.id_mapel, t.kode_tp, t.rumusan, t.urutan, t.is_aktif,
                 t.created_by, t.created_at, t.updated_at,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(u.nama_unit, '') AS nama_unit
          FROM master_tp t
          LEFT JOIN akademik_mapel m ON m.id_mapel = t.id_mapel
          LEFT JOIN akademik_unit u ON u.id_unit = t.id_unit
          WHERE (? IS NULL OR t.id_tahun_ajaran = ?)
            AND (? IS NULL OR t.semester = ?)
            AND (? IS NULL OR t.id_unit = ? OR t.id_unit IS NULL)
            AND (? IS NULL OR t.fase = ? OR t.fase IS NULL)
            AND (? IS NULL OR t.id_mapel = ?)
            AND (? = 0 OR t.is_aktif = 1)
          ORDER BY t.urutan ASC, t.kode_tp ASC, t.id_tp ASC
          LIMIT 500;`,
    args: [ta, ta, sem, sem, unit, unit, fase, fase, mapel, mapel, hanyaAktif],
  });

  return {
    items: res.rows.map((row) => ({
      id_tp: String(row.id_tp),
      id_tahun_ajaran: String(row.id_tahun_ajaran),
      semester: row.semester === "Genap" ? "Genap" : "Ganjil",
      id_unit: row.id_unit == null ? null : String(row.id_unit),
      fase: row.fase == null ? null : String(row.fase),
      tingkat: row.tingkat == null ? null : Number(row.tingkat),
      id_mapel: String(row.id_mapel),
      kode_tp: String(row.kode_tp),
      rumusan: String(row.rumusan),
      urutan: Number(row.urutan ?? 0),
      is_aktif: Number(row.is_aktif ?? 1) === 0 ? 0 : 1,
      created_by: row.created_by == null ? null : String(row.created_by),
      created_at: String(row.created_at ?? ""),
      updated_at: String(row.updated_at ?? ""),
      nama_mapel: String(row.nama_mapel ?? ""),
      nama_unit: String(row.nama_unit ?? ""),
    })),
  };
}

/** Cermin `save_master_tp`. */
export async function saveMasterTp(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; id_tp: string; item: MasterTpItem }> {
  const parsed = masterTpDraftSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data Master TP tidak valid.");
  const cek = validateMasterTpDraft(parsed.data);
  if (!cek.ok) galat(cek.error);
  const valid = cek.value;

  await periksaCakupanMapelTp(
    client,
    actor,
    valid.id_mapel,
    valid.id_tahun_ajaran,
  );

  const tx = await client.transaction("write");
  try {
    await verifikasiReferensiTp(
      tx,
      valid.id_tahun_ajaran,
      valid.id_mapel,
      valid.id_unit,
    );
    const idTp = parsed.data.id_tp?.trim() || newId("tp-");
    const dupRes = await tx.execute({
      sql: `SELECT EXISTS(
              SELECT 1 FROM master_tp
              WHERE id_tahun_ajaran = ?
                AND semester = ?
                AND COALESCE(id_unit, '') = COALESCE(?, '')
                AND COALESCE(fase, '') = COALESCE(?, '')
                AND id_mapel = ?
                AND LOWER(TRIM(kode_tp)) = LOWER(?)
                AND id_tp <> ?
            ) AS ada;`,
      args: [
        valid.id_tahun_ajaran,
        valid.semester,
        valid.id_unit,
        valid.fase,
        valid.id_mapel,
        valid.kode_tp,
        idTp,
      ],
    });
    if (Number(dupRes.rows[0]?.ada) === 1) {
      galat("Kode TP sudah dipakai pada mapel dan periode ini.");
    }

    await tx.execute({
      sql: `INSERT INTO master_tp (
              id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
              id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(id_tp) DO UPDATE SET
              id_tahun_ajaran = excluded.id_tahun_ajaran,
              semester = excluded.semester,
              id_unit = excluded.id_unit,
              fase = excluded.fase,
              tingkat = excluded.tingkat,
              id_mapel = excluded.id_mapel,
              kode_tp = excluded.kode_tp,
              rumusan = excluded.rumusan,
              urutan = excluded.urutan,
              is_aktif = excluded.is_aktif,
              updated_at = datetime('now');`,
      args: [
        idTp,
        valid.id_tahun_ajaran,
        valid.semester,
        valid.id_unit,
        valid.fase,
        valid.tingkat,
        valid.id_mapel,
        valid.kode_tp,
        valid.rumusan,
        valid.urutan,
        valid.is_aktif,
        actor.username,
      ],
    });

    const saved = await tx.execute({
      sql: "SELECT created_by, created_at, updated_at FROM master_tp WHERE id_tp = ?;",
      args: [idTp],
    });
    const row = saved.rows[0];
    await tx.commit();
    return {
      sukses: true,
      id_tp: idTp,
      item: {
        id_tp: idTp,
        ...valid,
        created_by: row?.created_by == null ? null : String(row.created_by),
        created_at: String(row?.created_at ?? ""),
        updated_at: String(row?.updated_at ?? ""),
      },
    };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

/** Cermin `delete_master_tp`. */
export async function deleteMasterTp(
  client: Client,
  actor: OperatorUser,
  idTp: string,
): Promise<{ sukses: true }> {
  const cleanId = idTp.trim();
  if (!cleanId) galat("ID TP wajib diisi.");
  const existingRes = await client.execute({
    sql: "SELECT id_mapel, id_tahun_ajaran FROM master_tp WHERE id_tp = ? LIMIT 1;",
    args: [cleanId],
  });
  const existing = existingRes.rows[0];
  if (!existing) {
    galat("Tujuan pembelajaran tidak ditemukan.", 404);
  }
  await periksaCakupanMapelTp(
    client,
    actor,
    String(existing.id_mapel ?? ""),
    String(existing.id_tahun_ajaran ?? ""),
  );

  const tx = await client.transaction("write");
  try {
    const dipakaiRes = await tx.execute({
      sql: `SELECT (
              EXISTS(SELECT 1 FROM nilai_penilaian_tp WHERE id_tp = ?)
              OR EXISTS(SELECT 1 FROM nilai_formatif_tp WHERE id_tp = ?)
            ) AS dipakai;`,
      args: [cleanId, cleanId],
    });
    if (Number(dipakaiRes.rows[0]?.dipakai) === 1) {
      galat(
        "TP sudah dipakai pada penilaian; nonaktifkan saja agar riwayat tetap utuh.",
      );
    }
    await tx.execute({
      sql: "DELETE FROM master_tp WHERE id_tp = ?;",
      args: [cleanId],
    });
    await tx.commit();
    return { sukses: true };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

/** Cermin `copy_master_tp`. */
export async function copyMasterTp(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; disalin: number; dilewati: number }> {
  const parsed = salinMasterTpSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data salin Master TP tidak valid.");
  const sumberTa = parsed.data.sumber_id_tahun_ajaran.trim();
  const sumberSem = parsed.data.sumber_semester.trim();
  const targetTa = parsed.data.target_id_tahun_ajaran.trim();
  const targetSem = parsed.data.target_semester.trim();
  if (!sumberTa || !targetTa) {
    galat("Tahun ajaran sumber dan tujuan wajib dipilih.");
  }
  if (
    (sumberSem !== "Ganjil" && sumberSem !== "Genap") ||
    (targetSem !== "Ganjil" && targetSem !== "Genap")
  ) {
    galat("Semester harus Ganjil atau Genap.");
  }
  if (sumberTa === targetTa && sumberSem === targetSem) {
    galat("Periode sumber dan tujuan tidak boleh sama.");
  }

  const idUnit = parsed.data.id_unit?.trim() || null;
  const fase = parsed.data.fase?.trim() || null;
  if (fase && !FASE_ROMBEL.includes(fase as FaseRombel)) {
    galat("Fase tidak valid.");
  }
  const idMapel = parsed.data.id_mapel?.trim() || null;
  const hanyaAktif = parsed.data.hanya_aktif === false ? 0 : 1;

  if (!bolehSemuaMapelTp(actor)) {
    if (!idMapel) throw new AuthorizationError(PESAN_CAKUPAN_TP_MAPEL, 403);
    await periksaCakupanMapelTp(client, actor, idMapel, targetTa);
  }

  const tx = await client.transaction("write");
  try {
    const targetRes = await tx.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?) AS ada;",
      args: [targetTa],
    });
    if (Number(targetRes.rows[0]?.ada) !== 1) {
      galat("Tahun ajaran tujuan tidak ditemukan.");
    }

    const sumberRows = await tx.execute({
      sql: `SELECT id_unit, fase, tingkat, id_mapel, kode_tp, rumusan, urutan, is_aktif
            FROM master_tp
            WHERE id_tahun_ajaran = ?
              AND semester = ?
              AND (? IS NULL OR id_unit = ? OR id_unit IS NULL)
              AND (? IS NULL OR fase = ? OR fase IS NULL)
              AND (? IS NULL OR id_mapel = ?)
              AND (? = 0 OR is_aktif = 1)
            ORDER BY urutan ASC, kode_tp ASC, id_tp ASC
            LIMIT 500;`,
      args: [
        sumberTa,
        sumberSem,
        idUnit,
        idUnit,
        fase,
        fase,
        idMapel,
        idMapel,
        hanyaAktif,
      ],
    });

    let disalin = 0;
    let dilewati = 0;
    for (const row of sumberRows.rows) {
      const rowUnit = row.id_unit == null ? null : String(row.id_unit);
      const rowFase = row.fase == null ? null : String(row.fase);
      const rowTingkat = row.tingkat == null ? null : Number(row.tingkat);
      const rowMapel = String(row.id_mapel);
      const kodeTp = String(row.kode_tp);
      const rumusan = String(row.rumusan);
      const urutan = Number(row.urutan ?? 0);
      const isAktif = Number(row.is_aktif ?? 1) === 0 ? 0 : 1;

      const adaRes = await tx.execute({
        sql: `SELECT EXISTS(
                SELECT 1 FROM master_tp
                WHERE id_tahun_ajaran = ?
                  AND semester = ?
                  AND COALESCE(id_unit, '') = COALESCE(?, '')
                  AND COALESCE(fase, '') = COALESCE(?, '')
                  AND id_mapel = ?
                  AND LOWER(TRIM(kode_tp)) = LOWER(?)
              ) AS ada;`,
        args: [targetTa, targetSem, rowUnit, rowFase, rowMapel, kodeTp],
      });
      if (Number(adaRes.rows[0]?.ada) === 1) {
        dilewati += 1;
        continue;
      }

      const idTp = newId("tp-");
      await tx.execute({
        sql: `INSERT INTO master_tp (
                id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
                id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'));`,
        args: [
          idTp,
          targetTa,
          targetSem,
          rowUnit,
          rowFase,
          rowTingkat,
          rowMapel,
          kodeTp,
          rumusan,
          urutan,
          isAktif,
          actor.username,
        ],
      });
      disalin += 1;
    }

    await tx.commit();
    return { sukses: true, disalin, dilewati };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

/** Cermin `import_master_tp`. */
export async function importMasterTp(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; tersimpan: number; dilewati: number }> {
  const parsed = imporMasterTpSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data impor Master TP tidak valid.");
  if (parsed.data.items.length > BATAS_IMPOR_TP) {
    galat("Maksimal 300 TP dalam satu impor.");
  }

  await periksaCakupanMapelTp(
    client,
    actor,
    parsed.data.id_mapel,
    parsed.data.id_tahun_ajaran,
  );

  const tx = await client.transaction("write");
  try {
    const defaultUnit = parsed.data.id_unit?.trim() || null;
    await verifikasiReferensiTp(
      tx,
      parsed.data.id_tahun_ajaran.trim(),
      parsed.data.id_mapel.trim(),
      defaultUnit,
    );

    let tersimpan = 0;
    let dilewati = 0;
    for (const [idx, item] of parsed.data.items.entries()) {
      const cek = validateMasterTpDraft({
        id_tahun_ajaran: parsed.data.id_tahun_ajaran,
        semester: parsed.data.semester,
        id_unit: parsed.data.id_unit,
        fase: item.fase ?? parsed.data.fase,
        tingkat: item.tingkat ?? parsed.data.tingkat,
        id_mapel: parsed.data.id_mapel,
        kode_tp: item.kode_tp,
        rumusan: item.rumusan,
        urutan: item.urutan ?? idx + 1,
        is_aktif: item.is_aktif ?? true,
      });
      if (!cek.ok) galat(cek.error);
      const valid = cek.value;

      const adaRes = await tx.execute({
        sql: `SELECT EXISTS(
                SELECT 1 FROM master_tp
                WHERE id_tahun_ajaran = ?
                  AND semester = ?
                  AND COALESCE(id_unit, '') = COALESCE(?, '')
                  AND COALESCE(fase, '') = COALESCE(?, '')
                  AND id_mapel = ?
                  AND LOWER(TRIM(kode_tp)) = LOWER(?)
              ) AS ada;`,
        args: [
          valid.id_tahun_ajaran,
          valid.semester,
          valid.id_unit,
          valid.fase,
          valid.id_mapel,
          valid.kode_tp,
        ],
      });
      if (Number(adaRes.rows[0]?.ada) === 1) {
        dilewati += 1;
        continue;
      }

      const idTp = newId("tp-");
      await tx.execute({
        sql: `INSERT INTO master_tp (
                id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
                id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'));`,
        args: [
          idTp,
          valid.id_tahun_ajaran,
          valid.semester,
          valid.id_unit,
          valid.fase,
          valid.tingkat,
          valid.id_mapel,
          valid.kode_tp,
          valid.rumusan,
          valid.urutan,
          valid.is_aktif,
          actor.username,
        ],
      });
      tersimpan += 1;
    }

    await tx.commit();
    return { sukses: true, tersimpan, dilewati };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}
