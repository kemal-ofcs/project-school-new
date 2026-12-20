import "server-only";

import { db, ensureDbInitialized } from "@/lib/db";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { periksaOrganisasi } from "@/lib/services/hris";
import {
  KELUAR_LOKAL_SQL,
  PESAN_HAPUS_GURU_KELUAR,
  statusAktifKeluar,
} from "@/lib/validations/hr-keluar";
import {
  BERKONTRAK_SQL,
  CERMIN_STATUS_SQL,
  nomorIdentitas,
} from "@/lib/validations/hris";
import {
  assertUniqueValue,
  chosenShift,
  ensureScanToken,
  normalizeWaliPhone,
} from "./shared";

/**
 * Personil akademik: guru (PTK) dan siswa, termasuk foto dan backfill kartu identitasnya.
 *
 * Dipecah dari `services/academic.ts` yang tumbuh sampai 1.434 baris berisi
 * sepuluh entitas. Jalur impornya TIDAK berubah — `@/lib/services/academic`
 * kini sebuah direktori dengan `index.ts` sebagai barelnya, sehingga 22 route
 * handler yang mengimpornya tidak perlu disentuh sama sekali.
 */

// ── 6. Guru (PTK) ───────────────────────────────────────────────────────────

export async function getTeachers() {
  await ensureDbInitialized();
  const sql = `
    SELECT g.id_guru, g.nip, g.nuptk, g.gelar, g.spesialisasi_mapel, g.status_kepegawaian,
           g.created_at, g.updated_at,
           m.kode_karyawan, m.nama, m.divisi, m.jabatan_status, m.no_hp, m.lp,
           m.status_aktif, m.id_shift, m.token_absensi, m.qr_code, m.status_qr, m.unit,
           m.email, m.id_bagian, m.id_jabatan, m.id_atasan, m.tanggal_mulai_aktif,
           ${BERKONTRAK_SQL} AS berkontrak,
           COALESCE(m.id_keluar, '') AS id_keluar,
           COALESCE(m.tanggal_selesai_aktif, '') AS tanggal_selesai_aktif
    FROM guru_data g
    JOIN master_data m ON m.id_unik = g.id_guru
    ORDER BY COALESCE(NULLIF(g.created_at, ''), '') DESC, m.nama ASC;
  `;
  const res = await db.execute(sql);
  return res.rows;
}

/**
 * Daftar guru ringkas (hanya id, nama, status aktif) untuk dropdown filter/form
 * Presensi KBM dan Jurnal Mengajar, tanpa `token_absensi`, `qr_code`, atau
 * kontak pribadi. Cermin `list_teacher_options` di `academic.rs`.
 */
export async function getTeacherOptions() {
  await ensureDbInitialized();
  const res = await db.execute(`
    SELECT g.id_guru, m.nama, m.status_aktif
    FROM guru_data g
    JOIN master_data m ON m.id_unik = g.id_guru
    ORDER BY m.nama ASC;
  `);
  return res.rows;
}

