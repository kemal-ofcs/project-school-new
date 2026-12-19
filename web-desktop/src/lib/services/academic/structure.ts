import "server-only";

import { db, ensureDbInitialized } from "@/lib/db";
import { ApiRequestError } from "@/lib/server/http/api-response";
import {
  turunkanFaseDariTingkat,
  validateFaseRombel,
  validateJenjangUnit,
  validateKodeMapelDapodik,
  validateNamaMapelDapodik,
  validateUrutanCetakRapor,
} from "@/lib/validations/jenjang";
import { ringkasSpesialisasiMapel } from "@/lib/validations/penugasan-guru";
import {
  cleanRombelName,
  MAX_KAPASITAS_ROMBEL,
  MAX_NAMA_ROMBEL_LEN,
  MAX_ROMBEL_BATCH,
  MIN_KAPASITAS_ROMBEL,
  rombelNameKey,
} from "@/lib/validations/rombel";
import {
  ACADEMIC_USAGE,
  assertAcademicUnused,
  assertUniqueValue,
} from "./shared";

/**
 * Struktur akademik: tahun ajaran, unit, jurusan, rombel, mata pelajaran, dan penugasan guru.
 *
 * Dipecah dari `services/academic.ts` yang tumbuh sampai 1.434 baris berisi
 * sepuluh entitas. Jalur impornya TIDAK berubah — `@/lib/services/academic`
 * kini sebuah direktori dengan `index.ts` sebagai barelnya, sehingga 22 route
 * handler yang mengimpornya tidak perlu disentuh sama sekali.
 */

// ── 1. Tahun Ajaran ─────────────────────────────────────────────────────────

export async function getAcademicYears() {
  await ensureDbInitialized();
  const res = await db.execute(`
    SELECT id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai,
           is_aktif, created_at, updated_at
    FROM akademik_tahun_ajaran
    ORDER BY tanggal_mulai DESC;
  `);
  return res.rows;
}

export async function saveAcademicYear(draft: {
  id_tahun_ajaran?: string;
  nama_tahun: string;
  semester: "Ganjil" | "Genap";
  tanggal_mulai: string;
  tanggal_selesai: string;
  is_aktif?: number;
}) {
  await ensureDbInitialized();
  const id =
    draft.id_tahun_ajaran || `ta_${crypto.randomUUID().replace(/-/g, "")}`;
  const isAktif = draft.is_aktif ? 1 : 0;

  // Satu batch "write": penonaktifan tahun lain dan penyimpanan tahun ini harus
  // berhasil atau gagal bersama — kegagalan di antaranya meninggalkan sekolah
  // TANPA satu pun tahun ajaran aktif.
  const statements = [
    {
      sql: `
      INSERT INTO akademik_tahun_ajaran (
        id_tahun_ajaran, nama_tahun, semester, tanggal_mulai, tanggal_selesai,
        is_aktif, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      ON CONFLICT(id_tahun_ajaran) DO UPDATE SET
        nama_tahun = excluded.nama_tahun,
        semester = excluded.semester,
        tanggal_mulai = excluded.tanggal_mulai,
        tanggal_selesai = excluded.tanggal_selesai,
        is_aktif = excluded.is_aktif,
        updated_at = excluded.updated_at;
    `,
      args: [
        id,
        draft.nama_tahun,
        draft.semester,
        draft.tanggal_mulai,
        draft.tanggal_selesai,
        isAktif,
      ] as (string | number)[],
    },
  ];

  // Menonaktifkan SESUDAH menyimpan, dan hanya yang lain — urutan ini membuat
  // hasilnya sama dengan yang ditegakkan handler sinkronisasi di `turso.rs`.
  if (isAktif === 1) {
    statements.push({
      sql: "UPDATE akademik_tahun_ajaran SET is_aktif = 0 WHERE id_tahun_ajaran <> ? AND is_aktif = 1;",
      args: [id],
    });
  }

  await db.batch(statements, "write");

  return { sukses: true, id_tahun_ajaran: id };
}

