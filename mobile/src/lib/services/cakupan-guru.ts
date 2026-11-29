import "server-only";

import type { Client } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import type { PermissionKey } from "@/lib/rbac/catalog";
import {
  BATAS_TANGGAL_PRESENSI_SQL,
  IZIN_NILAI_SEMUA_GURU,
  IZIN_PRESENSI_SEMUA_GURU,
  idGuruEfektif,
  NILAI_CAKUPAN_SQL,
  PESAN_NILAI_DI_LUAR_TUGAS,
  tanggalPresensiDitolak,
} from "@/lib/validations/cakupan-guru";
import {
  KUNCI_NILAI_TERKUNCI,
  PERIODE_PENILAIAN_SQL,
  PESAN_NILAI_TERKUNCI,
  semesterTerkunci,
} from "@/lib/validations/kunci-nilai";

/**
 * Penerapan cakupan guru di route Web (audit keamanan Fase 3b, T-32/T-34).
 * Padanan `class_attendance::cakupkan_draft` dan `grades::cakupkan_*` di Rust.
 */

const punya = (actor: OperatorUser, izin: string) =>
  actor.isSuperadmin || actor.permissions.includes(izin as PermissionKey);

function idGuru(actor: OperatorUser, isian: string, izin: string) {
  const hasil = idGuruEfektif({
    idGuruIsian: isian,
    semuaGuru: punya(actor, izin),
    idKaryawanSesi: actor.idKaryawan ?? null,
  });
  if (!hasil.ok) throw new AuthorizationError(hasil.pesan, 403);
  return hasil.idGuru;
}

/** `id_guru` yang dipakai menyimpan presensi kelas. */
export function idGuruPresensi(actor: OperatorUser, isian: string | undefined) {
  return idGuru(actor, isian ?? "", IZIN_PRESENSI_SEMUA_GURU);
}

/** Batas tanggal presensi kelas (T-36), dengan jam database WIB. */
export async function periksaTanggalPresensi(
  client: Client,
  actor: OperatorUser,
  tanggal: string,
) {
  if (punya(actor, IZIN_PRESENSI_SEMUA_GURU)) return;
  const batas = await client.execute(BATAS_TANGGAL_PRESENSI_SQL);
  const pesan = tanggalPresensiDitolak({
    tanggal,
    semuaGuru: false,
    hariIni: String(batas.rows[0]?.hari_ini ?? ""),
    batasAwal: String(batas.rows[0]?.batas_awal ?? ""),
  });
  if (pesan) throw new AuthorizationError(pesan, 403);
}

async function ditugaskan(
  client: Client,
  guru: string,
  idMapel: string,
  idRombel: string,
) {
  const hasil = await client.execute({
    sql: NILAI_CAKUPAN_SQL,
    args: [guru, idMapel, idRombel],
  });
  if (Number(hasil.rows[0]?.boleh ?? 0) !== 1) {
    throw new AuthorizationError(PESAN_NILAI_DI_LUAR_TUGAS, 403);
  }
}

async function penilaianDalamTugas(
  client: Client,
  idPenilaian: string,
  guru: string,
) {
  if (!idPenilaian) return false;
  const lama = await client.execute({
    sql: "SELECT id_mapel, id_rombel FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
    args: [idPenilaian],
  });
  const baris = lama.rows[0];
  if (!baris) return false;
  await ditugaskan(
    client,
    guru,
    String(baris.id_mapel),
    String(baris.id_rombel),
  );
  return true;
}

/**
 * Cakupan simpan penilaian: atas nama sendiri, mapel/rombel draft dan
 * penilaian lama termasuk tugas pemanggil. Mengembalikan `id_guru` efektif.
 */
export async function periksaCakupanPenilaian(
  client: Client,
  actor: OperatorUser,
  draft: {
    id_penilaian?: string | null;
    id_guru: string;
    id_mapel: string;
    id_rombel: string;
  },
) {
  if (punya(actor, IZIN_NILAI_SEMUA_GURU)) return draft.id_guru;
  const guru = idGuru(actor, draft.id_guru ?? "", IZIN_NILAI_SEMUA_GURU);
  await ditugaskan(client, guru, draft.id_mapel, draft.id_rombel);
  await penilaianDalamTugas(client, draft.id_penilaian ?? "", guru);
  return guru;
}

/** Cakupan simpan nilai siswa: penilaiannya termasuk tugas pemanggil. */
export async function periksaCakupanNilai(
  client: Client,
  actor: OperatorUser,
  idPenilaian: string,
) {
  if (punya(actor, IZIN_NILAI_SEMUA_GURU)) return;
  const guru = idGuru(actor, "", IZIN_NILAI_SEMUA_GURU);
  if (!(await penilaianDalamTugas(client, idPenilaian, guru))) {
    throw new AuthorizationError(PESAN_NILAI_DI_LUAR_TUGAS, 403);
  }
}

/**
 * Tolak perubahan penilaian/nilai di semester terkunci (T-40). Periode
 * penilaian lama ikut diperiksa supaya penilaian tidak bisa dipindah keluar
 * dari semester terkunci. Padanan `grades::tolak_nilai_terkunci`.
 */
export async function tolakNilaiTerkunci(
  client: Client,
  actor: OperatorUser,
  idPenilaian: string,
  periodeDraft?: { idTahunAjaran: string; semester: string },
) {
  if (punya(actor, IZIN_NILAI_SEMUA_GURU)) return;
  const setelan = await client.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ?;",
    args: [KUNCI_NILAI_TERKUNCI],
  });
  const teks = setelan.rows[0]?.value;
  const daftar = teks === undefined || teks === null ? null : String(teks);
  const periode = periodeDraft ? [periodeDraft] : [];
  if (idPenilaian.trim()) {
    const lama = await client.execute({
      sql: PERIODE_PENILAIAN_SQL,
      args: [idPenilaian],
    });
    const baris = lama.rows[0];
    if (baris) {
      periode.push({
        idTahunAjaran: String(baris.id_tahun_ajaran),
        semester: String(baris.semester),
      });
    }
  }
  if (
    periode.some((p) => semesterTerkunci(daftar, p.idTahunAjaran, p.semester))
  ) {
    throw new AuthorizationError(PESAN_NILAI_TERKUNCI, 403);
  }
}
