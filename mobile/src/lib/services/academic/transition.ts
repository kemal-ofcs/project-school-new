import { verifyPassword } from "@/lib/auth/password";
import { db, ensureDbInitialized } from "@/lib/db";
import { matchTotpStep, TOTP_WINDOW_ONLINE } from "@/lib/security/totp";
import { ApiRequestError } from "@/lib/server/http/api-response";
import {
  ACTION_TO_RIWAYAT_STATUS,
  ACTION_TO_STUDENT_STATUS,
  ACTIVE_TRANSITION_ACTIONS,
  bacaTingkatDariKeteranganUnit,
  bangunFrasaBatal,
  bangunFrasaKonfirmasi,
  type CloneStructureInput,
  CloneStructureInputSchema,
  cocokkanRombelTujuan,
  deteksiModeTransisi,
  type ExecuteTransitionInput,
  ExecuteTransitionInputSchema,
  hitungRingkasanBatch,
  INACTIVE_TRANSITION_ACTIONS,
  PreviewTransitionInputSchema,
  REVOKED_PORTAL_ACTIONS,
  type RingkasanBatch,
  type RollbackTransitionInput,
  RollbackTransitionInputSchema,
  type RombelRingkas,
  type TransitionMode,
  type TransitionStudentAction,
  tentukanTingkatBerikutnya,
  validasiBatchTransisi,
} from "@/lib/validations/academic-transition";

export interface TransitionActor {
  id: number | string;
  username?: string;
  namaOperator?: string;
}

export interface PreviewStudentItem {
  id_siswa: string;
  nis: string;
  nisn: string;
  nama_lengkap: string;
  id_rombel_asal: string;
  nama_rombel_asal: string;
  tingkat_asal: number;
  status_saat_ini: string;
  aksi_default: TransitionStudentAction;
  id_rombel_tujuan_default: string | null;
  nama_rombel_tujuan_default: string | null;
  jumlah_tunggakan: number;
  total_tunggakan: number;
  rapor_beku: boolean;
}

export interface SnapshotSiswaBefore {
  id_siswa: string;
  id_rombel: string;
  status: string;
  master_divisi: string;
  master_status_aktif: string;
  master_tanggal_selesai_aktif: string | null;
  active_keringanan_ids: string[];
  riwayat_asal: {
    id_riwayat: string;
    exists: boolean;
    id_rombel: string;
    nama_rombel_snapshot: string;
    tingkat: number;
    status_akhir: string;
    tanggal_mulai: string | null;
    tanggal_selesai: string | null;
    alasan: string | null;
    id_batch_transisi: string | null;
  };
}

function actorLabel(actor: TransitionActor): string {
  return (actor.namaOperator || actor.username || String(actor.id)).trim();
}

function toRecord(row: unknown): Record<string, unknown> {
  return (row ?? {}) as Record<string, unknown>;
}

async function verifyTransitionReauth(
  actor: TransitionActor,
  password: string,
  totpCode?: string | null,
): Promise<void> {
  const operatorRes = await db.execute({
    sql: `SELECT id, password_hash, COALESCE(totp_enabled, 0) AS totp_enabled,
                 COALESCE(totp_secret, '') AS totp_secret,
                 totp_last_step
          FROM master_operator
          WHERE id = ?
          LIMIT 1;`,
    args: [actor.id],
  });
  const op = toRecord(operatorRes.rows[0]);
  if (!op.id) {
    throw new ApiRequestError("Akun operator tidak ditemukan.", 403);
  }
  const passwordHash = String(op.password_hash ?? "");
  const check = await verifyPassword(password, passwordHash);
  if (!check.valid) {
    throw new ApiRequestError("Password verifikasi ulang tidak cocok.", 403);
  }

  const totpEnabled = Number(op.totp_enabled ?? 0) === 1;
  if (totpEnabled) {
    const cleanTotp = (totpCode ?? "").trim();
    if (!cleanTotp) {
      throw new ApiRequestError(
        "Kode 2FA (TOTP) wajib diisi karena verifikasi dua langkah aktif pada akun Anda.",
        403,
      );
    }
    const secret = String(op.totp_secret ?? "");
    const nowSec = Math.floor(Date.now() / 1000);
    const step = await matchTotpStep(
      secret,
      cleanTotp,
      nowSec,
      TOTP_WINDOW_ONLINE,
    );
    if (step === null) {
      throw new ApiRequestError(
        "Kode 2FA (TOTP) tidak valid atau sudah kedaluwarsa.",
        403,
      );
    }
    const lastStep =
      op.totp_last_step === null || op.totp_last_step === undefined
        ? null
        : Number(op.totp_last_step);
    if (lastStep !== null && step <= lastStep) {
      throw new ApiRequestError(
        "Kode 2FA sudah pernah digunakan. Tunggu kode berikutnya.",
        403,
      );
    }
    await db.execute({
      sql: "UPDATE master_operator SET totp_last_step = ? WHERE id = ?;",
      args: [step, actor.id],
    });
  }
}