export async function deleteAcademicYear(id: string) {
  await ensureDbInitialized();
  const aktif = await db.execute({
    sql: "SELECT COUNT(*) AS n FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ? AND is_aktif = 1;",
    args: [id],
  });
  if (Number(aktif.rows[0]?.n ?? 0) > 0) {
    throw new ApiRequestError(
      "Tahun ajaran aktif tidak dapat dihapus. Aktifkan tahun ajaran lain lebih dulu.",
      409,
    );
  }
  await assertAcademicUnused(
    "Tahun ajaran",
    ACADEMIC_USAGE.year,
    id,
    "Hapus atau pindahkan data yang memakainya lebih dulu.",
  );
  await db.execute({
    sql: "DELETE FROM akademik_tahun_ajaran WHERE id_tahun_ajaran = ?;",
    args: [id],
  });
  return { sukses: true };
}

export async function setActiveAcademicYear(id: string) {
  await ensureDbInitialized();
  await db.batch(
    [
      {
        sql: "UPDATE akademik_tahun_ajaran SET is_aktif = 1, updated_at = datetime('now') WHERE id_tahun_ajaran = ?;",
        args: [id],
      },
      {
        sql: "UPDATE akademik_tahun_ajaran SET is_aktif = 0 WHERE id_tahun_ajaran <> ? AND is_aktif = 1;",
        args: [id],
      },
    ],
    "write",
  );
  return { sukses: true };
}

// ── 1b. Unit satuan pendidikan ──────────────────────────────────────────────
//
// Dipakai sebagai dropdown di formulir peserta didik, guru/PTK, dan karyawan.
// `master_data.unit` menyimpan NAMA unit, bukan `id_unit`, supaya nilainya
// berarti sama di setiap perangkat; karena itu mengganti nama sebuah unit ikut
// memindahkan personil yang memakainya, dan itu dikerjakan dalam satu batch.

export async function getAcademicUnits() {
  await ensureDbInitialized();
  const res = await db.execute(`
    SELECT id_unit, nama_unit, keterangan, urutan, status_aktif, jenjang
    FROM akademik_unit
    ORDER BY urutan ASC, nama_unit ASC;
  `);
  return res.rows;
}

export async function saveAcademicUnit(draft: {
  id_unit?: string;
  nama_unit: string;
  keterangan?: string | null;
  urutan?: number;
  status_aktif?: number;
  jenjang?: string | null;
}) {
  await ensureDbInitialized();
  const nama = draft.nama_unit?.trim() ?? "";
  if (!nama) {
    throw new ApiRequestError("Nama unit wajib diisi.", 400);
  }
  const jenjangRes = validateJenjangUnit(draft.jenjang ?? null);
  if (!jenjangRes.ok) {
    throw new ApiRequestError(jenjangRes.error, 400);
  }
  const id = draft.id_unit || `unt_${crypto.randomUUID().replace(/-/g, "")}`;
  await assertUniqueValue({
    table: "akademik_unit",
    column: "nama_unit",
    idColumn: "id_unit",
    value: nama,
    exceptId: id,
    message: "Nama unit ini sudah terdaftar.",
  });

  // Nama lama dibaca SEBELUM ditimpa: bila berubah, personil yang memakainya
  // ikut dipindahkan. Tanpa ini, mengganti "SMP" menjadi "SMP Islam" akan
  // meninggalkan setiap siswa menunjuk unit yang tidak ada lagi.
  const lama = await db.execute({
    sql: "SELECT nama_unit FROM akademik_unit WHERE id_unit = ?;",
    args: [id],
  });
  const namaLama = lama.rows[0]?.nama_unit
    ? String(lama.rows[0].nama_unit)
    : null;

  const now = new Date().toISOString();
  const statements = [
    {
      sql: `
        INSERT INTO akademik_unit (
          id_unit, nama_unit, keterangan, urutan, status_aktif, jenjang, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id_unit) DO UPDATE SET
          nama_unit = excluded.nama_unit,
          keterangan = excluded.keterangan,
          urutan = excluded.urutan,
          status_aktif = excluded.status_aktif,
          jenjang = excluded.jenjang,
          updated_at = excluded.updated_at;
      `,
      args: [
        id,
        nama,
        draft.keterangan || null,
        draft.urutan ?? 0,
        draft.status_aktif ?? 1,
        jenjangRes.value,
        now,
        now,
      ],
    },
  ];
  if (namaLama && namaLama !== nama) {
    statements.push({
      sql: "UPDATE master_data SET unit = ? WHERE unit = ?;",
      args: [nama, namaLama],
    });
  }
  await db.batch(statements, "write");

  return { sukses: true, id_unit: id };
}