export async function saveTeacher(draft: {
  id_guru?: string;
  nama: string;
  kode_karyawan?: string;
  nip?: string | null;
  nuptk?: string | null;
  gelar?: string | null;
  spesialisasi_mapel?: string | null;
  status_kepegawaian?: string | null;
  no_hp?: string | null;
  lp?: string | null;
  id_shift?: number;
  status_aktif?: string;
  unit?: string;
  /** `undefined` = jangan ubah, "" = kosongkan. Lihat `emailPersonil`. */
  email?: string;
  /** Organisasi (v68, Q-19); kunci absen = form lama, teks tidak diubah. */
  id_bagian?: string;
  id_jabatan?: string;
  id_atasan?: string;
  /** TMT (Q-20); `undefined` = jangan ubah. */
  tanggal_mulai_aktif?: string;
  is_edit?: boolean;
}) {
  await ensureDbInitialized();
  // NUPTK 16 digit tanpa tanda baca (HRIS §19.2.3), kembar `save_teacher`.
  const nuptk = nomorIdentitas("nuptk", draft.nuptk ?? "");
  if (!nuptk.ok) throw new ApiRequestError(nuptk.galat, 400);
  const id = draft.id_guru || `ptk_${crypto.randomUUID().replace(/-/g, "")}`;
  const statusAktif = draft.status_aktif || "Aktif";
  // Cadangannya ID UTUH, bukan irisannya. `id.slice(4, 10)` dulu mengasumsikan
  // setiap ID berawalan `ptk_` buatan sistem; begitu operator mengetik ID
  // sendiri lewat formulir atau impor Excel, irisan itu mencomot enam karakter
  // acak dari tengah ID-nya. `kode_karyawan` UNIQUE, dan ID sudah primary key,
  // jadi memakainya utuh sekaligus menjamin keunikan yang tidak dijamin irisan.
  const kode = draft.kode_karyawan || draft.nip || id;

  if (draft.is_edit === false) {
    if (draft.id_guru) {
      const existing = await db.execute({
        sql: "SELECT 1 FROM master_data WHERE id_unik = ? LIMIT 1;",
        args: [draft.id_guru],
      });
      if (existing.rows.length > 0) {
        throw new ApiRequestError(
          `ID Unik '${draft.id_guru}' sudah terdaftar di sistem. Data lama tidak diubah. Gunakan ID unik lain atau kosongkan agar dibuatkan otomatis.`,
          400,
        );
      }
    }
    if (draft.kode_karyawan) {
      const existingKode = await db.execute({
        sql: "SELECT 1 FROM master_data WHERE kode_karyawan = ? LIMIT 1;",
        args: [draft.kode_karyawan],
      });
      if (existingKode.rows.length > 0) {
        throw new ApiRequestError(
          `Kode personil/karyawan '${draft.kode_karyawan}' sudah terdaftar untuk personil lain.`,
          400,
        );
      }
    }
  }
  // NIP diperiksa sendiri: bila kode personil diisi terpisah, pemeriksaan kode
  // di bawah tidak lagi menyentuh NIP, dan dua guru bisa memegang NIP yang
  // sama. Cerminan `save_teacher` di `academic.rs`.
  await assertUniqueValue({
    table: "guru_data",
    column: "nip",
    idColumn: "id_guru",
    value: draft.nip,
    exceptId: id,
    message: "NIP sudah dipakai guru lain.",
  });
  // `master_data.kode_karyawan` MASIH UNIQUE (skema lama, tidak diubah).
  await assertUniqueValue({
    table: "master_data",
    column: "kode_karyawan",
    idColumn: "id_unik",
    value: kode,
    exceptId: id,
    message: "Kode personil/NIP ini sudah dipakai orang lain di data induk.",
  });
  const idShift = await chosenShift(draft.id_shift);
  const { token, qrCode } = await ensureScanToken(id);
  // Cermin `save_teacher`: tanpa pilihan, guru baru 'Tenaga Pengajar'/'Guru'
  // dan guru lama mempertahankan teksnya.
  const orgForm = draft.id_bagian !== undefined;
  const org = await periksaOrganisasi(db, id, draft, false);
  const divisiBaru = org.id_bagian ? org.divisi : "Tenaga Pengajar";
  const jabatanBaru = org.id_jabatan ? org.jabatan_status : "Guru";

  // Kedua tulisan dijalankan sebagai satu batch "write": kegagalan di tengah
  // akan meninggalkan baris `master_data` yatim yang bisa scan di gerbang tanpa
  // profil PTK sama sekali.
  await db.batch(
    [
      {
        sql: `
      INSERT INTO master_data (
        id_unik, kode_karyawan, nama, divisi, jabatan_status, no_hp, lp,
        id_shift, status_aktif, tanggal_daftar, catatan, token_absensi, qr_code,
        status_qr, jenis_personil, unit, status_backup, email, tanggal_mulai_aktif, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, 1), ?, date('now','+7 hours'), 'Data PTK Sekolah', ?, ?, 'Generated', 'GURU', NULLIF(?, ''), 'NORMAL', NULLIF(?, ''), NULLIF(?, ''), datetime('now'))
      ON CONFLICT(id_unik) DO UPDATE SET
        kode_karyawan = excluded.kode_karyawan,
        nama = excluded.nama,
        divisi = CASE WHEN ? THEN excluded.divisi ELSE master_data.divisi END,
        jabatan_status = CASE WHEN ? THEN excluded.jabatan_status ELSE master_data.jabatan_status END,
        tanggal_mulai_aktif = CASE WHEN ? THEN NULLIF(?, '') ELSE master_data.tanggal_mulai_aktif END,
        no_hp = excluded.no_hp,
        lp = excluded.lp,
        id_shift = COALESCE(?, master_data.id_shift),
        status_aktif = ${statusAktifKeluar("excluded.status_aktif")},
        token_absensi = excluded.token_absensi,
        qr_code = excluded.qr_code,
        status_qr = excluded.status_qr,
        jenis_personil = 'GURU',
        -- Draft tanpa unit tidak boleh mengosongkan unit tersimpan; pola yang
        -- sama dengan id_shift di atas.
        unit = COALESCE(NULLIF(?, ''), master_data.unit),
        -- Tanpa email (impor berkas lama) = jangan ubah; kosong = hapus.
        email = CASE WHEN ? THEN NULLIF(?, '') ELSE master_data.email END;
    `,
        args: [
          id,
          kode,
          draft.nama,
          divisiBaru,
          jabatanBaru,
          draft.no_hp || null,
          draft.lp || "L",
          idShift,
          statusAktif,
          token,
          qrCode,
          draft.unit || "",
          draft.email ?? "",
          draft.tanggal_mulai_aktif ?? "",
          org.id_bagian !== "",
          org.id_jabatan !== "",
          draft.tanggal_mulai_aktif !== undefined,
          draft.tanggal_mulai_aktif ?? "",
          idShift,
          draft.unit || "",
          draft.email !== undefined,
          draft.email ?? "",
        ],
      },
      {
        sql: `
      INSERT INTO guru_data (
        id_guru, nip, nuptk, gelar, spesialisasi_mapel, status_kepegawaian, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      ON CONFLICT(id_guru) DO UPDATE SET
        nip = excluded.nip,
        nuptk = excluded.nuptk,
        gelar = excluded.gelar,
        spesialisasi_mapel = excluded.spesialisasi_mapel,
        status_kepegawaian = excluded.status_kepegawaian,
        updated_at = excluded.updated_at;
    `,
        args: [
          id,
          draft.nip || null,
          nuptk.nilai || null,
          draft.gelar || null,
          draft.spesialisasi_mapel || null,
          draft.status_kepegawaian || "Honorer",
        ],
      },
      // Guru berkontrak: status dari kontrak menang atas isian form (HRIS §19.2.4).
      { sql: CERMIN_STATUS_SQL, args: [id] },
      {
        sql: `
      INSERT INTO id_card (id_unik, nama, divisi, idcard_status, tanggal_generate)
      SELECT ?, ?, (SELECT divisi FROM master_data WHERE id_unik = ?), 'Belum', date('now','+7 hours')
      WHERE NOT EXISTS (SELECT 1 FROM id_card WHERE id_unik = ?);
    `,
        args: [id, draft.nama, id, id],
      },
      {
        sql: "UPDATE id_card SET nama = ?, divisi = (SELECT divisi FROM master_data WHERE id_unik = ?) WHERE id_unik = ?;",
        args: [draft.nama, id, id],
      },
      ...(orgForm
        ? [
            {
              sql: "UPDATE master_data SET id_bagian = NULLIF(?2, ''), id_jabatan = NULLIF(?3, ''), id_atasan = NULLIF(?4, '') WHERE id_unik = ?1;",
              args: [id, org.id_bagian, org.id_jabatan, org.id_atasan],
            },
          ]
        : []),
    ],
    "write",
  );

  return { sukses: true, id_guru: id };
}

