import "server-only";

import type { Client } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import type { PermissionKey } from "@/lib/rbac/catalog";
import { ApiRequestError } from "@/lib/server/http/api-response";
import {
  BATAS_TANGGAL_PRESENSI_SQL,
  IZIN_JURNAL_SEMUA_GURU,
  IZIN_NILAI_SEMUA_GURU,
  IZIN_PRESENSI_SEMUA_GURU,
  IZIN_WALI_KELAS,
  idGuruEfektif,
  NILAI_CAKUPAN_SQL,
  PESAN_BUKAN_WALI_KELAS,
  PESAN_GURU_BELUM_TERTAUT,
  PESAN_HAPUS_JURNAL_SENDIRI,
  PESAN_HAPUS_PRESENSI_SENDIRI,
  PESAN_JURNAL_SENDIRI,
  PESAN_JURNAL_SESI_TIDAK_COCOK,
  PESAN_NILAI_DI_LUAR_TUGAS,
  PESAN_SUNTING_PRESENSI_SENDIRI,
  parafNamaEfektif,
  pemilikSesiDitolak,
  tanggalHapusJurnalDitolak,
  tanggalHapusPresensiDitolak,
  tanggalJurnalDitolak,
  tanggalPresensiDitolak,
  WALI_KELAS_CAKUPAN_SQL,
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
  const semuaGuru = punya(actor, IZIN_PRESENSI_SEMUA_GURU);
  const batas = await client.execute(BATAS_TANGGAL_PRESENSI_SQL);
  const pesan = tanggalPresensiDitolak({
    tanggal,
    semuaGuru,
    hariIni: String(batas.rows[0]?.hari_ini ?? ""),
    batasAwal: String(batas.rows[0]?.batas_awal ?? ""),
  });
  if (pesan) throw new AuthorizationError(pesan, 403);
}

/**
 * Cakupan sunting sesi presensi lama (T-62): tanpa izin semua guru, sesi yang
 * sudah ada hanya bisa disunting oleh pemilik aslinya dan selama tanggal
 * aslinya masih dalam jendela 7 hari. Padanan `periksa_sunting_presensi` Rust.
 */
export async function periksaSuntingPresensi(
  client: Client,
  actor: OperatorUser,
  idPresensiMapel: string | null | undefined,
) {
  if (punya(actor, IZIN_PRESENSI_SEMUA_GURU)) return;
  const id = (idPresensiMapel ?? "").trim();
  if (!id) return;
  const lama = await client.execute({
    sql: "SELECT id_guru, tanggal FROM presensi_mapel WHERE id_presensi_mapel = ? LIMIT 1;",
    args: [id],
  });
  const baris = lama.rows[0];
  if (!baris) return;
  const tolakPemilik = pemilikSesiDitolak({
    idGuruPemilik: String(baris.id_guru ?? ""),
    semuaGuru: false,
    idKaryawanSesi: actor.idKaryawan ?? null,
    pesanBukanPemilik: PESAN_SUNTING_PRESENSI_SENDIRI,
  });
  if (tolakPemilik) throw new AuthorizationError(tolakPemilik, 403);
  await periksaTanggalPresensi(client, actor, String(baris.tanggal ?? ""));
}

/**
 * Cakupan hapus sesi presensi (T-64): tanpa izin semua guru, hanya sesi milik
 * sendiri yang boleh dihapus. Padanan `periksa_hapus_presensi` Rust.
 */
export async function periksaHapusPresensi(
  client: Client,
  actor: OperatorUser,
  idPresensiMapel: string,
) {
  if (punya(actor, IZIN_PRESENSI_SEMUA_GURU)) return;
  const sesi = (actor.idKaryawan ?? "").trim();
  if (!sesi) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
  const lama = await client.execute({
    sql: "SELECT id_guru, tanggal FROM presensi_mapel WHERE id_presensi_mapel = ? LIMIT 1;",
    args: [idPresensiMapel.trim()],
  });
  const baris = lama.rows[0];
  if (!baris) return;
  const tolak = pemilikSesiDitolak({
    idGuruPemilik: String(baris.id_guru ?? ""),
    semuaGuru: false,
    idKaryawanSesi: sesi,
    pesanBukanPemilik: PESAN_HAPUS_PRESENSI_SENDIRI,
  });
  if (tolak) throw new AuthorizationError(tolak, 403);
  const batas = await client.execute(BATAS_TANGGAL_PRESENSI_SQL);
  const tolakTanggal = tanggalHapusPresensiDitolak({
    tanggal: String(baris.tanggal ?? ""),
    semuaGuru: false,
    hariIni: String(batas.rows[0]?.hari_ini ?? ""),
    batasAwal: String(batas.rows[0]?.batas_awal ?? ""),
  });
  if (tolakTanggal) throw new AuthorizationError(tolakTanggal, 403);
}