export async function deleteAcademicUnit(id: string) {
  await ensureDbInitialized();
  const row = await db.execute({
    sql: "SELECT nama_unit FROM akademik_unit WHERE id_unit = ?;",
    args: [id],
  });
  const nama = row.rows[0]?.nama_unit ? String(row.rows[0].nama_unit) : null;
  if (nama) {
    await assertAcademicUnused(
      "Unit",
      ACADEMIC_USAGE.unit,
      nama,
      "Pindahkan personilnya ke unit lain, atau nonaktifkan unit ini saja.",
    );
  }
  await db.execute({
    sql: "DELETE FROM akademik_unit WHERE id_unit = ?;",
    args: [id],
  });
  return { sukses: true };
}

type DbExecutor = Pick<typeof db, "execute" | "batch">;

/** Unit yang dirujuk mapel/rombel (v60) wajib ada; kosong menjadi `null`. */
async function assertUnitExists(
  raw: string | null | undefined,
  executor: DbExecutor = db,
) {
  const idUnit = String(raw ?? "").trim() || null;
  if (!idUnit) return null;
  const unit = await executor.execute({
    sql: "SELECT 1 FROM akademik_unit WHERE id_unit = ? LIMIT 1;",
    args: [idUnit],
  });
  if (unit.rows.length === 0) {
    throw new ApiRequestError(
      "Unit tidak ditemukan. Muat ulang daftar unit.",
      400,
    );
  }
  return idUnit;
}

// ── 2. Jurusan ──────────────────────────────────────────────────────────────

export async function getAcademicDepartments() {
  await ensureDbInitialized();
  const res = await db.execute(`
    SELECT j.id_jurusan, j.kode_jurusan, j.nama_jurusan, j.deskripsi, j.is_aktif,
           j.id_unit, u.nama_unit
    FROM akademik_jurusan j
    LEFT JOIN akademik_unit u ON u.id_unit = j.id_unit
    ORDER BY j.kode_jurusan ASC;
  `);
  return res.rows;
}

export async function saveAcademicDepartment(draft: {
  id_jurusan?: string;
  kode_jurusan: string;
  nama_jurusan: string;
  deskripsi?: string | null;
  is_aktif?: number;
  id_unit?: string | null;
}) {
  await ensureDbInitialized();
  const id = draft.id_jurusan || `jur_${crypto.randomUUID().replace(/-/g, "")}`;
  // Unit pemilik jurusan (v58); kosong = berlaku di semua unit.
  const idUnit = String(draft.id_unit ?? "").trim() || null;
  if (idUnit) {
    const unit = await db.execute({
      sql: "SELECT 1 FROM akademik_unit WHERE id_unit = ? LIMIT 1;",
      args: [idUnit],
    });
    if (unit.rows.length === 0) {
      throw new ApiRequestError(
        "Unit jurusan tidak ditemukan. Muat ulang daftar unit.",
        400,
      );
    }
  }
  await assertUniqueValue({
    table: "akademik_jurusan",
    column: "kode_jurusan",
    idColumn: "id_jurusan",
    value: draft.kode_jurusan,
    exceptId: id,
    message: "Kode jurusan sudah dipakai program keahlian lain.",
  });
  const isAktif = draft.is_aktif !== undefined ? draft.is_aktif : 1;

  await db.execute({
    sql: `
      INSERT INTO akademik_jurusan (id_jurusan, kode_jurusan, nama_jurusan, deskripsi, is_aktif, id_unit)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id_jurusan) DO UPDATE SET
        kode_jurusan = excluded.kode_jurusan,
        nama_jurusan = excluded.nama_jurusan,
        deskripsi = excluded.deskripsi,
        is_aktif = excluded.is_aktif,
        id_unit = excluded.id_unit;
    `,
    args: [
      id,
      draft.kode_jurusan,
      draft.nama_jurusan,
      draft.deskripsi || null,
      isAktif,
      idUnit,
    ],
  });

  return { sukses: true, id_jurusan: id };
}

export async function deleteAcademicDepartment(id: string) {
  await ensureDbInitialized();
  await assertAcademicUnused(
    "Jurusan",
    ACADEMIC_USAGE.department,
    id,
    "Nonaktifkan jurusan ini saja.",
  );
  await db.execute({
    sql: "DELETE FROM akademik_jurusan WHERE id_jurusan = ?;",
    args: [id],
  });
  return { sukses: true };
}

// ── 3. Rombel (Kelas) ───────────────────────────────────────────────────────

