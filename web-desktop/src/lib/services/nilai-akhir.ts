import "server-only";

import { randomBytes } from "node:crypto";
import type { Client, Transaction } from "@libsql/client";
import {
  aturKunci,
  daftarKunci,
  KUNCI_NILAI_TERKUNCI,
} from "@/lib/validations/kunci-nilai";
import {
  type BarisTahunAjaran,
  type BobotJenis,
  hadirDiGerbang,
  hariSekolahUntuk,
  hitungNilaiAkhir,
  isJenisBawaan,
  jenisNilaiDraftSchema,
  KUNCI_BOBOT_KEHADIRAN,
  KUNCI_HARI_SEKOLAH,
  klasifikasiHari,
  parseHariSekolah,
  persenKehadiran,
  rataJenis,
  rentangSemester,
  type SkorPenilaian,
  validateBobotNilai,
  validateHariSekolah,
  validateJenisNilai,
} from "@/lib/validations/nilai-akhir";
import {
  idConfigUnit,
  parseKktpIntervals,
  penilaianConfigDraftSchema,
  validatePenilaianConfigDraft,
} from "@/lib/validations/penilaian-config";
import type {
  BahanErapor,
  KonfigurasiNilai,
  PenilaianConfigItem,
  RekapNilaiAkhir,
} from "@/types/grades";

/**
 * Sisi Web nilai akhir, cermin `desktop/nilai_akhir.rs`. Pesan galat wajib
 * sama dengan Rust, dan perhitungan memakai fungsi murni kembar yang sama.
 */

type Executor = Client | Transaction;

/** Cermin `JENIS_EFEKTIF_SQL`. */
export const JENIS_EFEKTIF_SQL = `COALESCE(NULLIF(TRIM(p.id_jenis), ''), CASE p.jenis
    WHEN 'Tugas' THEN 'jns-tugas'
    WHEN 'Ulangan Harian' THEN 'jns-uh'
    WHEN 'Praktik' THEN 'jns-praktik'
    WHEN 'UTS' THEN 'jns-uts'
    WHEN 'UAS' THEN 'jns-uas' END)`;

export class NilaiAkhirError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly status = 400;
}

function galat(pesan: string): never {
  throw new NilaiAkhirError(pesan);
}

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

async function setting(tx: Executor, key: string): Promise<string | null> {
  const result = await tx.execute({
    sql: "SELECT value FROM setting_gex_system WHERE key = ?;",
    args: [key],
  });
  return text(result.rows[0]?.value);
}

async function bobotKehadiran(tx: Executor): Promise<number> {
  const nilai = Number((await setting(tx, KUNCI_BOBOT_KEHADIRAN))?.trim());
  return Number.isInteger(nilai) && nilai >= 0 && nilai <= 100 ? nilai : 0;
}

