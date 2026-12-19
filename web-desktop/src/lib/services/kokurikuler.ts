import "server-only";

import { randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { pastikanRombelTidakBeku } from "@/lib/services/rapor-beku";
import {
  IZIN_NILAI_SEMUA_GURU,
  PESAN_GURU_BELUM_TERTAUT,
} from "@/lib/validations/cakupan-guru";
import {
  dimensiKokurikulerBawaan,
  hapusProjekSchema,
  idKokurikulerNilai,
  MAKS_CATATAN_PROSES,
  MAKS_DESKRIPSI_PROJEK,
  MAKS_JUDUL_PROJEK,
  projekFilterSchema,
  simpanNilaiProjekBatchSchema,
  simpanProjekSchema,
  skorProjekQuerySchema,
  unicodeLengthKokurikuler,
  validasiCapaianJson,
  validasiSubElemenProjek,
} from "@/lib/validations/kokurikuler";
import {
  KUNCI_NILAI_TERKUNCI,
  PESAN_NILAI_TERKUNCI,
  semesterTerkunci,
} from "@/lib/validations/kunci-nilai";
import type { Semester } from "@/types/grades";
import type {
  KokurikulerProjectScoresData,
  KokurikulerProjekItem,
} from "@/types/rapor";

/**
 * Layanan Web Kokurikuler / Projek P5 (Fase 2A, FR-15..FR-16),
 * cermin `desktop/kokurikuler.rs`.
 */

const punya = (actor: OperatorUser, izin: string) =>
  actor.isSuperadmin || actor.permissions.includes(izin as never);

function galat(pesan: string, status: 400 | 403 | 404 | 409 = 400): never {
  throw new ApiRequestError(pesan, status);
}

async function cekKunciSemesterWeb(
  client: Client,
  actor: OperatorUser,
  idTahunAjaran: string,
  semester: string,
) {
  if (punya(actor, IZIN_NILAI_SEMUA_GURU)) return;
  const res = await client.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
    args: [KUNCI_NILAI_TERKUNCI],
  });
  const raw = res.rows[0]?.value == null ? null : String(res.rows[0].value);
  if (semesterTerkunci(raw, idTahunAjaran, semester)) {
    throw new AuthorizationError(PESAN_NILAI_TERKUNCI, 403);
  }
}

export function listKokurikulerDimensions() {
  return { items: dimensiKokurikulerBawaan() };
}

export async function listKokurikulerProjects(
  client: Client,
  rawFilter: unknown,
): Promise<{ items: KokurikulerProjekItem[] }> {
  const parsed = projekFilterSchema.safeParse(rawFilter);
  if (!parsed.success) galat("Filter projek kokurikuler tidak valid.");
  const { id_tahun_ajaran, semester, id_rombel, id_unit } = parsed.data;

  const res = await client.execute({
    sql: `SELECT p.id_projek, p.id_tahun_ajaran, p.semester, p.id_unit, p.id_rombel,
                 p.fase, p.tema, p.judul, p.deskripsi, p.id_koordinator,
                 p.sub_elemen_json, p.urutan, p.is_aktif, p.created_at, p.updated_at,
                 (SELECT COUNT(*) FROM kokurikuler_nilai n WHERE n.id_projek = p.id_projek) AS jumlah_dinilai
          FROM kokurikuler_projek p
          WHERE p.id_tahun_ajaran = ?1
            AND p.semester = ?2
            AND (?3 IS NULL OR p.id_rombel = ?3)
            AND (?4 IS NULL OR p.id_unit = ?4)
          ORDER BY p.urutan ASC, p.created_at ASC
          LIMIT 200;`,
    args: [id_tahun_ajaran, semester, id_rombel || null, id_unit || null],
  });

  const items: KokurikulerProjekItem[] = res.rows.map((row) => ({
    id_projek: String(row.id_projek),
    id_tahun_ajaran: String(row.id_tahun_ajaran),
    semester: String(row.semester) as Semester,
    id_unit: row.id_unit == null ? null : String(row.id_unit),
    id_rombel: String(row.id_rombel),
    fase: row.fase == null ? null : String(row.fase),
    tema: String(row.tema),
    judul: String(row.judul),
    deskripsi: row.deskripsi == null ? null : String(row.deskripsi),
    id_koordinator:
      row.id_koordinator == null ? null : String(row.id_koordinator),
    sub_elemen: JSON.parse(String(row.sub_elemen_json || "[]")) as string[],
    urutan: Number(row.urutan ?? 0),
    is_aktif: Number(row.is_aktif ?? 1),
    jumlah_dinilai: Number(row.jumlah_dinilai ?? 0),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }));

  return { items };
}

