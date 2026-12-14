import "server-only";

import type { Client, Transaction } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { JENIS_EFEKTIF_SQL } from "@/lib/services/nilai-akhir";
import { pastikanRombelTidakBeku } from "@/lib/services/rapor-beku";
import {
  IZIN_NILAI_SEMUA_GURU,
  IZIN_WALI_KELAS,
  NILAI_CAKUPAN_SQL,
  PESAN_GURU_BELUM_TERTAUT,
  PESAN_NILAI_DI_LUAR_TUGAS,
  WALI_KELAS_CAKUPAN_SQL,
} from "@/lib/validations/cakupan-guru";
import {
  BATAS_SIMPAN_DESKRIPSI,
  BATAS_SIMPAN_FORMATIF,
  type FormatifTpCapaian,
  idDeskripsiMapel,
  idFormatifTp,
  rakitDeskripsiCapaian,
  type SkorTpCapaian,
  simpanDeskripsiBatchSchema,
  simpanFormatifBatchSchema,
  turunkanPeranKurikulum,
  unicodeLength,
  validateStatusFormatif,
  validateStatusVerifikasi,
} from "@/lib/validations/intrakurikuler";
import {
  KUNCI_NILAI_TERKUNCI,
  PESAN_NILAI_TERKUNCI,
  semesterTerkunci,
} from "@/lib/validations/kunci-nilai";
import {
  hitungNilaiAkhir,
  rataJenis,
  type SkorPenilaian,
} from "@/lib/validations/nilai-akhir";
import {
  defaultPenilaianConfig,
  hitungNilaiAkhirKurikulumNasional,
  parseKktpIntervals,
  predikatKktp,
} from "@/lib/validations/penilaian-config";
import type {
  CapaianSiswaWorkspace,
  DeskripsiMapelItem,
  FormatifMatrixData,
  MasterTpItem,
  NilaiFormatifItem,
  PenilaianConfigItem,
  PenilaianItem,
  Semester,
  WorkspacePenilaianKelas,
} from "@/types/grades";

/**
 * Layanan Web penilaian intrakurikuler (Fase 1D, FR-12..FR-14),
 * cermin `desktop/intrakurikuler.rs`.
 */

function galat(
  pesan: string,
  status: 400 | 403 | 404 | 409 | 413 | 415 = 400,
): never {
  throw new ApiRequestError(pesan, status);
}

const punya = (actor: OperatorUser, izin: string) =>
  actor.isSuperadmin || actor.permissions.includes(izin as never);

async function cakupkanBacaKelas(
  client: Client,
  actor: OperatorUser,
  idRombel: string,
  idMapel: string,
): Promise<void> {
  const batasi =
    !punya(actor, IZIN_NILAI_SEMUA_GURU) &&
    (punya(actor, "grades.manage") || punya(actor, IZIN_WALI_KELAS));
  if (!batasi) return;
  const idGuru = actor.idKaryawan?.trim() || "";
  if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
  const mapelRes = await client.execute({
    sql: NILAI_CAKUPAN_SQL,
    args: [idGuru, idMapel.trim(), idRombel.trim()],
  });
  if (Number(mapelRes.rows[0]?.boleh) === 1) return;
  const waliRes = await client.execute({
    sql: WALI_KELAS_CAKUPAN_SQL,
    args: [idRombel.trim(), idGuru],
  });
  if (Number(waliRes.rows[0]?.boleh) === 1) return;
  throw new AuthorizationError(PESAN_NILAI_DI_LUAR_TUGAS, 403);
}

async function cakupkanTulisKelasDanKunci(
  client: Client,
  actor: OperatorUser,
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idMapel: string,
): Promise<string> {
  await pastikanRombelTidakBeku(client, idTahunAjaran, semester, idRombel);
  if (!punya(actor, IZIN_NILAI_SEMUA_GURU)) {
    const kunciRes = await client.execute({
      sql: "SELECT value FROM setting_gex_system WHERE key = ? LIMIT 1;",
      args: [KUNCI_NILAI_TERKUNCI],
    });
    const raw =
      kunciRes.rows[0]?.value == null ? null : String(kunciRes.rows[0].value);
    if (semesterTerkunci(raw, idTahunAjaran, semester)) {
      throw new AuthorizationError(PESAN_NILAI_TERKUNCI, 403);
    }
    const idGuru = actor.idKaryawan?.trim() || "";
    if (!idGuru) throw new AuthorizationError(PESAN_GURU_BELUM_TERTAUT, 403);
    const bolehRes = await client.execute({
      sql: NILAI_CAKUPAN_SQL,
      args: [idGuru, idMapel.trim(), idRombel.trim()],
    });
    if (Number(bolehRes.rows[0]?.boleh) !== 1) {
      throw new AuthorizationError(PESAN_NILAI_DI_LUAR_TUGAS, 403);
    }
    return idGuru;
  }
  return actor.idKaryawan?.trim() || actor.username;
}