async function loadTransitionContext(
  idTahunAsal: string,
  idTahunTujuan: string,
  requestedMode?: TransitionMode,
) {
  const taRes = await db.execute({
    sql: `SELECT id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai, is_aktif
          FROM akademik_tahun_ajaran
          WHERE id_tahun_ajaran IN (?, ?);`,
    args: [idTahunAsal, idTahunTujuan],
  });
  const taMap = new Map<string, Record<string, unknown>>();
  for (const r of taRes.rows) {
    const rec = toRecord(r);
    taMap.set(String(rec.id_tahun_ajaran), rec);
  }
  const tahunAsal = taMap.get(idTahunAsal);
  const tahunTujuan = taMap.get(idTahunTujuan);
  if (!tahunAsal) {
    throw new ApiRequestError("Tahun ajaran asal tidak ditemukan.", 404);
  }
  if (!tahunTujuan) {
    throw new ApiRequestError("Tahun ajaran tujuan tidak ditemukan.", 404);
  }
  if (idTahunAsal === idTahunTujuan) {
    throw new ApiRequestError(
      "Tahun ajaran asal dan tujuan tidak boleh sama.",
      400,
    );
  }

  const mode =
    requestedMode ??
    deteksiModeTransisi(
      {
        nama_tahun: String(tahunAsal.nama_tahun ?? ""),
        semester: String(tahunAsal.semester ?? ""),
      },
      {
        nama_tahun: String(tahunTujuan.nama_tahun ?? ""),
        semester: String(tahunTujuan.semester ?? ""),
      },
    );

  const [unitRes, rombelRes] = await Promise.all([
    db.execute(
      "SELECT id_unit, nama_unit, jenjang, keterangan FROM akademik_unit ORDER BY urutan ASC, nama_unit ASC\n-- batas: daftar unit sekolah\n;",
    ),
    db.execute({
      sql: `SELECT id_rombel, id_tahun_ajaran, tingkat, id_jurusan, nama_rombel,
                   id_wali_kelas, kapasitas, ruang_kelas, is_aktif, id_unit, fase
            FROM akademik_rombel
            WHERE id_tahun_ajaran IN (?, ?)
            ORDER BY tingkat ASC, nama_rombel ASC;`,
      args: [idTahunAsal, idTahunTujuan],
    }),
  ]);

  const unitMap = new Map<
    string,
    { jenjang: string | null; keterangan: string | null }
  >();
  for (const u of unitRes.rows) {
    const rec = toRecord(u);
    unitMap.set(String(rec.id_unit), {
      jenjang: rec.jenjang ? String(rec.jenjang) : null,
      keterangan: rec.keterangan ? String(rec.keterangan) : null,
    });
  }

  const rombelAsal: RombelRingkas[] = [];
  const rombelTujuan: RombelRingkas[] = [];
  const rombelTujuanMap = new Map<string, RombelRingkas>();
  for (const r of rombelRes.rows) {
    const rec = toRecord(r);
    const item: RombelRingkas = {
      id_rombel: String(rec.id_rombel),
      id_tahun_ajaran: String(rec.id_tahun_ajaran),
      tingkat: Number(rec.tingkat ?? 0),
      nama_rombel: String(rec.nama_rombel ?? ""),
      id_jurusan: rec.id_jurusan ? String(rec.id_jurusan) : null,
      id_unit: rec.id_unit ? String(rec.id_unit) : null,
      kapasitas:
        rec.kapasitas === null || rec.kapasitas === undefined
          ? 36
          : Number(rec.kapasitas),
    };
    if (item.id_tahun_ajaran === idTahunAsal) {
      rombelAsal.push(item);
    } else if (item.id_tahun_ajaran === idTahunTujuan) {
      rombelTujuan.push(item);
      rombelTujuanMap.set(item.id_rombel, item);
    }
  }

  return {
    mode,
    tahunAsal,
    tahunTujuan,
    unitMap,
    rombelAsal,
    rombelTujuan,
    rombelTujuanMap,
  };
}