export async function saveKokurikulerProject(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; id_projek: string }> {
  const parsed = simpanProjekSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data projek kokurikuler tidak valid.");
  const draft = parsed.data;

  if (unicodeLengthKokurikuler(draft.judul) > MAKS_JUDUL_PROJEK) {
    galat(`Judul projek maksimal ${MAKS_JUDUL_PROJEK} karakter.`);
  }
  if (
    draft.deskripsi &&
    unicodeLengthKokurikuler(draft.deskripsi) > MAKS_DESKRIPSI_PROJEK
  ) {
    galat(`Deskripsi projek maksimal ${MAKS_DESKRIPSI_PROJEK} karakter.`);
  }
  const subCheck = validasiSubElemenProjek(draft.sub_elemen);
  if (!subCheck.ok) galat(subCheck.error);

  await cekKunciSemesterWeb(
    client,
    actor,
    draft.id_tahun_ajaran,
    draft.semester,
  );
  await pastikanRombelTidakBeku(
    client,
    draft.id_tahun_ajaran,
    draft.semester,
    draft.id_rombel,
  );

  let idKoordinator = draft.id_koordinator?.trim() || null;
  if (!punya(actor, IZIN_NILAI_SEMUA_GURU) && !idKoordinator) {
    const idGuru = actor.idKaryawan?.trim() || "";
    if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
    idKoordinator = idGuru;
  }

  const idProjek =
    draft.id_projek?.trim() || `kkp-${randomUUID().replaceAll("-", "")}`;
  const existing = await client.execute({
    sql: "SELECT id_koordinator FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;",
    args: [idProjek],
  });
  if (existing.rows[0] && !punya(actor, IZIN_NILAI_SEMUA_GURU)) {
    const idGuru = actor.idKaryawan?.trim() || "";
    if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
    const koord = existing.rows[0].id_koordinator
      ? String(existing.rows[0].id_koordinator)
      : "";
    if (koord && koord !== idGuru) {
      throw new AuthorizationError(
        "Projek kokurikuler ini dikelola oleh koordinator lain.",
        403,
      );
    }
  }

  await client.execute({
    sql: `INSERT INTO kokurikuler_projek (
            id_projek, id_tahun_ajaran, semester, id_unit, id_rombel, fase,
            tema, judul, deskripsi, id_koordinator, sub_elemen_json, urutan,
            is_aktif, created_by, created_at, updated_at
          ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
            datetime('now', '+7 hours'), datetime('now', '+7 hours')
          )
          ON CONFLICT(id_projek) DO UPDATE SET
            id_unit = excluded.id_unit,
            id_rombel = excluded.id_rombel,
            fase = excluded.fase,
            tema = excluded.tema,
            judul = excluded.judul,
            deskripsi = excluded.deskripsi,
            id_koordinator = excluded.id_koordinator,
            sub_elemen_json = excluded.sub_elemen_json,
            urutan = excluded.urutan,
            is_aktif = excluded.is_aktif,
            updated_at = datetime('now', '+7 hours');`,
    args: [
      idProjek,
      draft.id_tahun_ajaran,
      draft.semester,
      draft.id_unit?.trim() || null,
      draft.id_rombel,
      draft.fase ?? null,
      draft.tema,
      draft.judul,
      draft.deskripsi?.trim() || null,
      idKoordinator,
      JSON.stringify(subCheck.value),
      draft.urutan,
      draft.is_aktif ? 1 : 0,
      actor.username,
    ],
  });

  return { sukses: true, id_projek: idProjek };
}