export async function getAcademicClasses(id_tahun_ajaran?: string | null) {
  await ensureDbInitialized();
  const sql = `
    SELECT r.id_rombel, r.id_tahun_ajaran, r.tingkat, r.id_jurusan, r.nama_rombel,
           r.id_wali_kelas, r.kapasitas, r.ruang_kelas, r.is_aktif,
           j.nama_jurusan, j.kode_jurusan,
           w.nama AS nama_wali_kelas,
           (SELECT COUNT(*) FROM siswa_data s WHERE s.id_rombel = r.id_rombel AND s.status = 'Aktif') AS jumlah_siswa,
           r.id_unit, u.nama_unit, r.fase, u.jenjang AS jenjang_unit
    FROM akademik_rombel r
    LEFT JOIN akademik_jurusan j ON j.id_jurusan = r.id_jurusan
    LEFT JOIN master_data w ON w.id_unik = r.id_wali_kelas
    LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
    WHERE (? IS NULL OR r.id_tahun_ajaran = ?)
    ORDER BY r.tingkat ASC, r.nama_rombel ASC;
  `;
  const res = await db.execute({
    sql,
    args: [id_tahun_ajaran || null, id_tahun_ajaran || null],
  });
  return res.rows;
}

function validateRombelCapacity(raw: number | undefined): number {
  const kapasitas = raw === undefined ? 36 : Number(raw);
  if (
    !Number.isInteger(kapasitas) ||
    kapasitas < MIN_KAPASITAS_ROMBEL ||
    kapasitas > MAX_KAPASITAS_ROMBEL
  ) {
    throw new ApiRequestError(
      `Kapasitas rombel harus bilangan bulat ${MIN_KAPASITAS_ROMBEL}–${MAX_KAPASITAS_ROMBEL}.`,
      400,
    );
  }
  return kapasitas;
}

export async function saveAcademicClass(
  draft: {
    id_rombel?: string;
    id_tahun_ajaran: string;
    tingkat: number;
    id_jurusan?: string | null;
    nama_rombel: string;
    id_wali_kelas?: string | null;
    kapasitas?: number;
    ruang_kelas?: string | null;
    is_aktif?: number;
    id_unit?: string | null;
    fase?: string | null;
  },
  executor: DbExecutor = db,
) {
  if (executor === db) await ensureDbInitialized();
  const idTa = String(draft.id_tahun_ajaran ?? "").trim();
  const namaRombel = cleanRombelName(String(draft.nama_rombel ?? ""));
  if (!idTa || !namaRombel) {
    throw new ApiRequestError("Tahun ajaran dan nama rombel wajib diisi.", 400);
  }
  if (namaRombel.length > MAX_NAMA_ROMBEL_LEN) {
    throw new ApiRequestError(
      `Nama rombel maksimal ${MAX_NAMA_ROMBEL_LEN} karakter.`,
      400,
    );
  }

  const id = draft.id_rombel || `rom_${crypto.randomUUID().replace(/-/g, "")}`;
  const isAktif = draft.is_aktif !== undefined ? (draft.is_aktif ? 1 : 0) : 1;
  const kapasitas = validateRombelCapacity(draft.kapasitas);
  // Unit rombel (v60); kosong = belum diatur, memakai pengaturan sekolah.
  const idUnit = await assertUnitExists(draft.id_unit, executor);

  const faseRes = validateFaseRombel(draft.fase ?? null);
  if (!faseRes.ok) {
    throw new ApiRequestError(faseRes.error, 400);
  }
  let fase = faseRes.value;
  if (!fase && idUnit) {
    const unitRow = await executor.execute({
      sql: "SELECT jenjang FROM akademik_unit WHERE id_unit = ? LIMIT 1;",
      args: [idUnit],
    });
    const jenjang = unitRow.rows[0]?.jenjang
      ? String(unitRow.rows[0].jenjang)
      : null;
    fase = turunkanFaseDariTingkat(jenjang, draft.tingkat);
  }

  const existing = await executor.execute({
    sql: `SELECT nama_rombel FROM akademik_rombel
          WHERE id_tahun_ajaran = ? AND id_rombel <> ?;`,
    args: [idTa, id],
  });
  const targetKey = rombelNameKey(namaRombel);
  const bentrok = existing.rows.some(
    (row) => rombelNameKey(String(row.nama_rombel ?? "")) === targetKey,
  );
  if (bentrok) {
    throw new ApiRequestError(
      `Rombel "${namaRombel}" sudah ada pada tahun ajaran ini.`,
      409,
    );
  }

  await executor.execute({
    sql: `
      INSERT INTO akademik_rombel (
        id_rombel, id_tahun_ajaran, tingkat, id_jurusan, nama_rombel,
        id_wali_kelas, kapasitas, ruang_kelas, is_aktif, id_unit, fase
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id_rombel) DO UPDATE SET
        id_tahun_ajaran = excluded.id_tahun_ajaran,
        tingkat = excluded.tingkat,
        id_jurusan = excluded.id_jurusan,
        nama_rombel = excluded.nama_rombel,
        id_wali_kelas = excluded.id_wali_kelas,
        kapasitas = excluded.kapasitas,
        ruang_kelas = excluded.ruang_kelas,
        is_aktif = excluded.is_aktif,
        id_unit = excluded.id_unit,
        fase = excluded.fase;
    `,
    args: [
      id,
      idTa,
      draft.tingkat,
      draft.id_jurusan || null,
      namaRombel,
      draft.id_wali_kelas || null,
      kapasitas,
      draft.ruang_kelas || null,
      isAktif,
      idUnit,
      fase,
    ],
  });

  return { sukses: true, id_rombel: id };
}