export async function deleteTeacher(id: string) {
  await ensureDbInitialized();
  // Q-90: profil guru yang sudah keluar disimpan untuk surat dan rekap lama.
  const keluar = await db.execute({ sql: KELUAR_LOKAL_SQL, args: [id] });
  if (keluar.rows.length > 0)
    throw new ApiRequestError(PESAN_HAPUS_GURU_KELUAR, 400);
  // Profil dihapus dan identitas gerbangnya dinonaktifkan dalam satu batch:
  // kegagalan di antara keduanya menyisakan baris `master_data` yang masih
  // `Aktif` sehingga orangnya tetap diterima terminal pemindai.
  await db.batch(
    [
      {
        sql: "DELETE FROM guru_data WHERE id_guru = ?;",
        args: [id],
      },
      {
        sql: "UPDATE master_data SET status_aktif = 'Nonaktif' WHERE id_unik = ?;",
        args: [id],
      },
    ],
    "write",
  );
  return { sukses: true };
}

// ── 7. Siswa ────────────────────────────────────────────────────────────────

export async function getStudents(
  id_rombel?: string | null,
  id_tahun_ajaran?: string | null,
) {
  await ensureDbInitialized();
  const taFilter = (id_tahun_ajaran ?? "").trim();
  if (taFilter) {
    const aktifRes = await db.execute(
      "SELECT id_tahun_ajaran FROM akademik_tahun_ajaran WHERE is_aktif = 1 LIMIT 1;",
    );
    const idTahunAktif = String(aktifRes.rows[0]?.id_tahun_ajaran ?? "");
    if (idTahunAktif && taFilter !== idTahunAktif) {
      const sqlArsip = `
        SELECT s.id_siswa, s.nis, s.nisn, s.nama_lengkap, s.jenis_kelamin,
               rw.id_rombel,
               s.nama_wali, s.no_whatsapp_wali, s.alamat, s.angkatan,
               s.status, rw.status_akhir AS status_riwayat,
               s.created_at, s.updated_at,
               COALESCE(r.nama_rombel, rw.nama_rombel_snapshot) AS nama_rombel,
               COALESCE(r.tingkat, rw.tingkat) AS tingkat,
               m.token_absensi, m.qr_code, m.status_qr, m.id_shift, m.unit,
               m.kode_karyawan,
               rw.id_tahun_ajaran, t.nama_tahun, t.semester
        FROM siswa_riwayat_rombel rw
        JOIN siswa_data s ON s.id_siswa = rw.id_siswa
        LEFT JOIN akademik_rombel r ON r.id_rombel = rw.id_rombel
        LEFT JOIN akademik_tahun_ajaran t ON t.id_tahun_ajaran = rw.id_tahun_ajaran
        LEFT JOIN master_data m ON m.id_unik = s.id_siswa
        WHERE rw.id_tahun_ajaran = ?
          AND (? IS NULL OR rw.id_rombel = ?)
        ORDER BY COALESCE(NULLIF(s.created_at, ''), '') DESC, s.nama_lengkap ASC;
      `;
      const resArsip = await db.execute({
        sql: sqlArsip,
        args: [taFilter, id_rombel || null, id_rombel || null],
      });
      return resArsip.rows;
    }
  }
  const sql = `
    SELECT s.id_siswa, s.nis, s.nisn, s.nama_lengkap, s.jenis_kelamin, s.id_rombel,
           s.nama_wali, s.no_whatsapp_wali, s.alamat, s.angkatan, s.status,
           s.created_at, s.updated_at,
           r.nama_rombel, r.tingkat,
           m.token_absensi, m.qr_code, m.status_qr, m.id_shift, m.unit,
           m.kode_karyawan,
           r.id_tahun_ajaran, t.nama_tahun, t.semester
    FROM siswa_data s
    JOIN akademik_rombel r ON r.id_rombel = s.id_rombel
    LEFT JOIN akademik_tahun_ajaran t ON t.id_tahun_ajaran = r.id_tahun_ajaran
    LEFT JOIN master_data m ON m.id_unik = s.id_siswa
    WHERE (? IS NULL OR s.id_rombel = ?)
    ORDER BY COALESCE(NULLIF(s.created_at, ''), '') DESC, s.nama_lengkap ASC;
  `;
  const res = await db.execute({
    sql,
    args: [id_rombel || null, id_rombel || null],
  });
  return res.rows;
}