/**
 * Cakupan simpan/sunting jurnal mengajar (T-63):
 * 1. `id_jurnal` lama tidak boleh dipindahkan ke `id_presensi_mapel` lain.
 * 2. Tanpa `teaching_journal.manage_all`, hanya guru pemilik sesi yang boleh
 *    mengisi/menyunting, tanggal sesi maksimal 7 hari lalu, dan `paraf_nama`
 *    dikunci ke nama guru pemilik sesi.
 * Padanan `teaching_journal::periksa_simpan_jurnal` di Rust.
 */
export async function periksaSimpanJurnal(
  client: Client,
  actor: OperatorUser,
  draft: {
    id_jurnal?: string | null;
    id_presensi_mapel: string;
    paraf_nama?: string | null;
  },
): Promise<{ parafNama: string | null }> {
  const idPresensi = draft.id_presensi_mapel.trim();
  const idJurnal = (draft.id_jurnal ?? "").trim();
  if (idJurnal) {
    const lamaJurnal = await client.execute({
      sql: "SELECT id_presensi_mapel FROM jurnal_mengajar WHERE id_jurnal = ? LIMIT 1;",
      args: [idJurnal],
    });
    const barisJurnal = lamaJurnal.rows[0];
    if (
      barisJurnal &&
      String(barisJurnal.id_presensi_mapel ?? "") !== idPresensi
    ) {
      throw new ApiRequestError(PESAN_JURNAL_SESI_TIDAK_COCOK, 409);
    }
  }

  const sesiRes = await client.execute({
    sql: `
      SELECT p.id_guru, p.tanggal, COALESCE(g.nama, '') AS nama_guru
      FROM presensi_mapel p
      LEFT JOIN master_data g ON g.id_unik = p.id_guru
      WHERE p.id_presensi_mapel = ?
      LIMIT 1;
    `,
    args: [idPresensi],
  });
  const barisSesi = sesiRes.rows[0];
  const semuaGuru = punya(actor, IZIN_JURNAL_SEMUA_GURU);
  if (!barisSesi) {
    if (!semuaGuru && !(actor.idKaryawan ?? "").trim()) {
      throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
    }
    return { parafNama: draft.paraf_nama?.trim() || null };
  }

  if (!semuaGuru) {
    const tolakPemilik = pemilikSesiDitolak({
      idGuruPemilik: String(barisSesi.id_guru ?? ""),
      semuaGuru: false,
      idKaryawanSesi: actor.idKaryawan ?? null,
      pesanBukanPemilik: PESAN_JURNAL_SENDIRI,
    });
    if (tolakPemilik) throw new AuthorizationError(tolakPemilik, 403);

    const batas = await client.execute(BATAS_TANGGAL_PRESENSI_SQL);
    const tolakTanggal = tanggalJurnalDitolak({
      tanggal: String(barisSesi.tanggal ?? ""),
      semuaGuru: false,
      hariIni: String(batas.rows[0]?.hari_ini ?? ""),
      batasAwal: String(batas.rows[0]?.batas_awal ?? ""),
    });
    if (tolakTanggal) throw new AuthorizationError(tolakTanggal, 403);
  }

  return {
    parafNama: parafNamaEfektif({
      isian: draft.paraf_nama,
      semuaGuru,
      namaGuruSesi: String(barisSesi.nama_guru ?? ""),
      namaOperatorSesi: actor.nama_operator,
    }),
  };
}

/**
 * Cakupan hapus jurnal mengajar (T-63/T-64): tanpa izin semua guru, hanya
 * jurnal milik sesi sendiri yang boleh dihapus. Padanan `periksa_hapus_jurnal`.
 */