export async function previewAcademicTransition(rawInput: unknown) {
  await ensureDbInitialized();
  const parsed = PreviewTransitionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApiRequestError(
      parsed.error.issues[0]?.message || "Parameter pratinjau tidak valid.",
      400,
    );
  }
  const { id_tahun_asal, id_tahun_tujuan } = parsed.data;
  const ctx = await loadTransitionContext(
    id_tahun_asal,
    id_tahun_tujuan,
    parsed.data.mode,
  );

  const [siswaRes, tunggakanRes, raporRes] = await Promise.all([
    db.execute({
      sql: `SELECT s.id_siswa, COALESCE(s.nis, '') AS nis, COALESCE(s.nisn, '') AS nisn,
                   s.nama_lengkap, s.status AS status_saat_ini,
                   r.id_rombel, r.nama_rombel, r.tingkat, r.id_jurusan, r.id_unit
            FROM siswa_data s
            JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
            WHERE r.id_tahun_ajaran = ?
            ORDER BY r.tingkat ASC, r.nama_rombel ASC, s.nama_lengkap ASC;`,
      args: [id_tahun_asal],
    }),
    db.execute({
      sql: `SELECT t.id_siswa,
                   COUNT(*) AS jumlah_tunggakan,
                   SUM(t.nominal - t.potongan - COALESCE(d.dibayar, 0)) AS total_tunggakan
            FROM keu_tagihan t
            LEFT JOIN keu_tagihan_batal b ON b.id_tagihan = t.id_tagihan
            LEFT JOIN (
              SELECT a.id_tagihan, SUM(a.nominal) AS dibayar
              FROM keu_pembayaran_alokasi a
              LEFT JOIN keu_pembayaran_batal pb ON pb.id_pembayaran = a.id_pembayaran
              WHERE pb.id_pembayaran IS NULL
              GROUP BY a.id_tagihan
            ) d ON d.id_tagihan = t.id_tagihan
            WHERE b.id_tagihan IS NULL
              AND (t.nominal - t.potongan - COALESCE(d.dibayar, 0)) > 0
            GROUP BY t.id_siswa;`,
      args: [],
    }),
    db.execute({
      sql: `SELECT DISTINCT id_rombel
            FROM rapor_snapshot
            WHERE id_tahun_ajaran = ?
              AND status IN ('Dibekukan', 'Dipublikasikan');`,
      args: [id_tahun_asal],
    }),
  ]);

  const tunggakanMap = new Map<string, { jumlah: number; total: number }>();
  for (const row of tunggakanRes.rows) {
    const rec = toRecord(row);
    tunggakanMap.set(String(rec.id_siswa), {
      jumlah: Number(rec.jumlah_tunggakan ?? 0),
      total: Number(rec.total_tunggakan ?? 0),
    });
  }
  const raporBekuSet = new Set<string>();
  for (const row of raporRes.rows) {
    raporBekuSet.add(String(toRecord(row).id_rombel));
  }

  const targetCounts = new Map<string, number>();
  let tunggakanCount = 0;
  let raporBelumBekuCount = 0;

  const items: PreviewStudentItem[] = siswaRes.rows.map((raw) => {
    const row = toRecord(raw);
    const idSiswa = String(row.id_siswa);
    const statusSaatIni = String(row.status_saat_ini ?? "Aktif");
    const idRombelAsal = String(row.id_rombel);
    const namaRombelAsal = String(row.nama_rombel ?? "");
    const tingkatAsal = Number(row.tingkat ?? 0);
    const idUnit = row.id_unit ? String(row.id_unit) : null;
    const idJurusan = row.id_jurusan ? String(row.id_jurusan) : null;

    const unitInfo = idUnit ? ctx.unitMap.get(idUnit) : undefined;
    const daftarTingkat = bacaTingkatDariKeteranganUnit(
      unitInfo?.keterangan ?? null,
      unitInfo?.jenjang ?? null,
    );

    let aksiDefault: TransitionStudentAction;
    let idRombelTujuan: string | null = null;
    if (statusSaatIni !== "Aktif") {
      aksiDefault = "lewati_arsip";
    } else {
      const next = tentukanTingkatBerikutnya(
        tingkatAsal,
        daftarTingkat,
        unitInfo?.jenjang ?? null,
        ctx.mode,
      );
      aksiDefault = next.aksiDefault;
      if (next.tingkatTujuan !== null) {
        idRombelTujuan = cocokkanRombelTujuan(
          {
            id_rombel: idRombelAsal,
            id_tahun_ajaran: id_tahun_asal,
            tingkat: tingkatAsal,
            nama_rombel: namaRombelAsal,
            id_jurusan: idJurusan,
            id_unit: idUnit,
          },
          next.tingkatTujuan,
          ctx.rombelTujuan,
        );
      }
    }

    if (idRombelTujuan) {
      targetCounts.set(
        idRombelTujuan,
        (targetCounts.get(idRombelTujuan) ?? 0) + 1,
      );
    }

    const tunggakan = tunggakanMap.get(idSiswa) ?? { jumlah: 0, total: 0 };
    const raporBeku = raporBekuSet.has(idRombelAsal);
    if (statusSaatIni === "Aktif") {
      if (tunggakan.total > 0) tunggakanCount += 1;
      if (!raporBeku) raporBelumBekuCount += 1;
    }

    return {
      id_siswa: idSiswa,
      nis: String(row.nis ?? ""),
      nisn: String(row.nisn ?? ""),
      nama_lengkap: String(row.nama_lengkap ?? ""),
      id_rombel_asal: idRombelAsal,
      nama_rombel_asal: namaRombelAsal,
      tingkat_asal: tingkatAsal,
      status_saat_ini: statusSaatIni,
      aksi_default: aksiDefault,
      id_rombel_tujuan_default: idRombelTujuan,
      nama_rombel_tujuan_default: idRombelTujuan
        ? (ctx.rombelTujuanMap.get(idRombelTujuan)?.nama_rombel ?? null)
        : null,
      jumlah_tunggakan: tunggakan.jumlah,
      total_tunggakan: tunggakan.total,
      rapor_beku: raporBeku,
    };
  });

  const kapasitasLebihRombel: {
    id_rombel: string;
    nama_rombel: string;
    proyeksi: number;
    kapasitas: number;
  }[] = [];
  for (const [idRombel, proyeksi] of targetCounts.entries()) {
    const r = ctx.rombelTujuanMap.get(idRombel);
    const kapasitas = Number(r?.kapasitas ?? 36);
    if (r && proyeksi > kapasitas) {
      kapasitasLebihRombel.push({
        id_rombel: idRombel,
        nama_rombel: r.nama_rombel,
        proyeksi,
        kapasitas,
      });
    }
  }

  const ringkasan = hitungRingkasanBatch(
    items.map((i) => ({ aksi: i.aksi_default })),
  );
  const totalWarnings =
    tunggakanCount + raporBelumBekuCount + kapasitasLebihRombel.length;

  return {
    sukses: true,
    mode: ctx.mode,
    tahun_asal: ctx.tahunAsal,
    tahun_tujuan: ctx.tahunTujuan,
    rombel_asal: ctx.rombelAsal,
    rombel_tujuan: ctx.rombelTujuan,
    items,
    preflight: {
      tunggakan_count: tunggakanCount,
      rapor_belum_beku_count: raporBelumBekuCount,
      kapasitas_lebih_rombel: kapasitasLebihRombel,
      total_warnings: totalWarnings,
    },
    ringkasan,
    frasa_konfirmasi: bangunFrasaKonfirmasi(
      ctx.mode,
      String(ctx.tahunTujuan.nama_tahun ?? ""),
    ),
  };
}