async function tulisSetting(tx: Transaction, key: string, value: string) {
  await tx.execute({
    sql: `INSERT INTO setting_gex_system (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
    args: [key, value],
  });
}

interface BarisJenis {
  id_jenis: string;
  nama: string;
  bobot: number;
  urutan: number;
  is_aktif: number;
}

async function semuaJenis(tx: Executor): Promise<BarisJenis[]> {
  const result = await tx.execute(
    `SELECT id_jenis, nama, bobot, urutan, is_aktif FROM nilai_jenis
     ORDER BY urutan, nama, id_jenis LIMIT 200;`,
  );
  return result.rows.map((row) => ({
    id_jenis: String(row.id_jenis),
    nama: String(row.nama),
    bobot: Number(row.bobot),
    urutan: Number(row.urutan),
    is_aktif: Number(row.is_aktif),
  }));
}

/** Cermin `config`. */
export async function config(client: Client): Promise<KonfigurasiNilai> {
  const dipakaiRes = await client.execute(
    `SELECT ${JENIS_EFEKTIF_SQL} AS id_jenis, COUNT(*) AS jumlah
     FROM nilai_penilaian p GROUP BY 1
     -- batas: agregat per jenis, satu baris per jenis
     ;`,
  );
  const dipakai = new Map(
    dipakaiRes.rows.map((row) => [String(row.id_jenis), Number(row.jumlah)]),
  );
  const jenis = (await semuaJenis(client)).map((item) => ({
    ...item,
    bawaan: isJenisBawaan(item.id_jenis),
    dipakai: dipakai.get(item.id_jenis) ?? 0,
  }));
  const kehadiran = await bobotKehadiran(client);
  const unit = await client.execute(
    "SELECT id_unit, nama_unit, jenjang FROM akademik_unit ORDER BY nama_unit, id_unit LIMIT 100;",
  );
  const unitConfigsRes = await client.execute(
    `SELECT id_config, id_unit, mode_hitung, kurikulum_mode_agregasi,
            bobot_lm, bobot_sts, bobot_sas, bobot_kehadiran, sertakan_sts,
            kktp_ambang, kktp_interval_json, maks_karakter_deskripsi,
            tampil_fisik_sd, izinkan_siswa_lihat_rapor, tempat_terbit,
            tanggal_rapor_sts, tanggal_rapor_akhir, nama_kepsek, nip_kepsek,
            tampil_qr_verifikasi, created_at, updated_at
     FROM penilaian_config
     ORDER BY updated_at DESC, id_config ASC
     LIMIT 100;`,
  );
  const seenUnits = new Set<string>();
  const unitConfigs: PenilaianConfigItem[] = [];
  for (const row of unitConfigsRes.rows) {
    const idUnit = String(row.id_unit ?? "");
    if (!idUnit || seenUnits.has(idUnit)) continue;
    seenUnits.add(idUnit);
    const intervalJson = String(row.kktp_interval_json ?? "");
    unitConfigs.push({
      id_config: String(row.id_config ?? idConfigUnit(idUnit)),
      id_unit: idUnit,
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
      kktp_interval_json: intervalJson,
      kktp_intervals: parseKktpIntervals(intervalJson),
      maks_karakter_deskripsi: Number(row.maks_karakter_deskripsi ?? 300),
      tampil_fisik_sd: Number(row.tampil_fisik_sd ?? 0) === 1 ? 1 : 0,
      izinkan_siswa_lihat_rapor:
        Number(row.izinkan_siswa_lihat_rapor ?? 0) === 1 ? 1 : 0,
      tempat_terbit: String(row.tempat_terbit ?? ""),
      tanggal_rapor_sts: String(row.tanggal_rapor_sts ?? ""),
      tanggal_rapor_akhir: String(row.tanggal_rapor_akhir ?? ""),
      nama_kepsek: String(row.nama_kepsek ?? ""),
      nip_kepsek: String(row.nip_kepsek ?? ""),
      tampil_qr_verifikasi: Number(row.tampil_qr_verifikasi ?? 1) === 0 ? 0 : 1,
      created_at: String(row.created_at ?? ""),
      updated_at: String(row.updated_at ?? ""),
    });
  }
  const tahunAjaran = await client.execute(TAHUN_AJARAN_KUNCI_SQL);
  return {
    jenis,
    bobot_kehadiran: kehadiran,
    total_bobot: jenis
      .filter((item) => item.is_aktif === 1)
      .reduce((sum, item) => sum + item.bobot, kehadiran),
    hari_sekolah: parseHariSekolah(await setting(client, KUNCI_HARI_SEKOLAH)),
    unit: unit.rows.map((row) => ({
      id_unit: String(row.id_unit),
      nama_unit: String(row.nama_unit),
      jenjang: row.jenjang == null ? null : String(row.jenjang),
    })),
    unit_configs: unitConfigs,
    rapor_npsn: (await setting(client, "rapor_npsn"))?.trim() ?? "",
    kunci_nilai: daftarKunci(await setting(client, KUNCI_NILAI_TERKUNCI)),
    tahun_ajaran: tahunAjaran.rows.map((row) => ({
      id_tahun_ajaran: String(row.id_tahun_ajaran),
      nama_tahun: String(row.nama_tahun),
    })),
  };
}

/** Cermin `save_type`. */
export async function saveType(
  client: Client,
  rawDraft: unknown,
): Promise<{ sukses: true; id_jenis: string }> {
  const parsed = jenisNilaiDraftSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data jenis penilaian tidak valid.");
  const hasil = validateJenisNilai(parsed.data);
  if (!hasil.ok) galat(hasil.error);
  const valid = hasil.value;
  return withTransaction(client, async (tx) => {
    const id = parsed.data.id_jenis?.trim() || newId("jns-");
    const kembar = await tx.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM nilai_jenis WHERE LOWER(TRIM(nama)) = LOWER(?) AND id_jenis <> ?) AS ada;",
      args: [valid.nama, id],
    });
    if (Number(kembar.rows[0]?.ada) === 1) galat("Nama jenis sudah dipakai.");
    const lama = await tx.execute({
      sql: "SELECT bobot FROM nilai_jenis WHERE id_jenis = ?;",
      args: [id],
    });
    if (!valid.is_aktif && Number(lama.rows[0]?.bobot ?? 0) > 0) {
      galat(
        "Jenis yang masih berbobot tidak bisa dinonaktifkan. Pindahkan bobotnya ke jenis lain dulu.",
      );
    }
    await tx.execute({
      sql: `INSERT INTO nilai_jenis (id_jenis, nama, bobot, urutan, is_aktif, created_at, updated_at)
            VALUES (?, ?, 0, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(id_jenis) DO UPDATE SET
              nama = excluded.nama,
              urutan = excluded.urutan,
              is_aktif = excluded.is_aktif,
              updated_at = excluded.updated_at;`,
      args: [id, valid.nama, valid.urutan, valid.is_aktif ? 1 : 0],
    });
    return { sukses: true as const, id_jenis: id };
  });
}

/** Cermin `delete_type`. */
export async function deleteType(
  client: Client,
  idJenis: string,
): Promise<{ sukses: true }> {
  if (isJenisBawaan(idJenis)) {
    galat("Jenis bawaan tidak bisa dihapus; nonaktifkan saja.");
  }
  return withTransaction(client, async (tx) => {
    const baris = await tx.execute({
      sql: "SELECT bobot FROM nilai_jenis WHERE id_jenis = ?;",
      args: [idJenis],
    });
    if (!baris.rows[0]) galat("Jenis tidak ditemukan.");
    const dipakai = await tx.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM nilai_penilaian WHERE id_jenis = ?) AS ada;",
      args: [idJenis],
    });
    if (Number(dipakai.rows[0]?.ada) === 1) {
      galat("Jenis ini sudah dipakai penilaian; nonaktifkan saja.");
    }
    if (Number(baris.rows[0].bobot) > 0) {
      galat("Jenis yang masih berbobot tidak bisa dihapus.");
    }
    await tx.execute({
      sql: "DELETE FROM nilai_jenis WHERE id_jenis = ?;",
      args: [idJenis],
    });
    return { sukses: true as const };
  });
}

/** Cermin `save_weights`: seluruh bobot disimpan sekaligus. */
export async function saveWeights(
  client: Client,
  bobotKehadiranBaru: number,
  items: ReadonlyArray<{ id_jenis: string; bobot: number }>,
): Promise<{ sukses: true }> {
  return withTransaction(client, async (tx) => {
    const ada = await semuaJenis(tx);
    const baru = new Map<string, number>();
    for (const item of items) {
      const id = String(item.id_jenis ?? "").trim();
      if (!ada.some((row) => row.id_jenis === id))
        galat("Jenis tidak ditemukan.");
      baru.set(id, item.bobot);
    }
    const daftar: BobotJenis[] = ada.map((row) => ({
      id_jenis: row.id_jenis,
      bobot: baru.get(row.id_jenis) ?? row.bobot,
      is_aktif: row.is_aktif === 1,
    }));
    const cek = validateBobotNilai(bobotKehadiranBaru, daftar);
    if (!cek.ok) galat(cek.error);
    for (const [indeks, row] of ada.entries()) {
      const bobot = daftar[indeks]?.bobot ?? row.bobot;
      if (bobot === row.bobot) continue;
      await tx.execute({
        sql: "UPDATE nilai_jenis SET bobot = ?, updated_at = datetime('now') WHERE id_jenis = ?;",
        args: [bobot, row.id_jenis],
      });
    }
    await tulisSetting(tx, KUNCI_BOBOT_KEHADIRAN, String(bobotKehadiranBaru));
    return { sukses: true as const };
  });
}

/** Cermin `save_school_days`. */
export async function saveSchoolDays(
  client: Client,
  nilai: unknown,
): Promise<{ sukses: true; hari_sekolah: KonfigurasiNilai["hari_sekolah"] }> {
  const cek = validateHariSekolah(nilai);
  if (!cek.ok) galat(cek.error);
  await withTransaction(client, (tx) =>
    tulisSetting(tx, KUNCI_HARI_SEKOLAH, JSON.stringify(cek.value)),
  );
  return { sukses: true as const, hari_sekolah: cek.value };
}

/** Cermin `save_unit_config`: menyimpan konfigurasi penilaian per unit. */
export async function saveUnitConfig(
  client: Client,
  rawDraft: unknown,
): Promise<{ sukses: true; id_config: string; config: PenilaianConfigItem }> {
  const parsed = penilaianConfigDraftSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data konfigurasi unit tidak valid.");
  const hasil = validatePenilaianConfigDraft(parsed.data);
  if (!hasil.ok) galat(hasil.error);
  const valid = hasil.value;
  return withTransaction(client, async (tx) => {
    const ada = await tx.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM akademik_unit WHERE id_unit = ?) AS ada;",
      args: [valid.id_unit],
    });
    if (Number(ada.rows[0]?.ada) !== 1) galat("Unit tidak ditemukan.");
    const idConfig = idConfigUnit(valid.id_unit);
    await tx.execute({
      sql: `INSERT INTO penilaian_config (
              id_config, id_unit, mode_hitung, kurikulum_mode_agregasi,
              bobot_lm, bobot_sts, bobot_sas, bobot_kehadiran, sertakan_sts,
              kktp_ambang, kktp_interval_json, maks_karakter_deskripsi,
              tampil_fisik_sd, izinkan_siswa_lihat_rapor, tempat_terbit,
              tanggal_rapor_sts, tanggal_rapor_akhir, nama_kepsek, nip_kepsek,
              tampil_qr_verifikasi, created_at, updated_at
            ) VALUES (
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              datetime('now'), datetime('now')
            )
            ON CONFLICT(id_config) DO UPDATE SET
              id_unit = excluded.id_unit,
              mode_hitung = excluded.mode_hitung,
              kurikulum_mode_agregasi = excluded.kurikulum_mode_agregasi,
              bobot_lm = excluded.bobot_lm,
              bobot_sts = excluded.bobot_sts,
              bobot_sas = excluded.bobot_sas,
              bobot_kehadiran = excluded.bobot_kehadiran,
              sertakan_sts = excluded.sertakan_sts,
              kktp_ambang = excluded.kktp_ambang,
              kktp_interval_json = excluded.kktp_interval_json,
              maks_karakter_deskripsi = excluded.maks_karakter_deskripsi,
              tampil_fisik_sd = excluded.tampil_fisik_sd,
              izinkan_siswa_lihat_rapor = excluded.izinkan_siswa_lihat_rapor,
              tempat_terbit = excluded.tempat_terbit,
              tanggal_rapor_sts = excluded.tanggal_rapor_sts,
              tanggal_rapor_akhir = excluded.tanggal_rapor_akhir,
              nama_kepsek = excluded.nama_kepsek,
              nip_kepsek = excluded.nip_kepsek,
              tampil_qr_verifikasi = excluded.tampil_qr_verifikasi,
              updated_at = datetime('now');`,
      args: [
        idConfig,
        valid.id_unit,
        valid.mode_hitung,
        valid.kurikulum_mode_agregasi,
        valid.bobot_lm,
        valid.bobot_sts,
        valid.bobot_sas,
        valid.bobot_kehadiran,
        valid.sertakan_sts,
        valid.kktp_ambang,
        valid.kktp_interval_json,
        valid.maks_karakter_deskripsi,
        valid.tampil_fisik_sd,
        valid.izinkan_siswa_lihat_rapor,
        valid.tempat_terbit,
        valid.tanggal_rapor_sts,
        valid.tanggal_rapor_akhir,
        valid.nama_kepsek,
        valid.nip_kepsek,
        valid.tampil_qr_verifikasi,
      ],
    });
    const savedRes = await tx.execute({
      sql: "SELECT created_at, updated_at FROM penilaian_config WHERE id_config = ?;",
      args: [idConfig],
    });
    if (valid.rapor_npsn !== undefined) {
      await tulisSetting(tx, "rapor_npsn", valid.rapor_npsn);
    }
    const created_at = String(savedRes.rows[0]?.created_at ?? "");
    const updated_at = String(savedRes.rows[0]?.updated_at ?? "");
    const { rapor_npsn: _raporNpsn, ...validConfig } = valid;
    const configItem: PenilaianConfigItem = {
      id_config: idConfig,
      ...validConfig,
      created_at,
      updated_at,
    };
    return {
      sukses: true as const,
      id_config: idConfig,
      config: configItem,
    };
  });
}

/** Cermin `TAHUN_AJARAN_KUNCI_SQL` di `nilai_akhir.rs`. */
export const TAHUN_AJARAN_KUNCI_SQL =
  "SELECT id_tahun_ajaran, nama_tahun FROM akademik_tahun_ajaran ORDER BY tanggal_mulai DESC, id_tahun_ajaran LIMIT 40;";

/** Cermin `set_lock` (T-40). */
export async function setLock(
  client: Client,
  idTahunAjaran: string,
  semester: string,
  terkunci: boolean,
): Promise<{ sukses: true; kunci_nilai: string[] }> {
  const bersih = semester.trim();
  if (bersih !== "Ganjil" && bersih !== "Genap") {
    galat("Semester harus Ganjil atau Genap.");
  }
  const daftar = await withTransaction(client, async (tx) => {
    const ada = await tx.execute({
      sql: "SELECT EXISTS(SELECT 1 FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?) AS ada;",
      args: [idTahunAjaran.trim()],
    });
    if (Number(ada.rows[0]?.ada) !== 1) {
      const error = new NilaiAkhirError("Tahun ajaran tidak ditemukan.");
      Object.assign(error, { code: "NOT_FOUND", status: 404 });
      throw error;
    }
    const baru = aturKunci(
      await setting(tx, KUNCI_NILAI_TERKUNCI),
      idTahunAjaran,
      bersih,
      terkunci,
    );
    await tulisSetting(tx, KUNCI_NILAI_TERKUNCI, JSON.stringify(baru));
    return baru;
  });
  return { sukses: true as const, kunci_nilai: daftar };
}

/** Cermin `rentang_untuk`. */
export async function rentangUntuk(
  client: Executor,
  idTahunAjaran: string,
  semester: string,
): Promise<{ mulai: string; selesai: string }> {
  const pilihanRes = await client.execute({
    sql: "SELECT nama_tahun, semester, tanggal_mulai, tanggal_selesai FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?;",
    args: [idTahunAjaran],
  });
  const row = pilihanRes.rows[0];
  if (!row) {
    const error = new NilaiAkhirError("Tahun ajaran tidak ditemukan.");
    Object.assign(error, { code: "NOT_FOUND", status: 404 });
    throw error;
  }
  const pilihan: BarisTahunAjaran = {
    nama_tahun: String(row.nama_tahun),
    semester: String(row.semester),
    tanggal_mulai: String(row.tanggal_mulai),
    tanggal_selesai: String(row.tanggal_selesai),
  };
  const saudaraRes = await client.execute({
    sql: `SELECT tanggal_mulai, tanggal_selesai FROM akademik_tahun_ajaran
          WHERE nama_tahun = ? AND semester = ? AND id_tahun_ajaran <> ?
          ORDER BY tanggal_mulai LIMIT 1;`,
    args: [pilihan.nama_tahun, semester, idTahunAjaran],
  });
  const saudara = saudaraRes.rows[0]
    ? {
        tanggal_mulai: String(saudaraRes.rows[0].tanggal_mulai),
        tanggal_selesai: String(saudaraRes.rows[0].tanggal_selesai),
      }
    : null;
  const hasil = rentangSemester(pilihan, saudara, semester);
  if (!hasil.ok) galat(hasil.error);
  return hasil.value;
}

export interface Kehadiran {
  hari_efektif: number;
  hadir: number;
  dispensasi: number;
  izin: number;
  sakit: number;
  alfa: number;
  bolos: number;
  catatan_bolos: Array<{ tanggal: string; mapel: string[] }>;
}

export function persenDari(k: Kehadiran): number | null {
  return persenKehadiran(
    k.hadir + k.dispensasi,
    k.hari_efektif,
    k.izin + k.sakit,
  );
}

export interface SiswaBerunit {
  id_siswa: string;
  nis: string | null;
  nisn: string | null;
  nama_lengkap: string;
  id_rombel: string;
  nama_rombel: string;
  id_unit: string | null;
}

/** Cermin `siswa_berunit`. */
export async function siswaBerunit(
  client: Executor,
  idRombel: string | null,
): Promise<SiswaBerunit[]> {
  const result = await client.execute({
    sql: `SELECT s.id_siswa, s.nis, s.nisn, s.nama_lengkap, s.id_rombel, r.nama_rombel,
                 (SELECT u.id_unit FROM akademik_unit u
                   WHERE LOWER(TRIM(u.nama_unit)) = LOWER(TRIM(m.unit))
                   ORDER BY u.id_unit LIMIT 1) AS id_unit
          FROM siswa_data s
          JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
          LEFT JOIN master_data m ON m.id_unik = s.id_siswa
          WHERE s.status = 'Aktif' AND (?1 IS NULL OR s.id_rombel = ?1)
          ORDER BY s.nama_lengkap ASC, s.id_siswa
          LIMIT 3000;`,
    args: [idRombel],
  });
  return result.rows.map((row) => ({
    id_siswa: String(row.id_siswa),
    nis: text(row.nis),
    nisn: text(row.nisn),
    nama_lengkap: String(row.nama_lengkap),
    id_rombel: String(row.id_rombel),
    nama_rombel: String(row.nama_rombel),
    id_unit: text(row.id_unit),
  }));
}

/** Cermin `hari_dalam_rentang`. */
async function hariDalamRentang(
  client: Executor,
  mulai: string,
  selesai: string,
): Promise<Array<{ tanggal: string; hari: number; libur: boolean }>> {
  const result = await client.execute({
    sql: `WITH RECURSIVE hari(t) AS (
            SELECT ?1
            UNION ALL
            SELECT date(t, '+1 day') FROM hari WHERE t < ?2 AND t < date(?1, '+400 days')
          )
          SELECT h.t AS tanggal, CAST(strftime('%w', h.t) AS INTEGER) AS w,
                 EXISTS(SELECT 1 FROM tbl_hari_libur l WHERE l.tanggal = h.t AND l.status_aktif = 1) AS libur
          FROM hari h;`,
    args: [mulai, selesai],
  });
  return result.rows.map((row) => {
    const w = Number(row.w);
    return {
      tanggal: String(row.tanggal),
      hari: w === 0 ? 7 : w,
      libur: Number(row.libur) === 1,
    };
  });
}

/** Cermin `kehadiran_siswa`: dipakai rekap nilai akhir dan leger kehadiran. */
export async function kehadiranSiswa(
  client: Executor,
  mulai: string,
  selesai: string,
  idRombel: string | null,
  siswa: readonly SiswaBerunit[],
): Promise<Map<string, Kehadiran>> {
  // Berurutan, bukan `Promise.all`: bisa dipanggil di dalam transaksi libSQL.
  const hari = await hariDalamRentang(client, mulai, selesai);
  const konfigurasi = parseHariSekolah(
    await setting(client, KUNCI_HARI_SEKOLAH),
  );
  const gerbangRes = await client.execute({
    sql: `SELECT a.id_karyawan, a.tanggal,
                 MAX(CASE WHEN COALESCE(TRIM(a.jam_masuk), '') <> ''
                           AND COALESCE(a.status_kehadiran, '') <> 'Alfa'
                          THEN 1 ELSE 0 END) AS hadir_gerbang,
                 MAX(COALESCE(a.status_kehadiran, '')) AS status
          FROM absensi_harian a
          JOIN siswa_data s ON s.id_siswa = a.id_karyawan
          WHERE a.tanggal >= ?1 AND a.tanggal <= ?2 AND (?3 IS NULL OR s.id_rombel = ?3)
          GROUP BY a.id_karyawan, a.tanggal
          LIMIT 250000;`,
    args: [mulai, selesai, idRombel],
  });
  const gerbang = new Map<string, { hadir: number; status: string }>();
  for (const row of gerbangRes.rows) {
    gerbang.set(`${String(row.id_karyawan)}|${String(row.tanggal)}`, {
      hadir: Number(row.hadir_gerbang),
      status: String(row.status ?? ""),
    });
  }
  // Alfa di presensi mapel; digabung dengan scan gerbang inilah predikat
  // `BOLOS_DI_SEKOLAH` di `class-attendance.ts`.
  const alfaRes = await client.execute({
    sql: `SELECT d.id_siswa, p.tanggal, COALESCE(m.nama_mapel, p.id_mapel) AS mapel
          FROM presensi_mapel_detail d
          JOIN presensi_mapel p ON p.id_presensi_mapel = d.id_presensi_mapel
          JOIN siswa_data s ON s.id_siswa = d.id_siswa
          LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
          WHERE d.status = 'Alfa' AND p.tanggal >= ?1 AND p.tanggal <= ?2
            AND (?3 IS NULL OR s.id_rombel = ?3)
          ORDER BY p.tanggal, CAST(p.jam_ke AS INTEGER), p.jam_ke, d.id_detail
          LIMIT 50000;`,
    args: [mulai, selesai, idRombel],
  });
  const alfa = new Map<string, string[]>();
  for (const row of alfaRes.rows) {
    const kunci = `${String(row.id_siswa)}|${String(row.tanggal)}`;
    const daftar = alfa.get(kunci) ?? [];
    const mapel = String(row.mapel ?? "");
    if (!daftar.includes(mapel)) daftar.push(mapel);
    alfa.set(kunci, daftar);
  }
  const hasil = new Map<string, Kehadiran>();
  for (const item of siswa) {
    const sekolah = hariSekolahUntuk(konfigurasi, item.id_unit);
    const k: Kehadiran = {
      hari_efektif: 0,
      hadir: 0,
      dispensasi: 0,
      izin: 0,
      sakit: 0,
      alfa: 0,
      bolos: 0,
      catatan_bolos: [],
    };
    for (const h of hari) {
      if (h.libur || !sekolah.includes(h.hari)) continue;
      k.hari_efektif += 1;
      const kunci = `${item.id_siswa}|${h.tanggal}`;
      const g = gerbang.get(kunci);
      const status = g?.status ?? "";
      const mapelAlfa = alfa.get(kunci);
      const kategori = klasifikasiHari(
        hadirDiGerbang(g?.hadir ?? 0, status),
        mapelAlfa !== undefined,
        status,
      );
      if (kategori === "Hadir") k.hadir += 1;
      else if (kategori === "Dispensasi") k.dispensasi += 1;
      else if (kategori === "Izin") k.izin += 1;
      else if (kategori === "Sakit") k.sakit += 1;
      else if (kategori === "Bolos") {
        k.bolos += 1;
        k.catatan_bolos.push({ tanggal: h.tanggal, mapel: mapelAlfa ?? [] });
      } else k.alfa += 1;
    }
    hasil.set(item.id_siswa, k);
  }
  return hasil;
}

/** Cermin `hari_efektif_bawaan`. */
export async function hariEfektifBawaan(
  client: Executor,
  mulai: string,
  selesai: string,
): Promise<number> {
  const konfigurasi = parseHariSekolah(
    await setting(client, KUNCI_HARI_SEKOLAH),
  );
  return (await hariDalamRentang(client, mulai, selesai)).filter(
    (h) => !h.libur && konfigurasi.bawaan.includes(h.hari),
  ).length;
}

function duaDesimal(nilai: number | null): number | null {
  return nilai === null ? null : Math.floor(nilai * 100 + 0.5) / 100;
}

/** Cermin `recap` (PRD 4.4/4.5), tanpa pembekuan (keputusan H). */
export async function recap(
  client: Client,
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
  idMapel: string,
): Promise<RekapNilaiAkhir> {
  if (semester !== "Ganjil" && semester !== "Genap") {
    galat(`Semester '${semester}' tidak dikenal. Gunakan Ganjil atau Genap.`);
  }
  if (!idRombel.trim() || !idMapel.trim()) {
    galat("Rombel dan mata pelajaran wajib dipilih.");
  }
  const kehadiranBobot = await bobotKehadiran(client);
  const jenis = (await semuaJenis(client)).filter((row) => row.is_aktif === 1);
  const total = jenis.reduce((sum, row) => sum + row.bobot, kehadiranBobot);
  if (total !== 100) {
    galat(
      "Total bobot penilaian dan kehadiran belum 100%. Atur di tab Pengaturan Nilai.",
    );
  }
  const { mulai, selesai } = await rentangUntuk(
    client,
    idTahunAjaran,
    semester,
  );
  const mapelRes = await client.execute({
    sql: "SELECT nama_mapel FROM akademik_mapel WHERE id_mapel = ?;",
    args: [idMapel],
  });
  const namaMapel = text(mapelRes.rows[0]?.nama_mapel) ?? idMapel;
  const penilaianRes = await client.execute({
    sql: `SELECT p.id_penilaian, ${JENIS_EFEKTIF_SQL} AS id_jenis, p.bobot, p.nilai_maks
          FROM nilai_penilaian p
          WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
          ORDER BY p.tanggal, p.id_penilaian
          LIMIT 500;`,
    args: [idTahunAjaran, semester, idRombel, idMapel],
  });
  const penilaian = penilaianRes.rows.map((row) => ({
    id_penilaian: String(row.id_penilaian),
    id_jenis: text(row.id_jenis),
    bobot: Math.max(1, Number(row.bobot ?? 1)),
    nilai_maks: Math.max(1, Number(row.nilai_maks ?? 100)),
  }));
  const skorRes = await client.execute({
    sql: `SELECT n.id_penilaian, n.id_siswa, n.skor
          FROM nilai_siswa n
          JOIN nilai_penilaian p ON p.id_penilaian = n.id_penilaian
          WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
          LIMIT 100000;`,
    args: [idTahunAjaran, semester, idRombel, idMapel],
  });
  const skor = new Map<string, number | null>();
  for (const row of skorRes.rows) {
    skor.set(
      `${String(row.id_penilaian)}|${String(row.id_siswa)}`,
      row.skor === null ? null : Number(row.skor),
    );
  }
  const siswa = await siswaBerunit(client, idRombel);
  const kehadiran = await kehadiranSiswa(
    client,
    mulai,
    selesai,
    idRombel,
    siswa,
  );

  const jumlahPenilaian = (id: string) =>
    penilaian.filter((p) => p.id_jenis === id).length;
  const totalBobotPenilaian = (id: string) =>
    penilaian
      .filter((p) => p.id_jenis === id)
      .reduce((sum, p) => sum + p.bobot, 0);
  const catatan = jenis
    .filter((row) => row.bobot > 0 && jumlahPenilaian(row.id_jenis) === 0)
    .map((row) => `${namaMapel}: belum ada penilaian ${row.nama}`);

  let nilaiKosong = 0;
  const baris: RekapNilaiAkhir["siswa"] = [];
  for (const item of siswa) {
    let kosong = 0;
    const komponen: Array<{ bobot: number; nilai: number | null }> = [];
    const rataPerJenis: Array<{ id_jenis: string; rata: number | null }> = [];
    for (const row of jenis) {
      const items: SkorPenilaian[] = penilaian
        .filter((p) => p.id_jenis === row.id_jenis)
        .map((p) => {
          const nilai = skor.get(`${p.id_penilaian}|${item.id_siswa}`) ?? null;
          if (nilai === null) kosong += 1;
          return { skor: nilai, nilai_maks: p.nilai_maks, bobot: p.bobot };
        });
      const rata = rataJenis(items);
      rataPerJenis.push({ id_jenis: row.id_jenis, rata });
      komponen.push({ bobot: row.bobot, nilai: rata });
    }
    const k = kehadiran.get(item.id_siswa);
    const persen = k ? persenDari(k) : null;
    komponen.push({ bobot: kehadiranBobot, nilai: persen });
    const { nilai_akhir, bobot_efektif } = hitungNilaiAkhir(komponen);
    nilaiKosong += kosong;
    const bobotHadir = bobot_efektif[bobot_efektif.length - 1] ?? null;
    baris.push({
      id_siswa: item.id_siswa,
      nama_lengkap: item.nama_lengkap,
      nis: item.nis ?? "",
      komponen: rataPerJenis.map((r, indeks) => {
        const bobot = bobot_efektif[indeks] ?? null;
        return {
          id_jenis: r.id_jenis,
          rata: duaDesimal(r.rata),
          bobot_efektif: duaDesimal(bobot),
          nilai_berbobot: duaDesimal(
            r.rata !== null && bobot !== null ? (r.rata * bobot) / 100 : null,
          ),
        };
      }),
      kehadiran: {
        hari_efektif: k?.hari_efektif ?? 0,
        masuk: (k?.hadir ?? 0) + (k?.dispensasi ?? 0),
        izin_sakit: (k?.izin ?? 0) + (k?.sakit ?? 0),
        tidak_masuk: (k?.alfa ?? 0) + (k?.bolos ?? 0),
        persen: duaDesimal(persen),
        bobot_efektif: duaDesimal(bobotHadir),
        nilai_berbobot: duaDesimal(
          persen !== null && bobotHadir !== null
            ? (persen * bobotHadir) / 100
            : null,
        ),
        bolos: k?.catatan_bolos ?? [],
      },
      nilai_akhir,
      kosong,
    });
  }
  const dicetak = await client.execute(
    "SELECT datetime('now', '+7 hours') AS t;",
  );
  return {
    nama_mapel: namaMapel,
    rentang: { mulai, selesai },
    bobot_kehadiran: kehadiranBobot,
    jenis: jenis.map((row) => ({
      id_jenis: row.id_jenis,
      nama: row.nama,
      bobot: row.bobot,
      jumlah_penilaian: jumlahPenilaian(row.id_jenis),
      total_bobot_penilaian: totalBobotPenilaian(row.id_jenis),
    })),
    catatan,
    nilai_kosong: nilaiKosong,
    siswa: baris,
    dicetak: String(dicetak.rows[0]?.t ?? ""),
  };
}

// Ekspor e-Rapor (Fase N3)

/**
 * Cermin `erapor`: bahan ekspor satu rombel × semester untuk semua mapel yang
 * punya penilaian. Rata per jenis dan nilai akhir dari `recap` (rumus N2).
 */
export async function erapor(
  client: Client,
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
): Promise<BahanErapor> {
  if (semester !== "Ganjil" && semester !== "Genap") {
    throw new Error(
      `Semester '${semester}' tidak dikenal. Gunakan Ganjil atau Genap.`,
    );
  }
  if (!idRombel.trim()) throw new Error("Rombel wajib dipilih.");
  const [tahun, rombel, mapel] = await Promise.all([
    client.execute({
      sql: "SELECT nama_tahun FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?;",
      args: [idTahunAjaran],
    }),
    client.execute({
      sql: `SELECT r.nama_rombel, r.tingkat, r.fase, r.id_unit, u.nama_unit, u.jenjang
            FROM akademik_rombel r
            LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
            WHERE r.id_rombel = ?;`,
      args: [idRombel],
    }),
    client.execute({
      sql: `SELECT p.id_mapel, COALESCE(m.kode_mapel, '') AS kode_mapel,
                   COALESCE(m.kode_mapel_dapodik, '') AS kode_mapel_dapodik,
                   COALESCE(m.nama_mapel_dapodik, '') AS nama_mapel_dapodik,
                   COALESCE(m.kelompok, 'Wajib') AS kelompok,
                   COALESCE(m.urutan_cetak_rapor, 0) AS urutan_cetak_rapor,
                   COALESCE(m.nama_mapel, p.id_mapel) AS nama_mapel
            FROM (SELECT DISTINCT id_mapel FROM nilai_penilaian
                  WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3) p
            LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
            ORDER BY COALESCE(m.urutan_cetak_rapor, 0) ASC, COALESCE(m.kode_mapel, ''), COALESCE(m.nama_mapel, p.id_mapel), p.id_mapel
            LIMIT 100;`,
      args: [idTahunAjaran, semester, idRombel],
    }),
  ]);
  const barisRombel = rombel.rows[0];
  if (!barisRombel) throw new Error("Rombel tidak ditemukan.");
  const idUnit =
    barisRombel.id_unit == null ? null : String(barisRombel.id_unit);
  let maksKarakter = 300;
  let kktpAmbang = 75;
  if (idUnit) {
    const cfgRes = await client.execute({
      sql: "SELECT maks_karakter_deskripsi, kktp_ambang FROM penilaian_config WHERE id_unit = ?1 LIMIT 1;",
      args: [idUnit],
    });
    if (cfgRes.rows[0]) {
      maksKarakter = Number(cfgRes.rows[0].maks_karakter_deskripsi ?? 300);
      kktpAmbang = Number(cfgRes.rows[0].kktp_ambang ?? 75);
    }
  }
  const daftar: BahanErapor["mapel"] = [];
  for (const item of mapel.rows) {
    const idMapel = String(item.id_mapel);
    const args = [idTahunAjaran, semester, idRombel, idMapel];
    const [guru, penilaian, skor, desRows, tpSkorRows] = await Promise.all([
      client.execute({
        sql: `SELECT DISTINCT TRIM(COALESCE(m.nama, p.id_guru)
                     || CASE WHEN TRIM(COALESCE(g.gelar, '')) <> '' THEN ', ' || TRIM(g.gelar) ELSE '' END) AS nama
              FROM nilai_penilaian p
              LEFT JOIN master_data m ON m.id_unik = p.id_guru
              LEFT JOIN guru_data g ON g.id_guru = p.id_guru
              WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
              ORDER BY 1
              LIMIT 10;`,
        args,
      }),
      client.execute({
        sql: `SELECT p.id_penilaian, ${JENIS_EFEKTIF_SQL} AS id_jenis, p.nama_penilaian, p.tanggal,
                     p.nilai_maks, p.kkm
              FROM nilai_penilaian p
              WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
              ORDER BY p.tanggal, p.id_penilaian
              LIMIT 500;`,
        args,
      }),
      client.execute({
        sql: `SELECT n.id_penilaian, n.id_siswa, n.skor
              FROM nilai_siswa n
              JOIN nilai_penilaian p ON p.id_penilaian = n.id_penilaian
              WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3 AND p.id_mapel = ?4
                AND n.skor IS NOT NULL
              LIMIT 100000;`,
        args,
      }),
      client.execute({
        sql: `SELECT id_siswa, deskripsi_tertinggi, deskripsi_terendah
              FROM nilai_deskripsi_mapel
              WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4
              LIMIT 500;`,
        args,
      }),
      client.execute({
        sql: `SELECT ns.id_siswa, mt.kode_tp, mt.urutan,
                     AVG((ns.skor * 100.0) / CASE WHEN np.nilai_maks > 0 THEN np.nilai_maks ELSE 100 END) AS skor_tp
              FROM nilai_siswa ns
              JOIN nilai_penilaian np ON np.id_penilaian = ns.id_penilaian
              JOIN nilai_penilaian_tp npt ON npt.id_penilaian = np.id_penilaian
              JOIN master_tp mt ON mt.id_tp = npt.id_tp
              WHERE np.id_tahun_ajaran = ?1 AND np.semester = ?2 AND np.id_rombel = ?3 AND np.id_mapel = ?4
                AND ns.skor IS NOT NULL
              GROUP BY ns.id_siswa, mt.id_tp
              LIMIT 10000;`,
        args,
      }),
    ]);
    const rekap = await recap(
      client,
      idTahunAjaran,
      semester,
      idRombel,
      idMapel,
    );
    const desBySiswa = new Map<
      string,
      { tertinggi: string; terendah: string }
    >();
    for (const d of desRows.rows) {
      desBySiswa.set(String(d.id_siswa), {
        tertinggi: String(d.deskripsi_tertinggi ?? ""),
        terendah: String(d.deskripsi_terendah ?? ""),
      });
    }
    const tpBySiswa = new Map<
      string,
      Array<{ kode_tp: string; urutan: number; skor: number }>
    >();
    for (const t of tpSkorRows.rows) {
      const idS = String(t.id_siswa);
      const list = tpBySiswa.get(idS) ?? [];
      list.push({
        kode_tp: String(t.kode_tp ?? ""),
        urutan: Number(t.urutan ?? 0),
        skor: Number(t.skor_tp ?? 0),
      });
      tpBySiswa.set(idS, list);
    }
    const deskripsiList = rekap.siswa.map((s) => {
      const tps = tpBySiswa.get(s.id_siswa) ?? [];
      const sortedDesc = [...tps].sort(
        (a, b) =>
          b.skor - a.skor ||
          a.urutan - b.urutan ||
          a.kode_tp.localeCompare(b.kode_tp),
      );
      const sortedAsc = [...tps].sort(
        (a, b) =>
          a.skor - b.skor ||
          a.urutan - b.urutan ||
          a.kode_tp.localeCompare(b.kode_tp),
      );
      const kodeMax = sortedDesc[0]?.kode_tp ?? "";
      const kodeMin =
        sortedAsc.length > 1
          ? (sortedAsc.find((x) => x.kode_tp !== kodeMax)?.kode_tp ?? "")
          : "";
      const saved = desBySiswa.get(s.id_siswa);
      return {
        id_siswa: s.id_siswa,
        deskripsi_tertinggi: saved?.tertinggi ?? "",
        deskripsi_terendah: saved?.terendah ?? "",
        kode_tp_max: kodeMax,
        kode_tp_min: kodeMin,
      };
    });
    daftar.push({
      id_mapel: idMapel,
      kode_mapel: String(item.kode_mapel ?? ""),
      kode_mapel_dapodik: String(item.kode_mapel_dapodik ?? ""),
      nama_mapel_dapodik: String(item.nama_mapel_dapodik ?? ""),
      kelompok: String(item.kelompok ?? "Wajib"),
      urutan_cetak_rapor: Number(item.urutan_cetak_rapor ?? 0),
      nama_mapel: String(item.nama_mapel ?? idMapel),
      guru: guru.rows.map((row) => String(row.nama)).join("; "),
      penilaian: penilaian.rows.map((row) => ({
        id_penilaian: String(row.id_penilaian),
        id_jenis: String(row.id_jenis),
        nama_penilaian: String(row.nama_penilaian),
        tanggal: String(row.tanggal),
        nilai_maks: Number(row.nilai_maks),
        kkm: Number(row.kkm),
      })),
      skor: skor.rows.map((row) => ({
        id_penilaian: String(row.id_penilaian),
        id_siswa: String(row.id_siswa),
        skor: Number(row.skor),
      })),
      rekap: rekap.siswa.map((s) => ({
        id_siswa: s.id_siswa,
        nilai_akhir: s.nilai_akhir,
        rata: Object.fromEntries(s.komponen.map((k) => [k.id_jenis, k.rata])),
      })),
      deskripsi: deskripsiList,
    });
  }
  const [siswa, jenis, dicetak] = await Promise.all([
    siswaBerunit(client, idRombel),
    semuaJenis(client),
    client.execute("SELECT datetime('now', '+7 hours') AS waktu;"),
  ]);
  return {
    tahun_ajaran: String(tahun.rows[0]?.nama_tahun ?? idTahunAjaran),
    semester,
    rombel: String(barisRombel.nama_rombel),
    tingkat: Number(barisRombel.tingkat),
    fase: barisRombel.fase == null ? null : String(barisRombel.fase),
    id_unit: idUnit,
    nama_unit:
      barisRombel.nama_unit == null ? null : String(barisRombel.nama_unit),
    jenjang: barisRombel.jenjang == null ? null : String(barisRombel.jenjang),
    maks_karakter_deskripsi: maksKarakter,
    kktp_ambang: kktpAmbang,
    dicetak: String(dicetak.rows[0]?.waktu ?? ""),
    jenis: jenis.map((j) => ({
      id_jenis: j.id_jenis,
      nama: j.nama,
      is_aktif: j.is_aktif,
    })),
    siswa: siswa.map((s) => ({
      id_siswa: s.id_siswa,
      nama: s.nama_lengkap,
      nis: s.nis ?? "",
      nisn: s.nisn ?? "",
    })),
    mapel: daftar,
  };
}