export async function saveStudent(draft: {
  id_siswa?: string;
  kode_karyawan?: string;
  nama_lengkap: string;
  nis?: string | null;
  nisn?: string | null;
  jenis_kelamin?: "L" | "P";
  id_rombel: string;
  nama_wali?: string | null;
  no_whatsapp_wali?: string | null;
  alamat?: string | null;
  angkatan?: number;
  status?: string;
  id_shift?: number;
  unit?: string;
  is_edit?: boolean;
}) {
  await ensureDbInitialized();
  const id = draft.id_siswa || `sis_${crypto.randomUUID().replace(/-/g, "")}`;
  // Sama seperti guru: ID utuh, bukan irisannya. Lihat catatan di simpanGuru.
  const kode = draft.kode_karyawan || draft.nis || id;

  if (draft.is_edit === false) {
    if (draft.id_siswa) {
      const existing = await db.execute({
        sql: "SELECT 1 FROM master_data WHERE id_unik = ? LIMIT 1;",
        args: [draft.id_siswa],
      });
      if (existing.rows.length > 0) {
        throw new ApiRequestError(
          `ID Unik '${draft.id_siswa}' sudah terdaftar di sistem. Data lama tidak diubah. Gunakan ID unik lain atau kosongkan agar dibuatkan otomatis.`,
          400,
        );
      }
    }
    if (draft.kode_karyawan) {
      const existingKode = await db.execute({
        sql: "SELECT 1 FROM master_data WHERE kode_karyawan = ? LIMIT 1;",
        args: [draft.kode_karyawan],
      });
      if (existingKode.rows.length > 0) {
        throw new ApiRequestError(
          `Kode personil/karyawan '${draft.kode_karyawan}' sudah terdaftar untuk personil lain.`,
          400,
        );
      }
    }
  }
  await assertUniqueValue({
    table: "siswa_data",
    column: "nis",
    idColumn: "id_siswa",
    value: draft.nis,
    exceptId: id,
    message: "NIS sudah dipakai siswa lain.",
  });
  await assertUniqueValue({
    table: "siswa_data",
    column: "nisn",
    idColumn: "id_siswa",
    value: draft.nisn,
    exceptId: id,
    message: "NISN sudah dipakai siswa lain.",
  });
  await assertUniqueValue({
    table: "master_data",
    column: "kode_karyawan",
    idColumn: "id_unik",
    value: kode,
    exceptId: id,
    message: "NIS ini sudah dipakai sebagai kode personil lain di data induk.",
  });
  const status = draft.status || "Aktif";
  const idShift = await chosenShift(draft.id_shift);
  const { token, qrCode } = await ensureScanToken(id);

  // Satu batch "write" seperti pada guru — lihat alasannya di `saveTeacher`.
  await db.batch(
    [
      {
        sql: `
      INSERT INTO master_data (
        id_unik, kode_karyawan, nama, divisi, jabatan_status, lp,
        id_shift, status_aktif, tanggal_daftar, catatan, token_absensi, qr_code,
        status_qr, jenis_personil, unit, status_backup, created_at
      ) VALUES (?, ?, ?, 'Peserta Didik', 'Siswa', ?, COALESCE(?, 1), ?, date('now','+7 hours'), 'Data Siswa Sekolah', ?, ?, 'Generated', 'SISWA', NULLIF(?, ''), 'NORMAL', datetime('now'))
      ON CONFLICT(id_unik) DO UPDATE SET
        kode_karyawan = excluded.kode_karyawan,
        nama = excluded.nama,
        lp = excluded.lp,
        id_shift = COALESCE(?, master_data.id_shift),
        status_aktif = excluded.status_aktif,
        token_absensi = excluded.token_absensi,
        qr_code = excluded.qr_code,
        status_qr = excluded.status_qr,
        jenis_personil = 'SISWA',
        -- Lihat catatan di saveTeacher.
        unit = COALESCE(NULLIF(?, ''), master_data.unit);
    `,
        args: [
          id,
          kode,
          draft.nama_lengkap,
          draft.jenis_kelamin || "L",
          idShift,
          status === "Aktif" ? "Aktif" : "Nonaktif",
          token,
          qrCode,
          draft.unit || "",
          idShift,
          draft.unit || "",
        ],
      },
      {
        sql: `
      INSERT INTO siswa_data (
        id_siswa, nis, nisn, nama_lengkap, jenis_kelamin, id_rombel,
        nama_wali, no_whatsapp_wali, alamat, angkatan, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      ON CONFLICT(id_siswa) DO UPDATE SET
        nis = excluded.nis,
        nisn = excluded.nisn,
        nama_lengkap = excluded.nama_lengkap,
        jenis_kelamin = excluded.jenis_kelamin,
        id_rombel = excluded.id_rombel,
        nama_wali = excluded.nama_wali,
        no_whatsapp_wali = excluded.no_whatsapp_wali,
        alamat = excluded.alamat,
        angkatan = excluded.angkatan,
        status = excluded.status,
        updated_at = excluded.updated_at;
    `,
        args: [
          id,
          draft.nis || null,
          draft.nisn || null,
          draft.nama_lengkap,
          draft.jenis_kelamin || "L",
          draft.id_rombel,
          draft.nama_wali || null,
          normalizeWaliPhone(draft.no_whatsapp_wali),
          draft.alamat || null,
          draft.angkatan || 2026,
          status,
        ],
      },
      {
        sql: `
      INSERT INTO id_card (id_unik, nama, divisi, idcard_status, tanggal_generate)
      SELECT ?, ?, 'Peserta Didik', 'Belum', date('now','+7 hours')
      WHERE NOT EXISTS (SELECT 1 FROM id_card WHERE id_unik = ?);`,
        args: [id, draft.nama_lengkap, id],
      },
      {
        sql: `
      INSERT INTO siswa_riwayat_rombel (
        id_riwayat, id_siswa, id_tahun_ajaran, id_rombel,
        nama_rombel_snapshot, tingkat, status_akhir,
        tanggal_mulai, created_at, updated_at
      )
      SELECT
        'rwy_' || r.id_tahun_ajaran || '_' || ?,
        ?, r.id_tahun_ajaran, r.id_rombel,
        r.nama_rombel, r.tingkat, ?,
        COALESCE(t.tanggal_mulai, date('now', '+7 hours')),
        datetime('now'), datetime('now')
      FROM akademik_rombel r
      LEFT JOIN akademik_tahun_ajaran t ON t.id_tahun_ajaran = r.id_tahun_ajaran
      WHERE r.id_rombel = ?
      ON CONFLICT(id_riwayat) DO UPDATE SET
        id_rombel = excluded.id_rombel,
        nama_rombel_snapshot = excluded.nama_rombel_snapshot,
        tingkat = excluded.tingkat,
        status_akhir = excluded.status_akhir,
        updated_at = datetime('now');`,
        args: [id, id, status, draft.id_rombel],
      },
      {
        sql: "UPDATE id_card SET nama = ?, divisi = 'Peserta Didik' WHERE id_unik = ?;",
        args: [draft.nama_lengkap, id],
      },
    ],
    "write",
  );

  return { sukses: true, id_siswa: id, token_absensi: token, qr_code: qrCode };
}