export async function periksaHapusJurnal(
  client: Client,
  actor: OperatorUser,
  idJurnal: string,
) {
  if (punya(actor, IZIN_JURNAL_SEMUA_GURU)) return;
  const sesi = (actor.idKaryawan ?? "").trim();
  if (!sesi) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
  const lama = await client.execute({
    sql: `
      SELECT COALESCE(p.id_guru, '') AS id_guru, COALESCE(p.tanggal, '') AS tanggal
      FROM jurnal_mengajar j
      LEFT JOIN presensi_mapel p ON p.id_presensi_mapel = j.id_presensi_mapel
      WHERE j.id_jurnal = ?
      LIMIT 1;
    `,
    args: [idJurnal.trim()],
  });
  const baris = lama.rows[0];
  if (!baris) return;
  const tolak = pemilikSesiDitolak({
    idGuruPemilik: String(baris.id_guru ?? ""),
    semuaGuru: false,
    idKaryawanSesi: sesi,
    pesanBukanPemilik: PESAN_HAPUS_JURNAL_SENDIRI,
  });
  if (tolak) throw new AuthorizationError(tolak, 403);
  const tanggal = String(baris.tanggal ?? "").trim();
  if (tanggal) {
    const batas = await client.execute(BATAS_TANGGAL_PRESENSI_SQL);
    const tolakTanggal = tanggalHapusJurnalDitolak({
      tanggal,
      semuaGuru: false,
      hariIni: String(batas.rows[0]?.hari_ini ?? ""),
      batasAwal: String(batas.rows[0]?.batas_awal ?? ""),
    });
    if (tolakTanggal) throw new AuthorizationError(tolakTanggal, 403);
  }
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

/** Cakupan wali kelas rombel (`akademik_rombel.id_wali_kelas`). */
export async function periksaCakupanWaliKelas(
  client: Client,
  actor: OperatorUser,
  idRombel: string,
) {
  if (punya(actor, IZIN_NILAI_SEMUA_GURU)) return;
  const guru = idGuru(actor, "", IZIN_NILAI_SEMUA_GURU);
  const hasil = await client.execute({
    sql: WALI_KELAS_CAKUPAN_SQL,
    args: [idRombel.trim(), guru],
  });
  if (Number(hasil.rows[0]?.boleh ?? 0) !== 1) {
    throw new AuthorizationError(PESAN_BUKAN_WALI_KELAS, 403);
  }
}

/**
 * Guru yang memegang `grades.manage` atau `grades.homeroom` tanpa
 * `grades.manage_all` hanya boleh melihat penilaian pada mapel & rombel
 * tugasnya atau rombel yang diampu sebagai wali kelas. Pemegang `grades.view`
 * murni tetap bisa memantau rekap seluruh sekolah.
 */
export function perluBatasiBacaNilai(actor: OperatorUser): boolean {
  return (
    !punya(actor, IZIN_NILAI_SEMUA_GURU) &&
    (punya(actor, "grades.manage") || punya(actor, IZIN_WALI_KELAS))
  );
}

/** Mengembalikan identitas guru pembatas daftar penilaian, jika berlaku. */
export function idGuruCakupanBacaNilai(
  actor: OperatorUser,
): { dibatasi: false } | { dibatasi: true; idGuru: string | null } {
  if (!perluBatasiBacaNilai(actor)) return { dibatasi: false };
  const idGuruAkun = (actor.idKaryawan ?? "").trim();
  return { dibatasi: true, idGuru: idGuruAkun || null };
}

/**
 * Cakupan baca satu penilaian beserta daftar skor siswanya:
 * diizinkan bila mapel/rombel ditugaskan di `akademik_guru_mapel` ATAU
 * pemanggil adalah wali kelas rombel penilaian tersebut.
 */
export async function periksaCakupanBacaNilai(
  client: Client,
  actor: OperatorUser,
  idPenilaian: string,
) {
  if (!perluBatasiBacaNilai(actor)) return;
  const guru = idGuru(actor, "", IZIN_NILAI_SEMUA_GURU);
  const lama = await client.execute({
    sql: "SELECT id_mapel, id_rombel FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
    args: [idPenilaian.trim()],
  });
  const baris = lama.rows[0];
  if (!baris) {
    throw new AuthorizationError(PESAN_NILAI_DI_LUAR_TUGAS, 403);
  }
  const idMapel = String(baris.id_mapel ?? "");
  const idRombel = String(baris.id_rombel ?? "");
  const cekMapel = await client.execute({
    sql: NILAI_CAKUPAN_SQL,
    args: [guru, idMapel, idRombel],
  });
  if (Number(cekMapel.rows[0]?.boleh ?? 0) === 1) return;
  const cekWali = await client.execute({
    sql: WALI_KELAS_CAKUPAN_SQL,
    args: [idRombel, guru],
  });
  if (Number(cekWali.rows[0]?.boleh ?? 0) === 1) return;
  throw new AuthorizationError(PESAN_NILAI_DI_LUAR_TUGAS, 403);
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