export async function cloneAcademicStructure(
  rawInput: unknown,
  _actor: TransitionActor,
) {
  await ensureDbInitialized();
  const parsed = CloneStructureInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApiRequestError(
      parsed.error.issues[0]?.message ||
        "Parameter salin struktur tidak valid.",
      400,
    );
  }
  const input: CloneStructureInput = parsed.data;
  if (input.id_tahun_asal === input.id_tahun_tujuan) {
    throw new ApiRequestError(
      "Tahun ajaran asal dan tujuan tidak boleh sama.",
      400,
    );
  }

  const [asalRes, tujuanRes] = await Promise.all([
    db.execute({
      sql: `SELECT id_rombel, tingkat, id_jurusan, nama_rombel, id_wali_kelas,
                   kapasitas, ruang_kelas, is_aktif, id_unit, fase
            FROM akademik_rombel
            WHERE id_tahun_ajaran = ? AND is_aktif = 1
            ORDER BY tingkat ASC, nama_rombel ASC;`,
      args: [input.id_tahun_asal],
    }),
    db.execute({
      sql: `SELECT id_rombel, tingkat, id_unit, nama_rombel
            FROM akademik_rombel
            WHERE id_tahun_ajaran = ?;`,
      args: [input.id_tahun_tujuan],
    }),
  ]);

  const existingByKey = new Map<string, string>();
  for (const r of tujuanRes.rows) {
    const rec = toRecord(r);
    const key = `${Number(rec.tingkat ?? 0)}|${String(rec.id_unit ?? "").trim()}|${String(
      rec.nama_rombel ?? "",
    )
      .trim()
      .toUpperCase()}`;
    existingByKey.set(key, String(rec.id_rombel));
  }

  const rombelIdMap = new Map<string, string>();
  const statements: { sql: string; args: (string | number | null)[] }[] = [];
  let rombelDibuat = 0;
  let rombelDilewati = 0;

  for (const raw of asalRes.rows) {
    const row = toRecord(raw);
    const oldId = String(row.id_rombel);
    const tingkat = Number(row.tingkat ?? 0);
    const idUnit = row.id_unit ? String(row.id_unit).trim() : "";
    const nama = String(row.nama_rombel ?? "").trim();
    const key = `${tingkat}|${idUnit}|${nama.toUpperCase()}`;
    const existingId = existingByKey.get(key);
    if (existingId) {
      rombelIdMap.set(oldId, existingId);
      rombelDilewati += 1;
      continue;
    }

    const newId = `rmb_${crypto.randomUUID().replace(/-/g, "")}`;
    rombelIdMap.set(oldId, newId);
    existingByKey.set(key, newId);
    rombelDibuat += 1;
    statements.push({
      sql: `INSERT INTO akademik_rombel (
              id_rombel, id_tahun_ajaran, tingkat, id_jurusan, nama_rombel,
              id_wali_kelas, kapasitas, ruang_kelas, is_aktif, id_unit, fase
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?);`,
      args: [
        newId,
        input.id_tahun_tujuan,
        tingkat,
        row.id_jurusan ? String(row.id_jurusan) : null,
        nama,
        input.salin_wali_kelas && row.id_wali_kelas
          ? String(row.id_wali_kelas)
          : null,
        Number(row.kapasitas ?? 36),
        row.ruang_kelas ? String(row.ruang_kelas) : null,
        idUnit || null,
        row.fase ? String(row.fase) : null,
      ],
    });
  }

  let penugasanDisalin = 0;
  if (input.salin_guru_mapel && rombelIdMap.size > 0) {
    const [oldAssignRes, existingAssignRes] = await Promise.all([
      db.execute({
        sql: `SELECT id_rombel, id_mapel, id_guru
              FROM akademik_guru_mapel
              WHERE id_tahun_ajaran = ?;`,
        args: [input.id_tahun_asal],
      }),
      db.execute({
        sql: `SELECT id_rombel, id_mapel, id_guru
              FROM akademik_guru_mapel
              WHERE id_tahun_ajaran = ?;`,
        args: [input.id_tahun_tujuan],
      }),
    ]);
    const existingSet = new Set(
      existingAssignRes.rows.map((raw) => {
        const r = toRecord(raw);
        return `${String(r.id_rombel)}|${String(r.id_mapel)}|${String(r.id_guru)}`;
      }),
    );
    for (const raw of oldAssignRes.rows) {
      const r = toRecord(raw);
      const newRombel = rombelIdMap.get(String(r.id_rombel));
      if (!newRombel) continue;
      const key = `${newRombel}|${String(r.id_mapel)}|${String(r.id_guru)}`;
      if (existingSet.has(key)) continue;
      existingSet.add(key);
      penugasanDisalin += 1;
      statements.push({
        sql: `INSERT INTO akademik_guru_mapel (
                id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru
              ) VALUES (?, ?, ?, ?, ?);`,
        args: [
          `gmp_${crypto.randomUUID().replace(/-/g, "")}`,
          input.id_tahun_tujuan,
          newRombel,
          String(r.id_mapel),
          String(r.id_guru),
        ],
      });
    }
  }

  let jadwalDisalin = 0;
  if (input.salin_jadwal && rombelIdMap.size > 0) {
    const [oldSchedRes, existingSchedRes] = await Promise.all([
      db.execute({
        sql: `SELECT id_rombel, id_mapel, id_guru, hari, jam_ke
              FROM jadwal_mengajar
              WHERE id_tahun_ajaran = ? AND is_aktif = 1;`,
        args: [input.id_tahun_asal],
      }),
      db.execute({
        sql: `SELECT id_rombel, hari, jam_ke
              FROM jadwal_mengajar
              WHERE id_tahun_ajaran = ?;`,
        args: [input.id_tahun_tujuan],
      }),
    ]);
    const existingSet = new Set(
      existingSchedRes.rows.map((raw) => {
        const r = toRecord(raw);
        return `${String(r.id_rombel)}|${String(r.hari)}|${String(r.jam_ke)}`;
      }),
    );
    for (const raw of oldSchedRes.rows) {
      const r = toRecord(raw);
      const newRombel = rombelIdMap.get(String(r.id_rombel));
      if (!newRombel) continue;
      const key = `${newRombel}|${String(r.hari)}|${String(r.jam_ke)}`;
      if (existingSet.has(key)) continue;
      existingSet.add(key);
      jadwalDisalin += 1;
      statements.push({
        sql: `INSERT INTO jadwal_mengajar (
                id_jadwal, id_tahun_ajaran, id_rombel, id_mapel, id_guru,
                hari, jam_ke, is_aktif, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'));`,
        args: [
          `jdw_${crypto.randomUUID().replace(/-/g, "")}`,
          input.id_tahun_tujuan,
          newRombel,
          String(r.id_mapel),
          String(r.id_guru),
          Number(r.hari ?? 1),
          String(r.jam_ke ?? "1"),
        ],
      });
    }
  }

  if (statements.length > 0) {
    await db.batch(statements, "write");
  }

  return {
    sukses: true,
    rombel_dibuat: rombelDibuat,
    rombel_dilewati: rombelDilewati,
    penugasan_disalin: penugasanDisalin,
    jadwal_disalin: jadwalDisalin,
  };
}