export async function deleteStudent(id: string) {
  await ensureDbInitialized();
  // Profil dihapus dan identitas gerbangnya dinonaktifkan dalam satu batch:
  // kegagalan di antara keduanya menyisakan baris `master_data` yang masih
  // `Aktif` sehingga orangnya tetap diterima terminal pemindai.
  await db.batch(
    [
      {
        sql: "DELETE FROM siswa_data WHERE id_siswa = ?;",
        args: [id],
      },
      {
        sql: "UPDATE master_data SET status_aktif = 'Nonaktif' WHERE id_unik = ?;",
        args: [id],
      },
    ],
    "write",
  );
  return { sukses: true };
}

export async function backfillMissingIdCards() {
  await ensureDbInitialized();
  const result = await db.execute({
    sql: `
      INSERT INTO id_card (id_unik, nama, divisi, idcard_status, tanggal_generate)
      SELECT m.id_unik, m.nama, m.divisi, 'Belum', date('now','+7 hours')
      FROM master_data m
      WHERE m.status_aktif = 'Aktif'
        AND NOT EXISTS (SELECT 1 FROM id_card c WHERE c.id_unik = m.id_unik);
    `,
  });
  return { sukses: true, total_inserted: result.rowsAffected };
}

/** Batas base64 foto personil. Sama dengan `MAX_PERSONNEL_PHOTO_BASE64` di Rust. */
const MAX_PERSONNEL_PHOTO_BASE64 = 512_000;