export async function saveAcademicClassesBatch(
  drafts: Array<{
    id_tahun_ajaran: string;
    tingkat: number;
    id_jurusan?: string | null;
    nama_rombel: string;
    id_wali_kelas?: string | null;
    kapasitas?: number;
    ruang_kelas?: string | null;
    is_aktif?: number;
    id_unit?: string | null;
    fase?: string | null;
  }>,
  executor: DbExecutor = db,
) {
  if (executor === db) await ensureDbInitialized();
  if (!Array.isArray(drafts) || drafts.length === 0) {
    throw new ApiRequestError("Minimal satu rombel wajib disertakan.", 400);
  }
  if (drafts.length > MAX_ROMBEL_BATCH) {
    throw new ApiRequestError(
      `Maksimal ${MAX_ROMBEL_BATCH} rombel dalam sekali simpan.`,
      400,
    );
  }

  const unitCache = new Map<string, string | null>();
  const jenjangCache = new Map<string, string | null>();
  const normalized: Array<{
    idTa: string;
    tingkat: number;
    idJurusan: string | null;
    namaRombel: string;
    key: string;
    idWaliKelas: string | null;
    kapasitas: number;
    ruangKelas: string | null;
    isAktif: number;
    idUnit: string | null;
    fase: string | null;
  }> = [];

  for (const draft of drafts) {
    const idTa = String(draft.id_tahun_ajaran ?? "").trim();
    const namaRombel = cleanRombelName(String(draft.nama_rombel ?? ""));
    if (!idTa || !namaRombel) {
      throw new ApiRequestError(
        "Tahun ajaran dan nama rombel wajib diisi.",
        400,
      );
    }
    if (namaRombel.length > MAX_NAMA_ROMBEL_LEN) {
      throw new ApiRequestError(
        `Nama rombel maksimal ${MAX_NAMA_ROMBEL_LEN} karakter.`,
        400,
      );
    }
    const kapasitas = validateRombelCapacity(draft.kapasitas);
    const rawUnit = String(draft.id_unit ?? "").trim();
    let idUnit: string | null = null;
    if (rawUnit) {
      if (!unitCache.has(rawUnit)) {
        unitCache.set(rawUnit, await assertUnitExists(rawUnit, executor));
      }
      idUnit = unitCache.get(rawUnit) ?? null;
    }
    const faseRes = validateFaseRombel(draft.fase ?? null);
    if (!faseRes.ok) {
      throw new ApiRequestError(faseRes.error, 400);
    }
    let fase = faseRes.value;
    if (!fase && idUnit) {
      if (!jenjangCache.has(idUnit)) {
        const unitRow = await executor.execute({
          sql: "SELECT jenjang FROM akademik_unit WHERE id_unit = ? LIMIT 1;",
          args: [idUnit],
        });
        jenjangCache.set(
          idUnit,
          unitRow.rows[0]?.jenjang ? String(unitRow.rows[0].jenjang) : null,
        );
      }
      fase = turunkanFaseDariTingkat(
        jenjangCache.get(idUnit) ?? null,
        draft.tingkat,
      );
    }
    normalized.push({
      idTa,
      tingkat: draft.tingkat,
      idJurusan: String(draft.id_jurusan ?? "").trim() || null,
      namaRombel,
      key: rombelNameKey(namaRombel),
      idWaliKelas: String(draft.id_wali_kelas ?? "").trim() || null,
      kapasitas,
      ruangKelas: String(draft.ruang_kelas ?? "").trim() || null,
      isAktif: draft.is_aktif !== undefined ? (draft.is_aktif ? 1 : 0) : 1,
      idUnit,
      fase,
    });
  }

  const existingByTa = new Map<string, Set<string>>();
  for (const item of normalized) {
    if (existingByTa.has(item.idTa)) continue;
    const rows = await executor.execute({
      sql: "SELECT nama_rombel FROM akademik_rombel WHERE id_tahun_ajaran = ?;",
      args: [item.idTa],
    });
    const keys = new Set<string>();
    for (const row of rows.rows) {
      keys.add(rombelNameKey(String(row.nama_rombel ?? "")));
    }
    existingByTa.set(item.idTa, keys);
  }

  const statements: Array<{ sql: string; args: (string | number | null)[] }> =
    [];
  const ids: string[] = [];
  const namaDilewati: string[] = [];

  for (const item of normalized) {
    const keys = existingByTa.get(item.idTa);
    if (keys?.has(item.key)) {
      namaDilewati.push(item.namaRombel);
      continue;
    }
    keys?.add(item.key);
    const id = `rom_${crypto.randomUUID().replace(/-/g, "")}`;
    ids.push(id);
    statements.push({
      sql: `
        INSERT INTO akademik_rombel (
          id_rombel, id_tahun_ajaran, tingkat, id_jurusan, nama_rombel,
          id_wali_kelas, kapasitas, ruang_kelas, is_aktif, id_unit, fase
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
      `,
      args: [
        id,
        item.idTa,
        item.tingkat,
        item.idJurusan,
        item.namaRombel,
        item.idWaliKelas,
        item.kapasitas,
        item.ruangKelas,
        item.isAktif,
        item.idUnit,
        item.fase,
      ],
    });
  }

  if (statements.length > 0) {
    await executor.batch(statements, "write");
  }

  return {
    sukses: true,
    dibuat: ids.length,
    dilewati: namaDilewati.length,
    ids,
    nama_dilewati: namaDilewati,
  };
}

