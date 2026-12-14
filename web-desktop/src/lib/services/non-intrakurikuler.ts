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
import { isValidDate } from "@/lib/validations/inventory";
import {
  KUNCI_NILAI_TERKUNCI,
  PESAN_NILAI_TERKUNCI,
  semesterTerkunci,
} from "@/lib/validations/kunci-nilai";
import {
  ekskulMasterFilterSchema,
  ekskulScoresFilterSchema,
  fisikFilterSchema,
  hapusEkskulMasterSchema,
  hapusEkskulScoreSchema,
  hapusPklSchema,
  hapusPrestasiSchema,
  hitungDurasiPklBulan,
  idEkskulAnggota,
  idFisikSd,
  MAKS_JUDUL_PRESTASI,
  MAKS_KETERANGAN_NON_INTRA,
  MAKS_LOKASI_PKL,
  MAKS_MITRA_DUDI,
  MAKS_NAMA_EKSKUL,
  pklFilterSchema,
  prestasiFilterSchema,
  simpanEkskulMasterSchema,
  simpanEkskulScoresBatchSchema,
  simpanFisikBatchSchema,
  simpanPklSchema,
  simpanPrestasiSchema,
  tarikUksSchema,
  unicodeLengthNonIntra,
} from "@/lib/validations/non-intrakurikuler";
import type { Semester } from "@/types/grades";
import type {
  EkskulAnggotaNilaiItem,
  EkskulMasterItem,
  FisikKesehatanSdItem,
  PklNilaiSmkItem,
  PrestasiSiswaItem,
} from "@/types/rapor";