/**
 * MIME yang diterima. WAJIB identik dengan enum `foto_mime` di `sync-schema.ts`
 * dan dengan `validasi_foto_personil` di `academic.rs` — satu sisi yang lebih
 * longgar akan menerima baris yang sisi lain tolak selamanya.
 */
const PERSONNEL_PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Simpan foto profil satu personil (guru, siswa, atau karyawan).
 *
 * Berkunci `master_data.id_unik`. Lihat `personil_foto` di `storage.rs` untuk
 * alasan tabel terpisah alih-alih kolom di `master_data`.
 */
export async function savePersonnelPhoto(data: {
  id_unik: string;
  foto_base64: string;
  foto_mime?: string;
}) {
  await ensureDbInitialized();
  const idUnik = data.id_unik.trim();
  const fotoBase64 = data.foto_base64.trim();
  if (!idUnik || !fotoBase64) {
    throw new ApiRequestError("ID personil dan foto wajib diisi.", 400);
  }
  if (fotoBase64.length > MAX_PERSONNEL_PHOTO_BASE64) {
    throw new ApiRequestError("Ukuran foto melebihi batas 500 KB.", 400);
  }
  const mime = (data.foto_mime || "image/jpeg").trim() || "image/jpeg";
  if (!PERSONNEL_PHOTO_MIMES.includes(mime)) {
    throw new ApiRequestError(
      `Format foto '${mime}' tidak didukung. Gunakan JPEG, PNG, atau WebP.`,
      400,
    );
  }
  await db.execute({
    sql: `
      INSERT INTO personil_foto (id_unik, foto_mime, foto_base64, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(id_unik) DO UPDATE SET
        foto_mime = excluded.foto_mime,
        foto_base64 = excluded.foto_base64,
        updated_at = excluded.updated_at;
    `,
    args: [idUnik, mime, fotoBase64],
  });
  return { sukses: true, id_unik: idUnik };
}