async function loadRombelMeta(client: Client, idRombel: string) {
  const res = await client.execute({
    sql: "SELECT id_unit, nama_rombel, fase FROM akademik_rombel WHERE id_rombel = ? LIMIT 1;",
    args: [idRombel.trim()],
  });
  const row = res.rows[0];
  if (!row) galat("Rombel tidak ditemukan.", 404);
  return {
    id_unit: row.id_unit == null ? null : String(row.id_unit),
    nama_rombel: String(row.nama_rombel ?? ""),
    fase: row.fase == null ? null : String(row.fase),
  };
}

async function loadTpKelas(
  client: Client,
  idTahunAjaran: string,
  semester: string,
  idUnit: string | null,
  fase: string | null,
  idMapel: string,
): Promise<MasterTpItem[]> {
  const res = await client.execute({
    sql: `SELECT id_tp, id_tahun_ajaran, semester, id_unit, fase, tingkat,
                 id_mapel, kode_tp, rumusan, urutan, is_aktif, created_by,
                 created_at, updated_at
          FROM master_tp
          WHERE id_tahun_ajaran = ?
            AND semester = ?
            AND id_mapel = ?
            AND is_aktif = 1
            AND (? IS NULL OR id_unit IS NULL OR id_unit = ?)
            AND (? IS NULL OR fase IS NULL OR fase = ?)
          ORDER BY urutan ASC, kode_tp ASC, id_tp ASC
          LIMIT 300;`,
    args: [idTahunAjaran, semester, idMapel, idUnit, idUnit, fase, fase],
  });
  return res.rows.map((row) => ({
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
  }));
}

async function loadUnitConfigOrDefault(
  client: Client,
  idUnit: string | null,
): Promise<PenilaianConfigItem> {
  const unitStr = idUnit?.trim() ?? "";
  if (unitStr) {
    const res = await client.execute({
      sql: `SELECT id_config, id_unit, mode_hitung, kurikulum_mode_agregasi,
                   bobot_lm, bobot_sts, bobot_sas, bobot_kehadiran, sertakan_sts,
                   kktp_ambang, kktp_interval_json, maks_karakter_deskripsi,
                   tampil_fisik_sd, izinkan_siswa_lihat_rapor, tempat_terbit,
                   tanggal_rapor_sts, tanggal_rapor_akhir, nama_kepsek, nip_kepsek,
                   tampil_qr_verifikasi, created_at, updated_at
            FROM penilaian_config
            WHERE id_unit = ?
            ORDER BY updated_at DESC, id_config ASC
            LIMIT 1;`,
      args: [unitStr],
    });
    const row = res.rows[0];
    if (row) {
      const rawJson = String(row.kktp_interval_json ?? "");
      return {
        id_config: String(row.id_config),
        id_unit: String(row.id_unit),
        mode_hitung:
          row.mode_hitung === "kurikulum_nasional"
            ? "kurikulum_nasional"
            : "bobot_internal",
        kurikulum_mode_agregasi:
          row.kurikulum_mode_agregasi === "bobot_rasio"
            ? "bobot_rasio"
            : "rata_murni",
        bobot_lm: Number(row.bobot_lm ?? 60),
        bobot_sts: Number(row.bobot_sts ?? 15),
        bobot_sas: Number(row.bobot_sas ?? 25),
        bobot_kehadiran: Number(row.bobot_kehadiran ?? 0),
        sertakan_sts: Number(row.sertakan_sts ?? 1) === 0 ? 0 : 1,
        kktp_ambang: Number(row.kktp_ambang ?? 75),
        kktp_interval_json: rawJson,
        kktp_intervals: parseKktpIntervals(rawJson),
        maks_karakter_deskripsi: Number(row.maks_karakter_deskripsi ?? 300),
        tampil_fisik_sd: Number(row.tampil_fisik_sd ?? 0) === 1 ? 1 : 0,
        izinkan_siswa_lihat_rapor:
          Number(row.izinkan_siswa_lihat_rapor ?? 0) === 1 ? 1 : 0,
        tempat_terbit: String(row.tempat_terbit ?? ""),
        tanggal_rapor_sts: String(row.tanggal_rapor_sts ?? ""),
        tanggal_rapor_akhir: String(row.tanggal_rapor_akhir ?? ""),
        nama_kepsek: String(row.nama_kepsek ?? ""),
        nip_kepsek: String(row.nip_kepsek ?? ""),
        tampil_qr_verifikasi:
          Number(row.tampil_qr_verifikasi ?? 1) === 0 ? 0 : 1,
        created_at: String(row.created_at ?? ""),
        updated_at: String(row.updated_at ?? ""),
      };
    }
  }
  return defaultPenilaianConfig(unitStr);
}