export async function executeAcademicTransition(
  rawInput: unknown,
  actor: TransitionActor,
) {
  await ensureDbInitialized();
  const parsed = ExecuteTransitionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApiRequestError(
      parsed.error.issues[0]?.message || "Data eksekusi transisi tidak valid.",
      400,
    );
  }
  const input: ExecuteTransitionInput = parsed.data;

  // Idempotency check
  const existingBatch = await db.execute({
    sql: "SELECT id_batch, ringkasan_json, status FROM akademik_transisi_batch WHERE id_batch = ? LIMIT 1;",
    args: [input.id_batch],
  });
  if (existingBatch.rows.length > 0) {
    const row = toRecord(existingBatch.rows[0]);
    return {
      sukses: true,
      idempotent: true,
      id_batch: String(row.id_batch),
      status: String(row.status),
      ringkasan: JSON.parse(String(row.ringkasan_json ?? "{}")),
    };
  }

  await verifyTransitionReauth(actor, input.reauth_password, input.reauth_totp);

  const preview = await previewAcademicTransition({
    id_tahun_asal: input.id_tahun_asal,
    id_tahun_tujuan: input.id_tahun_tujuan,
    mode: input.mode,
  });

  const rombelTujuanMap = new Map<string, RombelRingkas>();
  for (const r of preview.rombel_tujuan) {
    rombelTujuanMap.set(r.id_rombel, r);
  }

  const validasi = validasiBatchTransisi(input, {
    namaTahunTujuan: String(preview.tahun_tujuan.nama_tahun ?? ""),
    rombelTujuanIds: new Set(rombelTujuanMap.keys()),
    preflightWarningCount: preview.preflight.total_warnings,
  });
  if (!validasi.ok) {
    throw new ApiRequestError(validasi.pesan, 400);
  }

  const affectedIds = input.items
    .filter((i) => i.aksi !== "lewati_arsip")
    .map((i) => i.id_siswa);

  // Capture before-state snapshot for precision rollback
  const snapshots: SnapshotSiswaBefore[] = [];
  if (affectedIds.length > 0) {
    const placeholders = affectedIds.map(() => "?").join(", ");
    const [siswaRows, riwayatRows, keringananRows] = await Promise.all([
      db.execute({
        sql: `SELECT s.id_siswa, s.id_rombel, s.status,
                     r.nama_rombel, r.tingkat,
                     COALESCE(m.divisi, '') AS master_divisi,
                     COALESCE(m.status_aktif, 'Aktif') AS master_status_aktif,
                     m.tanggal_selesai_aktif AS master_tanggal_selesai_aktif
              FROM siswa_data s
              JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
              LEFT JOIN master_data m ON m.id_unik = s.id_siswa
              WHERE s.id_siswa IN (${placeholders});`,
        args: affectedIds,
      }),
      db.execute({
        sql: `SELECT id_riwayat, id_siswa, id_rombel, nama_rombel_snapshot,
                     tingkat, status_akhir, tanggal_mulai, tanggal_selesai,
                     alasan, id_batch_transisi
              FROM siswa_riwayat_rombel
              WHERE id_tahun_ajaran = ? AND id_siswa IN (${placeholders});`,
        args: [input.id_tahun_asal, ...affectedIds],
      }),
      db.execute({
        sql: `SELECT id_keringanan, id_siswa
              FROM keu_keringanan
              WHERE is_aktif = 1 AND id_siswa IN (${placeholders});`,
        args: affectedIds,
      }),
    ]);

    const riwayatMap = new Map<string, Record<string, unknown>>();
    for (const r of riwayatRows.rows) {
      const rec = toRecord(r);
      riwayatMap.set(String(rec.id_siswa), rec);
    }
    const keringananMap = new Map<string, string[]>();
    for (const k of keringananRows.rows) {
      const rec = toRecord(k);
      const sid = String(rec.id_siswa);
      const list = keringananMap.get(sid) ?? [];
      list.push(String(rec.id_keringanan));
      keringananMap.set(sid, list);
    }

    for (const raw of siswaRows.rows) {
      const rec = toRecord(raw);
      const sid = String(rec.id_siswa);
      const existingRwy = riwayatMap.get(sid);
      const idRwy = existingRwy
        ? String(existingRwy.id_riwayat)
        : `rwy_${input.id_tahun_asal}_${sid}`;
      snapshots.push({
        id_siswa: sid,
        id_rombel: String(rec.id_rombel),
        status: String(rec.status ?? "Aktif"),
        master_divisi: String(rec.master_divisi ?? ""),
        master_status_aktif: String(rec.master_status_aktif ?? "Aktif"),
        master_tanggal_selesai_aktif: rec.master_tanggal_selesai_aktif
          ? String(rec.master_tanggal_selesai_aktif)
          : null,
        active_keringanan_ids: keringananMap.get(sid) ?? [],
        riwayat_asal: existingRwy
          ? {
              id_riwayat: idRwy,
              exists: true,
              id_rombel: String(existingRwy.id_rombel),
              nama_rombel_snapshot: String(existingRwy.nama_rombel_snapshot),
              tingkat: Number(existingRwy.tingkat ?? 0),
              status_akhir: String(existingRwy.status_akhir ?? "Aktif"),
              tanggal_mulai: existingRwy.tanggal_mulai
                ? String(existingRwy.tanggal_mulai)
                : null,
              tanggal_selesai: existingRwy.tanggal_selesai
                ? String(existingRwy.tanggal_selesai)
                : null,
              alasan: existingRwy.alasan ? String(existingRwy.alasan) : null,
              id_batch_transisi: existingRwy.id_batch_transisi
                ? String(existingRwy.id_batch_transisi)
                : null,
            }
          : {
              id_riwayat: idRwy,
              exists: false,
              id_rombel: String(rec.id_rombel),
              nama_rombel_snapshot: String(rec.nama_rombel ?? ""),
              tingkat: Number(rec.tingkat ?? 0),
              status_akhir: String(rec.status ?? "Aktif"),
              tanggal_mulai: preview.tahun_asal.tanggal_mulai
                ? String(preview.tahun_asal.tanggal_mulai)
                : null,
              tanggal_selesai: null,
              alasan: null,
              id_batch_transisi: null,
            },
      });
    }
  }

  const snapBySiswa = new Map(snapshots.map((s) => [s.id_siswa, s]));
  const tanggalMulaiTujuan = String(
    preview.tahun_tujuan.tanggal_mulai ?? "",
  ).trim();
  const statements: { sql: string; args: (string | number | null)[] }[] = [];

  for (const item of input.items) {
    if (item.aksi === "lewati_arsip") continue;
    const snap = snapBySiswa.get(item.id_siswa);
    if (!snap) continue;

    const statusRiwayatAsal = ACTION_TO_RIWAYAT_STATUS[item.aksi];
    const tanggalSelesaiAsal = item.tanggal_efektif ?? null;
    const alasanDefault =
      item.aksi === "tetap_semester"
        ? "Lanjut semester"
        : item.alasan?.trim() || null;

    // 1. Tutup / catat riwayat asal
    statements.push({
      sql: `INSERT INTO siswa_riwayat_rombel (
              id_riwayat, id_siswa, id_tahun_ajaran, id_rombel,
              nama_rombel_snapshot, tingkat, status_akhir,
              tanggal_mulai, tanggal_selesai, alasan, id_batch_transisi,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, date('now', '+7 hours')), ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(id_riwayat) DO UPDATE SET
              status_akhir = excluded.status_akhir,
              tanggal_selesai = excluded.tanggal_selesai,
              alasan = excluded.alasan,
              id_batch_transisi = excluded.id_batch_transisi,
              updated_at = datetime('now');`,
      args: [
        snap.riwayat_asal.id_riwayat,
        item.id_siswa,
        input.id_tahun_asal,
        snap.riwayat_asal.id_rombel,
        snap.riwayat_asal.nama_rombel_snapshot,
        snap.riwayat_asal.tingkat,
        statusRiwayatAsal,
        snap.riwayat_asal.tanggal_mulai,
        tanggalSelesaiAsal,
        alasanDefault,
        input.id_batch,
      ],
    });

    if (ACTIVE_TRANSITION_ACTIONS.has(item.aksi)) {
      const targetId = String(item.id_rombel_tujuan);
      const targetRombel = rombelTujuanMap.get(targetId);
      if (!targetRombel) continue;

      statements.push(
        {
          sql: `INSERT INTO siswa_riwayat_rombel (
                  id_riwayat, id_siswa, id_tahun_ajaran, id_rombel,
                  nama_rombel_snapshot, tingkat, status_akhir,
                  tanggal_mulai, id_batch_transisi, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'Aktif', COALESCE(NULLIF(?, ''), date('now', '+7 hours')), ?, datetime('now'), datetime('now'))
                ON CONFLICT(id_riwayat) DO UPDATE SET
                  id_rombel = excluded.id_rombel,
                  nama_rombel_snapshot = excluded.nama_rombel_snapshot,
                  tingkat = excluded.tingkat,
                  status_akhir = 'Aktif',
                  tanggal_selesai = NULL,
                  id_batch_transisi = excluded.id_batch_transisi,
                  updated_at = datetime('now');`,
          args: [
            `rwy_${input.id_tahun_tujuan}_${item.id_siswa}`,
            item.id_siswa,
            input.id_tahun_tujuan,
            targetRombel.id_rombel,
            targetRombel.nama_rombel,
            targetRombel.tingkat,
            tanggalMulaiTujuan,
            input.id_batch,
          ],
        },
        {
          sql: "UPDATE siswa_data SET id_rombel = ?, status = 'Aktif', updated_at = datetime('now') WHERE id_siswa = ?;",
          args: [targetRombel.id_rombel, item.id_siswa],
        },
        {
          sql: "UPDATE master_data SET divisi = ?, status_aktif = 'Aktif', tanggal_selesai_aktif = NULL WHERE id_unik = ?;",
          args: [targetRombel.nama_rombel, item.id_siswa],
        },
      );
    } else if (INACTIVE_TRANSITION_ACTIONS.has(item.aksi)) {
      const statusBaru = ACTION_TO_STUDENT_STATUS[item.aksi];
      statements.push(
        {
          sql: "UPDATE siswa_data SET status = ?, updated_at = datetime('now') WHERE id_siswa = ?;",
          args: [statusBaru, item.id_siswa],
        },
        {
          sql: "UPDATE master_data SET status_aktif = 'Nonaktif', tanggal_selesai_aktif = COALESCE(?, date('now', '+7 hours')) WHERE id_unik = ?;",
          args: [tanggalSelesaiAsal, item.id_siswa],
        },
        {
          sql: `UPDATE keu_keringanan
                SET is_aktif = 0,
                    periode_selesai = COALESCE(periode_selesai, substr(COALESCE(?, date('now', '+7 hours')), 1, 7)),
                    updated_at = datetime('now')
                WHERE id_siswa = ? AND is_aktif = 1;`,
          args: [tanggalSelesaiAsal, item.id_siswa],
        },
      );

      // Zero residual access for Pindah/Keluar/Drop Out (Lulus keeps read-only archive access)
      if (REVOKED_PORTAL_ACTIONS.has(item.aksi)) {
        statements.push(
          {
            sql: "UPDATE siswa_portal_session SET revoked_at = datetime('now'), revoked_reason = 'status_nonaktif' WHERE id_siswa = ? AND revoked_at IS NULL;",
            args: [item.id_siswa],
          },
          {
            sql: "UPDATE wali_session SET revoked_at = datetime('now'), revoked_reason = 'status_nonaktif' WHERE id_siswa = ? AND revoked_at IS NULL;",
            args: [item.id_siswa],
          },
          {
            sql: "UPDATE wali_otp SET status = 'Dibatalkan' WHERE subjek_id = ? AND status = 'Menunggu';",
            args: [item.id_siswa],
          },
        );
      }
    }
  }

  if (input.aktifkan_tahun_tujuan) {
    statements.push(
      {
        sql: "UPDATE akademik_tahun_ajaran SET is_aktif = 1, updated_at = datetime('now') WHERE id_tahun_ajaran = ?;",
        args: [input.id_tahun_tujuan],
      },
      {
        sql: "UPDATE akademik_tahun_ajaran SET is_aktif = 0 WHERE id_tahun_ajaran <> ? AND is_aktif = 1;",
        args: [input.id_tahun_tujuan],
      },
    );
  }

  const ringkasan: RingkasanBatch = hitungRingkasanBatch(input.items);
  statements.push(
    {
      sql: `INSERT INTO akademik_transisi_batch (
              id_batch, mode, id_tahun_asal, id_tahun_tujuan,
              ringkasan_json, detail_snapshot_json, status,
              dieksekusi_oleh, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'Selesai', ?, datetime('now'));`,
      args: [
        input.id_batch,
        input.mode,
        input.id_tahun_asal,
        input.id_tahun_tujuan,
        JSON.stringify(ringkasan),
        JSON.stringify(snapshots),
        actorLabel(actor),
      ],
    },
    {
      sql: `INSERT INTO jejak_mutasi (table_name, entity_key, aksi, nilai_lama, dicatat_pada)
            VALUES ('akademik_transisi_batch', ?, 'UPDATE', ?, datetime('now'));`,
      args: [
        input.id_batch,
        JSON.stringify({
          mode: input.mode,
          id_tahun_asal: input.id_tahun_asal,
          id_tahun_tujuan: input.id_tahun_tujuan,
          dieksekusi_oleh: actorLabel(actor),
          ringkasan,
        }),
      ],
    },
  );

  await db.batch(statements, "write");

  return {
    sukses: true,
    idempotent: false,
    id_batch: input.id_batch,
    status: "Selesai",
    ringkasan,
  };
}