export async function getPersonnelPhoto(idUnik: string) {
  await ensureDbInitialized();
  const result = await db.execute({
    sql: "SELECT id_unik, foto_mime, foto_base64, updated_at FROM personil_foto WHERE id_unik = ? LIMIT 1;",
    args: [idUnik],
  });
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return {
    id_unik: String(row.id_unik),
    foto_mime: String(row.foto_mime),
    foto_base64: String(row.foto_base64),
    updated_at: String(row.updated_at),
  };
}

/**
 * Dari `ids`, mana yang punya foto. Hanya ID, tidak pernah isi foto: daftar
 * personil tidak berhalaman, dan mengirim ratusan foto penuh untuk satu tabel
 * akan berukuran puluhan MB. Cerminan `list_personnel_photo_ids` di `turso.rs`.
 */
export async function listPersonnelPhotoIds(ids: string[]) {
  await ensureDbInitialized();
  const bersih = ids
    .map((id) => String(id).trim())
    .filter(Boolean)
    .slice(0, 500);
  if (bersih.length === 0) return [];
  const result = await db.execute({
    sql: "SELECT id_unik FROM personil_foto WHERE id_unik IN (SELECT value FROM json_each(?)) AND TRIM(COALESCE(foto_base64, '')) <> '' ORDER BY id_unik LIMIT 500;",
    args: [JSON.stringify(bersih)],
  });
  return result.rows.map((row) => String(row.id_unik));
}

/**
 * Hapus foto profil satu personil.
 *
 * Baris yang memang tidak ada BUKAN error — sama seperti sisi Rust-nya, supaya
 * dua penghapusan atas foto yang sama tidak berakhir sebagai kegagalan.
 */
export async function deletePersonnelPhoto(idUnik: string) {
  await ensureDbInitialized();
  const clean = idUnik.trim();
  if (!clean) {
    throw new ApiRequestError("ID personil wajib disertakan.", 400);
  }
  await db.execute({
    sql: "DELETE FROM personil_foto WHERE id_unik = ?;",
    args: [clean],
  });
  return { sukses: true, id_unik: clean };
}