/**
 * Layanan Web Ekstrakurikuler, Prestasi, PKL SMK & Fisik/Kesehatan SD
 * (Fase 2B, FR-17..FR-20), cermin `desktop/non_intrakurikuler.rs`.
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

async function cekWaliAtauSemua(
  client: Client,
  actor: OperatorUser,
  idRombel: string,
) {
  if (punya(actor, IZIN_NILAI_SEMUA_GURU)) return;
  const idGuru = actor.idKaryawan?.trim() || "";
  if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
  const res = await client.execute({
    sql: "SELECT EXISTS(SELECT 1 FROM akademik_rombel WHERE id_rombel = ?1 AND id_wali_kelas = ?2) AS boleh;",
    args: [idRombel.trim(), idGuru],
  });
  if (Number(res.rows[0]?.boleh) !== 1) {
    throw new AuthorizationError(
      "Hanya wali kelas rombel ini atau admin yang berwenang.",
      403,
    );
  }
}

// ── Ekstrakurikuler Master ──────────────────────────────────────────────────

export async function listEkskulMaster(
  client: Client,
  rawFilter: unknown,
): Promise<{ items: EkskulMasterItem[] }> {
  const parsed = ekskulMasterFilterSchema.safeParse(rawFilter ?? {});
  const filter = parsed.success ? parsed.data : {};
  const res = await client.execute({
    sql: `SELECT e.id_ekskul, e.id_unit, e.nama_ekskul, e.id_pembina, m.nama AS nama_pembina,
                 e.is_aktif, e.created_at, e.updated_at
          FROM ekskul_master e
          LEFT JOIN master_data m ON m.id_unik = e.id_pembina
          WHERE (?1 IS NULL OR e.id_unit IS NULL OR e.id_unit = ?1)
            AND (?2 IS NULL OR e.is_aktif = ?2)
          ORDER BY e.nama_ekskul ASC
          LIMIT 200;`,
    args: [filter.id_unit || null, filter.hanya_aktif ? 1 : null],
  });
  return {
    items: res.rows.map((r) => ({
      id_ekskul: String(r.id_ekskul),
      id_unit: r.id_unit == null ? null : String(r.id_unit),
      nama_ekskul: String(r.nama_ekskul),
      id_pembina: r.id_pembina == null ? null : String(r.id_pembina),
      nama_pembina: r.nama_pembina == null ? null : String(r.nama_pembina),
      is_aktif: Number(r.is_aktif ?? 1),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    })),
  };
}

export async function saveEkskulMaster(
  client: Client,
  rawDraft: unknown,
): Promise<{ sukses: true; id_ekskul: string }> {
  const parsed = simpanEkskulMasterSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data ekstrakurikuler tidak valid.");
  const draft = parsed.data;
  if (unicodeLengthNonIntra(draft.nama_ekskul) > MAKS_NAMA_EKSKUL) {
    galat(`Nama ekstrakurikuler maksimal ${MAKS_NAMA_EKSKUL} karakter.`);
  }
  const idEkskul =
    draft.id_ekskul?.trim() || `eks-${randomUUID().replaceAll("-", "")}`;
  const idUnit = draft.id_unit?.trim() || null;

  if (draft.is_aktif) {
    const dup = await client.execute({
      sql: `SELECT EXISTS(
              SELECT 1 FROM ekskul_master
              WHERE LOWER(TRIM(nama_ekskul)) = LOWER(?1)
                AND COALESCE(id_unit, '') = COALESCE(?2, '')
                AND id_ekskul != ?3
                AND is_aktif = 1
            ) AS ada;`,
      args: [draft.nama_ekskul, idUnit, idEkskul],
    });
    if (Number(dup.rows[0]?.ada) === 1) {
      galat("Nama ekstrakurikuler sudah ada pada unit ini.");
    }
  }

  await client.execute({
    sql: `INSERT INTO ekskul_master (id_ekskul, id_unit, nama_ekskul, id_pembina, is_aktif, created_at, updated_at)
          VALUES (?1, ?2, ?3, ?4, ?5, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
          ON CONFLICT(id_ekskul) DO UPDATE SET
            id_unit = excluded.id_unit,
            nama_ekskul = excluded.nama_ekskul,
            id_pembina = excluded.id_pembina,
            is_aktif = excluded.is_aktif,
            updated_at = datetime('now', '+7 hours');`,
    args: [
      idEkskul,
      idUnit,
      draft.nama_ekskul,
      draft.id_pembina?.trim() || null,
      draft.is_aktif ? 1 : 0,
    ],
  });
  return { sukses: true, id_ekskul: idEkskul };
}

export async function deleteEkskulMaster(
  client: Client,
  rawBody: unknown,
): Promise<{ sukses: true }> {
  const parsed = hapusEkskulMasterSchema.safeParse(rawBody);
  if (!parsed.success) galat("ID ekstrakurikuler wajib diisi.");
  const cek = await client.execute({
    sql: "SELECT EXISTS(SELECT 1 FROM ekskul_anggota_nilai WHERE id_ekskul = ?1) AS dipakai;",
    args: [parsed.data.id_ekskul],
  });
  if (Number(cek.rows[0]?.dipakai) === 1) {
    galat(
      "Ekstrakurikuler sudah memiliki nilai siswa. Nonaktifkan saja alih-alih menghapus.",
    );
  }
  await client.execute({
    sql: "DELETE FROM ekskul_master WHERE id_ekskul = ?1;",
    args: [parsed.data.id_ekskul],
  });
  return { sukses: true };
}

// ── Ekstrakurikuler Anggota & Nilai ─────────────────────────────────────────

export async function listEkskulScores(
  client: Client,
  rawFilter: unknown,
): Promise<{ items: EkskulAnggotaNilaiItem[] }> {
  const parsed = ekskulScoresFilterSchema.safeParse(rawFilter);
  if (!parsed.success) galat("Filter nilai ekstrakurikuler tidak valid.");
  const { id_tahun_ajaran, semester, id_ekskul, id_rombel } = parsed.data;
  const res = await client.execute({
    sql: `SELECT a.id_anggota, a.id_tahun_ajaran, a.semester, a.id_ekskul,
                 COALESCE(e.nama_ekskul, '-') AS nama_ekskul,
                 a.id_rombel, a.id_siswa, s.nis, COALESCE(s.nama_lengkap, a.id_siswa) AS nama_lengkap,
                 a.predikat, a.keterangan, a.updated_at
          FROM ekskul_anggota_nilai a
          LEFT JOIN ekskul_master e ON e.id_ekskul = a.id_ekskul
          LEFT JOIN siswa_data s ON s.id_siswa = a.id_siswa
          WHERE a.id_tahun_ajaran = ?1
            AND a.semester = ?2
            AND (?3 IS NULL OR a.id_ekskul = ?3)
            AND (?4 IS NULL OR a.id_rombel = ?4)
          ORDER BY nama_ekskul ASC, nama_lengkap ASC
          LIMIT 500;`,
    args: [id_tahun_ajaran, semester, id_ekskul || null, id_rombel || null],
  });
  return {
    items: res.rows.map((r) => ({
      id_anggota: String(r.id_anggota),
      id_tahun_ajaran: String(r.id_tahun_ajaran),
      semester: String(r.semester) as Semester,
      id_ekskul: String(r.id_ekskul),
      nama_ekskul: String(r.nama_ekskul),
      id_rombel: String(r.id_rombel),
      id_siswa: String(r.id_siswa),
      nis: r.nis == null ? null : String(r.nis),
      nama_lengkap: String(r.nama_lengkap),
      predikat:
        r.predikat == null
          ? null
          : (String(r.predikat) as EkskulAnggotaNilaiItem["predikat"]),
      keterangan: r.keterangan == null ? null : String(r.keterangan),
      updated_at: String(r.updated_at),
    })),
  };
}

export async function saveEkskulScores(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; tersimpan: number }> {
  const parsed = simpanEkskulScoresBatchSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data nilai ekstrakurikuler tidak valid.");
  const draft = parsed.data;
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

  const master = await client.execute({
    sql: "SELECT id_pembina FROM ekskul_master WHERE id_ekskul = ?1 LIMIT 1;",
    args: [draft.id_ekskul],
  });
  if (!master.rows[0]) galat("Master ekstrakurikuler tidak ditemukan.", 404);
  if (!punya(actor, IZIN_NILAI_SEMUA_GURU)) {
    const pembina = master.rows[0].id_pembina
      ? String(master.rows[0].id_pembina)
      : "";
    if (pembina) {
      const idGuru = actor.idKaryawan?.trim() || "";
      if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
      if (pembina !== idGuru) {
        throw new AuthorizationError(
          "Ekstrakurikuler ini dibina oleh pembina lain.",
          403,
        );
      }
    }
  }

  for (const item of draft.items) {
    if (
      item.keterangan &&
      unicodeLengthNonIntra(item.keterangan) > MAKS_KETERANGAN_NON_INTRA
    ) {
      galat(
        `Keterangan ekskul maksimal ${MAKS_KETERANGAN_NON_INTRA} karakter.`,
      );
    }
  }

  const tx = await client.transaction("write");
  try {
    for (const item of draft.items) {
      const idAnggota = idEkskulAnggota(
        draft.id_tahun_ajaran,
        draft.semester,
        draft.id_ekskul,
        item.id_siswa,
      );
      await tx.execute({
        sql: `INSERT INTO ekskul_anggota_nilai (
                id_anggota, id_tahun_ajaran, semester, id_ekskul, id_rombel, id_siswa,
                predikat, keterangan, updated_by, created_at, updated_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
              ON CONFLICT(id_anggota) DO UPDATE SET
                id_rombel = excluded.id_rombel,
                predikat = excluded.predikat,
                keterangan = excluded.keterangan,
                updated_by = excluded.updated_by,
                updated_at = datetime('now', '+7 hours');`,
        args: [
          idAnggota,
          draft.id_tahun_ajaran,
          draft.semester,
          draft.id_ekskul,
          draft.id_rombel,
          item.id_siswa,
          item.predikat ?? null,
          item.keterangan?.trim() || null,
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

  return { sukses: true, tersimpan: draft.items.length };
}

export async function deleteEkskulScore(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{ sukses: true }> {
  const parsed = hapusEkskulScoreSchema.safeParse(rawBody);
  if (!parsed.success) galat("ID keanggotaan ekskul wajib diisi.");
  const rowRes = await client.execute({
    sql: "SELECT id_tahun_ajaran, semester, id_rombel FROM ekskul_anggota_nilai WHERE id_anggota = ?1 LIMIT 1;",
    args: [parsed.data.id_anggota],
  });
  const row = rowRes.rows[0];
  if (!row) galat("Data anggota ekskul tidak ditemukan.", 404);
  const ta = String(row.id_tahun_ajaran);
  const sem = String(row.semester);
  await cekKunciSemesterWeb(client, actor, ta, sem);
  await pastikanRombelTidakBeku(client, ta, sem, String(row.id_rombel));

  await client.execute({
    sql: "DELETE FROM ekskul_anggota_nilai WHERE id_anggota = ?1;",
    args: [parsed.data.id_anggota],
  });
  return { sukses: true };
}

// ── Prestasi Siswa ──────────────────────────────────────────────────────────

export async function listPrestasi(
  client: Client,
  rawFilter: unknown,
): Promise<{ items: PrestasiSiswaItem[] }> {
  const parsed = prestasiFilterSchema.safeParse(rawFilter);
  if (!parsed.success) galat("Filter prestasi tidak valid.");
  const { id_tahun_ajaran, semester, id_rombel } = parsed.data;
  const res = await client.execute({
    sql: `SELECT p.id_prestasi, p.id_tahun_ajaran, p.semester, p.id_rombel, p.id_siswa,
                 s.nis, COALESCE(s.nama_lengkap, p.id_siswa) AS nama_lengkap,
                 p.kategori, p.tingkat, p.nama_prestasi, p.penyelenggara, p.tanggal,
                 p.keterangan, p.updated_at
          FROM prestasi_siswa p
          LEFT JOIN siswa_data s ON s.id_siswa = p.id_siswa
          WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3
          ORDER BY nama_lengkap ASC, p.created_at DESC
          LIMIT 300;`,
    args: [id_tahun_ajaran, semester, id_rombel],
  });
  return {
    items: res.rows.map((r) => ({
      id_prestasi: String(r.id_prestasi),
      id_tahun_ajaran: String(r.id_tahun_ajaran),
      semester: String(r.semester) as Semester,
      id_rombel: String(r.id_rombel),
      id_siswa: String(r.id_siswa),
      nis: r.nis == null ? null : String(r.nis),
      nama_lengkap: String(r.nama_lengkap),
      kategori: String(r.kategori) as PrestasiSiswaItem["kategori"],
      tingkat: String(r.tingkat) as PrestasiSiswaItem["tingkat"],
      nama_prestasi: String(r.nama_prestasi),
      penyelenggara: r.penyelenggara == null ? null : String(r.penyelenggara),
      tanggal: r.tanggal == null ? null : String(r.tanggal),
      keterangan: r.keterangan == null ? null : String(r.keterangan),
      updated_at: String(r.updated_at),
    })),
  };
}

export async function savePrestasi(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; id_prestasi: string }> {
  const parsed = simpanPrestasiSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data prestasi tidak valid.");
  const draft = parsed.data;
  if (unicodeLengthNonIntra(draft.nama_prestasi) > MAKS_JUDUL_PRESTASI) {
    galat(`Nama prestasi maksimal ${MAKS_JUDUL_PRESTASI} karakter.`);
  }
  if (draft.tanggal && !isValidDate(draft.tanggal)) {
    galat("Format tanggal prestasi harus YYYY-MM-DD.");
  }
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

  const idPrestasi =
    draft.id_prestasi?.trim() || `prs-${randomUUID().replaceAll("-", "")}`;
  await client.execute({
    sql: `INSERT INTO prestasi_siswa (
            id_prestasi, id_tahun_ajaran, semester, id_rombel, id_siswa,
            kategori, tingkat, nama_prestasi, penyelenggara, tanggal, keterangan,
            updated_by, created_at, updated_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
          ON CONFLICT(id_prestasi) DO UPDATE SET
            id_siswa = excluded.id_siswa,
            kategori = excluded.kategori,
            tingkat = excluded.tingkat,
            nama_prestasi = excluded.nama_prestasi,
            penyelenggara = excluded.penyelenggara,
            tanggal = excluded.tanggal,
            keterangan = excluded.keterangan,
            updated_by = excluded.updated_by,
            updated_at = datetime('now', '+7 hours');`,
    args: [
      idPrestasi,
      draft.id_tahun_ajaran,
      draft.semester,
      draft.id_rombel,
      draft.id_siswa,
      draft.kategori,
      draft.tingkat,
      draft.nama_prestasi,
      draft.penyelenggara?.trim() || null,
      draft.tanggal?.trim() || null,
      draft.keterangan?.trim() || null,
      actor.username,
    ],
  });
  return { sukses: true, id_prestasi: idPrestasi };
}

export async function deletePrestasi(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{ sukses: true }> {
  const parsed = hapusPrestasiSchema.safeParse(rawBody);
  if (!parsed.success) galat("ID prestasi wajib diisi.");
  const rowRes = await client.execute({
    sql: "SELECT id_tahun_ajaran, semester, id_rombel FROM prestasi_siswa WHERE id_prestasi = ?1 LIMIT 1;",
    args: [parsed.data.id_prestasi],
  });
  const row = rowRes.rows[0];
  if (!row) galat("Data prestasi tidak ditemukan.", 404);
  const ta = String(row.id_tahun_ajaran);
  const sem = String(row.semester);
  await cekKunciSemesterWeb(client, actor, ta, sem);
  await pastikanRombelTidakBeku(client, ta, sem, String(row.id_rombel));

  await client.execute({
    sql: "DELETE FROM prestasi_siswa WHERE id_prestasi = ?1;",
    args: [parsed.data.id_prestasi],
  });
  return { sukses: true };
}

// ── PKL SMK ─────────────────────────────────────────────────────────────────

export async function listPklSmk(
  client: Client,
  rawFilter: unknown,
): Promise<{ items: PklNilaiSmkItem[] }> {
  const parsed = pklFilterSchema.safeParse(rawFilter);
  if (!parsed.success) galat("Filter PKL tidak valid.");
  const { id_tahun_ajaran, semester, id_rombel } = parsed.data;
  const res = await client.execute({
    sql: `SELECT p.id_pkl, p.id_tahun_ajaran, p.semester, p.id_rombel, p.id_siswa,
                 s.nis, COALESCE(s.nama_lengkap, p.id_siswa) AS nama_lengkap,
                 p.id_pembimbing, p.mitra_dudi, p.lokasi, p.tanggal_mulai, p.tanggal_selesai,
                 p.durasi_bulan, p.nilai_angka, p.predikat, p.keterangan, p.updated_at
          FROM pkl_nilai_smk p
          LEFT JOIN siswa_data s ON s.id_siswa = p.id_siswa
          WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3
          ORDER BY nama_lengkap ASC, p.tanggal_mulai DESC
          LIMIT 300;`,
    args: [id_tahun_ajaran, semester, id_rombel],
  });
  return {
    items: res.rows.map((r) => ({
      id_pkl: String(r.id_pkl),
      id_tahun_ajaran: String(r.id_tahun_ajaran),
      semester: String(r.semester) as Semester,
      id_rombel: String(r.id_rombel),
      id_siswa: String(r.id_siswa),
      nis: r.nis == null ? null : String(r.nis),
      nama_lengkap: String(r.nama_lengkap),
      id_pembimbing: r.id_pembimbing == null ? null : String(r.id_pembimbing),
      mitra_dudi: String(r.mitra_dudi),
      lokasi: r.lokasi == null ? null : String(r.lokasi),
      tanggal_mulai: String(r.tanggal_mulai),
      tanggal_selesai: String(r.tanggal_selesai),
      durasi_bulan: Number(r.durasi_bulan),
      nilai_angka: r.nilai_angka == null ? null : Number(r.nilai_angka),
      predikat:
        r.predikat == null
          ? null
          : (String(r.predikat) as PklNilaiSmkItem["predikat"]),
      keterangan: r.keterangan == null ? null : String(r.keterangan),
      updated_at: String(r.updated_at),
    })),
  };
}

export async function savePklSmk(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; id_pkl: string; durasi_bulan: number }> {
  const parsed = simpanPklSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data PKL tidak valid.");
  const draft = parsed.data;
  if (unicodeLengthNonIntra(draft.mitra_dudi) > MAKS_MITRA_DUDI) {
    galat(`Nama mitra DUDI maksimal ${MAKS_MITRA_DUDI} karakter.`);
  }
  if (draft.lokasi && unicodeLengthNonIntra(draft.lokasi) > MAKS_LOKASI_PKL) {
    galat(`Lokasi PKL maksimal ${MAKS_LOKASI_PKL} karakter.`);
  }
  let durasiBulan: number;
  try {
    durasiBulan = hitungDurasiPklBulan(
      draft.tanggal_mulai,
      draft.tanggal_selesai,
    );
  } catch (err) {
    galat(err instanceof Error ? err.message : "Tanggal PKL tidak valid.");
  }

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

  const unitRes = await client.execute({
    sql: `SELECT u.jenjang FROM akademik_rombel r
          LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
          WHERE r.id_rombel = ?1 LIMIT 1;`,
    args: [draft.id_rombel],
  });
  const jenjang = unitRes.rows[0]?.jenjang
    ? String(unitRes.rows[0].jenjang)
    : null;
  if (jenjang !== "SMK") {
    galat("Modul PKL hanya berlaku untuk unit pendidikan jenjang SMK.");
  }

  const idPkl =
    draft.id_pkl?.trim() || `pkl-${randomUUID().replaceAll("-", "")}`;
  const idPembimbing =
    draft.id_pembimbing?.trim() ||
    (!punya(actor, IZIN_NILAI_SEMUA_GURU)
      ? actor.idKaryawan?.trim() || null
      : null);

  await client.execute({
    sql: `INSERT INTO pkl_nilai_smk (
            id_pkl, id_tahun_ajaran, semester, id_rombel, id_siswa, id_pembimbing,
            mitra_dudi, lokasi, tanggal_mulai, tanggal_selesai, durasi_bulan,
            nilai_angka, predikat, keterangan, updated_by, created_at, updated_at
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
          ON CONFLICT(id_pkl) DO UPDATE SET
            id_siswa = excluded.id_siswa,
            id_pembimbing = excluded.id_pembimbing,
            mitra_dudi = excluded.mitra_dudi,
            lokasi = excluded.lokasi,
            tanggal_mulai = excluded.tanggal_mulai,
            tanggal_selesai = excluded.tanggal_selesai,
            durasi_bulan = excluded.durasi_bulan,
            nilai_angka = excluded.nilai_angka,
            predikat = excluded.predikat,
            keterangan = excluded.keterangan,
            updated_by = excluded.updated_by,
            updated_at = datetime('now', '+7 hours');`,
    args: [
      idPkl,
      draft.id_tahun_ajaran,
      draft.semester,
      draft.id_rombel,
      draft.id_siswa,
      idPembimbing,
      draft.mitra_dudi,
      draft.lokasi?.trim() || null,
      draft.tanggal_mulai,
      draft.tanggal_selesai,
      durasiBulan,
      draft.nilai_angka ?? null,
      draft.predikat ?? null,
      draft.keterangan?.trim() || null,
      actor.username,
    ],
  });

  return { sukses: true, id_pkl: idPkl, durasi_bulan: durasiBulan };
}

export async function deletePklSmk(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{ sukses: true }> {
  const parsed = hapusPklSchema.safeParse(rawBody);
  if (!parsed.success) galat("ID PKL wajib diisi.");
  const rowRes = await client.execute({
    sql: "SELECT id_tahun_ajaran, semester, id_rombel FROM pkl_nilai_smk WHERE id_pkl = ?1 LIMIT 1;",
    args: [parsed.data.id_pkl],
  });
  const row = rowRes.rows[0];
  if (!row) galat("Data PKL tidak ditemukan.", 404);
  const ta = String(row.id_tahun_ajaran);
  const sem = String(row.semester);
  await cekKunciSemesterWeb(client, actor, ta, sem);
  await pastikanRombelTidakBeku(client, ta, sem, String(row.id_rombel));

  await client.execute({
    sql: "DELETE FROM pkl_nilai_smk WHERE id_pkl = ?1;",
    args: [parsed.data.id_pkl],
  });
  return { sukses: true };
}

// ── Fisik & Kesehatan SD ────────────────────────────────────────────────────

export async function listFisikSd(
  client: Client,
  rawFilter: unknown,
): Promise<{ items: FisikKesehatanSdItem[] }> {
  const parsed = fisikFilterSchema.safeParse(rawFilter);
  if (!parsed.success) galat("Filter fisik SD tidak valid.");
  const { id_tahun_ajaran, semester, id_rombel } = parsed.data;

  const fRes = await client.execute({
    sql: `SELECT id_fisik, id_siswa, tinggi_cm, berat_kg, pendengaran, penglihatan,
                 gigi, catatan, sumber_uks_at, updated_at
          FROM fisik_kesehatan_sd
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
          LIMIT 300;`,
    args: [id_tahun_ajaran, semester, id_rombel],
  });
  const map = new Map<string, (typeof fRes.rows)[number]>();
  for (const r of fRes.rows) {
    map.set(String(r.id_siswa), r);
  }

  const sRes = await client.execute({
    sql: `SELECT id_siswa, nis, nama_lengkap
          FROM siswa_data
          WHERE id_rombel = ?1 AND status = 'Aktif'
          ORDER BY nama_lengkap ASC
          LIMIT 200;`,
    args: [id_rombel],
  });

  const items: FisikKesehatanSdItem[] = sRes.rows.map((s) => {
    const idSiswa = String(s.id_siswa);
    const ex = map.get(idSiswa);
    return {
      id_fisik: ex ? String(ex.id_fisik) : null,
      id_tahun_ajaran,
      semester,
      id_rombel,
      id_siswa: idSiswa,
      nis: s.nis == null ? null : String(s.nis),
      nama_lengkap: String(s.nama_lengkap),
      tinggi_cm: ex?.tinggi_cm == null ? null : Number(ex.tinggi_cm),
      berat_kg: ex?.berat_kg == null ? null : Number(ex.berat_kg),
      pendengaran: ex?.pendengaran == null ? null : String(ex.pendengaran),
      penglihatan: ex?.penglihatan == null ? null : String(ex.penglihatan),
      gigi: ex?.gigi == null ? null : String(ex.gigi),
      catatan: ex?.catatan == null ? null : String(ex.catatan),
      sumber_uks_at:
        ex?.sumber_uks_at == null ? null : String(ex.sumber_uks_at),
      updated_at: ex?.updated_at == null ? null : String(ex.updated_at),
    };
  });

  return { items };
}

export async function saveFisikSd(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; tersimpan: number }> {
  const parsed = simpanFisikBatchSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data fisik SD tidak valid.");
  const draft = parsed.data;
  await cekKunciSemesterWeb(
    client,
    actor,
    draft.id_tahun_ajaran,
    draft.semester,
  );
  await cekWaliAtauSemua(client, actor, draft.id_rombel);
  await pastikanRombelTidakBeku(
    client,
    draft.id_tahun_ajaran,
    draft.semester,
    draft.id_rombel,
  );

  const tx = await client.transaction("write");
  try {
    for (const item of draft.items) {
      const idFisik = idFisikSd(
        draft.id_tahun_ajaran,
        draft.semester,
        item.id_siswa,
      );
      await tx.execute({
        sql: `INSERT INTO fisik_kesehatan_sd (
                id_fisik, id_tahun_ajaran, semester, id_rombel, id_siswa,
                tinggi_cm, berat_kg, pendengaran, penglihatan, gigi, catatan,
                updated_by, created_at, updated_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
              ON CONFLICT(id_fisik) DO UPDATE SET
                id_rombel = excluded.id_rombel,
                tinggi_cm = excluded.tinggi_cm,
                berat_kg = excluded.berat_kg,
                pendengaran = excluded.pendengaran,
                penglihatan = excluded.penglihatan,
                gigi = excluded.gigi,
                catatan = excluded.catatan,
                updated_by = excluded.updated_by,
                updated_at = datetime('now', '+7 hours');`,
        args: [
          idFisik,
          draft.id_tahun_ajaran,
          draft.semester,
          draft.id_rombel,
          item.id_siswa,
          item.tinggi_cm ?? null,
          item.berat_kg ?? null,
          item.pendengaran?.trim() || null,
          item.penglihatan?.trim() || null,
          item.gigi?.trim() || null,
          item.catatan?.trim() || null,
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
  return { sukses: true, tersimpan: draft.items.length };
}

export async function pullFisikDariUks(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{
  sukses: true;
  diperbarui: number;
  dilewati: number;
  total_ditemukan_uks: number;
}> {
  const parsed = tarikUksSchema.safeParse(rawBody);
  if (!parsed.success) galat("Parameter tarik UKS tidak valid.");
  const { id_tahun_ajaran, semester, id_rombel } = parsed.data;
  await cekKunciSemesterWeb(client, actor, id_tahun_ajaran, semester);
  await cekWaliAtauSemua(client, actor, id_rombel);
  await pastikanRombelTidakBeku(client, id_tahun_ajaran, semester, id_rombel);

  const sRes = await client.execute({
    sql: "SELECT id_siswa FROM siswa_data WHERE id_rombel = ?1 AND status = 'Aktif' LIMIT 200;",
    args: [id_rombel],
  });
  const siswaIds = sRes.rows.map((r) => String(r.id_siswa));
  if (siswaIds.length === 0) {
    return {
      sukses: true,
      diperbarui: 0,
      dilewati: 0,
      total_ditemukan_uks: 0,
    };
  }

  const placeholders = siswaIds.map(() => "?").join(", ");
  const uksRes = await client.execute({
    sql: `SELECT id_personil, tinggi_cm, berat_kg, tanggal, updated_at
          FROM uks_kunjungan
          WHERE id_personil IN (${placeholders})
            AND (tinggi_cm IS NOT NULL OR berat_kg IS NOT NULL)
          ORDER BY tanggal DESC, updated_at DESC
          LIMIT 1000;`,
    args: siswaIds,
  });

  const uksMap = new Map<
    string,
    { tinggi: number | null; berat: number | null }
  >();
  for (const row of uksRes.rows) {
    const idPersonil = String(row.id_personil);
    const cur = uksMap.get(idPersonil) ?? { tinggi: null, berat: null };
    if (cur.tinggi === null && row.tinggi_cm != null) {
      cur.tinggi = Number(row.tinggi_cm);
    }
    if (cur.berat === null && row.berat_kg != null) {
      cur.berat = Number(row.berat_kg);
    }
    uksMap.set(idPersonil, cur);
  }

  let diperbarui = 0;
  let dilewati = 0;
  const tx = await client.transaction("write");
  try {
    for (const [idSiswa, ukur] of uksMap.entries()) {
      const idFisik = idFisikSd(id_tahun_ajaran, semester, idSiswa);
      const exRes = await tx.execute({
        sql: "SELECT tinggi_cm, berat_kg FROM fisik_kesehatan_sd WHERE id_fisik = ?1 LIMIT 1;",
        args: [idFisik],
      });
      const ex = exRes.rows[0];
      const curT = ex?.tinggi_cm == null ? null : Number(ex.tinggi_cm);
      const curB = ex?.berat_kg == null ? null : Number(ex.berat_kg);
      const nextT = curT ?? ukur.tinggi;
      const nextB = curB ?? ukur.berat;
      if (nextT === curT && nextB === curB) {
        dilewati++;
        continue;
      }
      await tx.execute({
        sql: `INSERT INTO fisik_kesehatan_sd (
                id_fisik, id_tahun_ajaran, semester, id_rombel, id_siswa,
                tinggi_cm, berat_kg, sumber_uks_at, updated_by, created_at, updated_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, datetime('now', '+7 hours'), ?8, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
              ON CONFLICT(id_fisik) DO UPDATE SET
                tinggi_cm = COALESCE(fisik_kesehatan_sd.tinggi_cm, excluded.tinggi_cm),
                berat_kg = COALESCE(fisik_kesehatan_sd.berat_kg, excluded.berat_kg),
                sumber_uks_at = excluded.sumber_uks_at,
                updated_by = excluded.updated_by,
                updated_at = datetime('now', '+7 hours');`,
        args: [
          idFisik,
          id_tahun_ajaran,
          semester,
          id_rombel,
          idSiswa,
          nextT,
          nextB,
          actor.username,
        ],
      });
      diperbarui++;
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }

  return {
    sukses: true,
    diperbarui,
    dilewati,
    total_ditemukan_uks: uksMap.size,
  };
}