/** Cermin `list_formative`. */
export async function listFormative(
  client: Client,
  actor: OperatorUser,
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idMapel: string,
): Promise<FormatifMatrixData> {
  if (semester.trim() !== "Ganjil" && semester.trim() !== "Genap") {
    galat("Semester harus Ganjil atau Genap.");
  }
  await cakupkanBacaKelas(client, actor, idRombel, idMapel);
  const rombelMeta = await loadRombelMeta(client, idRombel);

  const siswaRes = await client.execute({
    sql: `SELECT id_siswa, nama_lengkap, COALESCE(nis, '') AS nis
          FROM siswa_data
          WHERE id_rombel = ? AND status = 'Aktif'
          ORDER BY nama_lengkap ASC
          LIMIT 200;`,
    args: [idRombel.trim()],
  });
  const siswa = siswaRes.rows.map((row) => ({
    id_siswa: String(row.id_siswa),
    nama_lengkap: String(row.nama_lengkap),
    nis: String(row.nis ?? ""),
  }));

  const tp = await loadTpKelas(
    client,
    idTahunAjaran.trim(),
    semester.trim(),
    rombelMeta.id_unit,
    rombelMeta.fase,
    idMapel.trim(),
  );

  const fmtRes = await client.execute({
    sql: `SELECT id_formatif, id_tahun_ajaran, semester, id_rombel, id_mapel,
                 id_tp, id_siswa, id_guru, status, catatan, created_at, updated_at
          FROM nilai_formatif_tp
          WHERE id_tahun_ajaran = ? AND semester = ? AND id_rombel = ? AND id_mapel = ?
          LIMIT 2000;`,
    args: [
      idTahunAjaran.trim(),
      semester.trim(),
      idRombel.trim(),
      idMapel.trim(),
    ],
  });
  const items: NilaiFormatifItem[] = fmtRes.rows.map((row) => ({
    id_formatif: String(row.id_formatif),
    id_tahun_ajaran: String(row.id_tahun_ajaran),
    semester: row.semester === "Genap" ? "Genap" : "Ganjil",
    id_rombel: String(row.id_rombel),
    id_mapel: String(row.id_mapel),
    id_tp: String(row.id_tp),
    id_siswa: String(row.id_siswa),
    id_guru: String(row.id_guru),
    status:
      row.status === "tercapai" || row.status === "perlu_bimbingan"
        ? row.status
        : null,
    catatan: row.catatan == null ? null : String(row.catatan),
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  }));

  return { siswa, tp, items };
}