export async function deleteKokurikulerProject(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{ sukses: true }> {
  const parsed = hapusProjekSchema.safeParse(rawBody);
  if (!parsed.success) galat("ID projek wajib diisi.");
  const idProjek = parsed.data.id_projek;

  const existing = await client.execute({
    sql: "SELECT id_tahun_ajaran, semester, id_rombel, id_koordinator FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;",
    args: [idProjek],
  });
  const row = existing.rows[0];
  if (!row) galat("Projek kokurikuler tidak ditemukan.", 404);

  const ta = String(row.id_tahun_ajaran);
  const sem = String(row.semester);
  const idRombel = String(row.id_rombel);
  await cekKunciSemesterWeb(client, actor, ta, sem);
  await pastikanRombelTidakBeku(client, ta, sem, idRombel);

  if (!punya(actor, IZIN_NILAI_SEMUA_GURU)) {
    const idGuru = actor.idKaryawan?.trim() || "";
    if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
    const koord = row.id_koordinator ? String(row.id_koordinator) : "";
    if (koord && koord !== idGuru) {
      throw new AuthorizationError(
        "Projek kokurikuler ini dikelola oleh koordinator lain.",
        403,
      );
    }
  }

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: "DELETE FROM kokurikuler_nilai WHERE id_projek = ?1;",
      args: [idProjek],
    });
    await tx.execute({
      sql: "DELETE FROM kokurikuler_projek WHERE id_projek = ?1;",
      args: [idProjek],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }

  return { sukses: true };
}

export async function getKokurikulerProjectScores(
  client: Client,
  rawBody: unknown,
): Promise<KokurikulerProjectScoresData> {
  const parsed = skorProjekQuerySchema.safeParse(rawBody);
  if (!parsed.success) galat("ID projek wajib diisi.");

  const projRes = await client.execute({
    sql: `SELECT id_projek, id_tahun_ajaran, semester, id_unit, id_rombel, fase,
                 tema, judul, deskripsi, id_koordinator, sub_elemen_json, urutan,
                 is_aktif, created_at, updated_at
          FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;`,
    args: [parsed.data.id_projek],
  });
  const prow = projRes.rows[0];
  if (!prow) galat("Projek kokurikuler tidak ditemukan.", 404);

  const projek: KokurikulerProjekItem = {
    id_projek: String(prow.id_projek),
    id_tahun_ajaran: String(prow.id_tahun_ajaran),
    semester: String(prow.semester) as Semester,
    id_unit: prow.id_unit == null ? null : String(prow.id_unit),
    id_rombel: String(prow.id_rombel),
    fase: prow.fase == null ? null : String(prow.fase),
    tema: String(prow.tema),
    judul: String(prow.judul),
    deskripsi: prow.deskripsi == null ? null : String(prow.deskripsi),
    id_koordinator:
      prow.id_koordinator == null ? null : String(prow.id_koordinator),
    sub_elemen: JSON.parse(String(prow.sub_elemen_json || "[]")) as string[],
    urutan: Number(prow.urutan ?? 0),
    is_aktif: Number(prow.is_aktif ?? 1),
    jumlah_dinilai: 0,
    created_at: String(prow.created_at),
    updated_at: String(prow.updated_at),
  };

  const nilaiRes = await client.execute({
    sql: `SELECT id_nilai_projek, id_siswa, capaian_json, catatan_proses, updated_at
          FROM kokurikuler_nilai
          WHERE id_projek = ?1
          LIMIT 300;`,
    args: [projek.id_projek],
  });
  const nilaiMap = new Map<
    string,
    {
      id_nilai_projek: string;
      capaian: Record<string, "MB" | "SB" | "BSH" | "SAB">;
      catatan_proses: string | null;
      updated_at: string;
    }
  >();
  for (const r of nilaiRes.rows) {
    nilaiMap.set(String(r.id_siswa), {
      id_nilai_projek: String(r.id_nilai_projek),
      capaian: JSON.parse(String(r.capaian_json || "{}")),
      catatan_proses:
        r.catatan_proses == null ? null : String(r.catatan_proses),
      updated_at: String(r.updated_at),
    });
  }

  const siswaRes = await client.execute({
    sql: `SELECT id_siswa, nis, nama_lengkap
          FROM siswa_data
          WHERE id_rombel = ?1 AND status = 'Aktif'
          ORDER BY nama_lengkap ASC
          LIMIT 200;`,
    args: [projek.id_rombel],
  });

  const items = siswaRes.rows.map((s) => {
    const idSiswa = String(s.id_siswa);
    const ex = nilaiMap.get(idSiswa);
    return {
      id_siswa: idSiswa,
      nis: s.nis == null ? null : String(s.nis),
      nama_lengkap: String(s.nama_lengkap),
      id_nilai_projek: ex?.id_nilai_projek ?? null,
      capaian: ex?.capaian ?? {},
      catatan_proses: ex?.catatan_proses ?? null,
      updated_at: ex?.updated_at ?? null,
    };
  });

  return { projek, items };
}