export async function deleteAcademicClass(id: string) {
  await ensureDbInitialized();
  await assertAcademicUnused(
    "Rombel",
    ACADEMIC_USAGE.class,
    id,
    "Nonaktifkan rombel ini saja.",
  );
  await db.execute({
    sql: "DELETE FROM akademik_rombel WHERE id_rombel = ?;",
    args: [id],
  });
  return { sukses: true };
}

// ── 4. Mata Pelajaran (Mapel) ───────────────────────────────────────────────

export async function getAcademicSubjects() {
  await ensureDbInitialized();
  const res = await db.execute(`
    SELECT m.id_mapel, m.kode_mapel, m.nama_mapel, m.tingkat, m.kelompok,
           m.beban_jam, m.kkm, m.is_aktif, m.id_unit, u.nama_unit,
           m.kode_mapel_dapodik, m.nama_mapel_dapodik, m.urutan_cetak_rapor, u.jenjang AS jenjang_unit
    FROM akademik_mapel m
    LEFT JOIN akademik_unit u ON u.id_unit = m.id_unit
    ORDER BY m.urutan_cetak_rapor ASC, m.kode_mapel ASC;
  `);
  return res.rows;
}

export async function saveAcademicSubject(draft: {
  id_mapel?: string;
  kode_mapel: string;
  nama_mapel: string;
  tingkat?: number | null;
  kelompok?: "Wajib" | "Peminatan" | "Muatan Lokal" | "Kejuruan";
  beban_jam?: number;
  kkm?: number;
  is_aktif?: number;
  id_unit?: string | null;
  kode_mapel_dapodik?: string | null;
  nama_mapel_dapodik?: string | null;
  urutan_cetak_rapor?: number;
}) {
  await ensureDbInitialized();
  const dapodikRes = validateKodeMapelDapodik(draft.kode_mapel_dapodik ?? null);
  if (!dapodikRes.ok) {
    throw new ApiRequestError(dapodikRes.error, 400);
  }
  const namaDapodikRes = validateNamaMapelDapodik(
    draft.nama_mapel_dapodik ?? null,
  );
  if (!namaDapodikRes.ok) {
    throw new ApiRequestError(namaDapodikRes.error, 400);
  }
  const urutanRaporRes = validateUrutanCetakRapor(
    draft.urutan_cetak_rapor ?? 0,
  );
  if (!urutanRaporRes.ok) {
    throw new ApiRequestError(urutanRaporRes.error, 400);
  }
  const id = draft.id_mapel || `map_${crypto.randomUUID().replace(/-/g, "")}`;
  // Unit mapel (v60); kosong = berlaku di semua unit.
  const idUnit = await assertUnitExists(draft.id_unit);
  // Kode unik PER UNIT: "IND" boleh ada di SMP dan SMK. Mapel "Semua unit"
  // bertabrakan dengan unit mana pun. Cerminan `save_academic_subject`.
  if (String(draft.kode_mapel ?? "").trim()) {
    const bentrok = await db.execute({
      sql: `SELECT 1 FROM akademik_mapel
            WHERE LOWER(TRIM(kode_mapel)) = LOWER(TRIM(?)) AND id_mapel <> ?
              AND (NULLIF(TRIM(id_unit), '') IS NULL OR ? IS NULL OR id_unit = ?)
            LIMIT 1;`,
      args: [draft.kode_mapel, id, idUnit, idUnit],
    });
    if (bentrok.rows.length > 0) {
      throw new ApiRequestError(
        "Kode mata pelajaran sudah dipakai mapel lain di unit yang sama.",
        409,
      );
    }
  }
  const kelompok = draft.kelompok || "Wajib";
  const beban = draft.beban_jam || 2;
  const kkm = draft.kkm || 75;
  const isAktif = draft.is_aktif !== undefined ? draft.is_aktif : 1;

  await db.execute({
    sql: `
      INSERT INTO akademik_mapel (
        id_mapel, kode_mapel, nama_mapel, tingkat, kelompok, beban_jam, kkm, is_aktif, id_unit,
        kode_mapel_dapodik, nama_mapel_dapodik, urutan_cetak_rapor
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id_mapel) DO UPDATE SET
        kode_mapel = excluded.kode_mapel,
        nama_mapel = excluded.nama_mapel,
        tingkat = excluded.tingkat,
        kelompok = excluded.kelompok,
        beban_jam = excluded.beban_jam,
        kkm = excluded.kkm,
        is_aktif = excluded.is_aktif,
        id_unit = excluded.id_unit,
        kode_mapel_dapodik = excluded.kode_mapel_dapodik,
        nama_mapel_dapodik = excluded.nama_mapel_dapodik,
        urutan_cetak_rapor = excluded.urutan_cetak_rapor;
    `,
    args: [
      id,
      draft.kode_mapel,
      draft.nama_mapel,
      draft.tingkat || null,
      kelompok,
      beban,
      kkm,
      isAktif,
      idUnit,
      dapodikRes.value,
      namaDapodikRes.value,
      urutanRaporRes.value,
    ],
  });

  return { sukses: true, id_mapel: id };
}