export async function rollbackAcademicTransition(
  rawInput: unknown,
  actor: TransitionActor,
) {
  await ensureDbInitialized();
  const parsed = RollbackTransitionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApiRequestError(
      parsed.error.issues[0]?.message ||
        "Data pembatalan transisi tidak valid.",
      400,
    );
  }
  const input: RollbackTransitionInput = parsed.data;

  const frasaWajib = bangunFrasaBatal(input.id_batch);
  if (input.konfirmasi_frasa.trim().toUpperCase() !== frasaWajib) {
    throw new ApiRequestError(
      `Frasa konfirmasi batal tidak cocok. Ketik persis: ${frasaWajib}`,
      400,
    );
  }

  await verifyTransitionReauth(actor, input.reauth_password, input.reauth_totp);

  const batchRes = await db.execute({
    sql: `SELECT id_batch, id_tahun_asal, id_tahun_tujuan, status, created_at, detail_snapshot_json
          FROM akademik_transisi_batch
          WHERE id_batch = ?
          LIMIT 1;`,
    args: [input.id_batch],
  });
  const batch = toRecord(batchRes.rows[0]);
  if (!batch.id_batch) {
    throw new ApiRequestError("Batch transisi tidak ditemukan.", 404);
  }
  if (String(batch.status) !== "Selesai") {
    throw new ApiRequestError("Batch transisi ini sudah dibatalkan.", 409);
  }

  const idTahunAsal = String(batch.id_tahun_asal);
  const idTahunTujuan = String(batch.id_tahun_tujuan);
  const createdAt = String(batch.created_at);
  const snapshots = JSON.parse(
    String(batch.detail_snapshot_json ?? "[]"),
  ) as SnapshotSiswaBefore[];

  // Safety guard: reject rollback if new operational data exists in target year
  const [presensiRes, nilaiRes, raporRes, legerRes, tagihanRes] =
    await Promise.all([
      db.execute({
        sql: "SELECT COUNT(*) AS n FROM presensi_mapel WHERE id_tahun_ajaran = ? AND created_at >= ?;",
        args: [idTahunTujuan, createdAt],
      }),
      db.execute({
        sql: "SELECT COUNT(*) AS n FROM nilai_penilaian WHERE id_tahun_ajaran = ? AND created_at >= ?;",
        args: [idTahunTujuan, createdAt],
      }),
      db.execute({
        sql: "SELECT COUNT(*) AS n FROM rapor_snapshot WHERE id_tahun_ajaran = ?;",
        args: [idTahunTujuan],
      }),
      db.execute({
        sql: "SELECT COUNT(*) AS n FROM leger_kehadiran WHERE id_tahun_ajaran = ?;",
        args: [idTahunTujuan],
      }),
      db.execute({
        sql: "SELECT COUNT(*) AS n FROM keu_tagihan WHERE created_at > ?;",
        args: [createdAt],
      }),
    ]);

  const blockers: string[] = [];
  if (Number(presensiRes.rows[0]?.n ?? 0) > 0) blockers.push("presensi kelas");
  if (Number(nilaiRes.rows[0]?.n ?? 0) > 0) blockers.push("penilaian");
  if (Number(raporRes.rows[0]?.n ?? 0) > 0) blockers.push("rapor");
  if (Number(legerRes.rows[0]?.n ?? 0) > 0) blockers.push("leger kehadiran");
  if (Number(tagihanRes.rows[0]?.n ?? 0) > 0) blockers.push("tagihan baru");

  if (blockers.length > 0) {
    throw new ApiRequestError(
      `Transisi tidak dapat dibatalkan karena sudah ada data baru: ${blockers.join(", ")}.`,
      409,
    );
  }

  const statements: { sql: string; args: (string | number | null)[] }[] = [
    {
      sql: "DELETE FROM siswa_riwayat_rombel WHERE id_tahun_ajaran = ? AND id_batch_transisi = ?;",
      args: [idTahunTujuan, input.id_batch],
    },
  ];

  for (const snap of snapshots) {
    statements.push(
      {
        sql: "UPDATE siswa_data SET id_rombel = ?, status = ?, updated_at = datetime('now') WHERE id_siswa = ?;",
        args: [snap.id_rombel, snap.status, snap.id_siswa],
      },
      {
        sql: "UPDATE master_data SET divisi = ?, status_aktif = ?, tanggal_selesai_aktif = ? WHERE id_unik = ?;",
        args: [
          snap.master_divisi,
          snap.master_status_aktif,
          snap.master_tanggal_selesai_aktif,
          snap.id_siswa,
        ],
      },
    );

    if (snap.active_keringanan_ids.length > 0) {
      const ph = snap.active_keringanan_ids.map(() => "?").join(", ");
      statements.push({
        sql: `UPDATE keu_keringanan SET is_aktif = 1, updated_at = datetime('now') WHERE id_keringanan IN (${ph});`,
        args: snap.active_keringanan_ids,
      });
    }

    if (snap.riwayat_asal.exists) {
      statements.push({
        sql: `UPDATE siswa_riwayat_rombel
              SET id_rombel = ?, nama_rombel_snapshot = ?, tingkat = ?,
                  status_akhir = ?, tanggal_mulai = ?, tanggal_selesai = ?,
                  alasan = ?, id_batch_transisi = ?, updated_at = datetime('now')
              WHERE id_riwayat = ?;`,
        args: [
          snap.riwayat_asal.id_rombel,
          snap.riwayat_asal.nama_rombel_snapshot,
          snap.riwayat_asal.tingkat,
          snap.riwayat_asal.status_akhir,
          snap.riwayat_asal.tanggal_mulai,
          snap.riwayat_asal.tanggal_selesai,
          snap.riwayat_asal.alasan,
          snap.riwayat_asal.id_batch_transisi,
          snap.riwayat_asal.id_riwayat,
        ],
      });
    } else {
      statements.push({
        sql: "DELETE FROM siswa_riwayat_rombel WHERE id_riwayat = ? AND id_batch_transisi = ?;",
        args: [snap.riwayat_asal.id_riwayat, input.id_batch],
      });
    }
  }

  statements.push(
    {
      sql: `UPDATE akademik_transisi_batch
            SET status = 'Dibatalkan',
                dibatalkan_oleh = ?,
                dibatalkan_at = datetime('now'),
                alasan_batal = ?
            WHERE id_batch = ?;`,
      args: [actorLabel(actor), input.alasan_batal.trim(), input.id_batch],
    },
    {
      sql: `INSERT INTO jejak_mutasi (table_name, entity_key, aksi, nilai_lama, dicatat_pada)
            VALUES ('akademik_transisi_batch', ?, 'DELETE', ?, datetime('now'));`,
      args: [
        input.id_batch,
        JSON.stringify({
          id_tahun_asal: idTahunAsal,
          id_tahun_tujuan: idTahunTujuan,
          dibatalkan_oleh: actorLabel(actor),
          alasan_batal: input.alasan_batal.trim(),
        }),
      ],
    },
  );

  await db.batch(statements, "write");
  return { sukses: true, id_batch: input.id_batch, status: "Dibatalkan" };
}