export async function saveKokurikulerProjectScores(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; tersimpan: number }> {
  const parsed = simpanNilaiProjekBatchSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data capaian kokurikuler tidak valid.");
  const { id_projek, items } = parsed.data;

  const projRes = await client.execute({
    sql: `SELECT id_tahun_ajaran, semester, id_rombel, id_koordinator, sub_elemen_json
          FROM kokurikuler_projek WHERE id_projek = ?1 LIMIT 1;`,
    args: [id_projek],
  });
  const prow = projRes.rows[0];
  if (!prow) galat("Projek kokurikuler tidak ditemukan.", 404);

  const ta = String(prow.id_tahun_ajaran);
  const sem = String(prow.semester);
  const idRombel = String(prow.id_rombel);
  await cekKunciSemesterWeb(client, actor, ta, sem);
  await pastikanRombelTidakBeku(client, ta, sem, idRombel);

  if (!punya(actor, IZIN_NILAI_SEMUA_GURU)) {
    const idGuru = actor.idKaryawan?.trim() || "";
    if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
    const koord = prow.id_koordinator ? String(prow.id_koordinator) : "";
    if (koord && koord !== idGuru) {
      throw new AuthorizationError(
        "Projek kokurikuler ini dikelola oleh koordinator lain.",
        403,
      );
    }
  }

  const subTarget = JSON.parse(
    String(prow.sub_elemen_json || "[]"),
  ) as string[];
  const siap: Array<{
    idNilai: string;
    idSiswa: string;
    capaianJson: string;
    catatan: string | null;
  }> = [];

  for (const item of items) {
    const validCap = validasiCapaianJson(item.capaian, subTarget);
    if (!validCap.ok) galat(validCap.error);
    const catatan = item.catatan_proses?.trim() || null;
    if (catatan && unicodeLengthKokurikuler(catatan) > MAKS_CATATAN_PROSES) {
      galat(`Catatan proses maksimal ${MAKS_CATATAN_PROSES} karakter.`);
    }
    siap.push({
      idNilai: idKokurikulerNilai(id_projek, item.id_siswa),
      idSiswa: item.id_siswa,
      capaianJson: JSON.stringify(validCap.value),
      catatan,
    });
  }

  const tx = await client.transaction("write");
  try {
    for (const row of siap) {
      await tx.execute({
        sql: `INSERT INTO kokurikuler_nilai (
                id_nilai_projek, id_projek, id_siswa, capaian_json, catatan_proses,
                updated_by, created_at, updated_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
              ON CONFLICT(id_nilai_projek) DO UPDATE SET
                capaian_json = excluded.capaian_json,
                catatan_proses = excluded.catatan_proses,
                updated_by = excluded.updated_by,
                updated_at = datetime('now', '+7 hours');`,
        args: [
          row.idNilai,
          id_projek,
          row.idSiswa,
          row.capaianJson,
          row.catatan,
          actor.username,
        ],
      });
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }

  return { sukses: true, tersimpan: siap.length };
}