export async function deleteAcademicSubject(id: string) {
  await ensureDbInitialized();
  await assertAcademicUnused(
    "Mata pelajaran",
    ACADEMIC_USAGE.subject,
    id,
    "Nonaktifkan mata pelajaran ini saja.",
  );
  await db.execute({
    sql: "DELETE FROM akademik_mapel WHERE id_mapel = ?;",
    args: [id],
  });
  return { sukses: true };
}

// ── 5. Penugasan Guru Mapel (Akademik Guru Mapel) ───────────────────────────

export async function getAcademicAssignments(id_rombel?: string | null) {
  await ensureDbInitialized();
  const sql = `
    SELECT gm.id_penugasan, gm.id_tahun_ajaran, gm.id_rombel, gm.id_mapel, gm.id_guru,
           m.nama_mapel, m.kode_mapel, m.kelompok, m.beban_jam,
           r.nama_rombel, r.tingkat,
           g.nip, g.gelar,
           p.nama AS nama_guru
    FROM akademik_guru_mapel gm
    JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel
    JOIN akademik_rombel r ON r.id_rombel = gm.id_rombel
    LEFT JOIN guru_data g ON g.id_guru = gm.id_guru
    LEFT JOIN master_data p ON p.id_unik = gm.id_guru
    WHERE (? IS NULL OR gm.id_rombel = ?)
    ORDER BY r.tingkat ASC, r.nama_rombel ASC, m.nama_mapel ASC;
  `;
  const res = await db.execute({
    sql,
    args: [id_rombel || null, id_rombel || null],
  });
  return res.rows;
}