/** Cermin `save_formative`. */
export async function saveFormative(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; tersimpan: number }> {
  const parsed = simpanFormatifBatchSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data ceklis formatif tidak valid.");
  if (parsed.data.items.length > BATAS_SIMPAN_FORMATIF) {
    galat("Maksimal 500 entri formatif dalam satu simpan.");
  }
  const d = parsed.data;
  const idGuru = await cakupkanTulisKelasDanKunci(
    client,
    actor,
    d.id_tahun_ajaran,
    d.semester,
    d.id_rombel,
    d.id_mapel,
  );

  const tx: Transaction = await client.transaction("write");
  try {
    let tersimpan = 0;
    for (const item of d.items) {
      const statusCheck = validateStatusFormatif(item.status);
      if (!statusCheck.ok) galat(statusCheck.error);
      const catatan = item.catatan?.trim() || null;
      if (catatan && unicodeLength(catatan) > 500) {
        galat("Catatan formatif maksimal 500 karakter.");
      }
      const idFormatif = idFormatifTp(
        d.id_tahun_ajaran,
        d.semester,
        d.id_rombel,
        d.id_mapel,
        item.id_tp,
        item.id_siswa,
      );
      if (statusCheck.value === null && catatan === null) {
        await tx.execute({
          sql: "DELETE FROM nilai_formatif_tp WHERE id_formatif = ?;",
          args: [idFormatif],
        });
      } else {
        await tx.execute({
          sql: `INSERT INTO nilai_formatif_tp (
                  id_formatif, id_tahun_ajaran, semester, id_rombel, id_mapel,
                  id_tp, id_siswa, id_guru, status, catatan, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
                ON CONFLICT(id_formatif) DO UPDATE SET
                  id_guru = excluded.id_guru,
                  status = excluded.status,
                  catatan = excluded.catatan,
                  updated_at = datetime('now');`,
          args: [
            idFormatif,
            d.id_tahun_ajaran,
            d.semester,
            d.id_rombel,
            d.id_mapel,
            item.id_tp,
            item.id_siswa,
            idGuru,
            statusCheck.value,
            catatan,
          ],
        });
      }
      tersimpan += 1;
    }
    await tx.commit();
    return { sukses: true, tersimpan };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

/** Cermin `class_workspace`. */
export async function classWorkspace(
  client: Client,
  actor: OperatorUser,
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idMapel: string,
): Promise<WorkspacePenilaianKelas> {
  if (semester.trim() !== "Ganjil" && semester.trim() !== "Genap") {
    galat("Semester harus Ganjil atau Genap.");
  }
  await cakupkanBacaKelas(client, actor, idRombel, idMapel);
  const rombelMeta = await loadRombelMeta(client, idRombel);
  const config = await loadUnitConfigOrDefault(client, rombelMeta.id_unit);
  const tp = await loadTpKelas(
    client,
    idTahunAjaran.trim(),
    semester.trim(),
    rombelMeta.id_unit,
    rombelMeta.fase,
    idMapel.trim(),
  );
  const tpMeta = new Map(tp.map((t) => [t.id_tp, t]));

  const pnlRes = await client.execute({
    sql: `SELECT p.id_penilaian, p.id_tahun_ajaran, p.semester, p.id_rombel,
                 p.id_mapel, p.id_guru, p.jenis, p.nama_penilaian, p.tanggal,
                 p.bobot, p.kkm, p.nilai_maks, p.catatan, p.created_at, p.updated_at,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(r.nama_rombel, '') AS nama_rombel,
                 ${JENIS_EFEKTIF_SQL} AS id_jenis,
                 COALESCE(j.nama, p.jenis) AS nama_jenis,
                 p.peran_kurikulum
          FROM nilai_penilaian p
          LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
          LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
          LEFT JOIN nilai_jenis j ON j.id_jenis = ${JENIS_EFEKTIF_SQL}
          WHERE p.id_tahun_ajaran = ? AND p.semester = ? AND p.id_rombel = ? AND p.id_mapel = ?
          ORDER BY p.tanggal ASC, p.created_at ASC
          LIMIT 300;`,
    args: [
      idTahunAjaran.trim(),
      semester.trim(),
      idRombel.trim(),
      idMapel.trim(),
    ],
  });

  const penilaian: PenilaianItem[] = pnlRes.rows.map((row) => {
    const idJenis = row.id_jenis == null ? null : String(row.id_jenis);
    const peranRaw =
      row.peran_kurikulum == null ? null : String(row.peran_kurikulum);
    return {
      id_penilaian: String(row.id_penilaian),
      id_tahun_ajaran: String(row.id_tahun_ajaran),
      semester: row.semester === "Genap" ? "Genap" : "Ganjil",
      id_rombel: String(row.id_rombel),
      id_mapel: String(row.id_mapel),
      id_guru: String(row.id_guru),
      jenis: String(row.jenis) as PenilaianItem["jenis"],
      nama_penilaian: String(row.nama_penilaian),
      tanggal: String(row.tanggal),
      bobot: Number(row.bobot ?? 1),
      kkm: Number(row.kkm ?? 75),
      nilai_maks: Number(row.nilai_maks ?? 100),
      catatan: row.catatan == null ? null : String(row.catatan),
      created_at: String(row.created_at ?? ""),
      updated_at: String(row.updated_at ?? ""),
      nama_mapel: String(row.nama_mapel ?? ""),
      nama_rombel: String(row.nama_rombel ?? ""),
      jumlah_siswa: 0,
      jumlah_dinilai: 0,
      rata_rata: null,
      id_jenis: idJenis,
      nama_jenis: String(row.nama_jenis ?? ""),
      peran_kurikulum: turunkanPeranKurikulum(peranRaw, idJenis),
      tp_ids: [],
    };
  });

  const skorMap = new Map<string, number>();
  if (penilaian.length > 0) {
    const pnlIds = penilaian.map((p) => p.id_penilaian);
    const placeholders = pnlIds.map(() => "?").join(", ");
    const linkRes = await client.execute({
      sql: `SELECT id_penilaian, id_tp FROM nilai_penilaian_tp WHERE id_penilaian IN (${placeholders});`,
      args: pnlIds,
    });
    const linkMap = new Map<string, string[]>();
    for (const row of linkRes.rows) {
      const idP = String(row.id_penilaian);
      const arr = linkMap.get(idP) ?? [];
      arr.push(String(row.id_tp));
      linkMap.set(idP, arr);
    }
    for (const p of penilaian) {
      p.tp_ids = linkMap.get(p.id_penilaian) ?? [];
    }

    const skorRes = await client.execute({
      sql: `SELECT id_penilaian, id_siswa, skor FROM nilai_siswa WHERE id_penilaian IN (${placeholders}) AND skor IS NOT NULL;`,
      args: pnlIds,
    });
    for (const row of skorRes.rows) {
      skorMap.set(
        `${String(row.id_penilaian)}|${String(row.id_siswa)}`,
        Number(row.skor),
      );
    }
  }

  const jenisRes = await client.execute(
    "SELECT id_jenis, bobot FROM nilai_jenis WHERE is_aktif = 1;",
  );
  const jenisAktif = jenisRes.rows.map((r) => ({
    id_jenis: String(r.id_jenis),
    bobot: Number(r.bobot ?? 0),
  }));

  const fmtRes = await client.execute({
    sql: `SELECT id_siswa, id_tp, status FROM nilai_formatif_tp
          WHERE id_tahun_ajaran = ? AND semester = ? AND id_rombel = ? AND id_mapel = ?
            AND status IS NOT NULL;`,
    args: [
      idTahunAjaran.trim(),
      semester.trim(),
      idRombel.trim(),
      idMapel.trim(),
    ],
  });
  const formatifPerSiswa = new Map<string, FormatifTpCapaian[]>();
  for (const row of fmtRes.rows) {
    const idSiswa = String(row.id_siswa);
    const tpItem = tpMeta.get(String(row.id_tp));
    if (!tpItem) continue;
    const status = row.status === "tercapai" ? "tercapai" : "perlu_bimbingan";
    const arr = formatifPerSiswa.get(idSiswa) ?? [];
    arr.push({
      kode_tp: tpItem.kode_tp,
      rumusan: tpItem.rumusan,
      urutan: tpItem.urutan,
      status,
    });
    formatifPerSiswa.set(idSiswa, arr);
  }

  const dskRes = await client.execute({
    sql: `SELECT id_deskripsi, id_tahun_ajaran, semester, id_rombel, id_mapel, id_siswa,
                 deskripsi_tertinggi, deskripsi_terendah, is_manual_tertinggi,
                 is_manual_terendah, status_verifikasi, updated_by, created_at, updated_at
          FROM nilai_deskripsi_mapel
          WHERE id_tahun_ajaran = ? AND semester = ? AND id_rombel = ? AND id_mapel = ?;`,
    args: [
      idTahunAjaran.trim(),
      semester.trim(),
      idRombel.trim(),
      idMapel.trim(),
    ],
  });
  const deskripsiMap = new Map<string, DeskripsiMapelItem>();
  for (const row of dskRes.rows) {
    const idSiswa = String(row.id_siswa);
    deskripsiMap.set(idSiswa, {
      id_deskripsi: String(row.id_deskripsi),
      id_tahun_ajaran: String(row.id_tahun_ajaran),
      semester: row.semester === "Genap" ? "Genap" : "Ganjil",
      id_rombel: String(row.id_rombel),
      id_mapel: String(row.id_mapel),
      id_siswa: idSiswa,
      deskripsi_tertinggi:
        row.deskripsi_tertinggi == null
          ? null
          : String(row.deskripsi_tertinggi),
      deskripsi_terendah:
        row.deskripsi_terendah == null ? null : String(row.deskripsi_terendah),
      is_manual_tertinggi: Number(row.is_manual_tertinggi ?? 0) === 1 ? 1 : 0,
      is_manual_terendah: Number(row.is_manual_terendah ?? 0) === 1 ? 1 : 0,
      status_verifikasi:
        row.status_verifikasi === "siap_verifikasi"
          ? "siap_verifikasi"
          : "draft",
      updated_by: row.updated_by == null ? null : String(row.updated_by),
      created_at: String(row.created_at ?? ""),
      updated_at: String(row.updated_at ?? ""),
    });
  }

  const siswaRes = await client.execute({
    sql: `SELECT id_siswa, nama_lengkap, COALESCE(nis, '') AS nis
          FROM siswa_data
          WHERE id_rombel = ? AND status = 'Aktif'
          ORDER BY nama_lengkap ASC
          LIMIT 200;`,
    args: [idRombel.trim()],
  });

  const siswa: CapaianSiswaWorkspace[] = siswaRes.rows.map((row) => {
    const idSiswa = String(row.id_siswa);
    const skorPenilaian: Record<string, number | null> = {};
    const skorLm: number[] = [];
    const skorStsList: number[] = [];
    const skorSasList: number[] = [];
    const perTp = new Map<string, number[]>();

    for (const p of penilaian) {
      const rawSkor = skorMap.get(`${p.id_penilaian}|${idSiswa}`) ?? null;
      skorPenilaian[p.id_penilaian] = rawSkor;
      if (rawSkor !== null) {
        const skala100 = (rawSkor * 100) / Math.max(p.nilai_maks, 1);
        if (p.peran_kurikulum === "sumatif_lm") skorLm.push(skala100);
        else if (p.peran_kurikulum === "sts") skorStsList.push(skala100);
        else if (p.peran_kurikulum === "sas") skorSasList.push(skala100);
        for (const tid of p.tp_ids ?? []) {
          const arr = perTp.get(tid) ?? [];
          arr.push(skala100);
          perTp.set(tid, arr);
        }
      }
    }

    let nilaiAkhir: number | null;
    if (config.mode_hitung === "kurikulum_nasional") {
      const sts =
        skorStsList.length > 0
          ? skorStsList.reduce((a, b) => a + b, 0) / skorStsList.length
          : null;
      const sas =
        skorSasList.length > 0
          ? skorSasList.reduce((a, b) => a + b, 0) / skorSasList.length
          : null;
      nilaiAkhir = hitungNilaiAkhirKurikulumNasional({
        modeAgregasi: config.kurikulum_mode_agregasi,
        sertakanSts: config.sertakan_sts === 1,
        bobot: {
          lm: config.bobot_lm,
          sts: config.bobot_sts,
          sas: config.bobot_sas,
          kehadiran: 0,
        },
        skorSumatifLm: skorLm,
        skorSts: sts,
        skorSas: sas,
        persenKehadiran: null,
      });
    } else {
      const komponen = jenisAktif.map((j) => {
        const items: SkorPenilaian[] = penilaian
          .filter((p) => p.id_jenis === j.id_jenis)
          .map((p) => ({
            skor: skorPenilaian[p.id_penilaian] ?? null,
            bobot: p.bobot,
            nilai_maks: p.nilai_maks,
          }));
        return { bobot: j.bobot, nilai: rataJenis(items) };
      });
      nilaiAkhir = hitungNilaiAkhir(komponen).nilai_akhir;
    }

    const predikat =
      nilaiAkhir !== null
        ? predikatKktp(nilaiAkhir, config.kktp_intervals)
        : "";

    const tpScores: SkorTpCapaian[] = [];
    for (const [idTp, arr] of perTp.entries()) {
      const meta = tpMeta.get(idTp);
      if (!meta) continue;
      tpScores.push({
        kode_tp: meta.kode_tp,
        rumusan: meta.rumusan,
        urutan: meta.urutan,
        skor: arr.reduce((a, b) => a + b, 0) / arr.length,
      });
    }

    const auto = rakitDeskripsiCapaian({
      tpScores,
      formatif: formatifPerSiswa.get(idSiswa) ?? [],
      kktpAmbang: config.kktp_ambang,
      kktpIntervals: config.kktp_intervals,
      maksKarakter: config.maks_karakter_deskripsi,
    });

    return {
      id_siswa: idSiswa,
      nama_lengkap: String(row.nama_lengkap),
      nis: String(row.nis ?? ""),
      nilai_akhir: nilaiAkhir,
      predikat,
      skor_penilaian: skorPenilaian,
      auto_tertinggi: auto.deskripsi_tertinggi,
      auto_terendah: auto.deskripsi_terendah,
      deskripsi: deskripsiMap.get(idSiswa) ?? null,
    };
  });

  return {
    id_unit: rombelMeta.id_unit,
    nama_rombel: rombelMeta.nama_rombel,
    fase: rombelMeta.fase,
    config,
    penilaian,
    tp,
    siswa,
  };
}

/** Cermin `save_description`. */
export async function saveDescription(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; tersimpan: number }> {
  const parsed = simpanDeskripsiBatchSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data deskripsi capaian tidak valid.");
  if (parsed.data.items.length > BATAS_SIMPAN_DESKRIPSI) {
    galat("Maksimal 200 entri deskripsi dalam satu simpan.");
  }
  const d = parsed.data;
  await cakupkanTulisKelasDanKunci(
    client,
    actor,
    d.id_tahun_ajaran,
    d.semester,
    d.id_rombel,
    d.id_mapel,
  );
  const rombelMeta = await loadRombelMeta(client, d.id_rombel);
  const cfg = await loadUnitConfigOrDefault(client, rombelMeta.id_unit);
  const maksKarakter = cfg.maks_karakter_deskripsi;

  const tx: Transaction = await client.transaction("write");
  try {
    let tersimpan = 0;
    for (const item of d.items) {
      const dTinggi = item.deskripsi_tertinggi?.trim() || null;
      const dRendah = item.deskripsi_terendah?.trim() || null;
      if (dTinggi && unicodeLength(dTinggi) > maksKarakter) {
        galat(
          `Deskripsi capaian melebihi batas unit (${maksKarakter} karakter).`,
        );
      }
      if (dRendah && unicodeLength(dRendah) > maksKarakter) {
        galat(
          `Deskripsi capaian melebihi batas unit (${maksKarakter} karakter).`,
        );
      }
      const statusVerif = validateStatusVerifikasi(item.status_verifikasi);
      if (!statusVerif.ok) galat(statusVerif.error);

      const isManualTinggi =
        item.is_manual_tertinggi === true || item.is_manual_tertinggi === 1
          ? 1
          : 0;
      const isManualRendah =
        item.is_manual_terendah === true || item.is_manual_terendah === 1
          ? 1
          : 0;
      const idDeskripsi = idDeskripsiMapel(
        d.id_tahun_ajaran,
        d.semester,
        d.id_rombel,
        d.id_mapel,
        item.id_siswa,
      );
      await tx.execute({
        sql: `INSERT INTO nilai_deskripsi_mapel (
                id_deskripsi, id_tahun_ajaran, semester, id_rombel, id_mapel, id_siswa,
                deskripsi_tertinggi, deskripsi_terendah, is_manual_tertinggi,
                is_manual_terendah, status_verifikasi, updated_by, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
              ON CONFLICT(id_deskripsi) DO UPDATE SET
                deskripsi_tertinggi = excluded.deskripsi_tertinggi,
                deskripsi_terendah = excluded.deskripsi_terendah,
                is_manual_tertinggi = excluded.is_manual_tertinggi,
                is_manual_terendah = excluded.is_manual_terendah,
                status_verifikasi = excluded.status_verifikasi,
                updated_by = excluded.updated_by,
                updated_at = datetime('now');`,
        args: [
          idDeskripsi,
          d.id_tahun_ajaran,
          d.semester,
          d.id_rombel,
          d.id_mapel,
          item.id_siswa,
          dTinggi,
          dRendah,
          isManualTinggi,
          isManualRendah,
          statusVerif.value,
          actor.username,
        ],
      });
      tersimpan += 1;
    }
    await tx.commit();
    return { sukses: true, tersimpan };
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}