export async function getTransitionBatches(limit = 50) {
  await ensureDbInitialized();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const res = await db.execute({
    sql: `SELECT b.id_batch, b.mode, b.id_tahun_asal, b.id_tahun_tujuan,
                 b.ringkasan_json, b.status, b.dieksekusi_oleh, b.created_at,
                 b.dibatalkan_oleh, b.dibatalkan_at, b.alasan_batal,
                 ta.nama_tahun AS nama_tahun_asal, ta.semester AS semester_asal,
                 tt.nama_tahun AS nama_tahun_tujuan, tt.semester AS semester_tujuan
          FROM akademik_transisi_batch b
          LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = b.id_tahun_asal
          LEFT JOIN akademik_tahun_ajaran tt ON tt.id_tahun_ajaran = b.id_tahun_tujuan
          ORDER BY b.created_at DESC, b.id_batch DESC
          LIMIT ?;`,
    args: [safeLimit],
  });
  return res.rows.map((raw) => {
    const rec = toRecord(raw);
    return {
      ...rec,
      ringkasan: JSON.parse(String(rec.ringkasan_json ?? "{}")),
    };
  });
}

export async function getStudentClassHistory(idSiswa: string) {
  await ensureDbInitialized();
  const cleanId = idSiswa.trim();
  if (!cleanId) return [];
  const res = await db.execute({
    sql: `SELECT rw.id_riwayat, rw.id_siswa, rw.id_tahun_ajaran, rw.id_rombel,
                 rw.nama_rombel_snapshot, rw.tingkat, rw.status_akhir,
                 rw.tanggal_mulai, rw.tanggal_selesai, rw.alasan,
                 rw.id_batch_transisi, rw.created_at, rw.updated_at,
                 ta.nama_tahun, ta.semester, ta.is_aktif AS tahun_aktif
          FROM siswa_riwayat_rombel rw
          LEFT JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = rw.id_tahun_ajaran
          WHERE rw.id_siswa = ?
          ORDER BY COALESCE(ta.tanggal_mulai, rw.tanggal_mulai, rw.created_at) DESC, rw.id_riwayat DESC
          LIMIT 50;`,
    args: [cleanId],
  });
  return res.rows;
}
