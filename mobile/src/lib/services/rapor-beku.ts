import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { Client } from "@libsql/client";
import type { OperatorUser } from "@/lib/auth/operator-user";
import { AuthorizationError } from "@/lib/auth/permission-assertion";
import {
  isValidOperatorPhone,
  normalizeOperatorPhone,
} from "@/lib/operators/contact";
import {
  ekstrakBundleSatuSiswa,
  normalisasiPayloadRapor,
  type RaporBundleData,
} from "@/lib/rapor/rapor-bundle";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { erapor } from "@/lib/services/nilai-akhir";
import {
  IZIN_NILAI_SEMUA_GURU,
  PESAN_GURU_BELUM_TERTAUT,
} from "@/lib/validations/cakupan-guru";
import {
  defaultPenilaianConfig,
  parseKktpIntervals,
  predikatKktp,
} from "@/lib/validations/penilaian-config";
import {
  bkSummaryQuerySchema,
  freezeRaporSchema,
  homeroomWorkspaceQuerySchema,
  idCatatanWali,
  MAKS_CATATAN_WALI,
  PESAN_RAPOR_BEKU,
  publishRaporSchema,
  simpanCatatanWaliBatchSchema,
  snapshotListQuerySchema,
  tentukanStatusSiklusRombel,
  unfreezeRaporSchema,
  unicodeLengthRapor,
  unpublishRaporSchema,
  validasiAlasanUnfreeze,
  validasiKeputusanSemester,
} from "@/lib/validations/rapor-beku";
import {
  type HasilPreflightRapor,
  type PreflightMode,
  validasiPreflightRapor,
} from "@/lib/validations/rapor-preflight";
import {
  composeWaMessage,
  WA_TEMPLATE_KEY_PREFIX,
} from "@/lib/validations/wa-notification";
import type { Semester } from "@/types/grades";
import type {
  BkSummarySiswaItem,
  CatatanWaliItem,
  HomeroomWorkspaceData,
  RaporAuditLogItem,
  RaporSnapshotSummary,
} from "@/types/rapor";
import { generateWaNotificationId } from "./wa-notification";

/**
 * Layanan Web Konsolidasi Wali Kelas, Referensi BK & Rapor Beku
 * (Fase 2C–2D, FR-21..FR-24), cermin `desktop/rapor_beku.rs`.
 */

const punya = (actor: OperatorUser, izin: string) =>
  actor.isSuperadmin || actor.permissions.includes(izin as never);

function galat(pesan: string, status: 400 | 403 | 404 | 409 = 400): never {
  throw new ApiRequestError(pesan, status);
}

/**
 * Guard Rapor Beku (FR-24): tolak mutasi apa pun pada rombel+semester yang
 * memiliki `rapor_snapshot` berstatus `Dibekukan` atau `Dipublikasikan`.
 */