async function syncTeacherSpecializationFromAssignments(idGuru: string) {
  const guru = idGuru.trim();
  if (!guru) return;
  const cek = await db.execute({
    sql: "SELECT spesialisasi_mapel FROM guru_data WHERE id_guru = ? LIMIT 1;",
    args: [guru],
  });
  if (cek.rows.length === 0) return;

  const mapelRows = await db.execute({
    sql: `
      SELECT DISTINCT m.nama_mapel
      FROM akademik_guru_mapel gm
      JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel
      JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = gm.id_tahun_ajaran
      WHERE gm.id_guru = ? AND ta.is_aktif = 1
      ORDER BY m.nama_mapel ASC;
    `,
    args: [guru],
  });
  if (mapelRows.rows.length === 0) return;

  const baru = ringkasSpesialisasiMapel(
    mapelRows.rows.map((r) => String(r.nama_mapel ?? "")),
  );
  if (!baru) return;
  const lama = String(cek.rows[0]?.spesialisasi_mapel ?? "");
  if (baru === lama) return;

  await db.execute({
    sql: "UPDATE guru_data SET spesialisasi_mapel = ?, updated_at = datetime('now') WHERE id_guru = ?;",
    args: [baru, guru],
  });
}

export async function saveAcademicAssignment(draft: {
  id_penugasan?: string;
  id_tahun_ajaran: string;
  id_rombel: string;
  id_mapel: string;
  id_guru: string;
}) {
  await ensureDbInitialized();
  const id =
    draft.id_penugasan || `gm_${crypto.randomUUID().replace(/-/g, "")}`;

  let guruLama = "";
  if (draft.id_penugasan) {
    const prev = await db.execute({
      sql: "SELECT id_guru FROM akademik_guru_mapel WHERE id_penugasan = ? LIMIT 1;",
      args: [id],
    });
    guruLama = String(prev.rows[0]?.id_guru ?? "").trim();
  }

  // Dulu dijaga `UNIQUE (id_tahun_ajaran, id_rombel, id_mapel)` — lihat
  // `assertUniqueValue` untuk alasan pemindahannya ke lapisan aplikasi.
  const bentrok = await db.execute({
    sql: `SELECT 1 FROM akademik_guru_mapel
          WHERE id_tahun_ajaran = ? AND id_rombel = ? AND id_mapel = ?
            AND id_penugasan <> ? LIMIT 1;`,
    args: [draft.id_tahun_ajaran, draft.id_rombel, draft.id_mapel, id],
  });
  if (bentrok.rows.length > 0) {
    throw new ApiRequestError(
      "Mata pelajaran ini sudah punya pengampu di rombel tersebut pada tahun ajaran yang sama.",
      409,
    );
  }

  await db.execute({
    sql: `
      INSERT INTO akademik_guru_mapel (id_penugasan, id_tahun_ajaran, id_rombel, id_mapel, id_guru)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id_penugasan) DO UPDATE SET
        id_tahun_ajaran = excluded.id_tahun_ajaran,
        id_rombel = excluded.id_rombel,
        id_mapel = excluded.id_mapel,
        id_guru = excluded.id_guru;
    `,
    args: [
      id,
      draft.id_tahun_ajaran,
      draft.id_rombel,
      draft.id_mapel,
      draft.id_guru,
    ],
  });

  await syncTeacherSpecializationFromAssignments(draft.id_guru);
  if (guruLama && guruLama !== draft.id_guru.trim()) {
    await syncTeacherSpecializationFromAssignments(guruLama);
  }

  return { sukses: true, id_penugasan: id };
}

export async function deleteAcademicAssignment(id: string) {
  await ensureDbInitialized();
  const prev = await db.execute({
    sql: "SELECT id_guru FROM akademik_guru_mapel WHERE id_penugasan = ? LIMIT 1;",
    args: [id],
  });
  const guruLama = String(prev.rows[0]?.id_guru ?? "").trim();

  await db.execute({
    sql: "DELETE FROM akademik_guru_mapel WHERE id_penugasan = ?;",
    args: [id],
  });

  if (guruLama) {
    await syncTeacherSpecializationFromAssignments(guruLama);
  }
  return { sukses: true };
}