export async function pastikanRombelTidakBeku(
  client: Client,
  idTahunAjaran: string,
  semester: string,
  idRombel: string,
): Promise<void> {
  const cek = await client.execute({
    sql: `SELECT 1 FROM rapor_snapshot
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            AND status IN ('Dibekukan', 'Dipublikasikan')
          LIMIT 1;`,
    args: [idTahunAjaran.trim(), semester.trim(), idRombel.trim()],
  });
  if (cek.rows[0]) {
    throw new ApiRequestError(PESAN_RAPOR_BEKU, 409);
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

async function ambilSnapshotDanAudit(
  client: Client,
  ta: string,
  sem: string,
  rombel: string,
): Promise<{
  snapshots: RaporSnapshotSummary[];
  auditLog: RaporAuditLogItem[];
}> {
  const snapRes = await client.execute({
    sql: `SELECT id_snapshot, id_tahun_ajaran, semester, id_rombel, versi, status,
                 sha256_hash, dibekukan_oleh, dibekukan_at, dipublikasikan_oleh,
                 dipublikasikan_at, dibatalkan_oleh, dibatalkan_at, alasan_batal
          FROM rapor_snapshot
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
          ORDER BY versi DESC
          LIMIT 20;`,
    args: [ta, sem, rombel],
  });
  const auditRes = await client.execute({
    sql: `SELECT id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel,
                 versi, aksi, aktor, alasan, waktu_wib
          FROM rapor_audit_log
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
          ORDER BY waktu_wib DESC
          LIMIT 100;`,
    args: [ta, sem, rombel],
  });

  const snapshots: RaporSnapshotSummary[] = snapRes.rows.map((r) => ({
    id_snapshot: String(r.id_snapshot),
    id_tahun_ajaran: String(r.id_tahun_ajaran),
    semester: String(r.semester) as Semester,
    id_rombel: String(r.id_rombel),
    versi: Number(r.versi),
    status: String(r.status) as RaporSnapshotSummary["status"],
    sha256_hash: String(r.sha256_hash),
    dibekukan_oleh: String(r.dibekukan_oleh),
    dibekukan_at: String(r.dibekukan_at),
    dipublikasikan_oleh:
      r.dipublikasikan_oleh == null ? null : String(r.dipublikasikan_oleh),
    dipublikasikan_at:
      r.dipublikasikan_at == null ? null : String(r.dipublikasikan_at),
    dibatalkan_oleh:
      r.dibatalkan_oleh == null ? null : String(r.dibatalkan_oleh),
    dibatalkan_at: r.dibatalkan_at == null ? null : String(r.dibatalkan_at),
    alasan_batal: r.alasan_batal == null ? null : String(r.alasan_batal),
  }));

  const auditLog: RaporAuditLogItem[] = auditRes.rows.map((r) => ({
    id_log: String(r.id_log),
    id_snapshot: r.id_snapshot == null ? null : String(r.id_snapshot),
    id_tahun_ajaran: String(r.id_tahun_ajaran),
    semester: String(r.semester) as Semester,
    id_rombel: String(r.id_rombel),
    versi: r.versi == null ? null : Number(r.versi),
    aksi: String(r.aksi) as RaporAuditLogItem["aksi"],
    aktor: String(r.aktor),
    alasan: r.alasan == null ? null : String(r.alasan),
    waktu_wib: String(r.waktu_wib),
  }));

  return { snapshots, auditLog };
}

export async function getHomeroomWorkspace(
  client: Client,
  actor: OperatorUser,
  rawQuery: unknown,
): Promise<HomeroomWorkspaceData> {
  const parsed = homeroomWorkspaceQuerySchema.safeParse(rawQuery);
  if (!parsed.success) galat("Parameter rekap wali tidak valid.");
  const { id_tahun_ajaran: ta, semester: sem, id_rombel: rombel } = parsed.data;

  if (
    !punya(actor, IZIN_NILAI_SEMUA_GURU) &&
    punya(actor, "grades.homeroom") &&
    !punya(actor, "grades.view")
  ) {
    await cekWaliAtauSemua(client, actor, rombel);
  }

  const rombelRes = await client.execute({
    sql: `SELECT r.id_rombel, r.nama_rombel, r.tingkat, r.fase, r.id_unit,
                 u.nama_unit, u.jenjang, r.id_wali_kelas, m.nama AS nama_wali_kelas,
                 COALESCE(NULLIF(TRIM(g.nip), ''), NULLIF(TRIM(g.nuptk), '')) AS nip_wali_kelas
          FROM akademik_rombel r
          LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
          LEFT JOIN master_data m ON m.id_unik = r.id_wali_kelas
          LEFT JOIN guru_data g ON g.id_guru = r.id_wali_kelas
          WHERE r.id_rombel = ?1 LIMIT 1;`,
    args: [rombel],
  });
  const rrow = rombelRes.rows[0];
  if (!rrow) galat("Rombel tidak ditemukan.", 404);

  const siswaRes = await client.execute({
    sql: `SELECT id_siswa, nis, nisn, nama_lengkap
          FROM siswa_data
          WHERE id_rombel = ?1 AND status = 'Aktif'
          ORDER BY nama_lengkap ASC
          LIMIT 200;`,
    args: [rombel],
  });
  const jumlahSiswa = siswaRes.rows.length;

  const mapelRes = await client.execute({
    sql: `SELECT DISTINCT m.id_mapel, m.nama_mapel, m.urutan_cetak_rapor,
                 (SELECT md.nama FROM akademik_guru_mapel agm
                  LEFT JOIN master_data md ON md.id_unik = agm.id_guru
                  WHERE agm.id_tahun_ajaran = ?1 AND agm.id_rombel = ?2 AND agm.id_mapel = m.id_mapel
                  LIMIT 1) AS nama_guru
          FROM akademik_mapel m
          WHERE m.id_mapel IN (
            SELECT id_mapel FROM akademik_guru_mapel WHERE id_tahun_ajaran = ?1 AND id_rombel = ?2
            UNION
            SELECT id_mapel FROM nilai_penilaian WHERE id_tahun_ajaran = ?1 AND semester = ?3 AND id_rombel = ?2
          )
          ORDER BY m.urutan_cetak_rapor ASC, m.nama_mapel ASC
          LIMIT 100;`,
    args: [ta, rombel, sem],
  });

  const progresMapel = [];
  for (const m of mapelRes.rows) {
    const idMapel = String(m.id_mapel);
    const dinRes = await client.execute({
      sql: `SELECT COUNT(DISTINCT ns.id_siswa) AS n
            FROM nilai_siswa ns
            JOIN nilai_penilaian np ON np.id_penilaian = ns.id_penilaian
            WHERE np.id_tahun_ajaran = ?1 AND np.semester = ?2 AND np.id_rombel = ?3
              AND np.id_mapel = ?4 AND ns.skor IS NOT NULL;`,
      args: [ta, sem, rombel, idMapel],
    });
    const desRes = await client.execute({
      sql: `SELECT
              COUNT(CASE WHEN COALESCE(TRIM(deskripsi_tertinggi), '') != '' OR COALESCE(TRIM(deskripsi_terendah), '') != '' THEN 1 END) AS jml_des,
              COUNT(CASE WHEN status_verifikasi = 'siap_verifikasi' THEN 1 END) AS jml_siap
            FROM nilai_deskripsi_mapel
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND id_mapel = ?4;`,
      args: [ta, sem, rombel, idMapel],
    });
    const jmlSiap = Number(desRes.rows[0]?.jml_siap ?? 0);
    progresMapel.push({
      id_mapel: idMapel,
      nama_mapel: String(m.nama_mapel),
      nama_guru: m.nama_guru == null ? null : String(m.nama_guru),
      jumlah_siswa: jumlahSiswa,
      jumlah_dinilai: Number(dinRes.rows[0]?.n ?? 0),
      jumlah_deskripsi: Number(desRes.rows[0]?.jml_des ?? 0),
      status_verifikasi: (jumlahSiswa > 0 && jmlSiap >= jumlahSiswa
        ? "siap_verifikasi"
        : "draft") as "draft" | "siap_verifikasi",
    });
  }

  const [cKk, cNilaiKk, cEks, cPres, cPkl, cFis] = await Promise.all([
    client.execute({
      sql: "SELECT COUNT(*) AS c FROM kokurikuler_projek WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: `SELECT COUNT(*) AS c FROM kokurikuler_nilai kn
            JOIN kokurikuler_projek kp ON kp.id_projek = kn.id_projek
            WHERE kp.id_tahun_ajaran = ?1 AND kp.semester = ?2 AND kp.id_rombel = ?3;`,
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: "SELECT COUNT(*) AS c FROM ekskul_anggota_nilai WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: "SELECT COUNT(*) AS c FROM prestasi_siswa WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: "SELECT COUNT(*) AS c FROM pkl_nilai_smk WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: "SELECT COUNT(*) AS c FROM fisik_kesehatan_sd WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;",
      args: [ta, sem, rombel],
    }),
  ]);

  const legerRes = await client.execute({
    sql: `SELECT l.id_siswa, s.nis, COALESCE(s.nama_lengkap, l.id_siswa) AS nama_lengkap,
                 l.total_hari_efektif, l.hadir, l.sakit, l.izin, l.alfa, l.dispensasi, l.dibekukan_at
          FROM leger_kehadiran l
          LEFT JOIN siswa_data s ON s.id_siswa = l.id_siswa
          WHERE l.id_tahun_ajaran = ?1 AND l.semester = ?2 AND l.id_rombel = ?3
          ORDER BY nama_lengkap ASC
          LIMIT 250;`,
    args: [ta, sem, rombel],
  });

  const catRes = await client.execute({
    sql: `SELECT id_catatan, id_siswa, catatan_wali, tanggapan_ortu, keputusan,
                 tujuan_kelas, status_verifikasi, updated_at
          FROM catatan_wali_kelas
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
          LIMIT 250;`,
    args: [ta, sem, rombel],
  });
  const catMap = new Map<string, (typeof catRes.rows)[number]>();
  for (const r of catRes.rows) {
    catMap.set(String(r.id_siswa), r);
  }

  const catatanWali: CatatanWaliItem[] = siswaRes.rows.map((s) => {
    const idSiswa = String(s.id_siswa);
    const ex = catMap.get(idSiswa);
    return {
      id_catatan: ex ? String(ex.id_catatan) : null,
      id_siswa: idSiswa,
      nis: s.nis == null ? null : String(s.nis),
      nisn: s.nisn == null ? null : String(s.nisn),
      nama_lengkap: String(s.nama_lengkap),
      catatan_wali: ex?.catatan_wali == null ? null : String(ex.catatan_wali),
      tanggapan_ortu:
        ex?.tanggapan_ortu == null ? null : String(ex.tanggapan_ortu),
      keputusan:
        ex?.keputusan == null
          ? null
          : (String(ex.keputusan) as CatatanWaliItem["keputusan"]),
      tujuan_kelas: ex?.tujuan_kelas == null ? null : String(ex.tujuan_kelas),
      status_verifikasi: (ex?.status_verifikasi == null
        ? "draft"
        : String(ex.status_verifikasi)) as CatatanWaliItem["status_verifikasi"],
      updated_at: ex?.updated_at == null ? null : String(ex.updated_at),
    };
  });

  const { snapshots, auditLog } = await ambilSnapshotDanAudit(
    client,
    ta,
    sem,
    rombel,
  );
  const snapshotAktif =
    snapshots.find(
      (s) => s.status === "Dibekukan" || s.status === "Dipublikasikan",
    ) ?? null;

  const semuaMapelSiap =
    progresMapel.length > 0 &&
    progresMapel.every((m) => m.status_verifikasi === "siap_verifikasi");
  const adaCatatanTerverifikasiWali = catatanWali.some(
    (c) => c.status_verifikasi === "terverifikasi_wali",
  );

  return {
    rombel: {
      id_rombel: String(rrow.id_rombel),
      nama_rombel: String(rrow.nama_rombel),
      tingkat: Number(rrow.tingkat),
      fase: rrow.fase == null ? null : String(rrow.fase),
      id_unit: rrow.id_unit == null ? null : String(rrow.id_unit),
      nama_unit: rrow.nama_unit == null ? null : String(rrow.nama_unit),
      jenjang: rrow.jenjang == null ? null : String(rrow.jenjang),
      id_wali_kelas:
        rrow.id_wali_kelas == null ? null : String(rrow.id_wali_kelas),
      nama_wali_kelas:
        rrow.nama_wali_kelas == null ? null : String(rrow.nama_wali_kelas),
    },
    jumlah_siswa: jumlahSiswa,
    progres_mapel: progresMapel,
    ringkasan_non_intra: {
      jumlah_projek_kokurikuler: Number(cKk.rows[0]?.c ?? 0),
      jumlah_nilai_kokurikuler: Number(cNilaiKk.rows[0]?.c ?? 0),
      jumlah_nilai_ekskul: Number(cEks.rows[0]?.c ?? 0),
      jumlah_prestasi: Number(cPres.rows[0]?.c ?? 0),
      jumlah_pkl: Number(cPkl.rows[0]?.c ?? 0),
      jumlah_fisik_sd: Number(cFis.rows[0]?.c ?? 0),
    },
    leger_kehadiran: {
      sudah_dibekukan: legerRes.rows.length > 0,
      dibekukan_at:
        legerRes.rows[0]?.dibekukan_at == null
          ? null
          : String(legerRes.rows[0].dibekukan_at),
      items: legerRes.rows.map((l) => ({
        id_siswa: String(l.id_siswa),
        nis: l.nis == null ? null : String(l.nis),
        nama_lengkap: String(l.nama_lengkap),
        total_hari_efektif: Number(l.total_hari_efektif ?? 0),
        hadir: Number(l.hadir ?? 0),
        sakit: Number(l.sakit ?? 0),
        izin: Number(l.izin ?? 0),
        alfa: Number(l.alfa ?? 0),
        dispensasi: Number(l.dispensasi ?? 0),
      })),
    },
    catatan_wali: catatanWali,
    status_siklus: tentukanStatusSiklusRombel({
      snapshotStatus: snapshotAktif?.status ?? null,
      semuaMapelSiap,
      adaCatatanTerverifikasiWali,
    }),
    cloud_offline: false,
    snapshot_aktif: snapshotAktif,
    riwayat_snapshot: snapshots,
    audit_log: auditLog,
  };
}

export async function saveHomeroomNotes(
  client: Client,
  actor: OperatorUser,
  rawDraft: unknown,
): Promise<{ sukses: true; tersimpan: number }> {
  const parsed = simpanCatatanWaliBatchSchema.safeParse(rawDraft);
  if (!parsed.success) galat("Data catatan wali kelas tidak valid.");
  const draft = parsed.data;
  await cekWaliAtauSemua(client, actor, draft.id_rombel);
  await pastikanRombelTidakBeku(
    client,
    draft.id_tahun_ajaran,
    draft.semester,
    draft.id_rombel,
  );

  const siap: Array<{
    idCatatan: string;
    idSiswa: string;
    cat: string | null;
    tanggapan: string | null;
    keputusan: string | null;
    tujuan: string | null;
  }> = [];

  for (const item of draft.items) {
    const cat = item.catatan_wali?.trim() || null;
    if (cat && unicodeLengthRapor(cat) > MAKS_CATATAN_WALI) {
      galat(`Catatan wali maksimal ${MAKS_CATATAN_WALI} karakter.`);
    }
    const kepCheck = validasiKeputusanSemester(draft.semester, item.keputusan);
    if (!kepCheck.ok) galat(kepCheck.error);
    siap.push({
      idCatatan: idCatatanWali(
        draft.id_tahun_ajaran,
        draft.semester,
        draft.id_rombel,
        item.id_siswa,
      ),
      idSiswa: item.id_siswa,
      cat,
      tanggapan: item.tanggapan_ortu?.trim() || null,
      keputusan: kepCheck.value,
      tujuan: item.tujuan_kelas?.trim() || null,
    });
  }

  const statusVerifikasi = draft.tandai_terverifikasi
    ? "terverifikasi_wali"
    : "draft";
  const tx = await client.transaction("write");
  try {
    for (const row of siap) {
      await tx.execute({
        sql: `INSERT INTO catatan_wali_kelas (
                id_catatan, id_tahun_ajaran, semester, id_rombel, id_siswa,
                catatan_wali, tanggapan_ortu, keputusan, tujuan_kelas,
                status_verifikasi, updated_by, created_at, updated_at
              ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, datetime('now', '+7 hours'), datetime('now', '+7 hours'))
              ON CONFLICT(id_catatan) DO UPDATE SET
                catatan_wali = excluded.catatan_wali,
                tanggapan_ortu = excluded.tanggapan_ortu,
                keputusan = excluded.keputusan,
                tujuan_kelas = excluded.tujuan_kelas,
                status_verifikasi = excluded.status_verifikasi,
                updated_by = excluded.updated_by,
                updated_at = datetime('now', '+7 hours');`,
        args: [
          row.idCatatan,
          draft.id_tahun_ajaran,
          draft.semester,
          draft.id_rombel,
          row.idSiswa,
          row.cat,
          row.tanggapan,
          row.keputusan,
          row.tujuan,
          statusVerifikasi,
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

export async function getBkReferenceSummary(
  client: Client,
  actor: OperatorUser,
  rawQuery: unknown,
): Promise<{ items: BkSummarySiswaItem[] }> {
  const parsed = bkSummaryQuerySchema.safeParse(rawQuery);
  if (!parsed.success) galat("Parameter referensi BK tidak valid.");
  const { id_tahun_ajaran, id_rombel } = parsed.data;
  await cekWaliAtauSemua(client, actor, id_rombel);

  const sRes = await client.execute({
    sql: "SELECT id_siswa FROM siswa_data WHERE id_rombel = ?1 AND status = 'Aktif' LIMIT 200;",
    args: [id_rombel],
  });
  const siswaIds = sRes.rows.map((r) => String(r.id_siswa));
  if (siswaIds.length === 0) return { items: [] };

  const placeholders = siswaIds.map(() => "?").join(", ");
  const bkRes = await client.execute({
    sql: `SELECT id_siswa, kategori, status, COUNT(*) AS jumlah
          FROM bk_kasus
          WHERE id_tahun_ajaran = ? AND id_siswa IN (${placeholders})
          GROUP BY id_siswa, kategori, status
          LIMIT 2000;`,
    args: [id_tahun_ajaran, ...siswaIds],
  });

  const map = new Map<string, BkSummarySiswaItem>();
  for (const r of bkRes.rows) {
    const idSiswa = String(r.id_siswa);
    const kategori = String(r.kategori || "lainnya");
    const status = String(r.status || "");
    const jumlah = Number(r.jumlah ?? 0);
    const item = map.get(idSiswa) ?? {
      id_siswa: idSiswa,
      total: 0,
      terbuka: 0,
      dalam_bimbingan: 0,
      selesai: 0,
      per_kategori: {},
    };
    item.total += jumlah;
    if (status === "Terbuka") item.terbuka += jumlah;
    else if (status === "Dalam Bimbingan") item.dalam_bimbingan += jumlah;
    else if (status === "Selesai") item.selesai += jumlah;
    item.per_kategori[kategori] = (item.per_kategori[kategori] ?? 0) + jumlah;
    map.set(idSiswa, item);
  }
  return { items: [...map.values()] };
}

async function kumpulkanBahanBundleDanPreflight(
  client: Client,
  ta: string,
  sem: "Ganjil" | "Genap",
  rombel: string,
  mode: PreflightMode,
) {
  const rombelRes = await client.execute({
    sql: `SELECT r.id_rombel, r.nama_rombel, r.tingkat, r.fase, r.id_unit,
                 u.nama_unit, u.jenjang, r.id_wali_kelas, m.nama AS nama_wali_kelas,
                 COALESCE(NULLIF(TRIM(g.nip), ''), NULLIF(TRIM(g.nuptk), '')) AS nip_wali_kelas
          FROM akademik_rombel r
          LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
          LEFT JOIN master_data m ON m.id_unik = r.id_wali_kelas
          LEFT JOIN guru_data g ON g.id_guru = r.id_wali_kelas
          WHERE r.id_rombel = ?1 LIMIT 1;`,
    args: [rombel],
  });
  const rombelRow = rombelRes.rows[0];
  if (!rombelRow) galat("Rombel tidak ditemukan.", 404);

  const idUnit = rombelRow.id_unit ? String(rombelRow.id_unit) : null;
  const jenjang = rombelRow.jenjang ? String(rombelRow.jenjang).trim() : "";

  const [
    taRes,
    companyRes,
    settingRaporRes,
    cfgRes,
    siswaRes,
    mapelAssignedRes,
    legerRes,
    catatanRes,
    desRes,
    kkRes,
    eksRes,
    presRes,
    pklRes,
    fisikRes,
    tpCountRes,
    tpFmtRes,
  ] = await Promise.all([
    client.execute({
      sql: "SELECT nama_tahun FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?1 LIMIT 1;",
      args: [ta],
    }),
    client.execute(
      "SELECT company_name, address, leader_name, leader_nip, logo_url, phone, email, website, branch_name FROM company_profile LIMIT 1;",
    ),
    client.execute(
      "SELECT key, value FROM setting_gex_system WHERE key IN ('hr_surat_yayasan_nama', 'rapor_npsn');",
    ),
    idUnit
      ? client.execute({
          sql: "SELECT * FROM penilaian_config WHERE id_unit = ?1 LIMIT 1;",
          args: [idUnit],
        })
      : Promise.resolve({ rows: [] }),
    client.execute({
      sql: `SELECT id_siswa, nis, nisn, nama_lengkap, jenis_kelamin
            FROM siswa_data
            WHERE id_rombel = ?1 AND status = 'Aktif'
            ORDER BY nama_lengkap ASC
            LIMIT 200;`,
      args: [rombel],
    }),
    client.execute({
      sql: `SELECT DISTINCT m.id_mapel, COALESCE(m.kelompok, 'Wajib') AS kelompok,
                   m.kode_mapel, m.kode_mapel_dapodik, m.nama_mapel_dapodik,
                   COALESCE(m.urutan_cetak_rapor, 0) AS urutan_cetak_rapor,
                   m.nama_mapel
            FROM akademik_mapel m
            WHERE m.id_mapel IN (
              SELECT id_mapel FROM akademik_guru_mapel WHERE id_tahun_ajaran = ?1 AND id_rombel = ?2
              UNION
              SELECT id_mapel FROM nilai_penilaian WHERE id_tahun_ajaran = ?1 AND semester = ?3 AND id_rombel = ?2
            )
            ORDER BY COALESCE(m.urutan_cetak_rapor, 0) ASC, m.nama_mapel ASC
            LIMIT 100;`,
      args: [ta, rombel, sem],
    }),
    client.execute({
      sql: `SELECT id_siswa, total_hari_efektif, hadir, sakit, izin, alfa, dispensasi, dibekukan_at
            FROM leger_kehadiran
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            LIMIT 250;`,
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: `SELECT id_siswa, catatan_wali, tanggapan_ortu, keputusan, tujuan_kelas
            FROM catatan_wali_kelas
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            LIMIT 250;`,
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: `SELECT id_mapel, id_siswa, deskripsi_tertinggi, deskripsi_terendah
            FROM nilai_deskripsi_mapel
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            LIMIT 5000;`,
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: `SELECT kp.id_projek, kp.tema, kp.judul, kp.deskripsi, kn.id_siswa, kn.capaian_json, kn.catatan_proses
            FROM kokurikuler_projek kp
            LEFT JOIN kokurikuler_nilai kn ON kn.id_projek = kp.id_projek
            WHERE kp.id_tahun_ajaran = ?1 AND kp.semester = ?2 AND kp.id_rombel = ?3
            LIMIT 2000;`,
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: `SELECT e.nama_ekskul, a.id_siswa, a.predikat, a.keterangan
            FROM ekskul_anggota_nilai a
            LEFT JOIN ekskul_master e ON e.id_ekskul = a.id_ekskul
            WHERE a.id_tahun_ajaran = ?1 AND a.semester = ?2 AND a.id_rombel = ?3
            LIMIT 1000;`,
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: `SELECT id_siswa, kategori, tingkat, nama_prestasi, penyelenggara, tanggal, keterangan
            FROM prestasi_siswa
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            LIMIT 500;`,
      args: [ta, sem, rombel],
    }),
    jenjang === "SMK"
      ? client.execute({
          sql: `SELECT id_siswa, mitra_dudi, lokasi, tanggal_mulai, tanggal_selesai, durasi_bulan, nilai_angka, predikat, keterangan
                FROM pkl_nilai_smk
                WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
                LIMIT 500;`,
          args: [ta, sem, rombel],
        })
      : Promise.resolve({ rows: [] }),
    client.execute({
      sql: `SELECT id_siswa, tinggi_cm, berat_kg, pendengaran, penglihatan, gigi, catatan
            FROM fisik_kesehatan_sd
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            LIMIT 300;`,
      args: [ta, sem, rombel],
    }),
    client.execute({
      sql: `SELECT COUNT(*) AS c FROM master_tp
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND is_aktif = 1
              AND (?3 IS NULL OR id_unit IS NULL OR id_unit = ?3);`,
      args: [ta, sem, idUnit],
    }),
    client.execute({
      sql: `SELECT COUNT(DISTINCT id_tp) AS c FROM nilai_formatif_tp
            WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
              AND status IS NOT NULL;`,
      args: [ta, sem, rombel],
    }),
  ]);

  const baseCfg = defaultPenilaianConfig(idUnit ?? "default");
  const cfgRow = cfgRes.rows[0];
  const kktpIntervals = cfgRow
    ? parseKktpIntervals(String(cfgRow.kktp_interval_json ?? ""))
    : baseCfg.kktp_intervals;
  const maksKarakter = Number(
    cfgRow?.maks_karakter_deskripsi ?? baseCfg.maks_karakter_deskripsi,
  );
  const kktpAmbang = Number(cfgRow?.kktp_ambang ?? baseCfg.kktp_ambang);

  const bahanErapor = await erapor(client, ta, sem, rombel);
  const eraporMap = new Map(bahanErapor.mapel.map((m) => [m.id_mapel, m]));

  const desMap = new Map<string, { dt: string; dr: string }>();
  for (const d of desRes.rows) {
    desMap.set(`${String(d.id_mapel)}|${String(d.id_siswa)}`, {
      dt: String(d.deskripsi_tertinggi ?? ""),
      dr: String(d.deskripsi_terendah ?? ""),
    });
  }

  const mapelList = mapelAssignedRes.rows.map((m) => {
    const idMapel = String(m.id_mapel);
    const em = eraporMap.get(idMapel);
    return {
      id_mapel: idMapel,
      kode_mapel: m.kode_mapel == null ? null : String(m.kode_mapel),
      kode_mapel_dapodik:
        m.kode_mapel_dapodik == null ? null : String(m.kode_mapel_dapodik),
      nama_mapel_dapodik:
        m.nama_mapel_dapodik == null ? null : String(m.nama_mapel_dapodik),
      kelompok: String(m.kelompok ?? "Wajib"),
      urutan_cetak_rapor: Number(m.urutan_cetak_rapor ?? 0),
      nama_mapel: String(m.nama_mapel),
      guru: em?.guru ?? "",
    };
  });

  const nilaiMapel: Array<{
    id_mapel: string;
    id_siswa: string;
    nilai_akhir: number | null;
    predikat: string;
    rata_lm: number | null;
    sts: number | null;
    sas: number | null;
    kode_tp_max: string;
    kode_tp_min: string;
    deskripsi_tertinggi: string;
    deskripsi_terendah: string;
  }> = [];

  const mapelTanpaStsSas: string[] = [];
  for (const m of mapelList) {
    const em = eraporMap.get(m.id_mapel);
    const hasSts = em?.penilaian.some((p) => p.id_jenis === "jns-uts") ?? false;
    const hasSas = em?.penilaian.some((p) => p.id_jenis === "jns-uas") ?? false;
    if (!hasSts || !hasSas) {
      mapelTanpaStsSas.push(m.nama_mapel);
    }
    for (const s of siswaRes.rows) {
      const idSiswa = String(s.id_siswa);
      const rk = em?.rekap.find((r) => r.id_siswa === idSiswa);
      const nilaiAkhir = rk?.nilai_akhir ?? null;
      const dSaved = desMap.get(`${m.id_mapel}|${idSiswa}`);
      const dErapor = em?.deskripsi?.find((d) => d.id_siswa === idSiswa);
      nilaiMapel.push({
        id_mapel: m.id_mapel,
        id_siswa: idSiswa,
        nilai_akhir: nilaiAkhir,
        predikat:
          nilaiAkhir === null ? "" : predikatKktp(nilaiAkhir, kktpIntervals),
        rata_lm: rk?.rata["jns-uh"] ?? null,
        sts: rk?.rata["jns-uts"] ?? null,
        sas: rk?.rata["jns-uas"] ?? null,
        kode_tp_max: dErapor?.kode_tp_max ?? "",
        kode_tp_min: dErapor?.kode_tp_min ?? "",
        deskripsi_tertinggi:
          dSaved?.dt.trim() || dErapor?.deskripsi_tertinggi || "",
        deskripsi_terendah:
          dSaved?.dr.trim() || dErapor?.deskripsi_terendah || "",
      });
    }
  }

  const namaTahun = String(taRes.rows[0]?.nama_tahun ?? ta);
  const mapelBelumMappingDapodik = mapelList
    .filter((m) => !(m.kode_mapel_dapodik ?? "").trim())
    .map((m) => m.nama_mapel);
  const preflight = validasiPreflightRapor({
    mode,
    jenjang,
    semester: sem,
    maks_karakter_deskripsi: maksKarakter,
    siswa: siswaRes.rows.map((s) => ({
      id_siswa: String(s.id_siswa),
      nama_lengkap: String(s.nama_lengkap),
      nisn: s.nisn == null ? null : String(s.nisn),
    })),
    mapel_wajib_ids: mapelList
      .filter((m) => m.kelompok === "Wajib")
      .map((m) => m.id_mapel),
    nilai_siswa: nilaiMapel.map((n) => ({
      id_mapel: n.id_mapel,
      id_siswa: n.id_siswa,
      nilai_akhir: n.nilai_akhir,
    })),
    deskripsi: nilaiMapel.map((n) => ({
      id_mapel: n.id_mapel,
      id_siswa: n.id_siswa,
      deskripsi_tertinggi: n.deskripsi_tertinggi,
      deskripsi_terendah: n.deskripsi_terendah,
    })),
    leger_kehadiran_tersedia: legerRes.rows.length > 0,
    keputusan_siswa_ids: catatanRes.rows
      .filter((c) => c.keputusan != null && String(c.keputusan).trim() !== "")
      .map((c) => String(c.id_siswa)),
    ekskul_siswa_ids: eksRes.rows.map((e) => String(e.id_siswa)),
    catatan_wali_terisi_ids: catatanRes.rows
      .filter(
        (c) => c.catatan_wali != null && String(c.catatan_wali).trim() !== "",
      )
      .map((c) => String(c.id_siswa)),
    total_tp_aktif: Number(tpCountRes.rows[0]?.c ?? 0),
    total_tp_formatif_terisi: Number(tpFmtRes.rows[0]?.c ?? 0),
    mapel_tanpa_sts_sas: mapelTanpaStsSas,
    nama_tahun: namaTahun,
    mapel_belum_mapping_dapodik: mapelBelumMappingDapodik,
  });

  const company = companyRes.rows[0] ?? {};
  const settingMap = new Map<string, string>();
  for (const s of settingRaporRes.rows) {
    settingMap.set(String(s.key ?? ""), String(s.value ?? "").trim());
  }
  const sekolah = {
    company_name: String(company.company_name ?? "Sekolah"),
    address: company.address == null ? null : String(company.address),
    leader_name:
      company.leader_name == null ? null : String(company.leader_name),
    leader_nip: company.leader_nip == null ? null : String(company.leader_nip),
    logo_url: company.logo_url == null ? null : String(company.logo_url),
    yayasan_nama: settingMap.get("hr_surat_yayasan_nama") || null,
    npsn: settingMap.get("rapor_npsn") || null,
    phone: company.phone == null ? null : String(company.phone),
    email: company.email == null ? null : String(company.email),
    website: company.website == null ? null : String(company.website),
    branch_name:
      company.branch_name == null ? null : String(company.branch_name),
  };
  const tempatTerbitRaw = String(cfgRow?.tempat_terbit ?? "").trim();
  const tempatTerbit = tempatTerbitRaw || (sekolah.branch_name ?? "").trim();
  const payload = {
    payload_version: 2,
    id_tahun_ajaran: ta,
    nama_tahun: namaTahun,
    semester: sem,
    jenjang,
    sekolah,
    config: {
      tempat_terbit: tempatTerbit,
      tanggal_rapor_sts: String(cfgRow?.tanggal_rapor_sts ?? ""),
      tanggal_rapor_akhir: String(cfgRow?.tanggal_rapor_akhir ?? ""),
      nama_kepsek: String(cfgRow?.nama_kepsek ?? company.leader_name ?? ""),
      nip_kepsek: String(cfgRow?.nip_kepsek ?? company.leader_nip ?? ""),
      tampil_qr_verifikasi: Number(cfgRow?.tampil_qr_verifikasi ?? 1),
      tampil_fisik_sd: Number(cfgRow?.tampil_fisik_sd ?? 0),
      kktp_ambang: kktpAmbang,
      kktp_intervals: kktpIntervals,
    },
    rombel: rombelRow,
    siswa: siswaRes.rows,
    mapel: mapelList,
    nilai_mapel: nilaiMapel,
    deskripsi_mapel: desRes.rows,
    kokurikuler: kkRes.rows,
    ekskul: eksRes.rows,
    prestasi: presRes.rows,
    pkl: pklRes.rows,
    fisik_sd: fisikRes.rows,
    kehadiran: legerRes.rows,
    catatan_wali: catatanRes.rows,
  };

  return { preflight, payload, siswaCount: siswaRes.rows.length };
}

export async function getPreflightRapor(
  client: Client,
  actor: OperatorUser,
  rawQuery: unknown,
): Promise<HasilPreflightRapor> {
  const parsed = homeroomWorkspaceQuerySchema.safeParse(rawQuery);
  if (!parsed.success) galat("Parameter pra-validasi rapor tidak valid.");
  const { id_tahun_ajaran: ta, semester: sem, id_rombel: rombel } = parsed.data;
  if (
    !punya(actor, IZIN_NILAI_SEMUA_GURU) &&
    punya(actor, "grades.homeroom") &&
    !punya(actor, "grades.view")
  ) {
    await cekWaliAtauSemua(client, actor, rombel);
  }
  const { preflight } = await kumpulkanBahanBundleDanPreflight(
    client,
    ta,
    sem,
    rombel,
    "pembekuan",
  );
  return preflight;
}

export async function getRaporBundle(
  client: Client,
  actor: OperatorUser,
  rawQuery: unknown,
): Promise<RaporBundleData> {
  const parsed = homeroomWorkspaceQuerySchema.safeParse(rawQuery);
  if (!parsed.success) galat("Parameter bundle rapor tidak valid.");
  const { id_tahun_ajaran: ta, semester: sem, id_rombel: rombel } = parsed.data;
  if (
    !punya(actor, IZIN_NILAI_SEMUA_GURU) &&
    punya(actor, "grades.homeroom") &&
    !punya(actor, "grades.view")
  ) {
    await cekWaliAtauSemua(client, actor, rombel);
  }

  const snapRes = await client.execute({
    sql: `SELECT versi, status, payload_json, sha256_hash, dibekukan_at, dipublikasikan_at
          FROM rapor_snapshot
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            AND status IN ('Dibekukan', 'Dipublikasikan')
          ORDER BY versi DESC LIMIT 1;`,
    args: [ta, sem, rombel],
  });
  const snap = snapRes.rows[0];
  if (snap) {
    const parsedJson = JSON.parse(String(snap.payload_json));
    return normalisasiPayloadRapor(parsedJson, {
      is_beku: true,
      versi: Number(snap.versi ?? 1),
      status: String(snap.status),
      sha256_hash: String(snap.sha256_hash),
      dibekukan_at: String(snap.dibekukan_at),
      dipublikasikan_at:
        snap.dipublikasikan_at == null ? null : String(snap.dipublikasikan_at),
    });
  }

  const { payload } = await kumpulkanBahanBundleDanPreflight(
    client,
    ta,
    sem,
    rombel,
    "ekspor",
  );
  return normalisasiPayloadRapor(payload, {
    is_beku: false,
    versi: null,
    status: "Draft",
    sha256_hash: null,
    dibekukan_at: null,
    dipublikasikan_at: null,
  });
}

export async function freezeRaporRombel(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{
  sukses: true;
  id_snapshot: string;
  versi: number;
  sha256_hash: string;
}> {
  const parsed = freezeRaporSchema.safeParse(rawBody);
  if (!parsed.success) galat("Parameter pembekuan rapor tidak valid.");
  const { id_tahun_ajaran: ta, semester: sem, id_rombel: rombel } = parsed.data;

  await pastikanRombelTidakBeku(client, ta, sem, rombel);

  const { preflight, payload, siswaCount } =
    await kumpulkanBahanBundleDanPreflight(
      client,
      ta,
      sem,
      rombel,
      "pembekuan",
    );
  if (siswaCount === 0) {
    galat("Rombel tidak memiliki siswa aktif.");
  }
  if (!preflight.lolos) {
    const ringkas = preflight.errors.map((e) => e.pesan).join(" ");
    galat(`Pembekuan rapor diblokir oleh pra-validasi: ${ringkas}`);
  }

  const maxVRes = await client.execute({
    sql: `SELECT COALESCE(MAX(versi), 0) AS max_v FROM rapor_snapshot
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3;`,
    args: [ta, sem, rombel],
  });

  const payloadJson = JSON.stringify(payload);
  const sha256Hash = createHash("sha256").update(payloadJson).digest("hex");
  const versi = Number(maxVRes.rows[0]?.max_v ?? 0) + 1;
  const idSnapshot = `rps-${randomUUID().replaceAll("-", "")}`;
  const idLog = `ral-${randomUUID().replaceAll("-", "")}`;

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `INSERT INTO rapor_snapshot (
              id_snapshot, id_tahun_ajaran, semester, id_rombel, versi, status,
              payload_version, payload_json, sha256_hash, dibekukan_oleh, dibekukan_at,
              created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, 'Dibekukan', 2, ?6, ?7, ?8, datetime('now', '+7 hours'), datetime('now', '+7 hours'), datetime('now', '+7 hours'));`,
      args: [
        idSnapshot,
        ta,
        sem,
        rombel,
        versi,
        payloadJson,
        sha256Hash,
        actor.username,
      ],
    });
    await tx.execute({
      sql: `INSERT INTO rapor_audit_log (
              id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel, versi,
              aksi, aktor, alasan, waktu_wib
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'freeze', ?7, NULL, datetime('now', '+7 hours'));`,
      args: [idLog, idSnapshot, ta, sem, rombel, versi, actor.username],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }

  return {
    sukses: true,
    id_snapshot: idSnapshot,
    versi,
    sha256_hash: sha256Hash,
  };
}

export async function notifyWaRaporRombel(
  client: Client,
  rawBody: unknown,
): Promise<{
  sukses: true;
  diantrekan: number;
  dilewati_duplikat: number;
  dilewati_tanpa_nomor: number;
}> {
  const parsed = publishRaporSchema.safeParse(rawBody);
  if (!parsed.success) galat("Parameter pengumuman WA rapor tidak valid.");
  const { id_tahun_ajaran: ta, semester: sem, id_rombel: rombel } = parsed.data;

  const snapRes = await client.execute({
    sql: `SELECT id_snapshot, versi
          FROM rapor_snapshot
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            AND status = 'Dipublikasikan'
          ORDER BY versi DESC LIMIT 1;`,
    args: [ta, sem, rombel],
  });
  const snap = snapRes.rows[0];
  if (!snap) {
    galat(
      "Rapor harus berstatus Dipublikasikan terlebih dahulu sebelum mengirim pengumuman WA.",
    );
  }
  const versi = Number(snap.versi ?? 1);

  const cfgRes = await client.execute(
    "SELECT rapor_enabled FROM app_wa_config WHERE id = 'default' LIMIT 1;",
  );
  if (Number(cfgRes.rows[0]?.rapor_enabled ?? 0) !== 1) {
    galat(
      "Sakelar 'Pengumuman Terbit Rapor' di Pengaturan Notifikasi WhatsApp masih nonaktif.",
    );
  }

  const [rombelRes, taRes, tplRes, siswaRes] = await Promise.all([
    client.execute({
      sql: "SELECT nama_rombel FROM akademik_rombel WHERE id_rombel = ?1 LIMIT 1;",
      args: [rombel],
    }),
    client.execute({
      sql: "SELECT nama_tahun FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?1 LIMIT 1;",
      args: [ta],
    }),
    client.execute({
      sql: "SELECT value FROM setting_gex_system WHERE key = ?1 LIMIT 1;",
      args: [`${WA_TEMPLATE_KEY_PREFIX}rapor`],
    }),
    client.execute({
      sql: `SELECT s.id_siswa, s.nama_lengkap,
                   COALESCE(NULLIF(TRIM(s.no_whatsapp_wali), ''), TRIM(m.no_hp), '') AS no_wa
            FROM siswa_data s
            LEFT JOIN master_data m ON m.id_unik = s.id_siswa
            WHERE s.id_rombel = ?1 AND s.status = 'Aktif'
            LIMIT 200;`,
      args: [rombel],
    }),
  ]);

  const namaRombel = String(rombelRes.rows[0]?.nama_rombel ?? rombel);
  const namaTahun = String(taRes.rows[0]?.nama_tahun ?? ta);
  const template =
    tplRes.rows[0]?.value == null ? null : String(tplRes.rows[0].value);

  const dedupeList = siswaRes.rows.map(
    (s) => `rapor:${String(s.id_siswa)}:${ta}:${sem}:v${versi}`,
  );
  const existingSet = new Set<string>();
  if (dedupeList.length > 0) {
    const placeholders = dedupeList.map(() => "?").join(", ");
    const existRes = await client.execute({
      sql: `SELECT dedupe_key FROM notifikasi_wa WHERE dedupe_key IN (${placeholders}) LIMIT 200;`,
      args: dedupeList,
    });
    for (const r of existRes.rows) {
      existingSet.add(String(r.dedupe_key));
    }
  }

  let diantrekan = 0;
  let dilewati_duplikat = 0;
  let dilewati_tanpa_nomor = 0;

  const tx = await client.transaction("write");
  try {
    for (const s of siswaRes.rows) {
      const idSiswa = String(s.id_siswa);
      const dedupe = `rapor:${idSiswa}:${ta}:${sem}:v${versi}`;
      if (existingSet.has(dedupe)) {
        dilewati_duplikat += 1;
        continue;
      }
      const nomor = normalizeOperatorPhone(String(s.no_wa ?? ""));
      if (!isValidOperatorPhone(nomor)) {
        dilewati_tanpa_nomor += 1;
        continue;
      }
      const pesan = composeWaMessage("rapor", template, {
        nama: String(s.nama_lengkap),
        rombel: namaRombel,
        semester: sem,
        tahun_ajaran: namaTahun,
      });
      await tx.execute({
        sql: `INSERT INTO notifikasi_wa (
                id_notifikasi, dedupe_key, jenis, id_siswa, tujuan_nomor,
                isi_pesan, status, attempt_count, created_at, updated_at
              ) VALUES (?1, ?2, 'rapor', ?3, ?4, ?5, 'Menunggu', 0, datetime('now'), datetime('now'));`,
        args: [generateWaNotificationId(), dedupe, idSiswa, nomor, pesan],
      });
      diantrekan += 1;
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
    diantrekan,
    dilewati_duplikat,
    dilewati_tanpa_nomor,
  };
}

export { ekstrakBundleSatuSiswa };

export async function publishRaporRombel(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
  publik: boolean,
): Promise<{ sukses: true; status: "Dibekukan" | "Dipublikasikan" }> {
  const parsed = (publik ? publishRaporSchema : unpublishRaporSchema).safeParse(
    rawBody,
  );
  if (!parsed.success) galat("Parameter publikasi rapor tidak valid.");
  const { id_tahun_ajaran: ta, semester: sem, id_rombel: rombel } = parsed.data;

  const targetStatus = publik ? "Dibekukan" : "Dipublikasikan";
  const nextStatus = publik ? "Dipublikasikan" : "Dibekukan";
  const aksi = publik ? "publish" : "unpublish";

  const snapRes = await client.execute({
    sql: `SELECT id_snapshot, versi FROM rapor_snapshot
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3 AND status = ?4
          ORDER BY versi DESC LIMIT 1;`,
    args: [ta, sem, rombel, targetStatus],
  });
  const snap = snapRes.rows[0];
  if (!snap) {
    galat(
      publik
        ? "Rombel belum memiliki Rapor Beku untuk dipublikasikan."
        : "Tidak ada Rapor Dipublikasikan yang aktif.",
    );
  }
  const idSnapshot = String(snap.id_snapshot);
  const versi = Number(snap.versi ?? 1);
  const idLog = `ral-${randomUUID().replaceAll("-", "")}`;

  const tx = await client.transaction("write");
  try {
    if (publik) {
      await tx.execute({
        sql: `UPDATE rapor_snapshot
              SET status = ?2, dipublikasikan_oleh = ?3,
                  dipublikasikan_at = datetime('now', '+7 hours'),
                  updated_at = datetime('now', '+7 hours')
              WHERE id_snapshot = ?1;`,
        args: [idSnapshot, nextStatus, actor.username],
      });
    } else {
      await tx.execute({
        sql: `UPDATE rapor_snapshot
              SET status = ?2, updated_at = datetime('now', '+7 hours')
              WHERE id_snapshot = ?1;`,
        args: [idSnapshot, nextStatus],
      });
    }
    await tx.execute({
      sql: `INSERT INTO rapor_audit_log (
              id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel, versi,
              aksi, aktor, alasan, waktu_wib
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, datetime('now', '+7 hours'));`,
      args: [idLog, idSnapshot, ta, sem, rombel, versi, aksi, actor.username],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }

  return { sukses: true, status: nextStatus };
}

export async function unfreezeRaporRombel(
  client: Client,
  actor: OperatorUser,
  rawBody: unknown,
): Promise<{ sukses: true }> {
  if (!actor.isSuperadmin) {
    throw new AuthorizationError(
      "Hanya Superadmin yang berwenang membuka kunci Rapor Beku.",
      403,
    );
  }
  const parsed = unfreezeRaporSchema.safeParse(rawBody);
  if (!parsed.success) galat("Parameter unfreeze tidak valid.");
  const alasanCheck = validasiAlasanUnfreeze(parsed.data.alasan);
  if (!alasanCheck.ok) galat(alasanCheck.error);
  const { id_tahun_ajaran: ta, semester: sem, id_rombel: rombel } = parsed.data;

  const snapRes = await client.execute({
    sql: `SELECT id_snapshot, versi FROM rapor_snapshot
          WHERE id_tahun_ajaran = ?1 AND semester = ?2 AND id_rombel = ?3
            AND status IN ('Dibekukan', 'Dipublikasikan')
          ORDER BY versi DESC LIMIT 1;`,
    args: [ta, sem, rombel],
  });
  const snap = snapRes.rows[0];
  if (!snap) galat("Tidak ada Rapor Beku aktif untuk rombel ini.");
  const idSnapshot = String(snap.id_snapshot);
  const versi = Number(snap.versi ?? 1);
  const idLog = `ral-${randomUUID().replaceAll("-", "")}`;

  const tx = await client.transaction("write");
  try {
    await tx.execute({
      sql: `UPDATE rapor_snapshot
            SET status = 'Dibatalkan', dibatalkan_oleh = ?2,
                dibatalkan_at = datetime('now', '+7 hours'),
                alasan_batal = ?3, updated_at = datetime('now', '+7 hours')
            WHERE id_snapshot = ?1;`,
      args: [idSnapshot, actor.username, alasanCheck.value],
    });
    await tx.execute({
      sql: `INSERT INTO rapor_audit_log (
              id_log, id_snapshot, id_tahun_ajaran, semester, id_rombel, versi,
              aksi, aktor, alasan, waktu_wib
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'unfreeze', ?7, ?8, datetime('now', '+7 hours'));`,
      args: [
        idLog,
        idSnapshot,
        ta,
        sem,
        rombel,
        versi,
        actor.username,
        alasanCheck.value,
      ],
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

export async function listRaporSnapshots(client: Client, rawQuery: unknown) {
  const parsed = snapshotListQuerySchema.safeParse(rawQuery);
  if (!parsed.success) galat("Parameter daftar arsip rapor tidak valid.");
  const { id_tahun_ajaran, semester, id_rombel } = parsed.data;
  return ambilSnapshotDanAudit(client, id_tahun_ajaran, semester, id_rombel);
}
