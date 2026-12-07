import "server-only";

import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { db, ensureDbInitialized } from "@/lib/db";
import { ApiRequestError } from "@/lib/server/http/api-response";
import { periksaOrganisasi, tulisOrganisasi } from "@/lib/services/hris";
import {
  statusAktifKeluar,
  tanggalSelesaiKeluar,
} from "@/lib/validations/hr-keluar";
import {
  normalisasiNama,
  PETA_BAGIAN_SQL,
  PETA_JABATAN_SQL,
} from "@/lib/validations/hris";
import {
  firstValidationMessage,
  validateEmployeeDates,
} from "@/lib/validations/stabilization";

export interface KaryawanInput {
  id_unik: string;
  kode_karyawan: string;
  nama: string;
  divisi: string;
  jabatan_status?: string;
  no_hp?: string;
  lp: "L" | "P";
  id_shift: number;
  status_aktif?: "Aktif" | "Nonaktif";
  tanggal_daftar?: string;
  catatan?: string;
  jenis_personil?: string;
  tanggal_mulai_aktif?: string;
  tanggal_selesai_aktif?: string;
  /** Nama unit satuan pendidikan, bukan `id_unit`. Lihat `akademik_unit`. */
  unit?: string;
  /** `undefined` = jangan ubah, "" = kosongkan. Lihat `emailPersonil`. */
  email?: string;
  /** Organisasi (v68); kunci absen = form lama, teks `divisi` berlaku. */
  id_bagian?: string;
  id_jabatan?: string;
  id_atasan?: string;
}

/**
 * Teks divisi/jabatan baris impor → master, termasuk nama lama; yang tidak
 * dikenal menolak barisnya (Q-21). Jabatan kosong = "Staff" tanpa master.
 * Cerminan `peta_organisasi_impor` di `operational.rs`.
 */
async function petaOrganisasiImpor(data: KaryawanInput) {
  const divisi = normalisasiNama(data.divisi);
  const bagian = (await db.execute({ sql: PETA_BAGIAN_SQL, args: [divisi] }))
    .rows[0];
  if (!bagian) {
    return {
      galat: `Divisi '${divisi}' belum terdaftar di Kepegawaian → Organisasi.`,
    };
  }
  const jabatan = normalisasiNama(data.jabatan_status ?? "");
  let idJabatan = "";
  let jabatanStatus = "Staff";
  if (jabatan) {
    const j = (await db.execute({ sql: PETA_JABATAN_SQL, args: [jabatan] }))
      .rows[0];
    if (!j) {
      return {
        galat: `Jabatan '${jabatan}' belum terdaftar di Kepegawaian → Organisasi.`,
      };
    }
    idJabatan = String(j.id_jabatan);
    jabatanStatus = String(j.nama);
  }
  return {
    org: {
      id_bagian: String(bagian.id_bagian),
      divisi: String(bagian.nama),
      id_jabatan: idJabatan,
      jabatan_status: jabatanStatus,
      id_atasan: "",
    },
  };
}

export function generateRandomToken(length = 8): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const random = new Uint32Array(length);
  crypto.getRandomValues(random);
  let token = "";
  for (let i = 0; i < length; i++) {
    token += chars.charAt(random[i] % chars.length);
  }
  return token;
}

export async function importKaryawanMassal(drafts: KaryawanInput[]) {
  await ensureDbInitialized();
  if (drafts.length === 0) return { sukses: true, berhasil: 0, gagal: [] };

  const ids = drafts.map((draft) => draft.id_unik);
  const codes = drafts.map((draft) => draft.kode_karyawan);
  const placeholders = drafts.map(() => "?").join(",");
  const existing = await db.execute({
    sql: `SELECT id_unik, kode_karyawan FROM master_data
      WHERE id_unik IN (${placeholders}) OR kode_karyawan IN (${placeholders});`,
    args: [...ids, ...codes],
  });
  const existingIds = new Set(existing.rows.map((row) => String(row.id_unik)));
  const existingCodes = new Set(
    existing.rows.map((row) => String(row.kode_karyawan)),
  );
  // Baris yang ID atau kodenya sudah ada TIDAK ditimpa dan tidak dilewati
  // diam-diam: indeks draft dan alasannya dikembalikan supaya operator tahu
  // baris Excel mana yang harus diperbaiki. Cerminan `import_employees` (Rust).
  const gagal: { index: number; pesan: string }[] = [];
  const peta = await Promise.all(drafts.map(petaOrganisasiImpor));
  const accepted = drafts.flatMap((draft, index) => {
    if (existingIds.has(draft.id_unik)) {
      gagal.push({ index, pesan: `ID '${draft.id_unik}' sudah ada.` });
      return [];
    }
    if (existingCodes.has(draft.kode_karyawan)) {
      gagal.push({
        index,
        pesan: `Kode karyawan '${draft.kode_karyawan}' sudah dipakai.`,
      });
      return [];
    }
    const hasil = peta[index];
    if (!hasil?.org) {
      gagal.push({ index, pesan: hasil?.galat ?? "Divisi tidak dikenal." });
      return [];
    }
    const todayRow =
      draft.tanggal_daftar || formatTanggalOperasional(Date.now());
    const startRow = draft.tanggal_mulai_aktif || todayRow;
    const galatTanggal = firstValidationMessage(
      validateEmployeeDates({
        tanggal_daftar: todayRow,
        tanggal_mulai_aktif: startRow,
        tanggal_selesai_aktif: draft.tanggal_selesai_aktif,
      }),
    );
    if (galatTanggal) {
      gagal.push({ index, pesan: galatTanggal });
      return [];
    }
    return [
      {
        ...draft,
        divisi: hasil.org.divisi,
        jabatan_status: hasil.org.jabatan_status,
        id_bagian: hasil.org.id_bagian,
        id_jabatan: hasil.org.id_jabatan,
      },
    ];
  });
  const requestedShiftIds = [
    ...new Set(accepted.map((draft) => draft.id_shift)),
  ];
  if (requestedShiftIds.length > 0) {
    const shiftPlaceholders = requestedShiftIds.map(() => "?").join(",");
    const shifts = await db.execute({
      sql: `SELECT id_shift FROM tbl_shift WHERE id_shift IN (${shiftPlaceholders});`,
      args: requestedShiftIds,
    });
    const validShiftIds = new Set(
      shifts.rows.map((row) => Number(row.id_shift)),
    );
    const invalidShiftId = requestedShiftIds.find(
      (shiftId) => !validShiftIds.has(shiftId),
    );
    if (invalidShiftId !== undefined) {
      throw new Error(`Shift ID ${invalidShiftId} tidak tersedia.`);
    }
  }

  for (let offset = 0; offset < accepted.length; offset += 100) {
    const statements = accepted.slice(offset, offset + 100).flatMap((data) => {
      const token = generateRandomToken(10);
      const today = data.tanggal_daftar || formatTanggalOperasional(Date.now());
      return [
        {
          sql: `INSERT INTO master_data (
            id_unik, kode_karyawan, nama, divisi, jabatan_status, no_hp, lp,
            id_shift, status_aktif, tanggal_daftar, catatan, token_absensi,
            qr_code, status_qr, jenis_personil, tanggal_mulai_aktif,
            tanggal_selesai_aktif, unit, status_backup, email, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Generated', ?, ?, ?, ?, 'NORMAL', ?, datetime('now'));`,
          args: [
            data.id_unik,
            data.kode_karyawan,
            data.nama,
            data.divisi,
            data.jabatan_status || "-",
            data.no_hp || "",
            data.lp,
            data.id_shift,
            data.status_aktif || "Aktif",
            today,
            data.catatan || "",
            token,
            `${data.id_unik}|${token}`,
            data.jenis_personil || "Pegawai",
            data.tanggal_mulai_aktif || today,
            data.tanggal_selesai_aktif || "",
            data.unit || null,
            data.email || null,
          ],
        },
        {
          sql: `INSERT INTO id_card
            (id_unik, nama, divisi, idcard_status, tanggal_generate)
            VALUES (?, ?, ?, 'Belum', ?);`,
          args: [data.id_unik, data.nama, data.divisi, today],
        },
        {
          sql: "UPDATE master_data SET id_bagian = NULLIF(?2, ''), id_jabatan = NULLIF(?3, '') WHERE id_unik = ?1;",
          args: [data.id_unik, data.id_bagian ?? "", data.id_jabatan ?? ""],
        },
      ];
    });
    await db.batch(statements, "write");
  }

  return {
    sukses: true,
    berhasil: accepted.length,
    gagal,
  };
}

export async function getDaftarKaryawan(filter?: {
  search?: string;
  divisi?: string;
  status_aktif?: string;
  hanya_pegawai?: boolean;
}) {
  await ensureDbInitialized();

  let query = `
    SELECT
      m.id_unik, m.kode_karyawan, m.nama, m.divisi, m.jabatan_status,
      m.no_hp, m.lp, m.id_shift, m.status_aktif, m.tanggal_daftar,
      m.catatan, m.status_qr, m.jenis_personil, m.tanggal_mulai_aktif,
      m.tanggal_selesai_aktif, m.status_backup, s.nama_shift,
      c.idcard_status, c.idcard_pdf_url, c.link_qr_png, m.unit, m.email,
      m.id_bagian, m.id_jabatan, m.id_atasan, COALESCE(m.id_keluar, '') AS id_keluar,
      COALESCE(m.created_at, '') AS created_at
    FROM master_data m
    LEFT JOIN tbl_shift s ON m.id_shift = s.id_shift
    LEFT JOIN id_card c ON m.id_unik = c.id_unik
    WHERE 1=1
  `;
  const params: (string | number | boolean | null)[] = [];

  // Halaman Karyawan tidak menampilkan siswa dan guru (dikelola di halamannya
  // sendiri); halaman lain memanggil tanpa filter ini karena butuh seluruh
  // personil. Cerminan `list_employees` di `operational.rs`.
  if (filter?.hanya_pegawai) {
    query += `
      AND LOWER(TRIM(COALESCE(m.jenis_personil, ''))) NOT IN ('siswa', 'guru')
      AND NOT EXISTS (SELECT 1 FROM siswa_data sd WHERE sd.id_siswa = m.id_unik)
      AND NOT EXISTS (SELECT 1 FROM guru_data gd WHERE gd.id_guru = m.id_unik)`;
  }

  if (filter?.search) {
    query +=
      " AND (m.nama LIKE ? OR m.kode_karyawan LIKE ? OR m.id_unik LIKE ? OR m.divisi LIKE ? OR m.email LIKE ?)";
    const s = `%${filter.search}%`;
    params.push(s, s, s, s, s);
  }

  if (filter?.divisi) {
    query += " AND m.divisi = ?";
    params.push(filter.divisi);
  }

  if (filter?.status_aktif) {
    query += " AND m.status_aktif = ?";
    params.push(filter.status_aktif);
  }

  query +=
    " ORDER BY COALESCE(NULLIF(m.created_at, ''), NULLIF(m.tanggal_daftar, ''), '') DESC, m.nama ASC;";

  const res = await db.execute({ sql: query, args: params });
  return res.rows as unknown as Record<string, unknown>[];
}

export async function getKaryawanById(id_unik: string) {
  await ensureDbInitialized();

  const res = await db.execute({
    sql: `
      SELECT
        m.id_unik, m.kode_karyawan, m.nama, m.divisi, m.jabatan_status,
        m.no_hp, m.lp, m.id_shift, m.status_aktif, m.tanggal_daftar,
        m.catatan, m.status_qr, m.jenis_personil, m.tanggal_mulai_aktif,
        m.tanggal_selesai_aktif, m.status_backup, s.nama_shift,
        c.idcard_status, c.idcard_pdf_url, c.link_qr_png,
        c.idcard_last_generate, m.unit, m.email,
        m.id_bagian, m.id_jabatan, m.id_atasan
      FROM master_data m
      LEFT JOIN tbl_shift s ON m.id_shift = s.id_shift
      LEFT JOIN id_card c ON m.id_unik = c.id_unik
      WHERE m.id_unik = ? OR m.kode_karyawan = ? LIMIT 1;
    `,
    args: [id_unik, id_unik],
  });

  return res.rows[0]
    ? (res.rows[0] as unknown as Record<string, unknown>)
    : null;
}

/**
 * ID Unik dan Kode Karyawan masing-masing hanya boleh dimiliki satu orang.
 *
 * Tanpa pemeriksaan ini UNIQUE SQLite yang menolaknya, dan penolakan itu
 * sampai ke layar sebagai galat server tanpa keterangan. Teksnya WAJIB sama
 * dengan `assert_employee_identity_free` di `operational.rs`. `kecuali` diisi
 * pada penyuntingan: baris karyawan itu sendiri bukan bentrokan.
 */
export async function pesanBentrokIdentitasKaryawan(
  idUnik: string,
  kode: string,
  kecuali?: string,
): Promise<string | null> {
  await ensureDbInitialized();
  if (kecuali === undefined) {
    const pemilik = await db.execute({
      sql: "SELECT nama FROM master_data WHERE id_unik = ? LIMIT 1;",
      args: [idUnik],
    });
    const nama = pemilik.rows[0]?.nama;
    if (nama !== undefined) {
      return `ID Unik '${idUnik}' sudah dipakai ${String(nama)}. ID Unik harus unik.`;
    }
  }
  if (!kode) return null;
  const pemilikKode = await db.execute({
    sql: "SELECT id_unik, nama FROM master_data WHERE kode_karyawan = ? AND id_unik <> ? LIMIT 1;",
    args: [kode, kecuali ?? idUnik],
  });
  const row = pemilikKode.rows[0];
  if (!row) return null;
  return `Kode Karyawan '${kode}' sudah dipakai ${String(row.nama)} (${String(row.id_unik)}). Kode Karyawan harus unik.`;
}

export async function tambahKaryawan(masukan: KaryawanInput) {
  await ensureDbInitialized();
  // Form v68 membawa `id_bagian`; bagian wajib untuk pegawai baru (Q-19).
  // Cerminan `create_employee`.
  const orgForm = masukan.id_bagian !== undefined;
  const org = await periksaOrganisasi(db, masukan.id_unik, masukan, orgForm);
  const data = {
    ...masukan,
    divisi: org.divisi,
    jabatan_status: org.jabatan_status || masukan.jabatan_status,
  };

  const tokenAbsensi = generateRandomToken(10);
  const qrCodePayload = `${data.id_unik}|${tokenAbsensi}`;
  const today = data.tanggal_daftar || formatTanggalOperasional(Date.now());
  const startDate = data.tanggal_mulai_aktif || today;
  const galatTanggal = firstValidationMessage(
    validateEmployeeDates({
      tanggal_daftar: today,
      tanggal_mulai_aktif: startDate,
      tanggal_selesai_aktif: data.tanggal_selesai_aktif,
    }),
  );
  if (galatTanggal) {
    throw new ApiRequestError(galatTanggal, 400);
  }

  // 1. Insert ke master_data
  await db.execute({
    sql: `
      INSERT INTO master_data (
        id_unik, kode_karyawan, nama, divisi, jabatan_status, no_hp, lp,
        id_shift, status_aktif, tanggal_daftar, catatan, token_absensi, qr_code,
        status_qr, jenis_personil, tanggal_mulai_aktif, tanggal_selesai_aktif,
        unit, status_backup, email, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Generated', ?, ?, ?, ?, 'NORMAL', ?, datetime('now'));
    `,
    args: [
      data.id_unik,
      data.kode_karyawan,
      data.nama,
      data.divisi,
      data.jabatan_status || "-",
      data.no_hp || "",
      data.lp,
      data.id_shift,
      data.status_aktif || "Aktif",
      today,
      data.catatan || "",
      tokenAbsensi,
      qrCodePayload,
      data.jenis_personil || "Pegawai",
      startDate,
      data.tanggal_selesai_aktif || "",
      data.unit || null,
      data.email || null,
    ],
  });

  // 2. Insert record ke id_card
  await db.execute({
    sql: `
      INSERT INTO id_card (id_unik, nama, divisi, idcard_status, tanggal_generate)
      SELECT ?, ?, ?, 'Belum', ?
      WHERE NOT EXISTS (SELECT 1 FROM id_card WHERE id_unik = ?);
    `,
    args: [data.id_unik, data.nama, data.divisi, today, data.id_unik],
  });
  if (orgForm) await tulisOrganisasi(db, data.id_unik, org);

  return { sukses: true, id_unik: data.id_unik, token_absensi: tokenAbsensi };
}

export async function updateKaryawan(
  id_unik: string,
  masukan: Partial<KaryawanInput>,
) {
  await ensureDbInitialized();
  // Kosong saat edit = teks lama tetap berlaku. Cerminan `update_employee`.
  const orgForm = masukan.id_bagian !== undefined;
  const org = orgForm
    ? await periksaOrganisasi(db, id_unik, masukan, false)
    : null;
  const data: Partial<KaryawanInput> = {
    ...masukan,
    ...(org?.id_bagian ? { divisi: org.divisi } : {}),
    ...(org?.id_jabatan ? { jabatan_status: org.jabatan_status } : {}),
  };
  let effectiveDaftar = data.tanggal_daftar?.trim() ?? "";
  if (
    !effectiveDaftar &&
    (data.tanggal_mulai_aktif || data.tanggal_selesai_aktif)
  ) {
    const existingRow = await db.execute({
      sql: "SELECT COALESCE(tanggal_daftar, '') AS tanggal_daftar FROM master_data WHERE id_unik = ? LIMIT 1;",
      args: [id_unik],
    });
    effectiveDaftar = String(existingRow.rows[0]?.tanggal_daftar ?? "");
  }
  const galatTanggal = firstValidationMessage(
    validateEmployeeDates({
      tanggal_daftar: effectiveDaftar,
      tanggal_mulai_aktif: data.tanggal_mulai_aktif,
      tanggal_selesai_aktif: data.tanggal_selesai_aktif,
    }),
  );
  if (galatTanggal) {
    throw new ApiRequestError(galatTanggal, 400);
  }
  if (org) await tulisOrganisasi(db, id_unik, org);

  const updates: string[] = [];
  const args: (string | number | boolean | null)[] = [];

  if (data.kode_karyawan !== undefined) {
    updates.push("kode_karyawan = ?");
    args.push(data.kode_karyawan);
  }
  if (data.nama !== undefined) {
    updates.push("nama = ?");
    args.push(data.nama);
  }
  if (data.divisi !== undefined) {
    updates.push("divisi = ?");
    args.push(data.divisi);
  }
  if (data.jabatan_status !== undefined) {
    updates.push("jabatan_status = ?");
    args.push(data.jabatan_status);
  }
  if (data.no_hp !== undefined) {
    updates.push("no_hp = ?");
    args.push(data.no_hp);
  }
  if (data.lp !== undefined) {
    updates.push("lp = ?");
    args.push(data.lp);
  }
  if (data.id_shift !== undefined) {
    updates.push("id_shift = ?");
    args.push(data.id_shift);
  }
  // Pegawai keluar (v70, Q-80): status dan tanggal selesai tetap selama
  // `id_keluar` terisi. Potongan SQL kembar `hr_keluar::status_aktif_keluar`.
  if (data.status_aktif !== undefined) {
    updates.push(`status_aktif = ${statusAktifKeluar("?")}`);
    args.push(data.status_aktif);
  }
  if (data.catatan !== undefined) {
    updates.push("catatan = ?");
    args.push(data.catatan);
  }
  if (data.jenis_personil !== undefined) {
    updates.push("jenis_personil = ?");
    args.push(data.jenis_personil);
  }
  if (data.tanggal_mulai_aktif !== undefined) {
    updates.push("tanggal_mulai_aktif = ?");
    args.push(data.tanggal_mulai_aktif);
  }
  if (data.tanggal_selesai_aktif !== undefined) {
    updates.push(`tanggal_selesai_aktif = ${tanggalSelesaiKeluar("?")}`);
    args.push(data.tanggal_selesai_aktif);
  }
  if (data.unit !== undefined) {
    updates.push("unit = ?");
    args.push(data.unit || null);
  }
  if (data.email !== undefined) {
    updates.push("email = ?");
    args.push(data.email || null);
  }
  // Tanggal Mulai Masuk. String kosong diabaikan agar form yang mengirim
  // nilai kosong tidak menghapus tanggal pendaftaran yang sudah ada.
  if (data.tanggal_daftar) {
    updates.push("tanggal_daftar = ?");
    args.push(data.tanggal_daftar);
  }

  if (updates.length > 0) {
    args.push(id_unik);
    await db.execute({
      sql: `UPDATE master_data SET ${updates.join(", ")} WHERE id_unik = ?;`,
      args,
    });

    // Update nama & divisi di id_card, absensi_harian, log_scan, dan backup_karyawan
    if (data.nama || data.divisi) {
      const idCardUpdates: string[] = [];
      const idCardArgs: (string | number | boolean | null)[] = [];
      if (data.nama) {
        idCardUpdates.push("nama = ?");
        idCardArgs.push(data.nama);
      }
      if (data.divisi) {
        idCardUpdates.push("divisi = ?");
        idCardArgs.push(data.divisi);
      }
      idCardArgs.push(id_unik);
      await db.execute({
        sql: `UPDATE id_card SET ${idCardUpdates.join(", ")} WHERE id_unik = ?;`,
        args: idCardArgs,
      });

      // Update absensi_harian
      if (data.nama && data.divisi) {
        await db.execute({
          sql: "UPDATE absensi_harian SET nama = ?, kelas_divisi = ? WHERE id_karyawan = ?;",
          args: [data.nama, data.divisi, id_unik],
        });
      } else if (data.nama) {
        await db.execute({
          sql: "UPDATE absensi_harian SET nama = ? WHERE id_karyawan = ?;",
          args: [data.nama, id_unik],
        });
      } else if (data.divisi) {
        await db.execute({
          sql: "UPDATE absensi_harian SET kelas_divisi = ? WHERE id_karyawan = ?;",
          args: [data.divisi, id_unik],
        });
      }

      // Update log_scan
      if (data.nama && data.divisi) {
        await db.execute({
          sql: "UPDATE log_scan SET nama = ?, divisi = ? WHERE id_karyawan = ?;",
          args: [data.nama, data.divisi, id_unik],
        });
      } else if (data.nama) {
        await db.execute({
          sql: "UPDATE log_scan SET nama = ? WHERE id_karyawan = ?;",
          args: [data.nama, id_unik],
        });
      } else if (data.divisi) {
        await db.execute({
          sql: "UPDATE log_scan SET divisi = ? WHERE id_karyawan = ?;",
          args: [data.divisi, id_unik],
        });
      }

      // Update backup_karyawan
      if (data.nama && data.divisi) {
        await db.execute({
          sql: "UPDATE backup_karyawan SET nama_karyawan_pengganti = ?, divisi_pengganti = ? WHERE id_karyawan_pengganti = ?;",
          args: [data.nama, data.divisi, id_unik],
        });
        await db.execute({
          sql: "UPDATE backup_karyawan SET nama_karyawan_asal = ?, divisi_asal = ? WHERE id_karyawan_asal = ?;",
          args: [data.nama, data.divisi, id_unik],
        });
      } else if (data.nama) {
        await db.execute({
          sql: "UPDATE backup_karyawan SET nama_karyawan_pengganti = ? WHERE id_karyawan_pengganti = ?;",
          args: [data.nama, id_unik],
        });
        await db.execute({
          sql: "UPDATE backup_karyawan SET nama_karyawan_asal = ? WHERE id_karyawan_asal = ?;",
          args: [data.nama, id_unik],
        });
      } else if (data.divisi) {
        await db.execute({
          sql: "UPDATE backup_karyawan SET divisi_pengganti = ? WHERE id_karyawan_pengganti = ?;",
          args: [data.divisi, id_unik],
        });
        await db.execute({
          sql: "UPDATE backup_karyawan SET divisi_asal = ? WHERE id_karyawan_asal = ?;",
          args: [data.divisi, id_unik],
        });
      }

      // Update koreksi_admin
      if (data.nama && data.divisi) {
        await db.execute({
          sql: "UPDATE koreksi_admin SET nama = ?, divisi = ? WHERE id_karyawan = ?;",
          args: [data.nama, data.divisi, id_unik],
        });
      } else if (data.nama) {
        await db.execute({
          sql: "UPDATE koreksi_admin SET nama = ? WHERE id_karyawan = ?;",
          args: [data.nama, id_unik],
        });
      } else if (data.divisi) {
        await db.execute({
          sql: "UPDATE koreksi_admin SET divisi = ? WHERE id_karyawan = ?;",
          args: [data.divisi, id_unik],
        });
      }
    }
  }

  return { sukses: true };
}

export async function toggleStatusKaryawan(
  id_unik: string,
  status_aktif: "Aktif" | "Nonaktif",
) {
  await ensureDbInitialized();

  await db.execute({
    sql: `UPDATE master_data SET status_aktif = ${statusAktifKeluar("?")} WHERE id_unik = ?;`,
    args: [status_aktif, id_unik],
  });

  return { sukses: true };
}

export async function generateTokenMassal() {
  await ensureDbInitialized();

  let updatedCount = 0;

  // Backfill siswa aktif/nonaktif di `siswa_data` yang belum punya baris `master_data`.
  const orphanStudents = await db.execute(
    "SELECT s.id_siswa, s.nis, s.nama_lengkap, s.jenis_kelamin, s.status, s.created_at FROM siswa_data s WHERE NOT EXISTS (SELECT 1 FROM master_data m WHERE m.id_unik = s.id_siswa);",
  );
  for (const row of orphanStudents.rows) {
    const idSiswa = String(row.id_siswa);
    const nis = String(row.nis ?? "").trim();
    let kodeKaryawan = idSiswa;
    if (nis) {
      const bentrok = await db.execute({
        sql: "SELECT 1 FROM master_data WHERE LOWER(TRIM(kode_karyawan)) = LOWER(TRIM(?)) LIMIT 1;",
        args: [nis],
      });
      if (bentrok.rows.length === 0) {
        kodeKaryawan = nis;
      }
    }
    const token = generateRandomToken(10);
    const qrPayload = `${idSiswa}|${token}`;
    const lp = String(row.jenis_kelamin ?? "").trim() === "P" ? "P" : "L";
    const statusAktif =
      String(row.status ?? "Aktif")
        .trim()
        .toLowerCase() === "aktif"
        ? "Aktif"
        : "Nonaktif";
    const nama = String(row.nama_lengkap ?? "");
    const createdAt = String(row.created_at ?? "");

    await db.batch(
      [
        {
          sql: `
            INSERT INTO master_data (
              id_unik, kode_karyawan, nama, divisi, jabatan_status, lp,
              id_shift, status_aktif, tanggal_daftar, catatan, token_absensi, qr_code,
              status_qr, jenis_personil, status_backup, created_at
            ) VALUES (?, ?, ?, 'Peserta Didik', 'Siswa', ?, 1, ?, date('now','+7 hours'), 'Data Siswa Sekolah', ?, ?, 'Generated', 'SISWA', 'NORMAL', COALESCE(NULLIF(?, ''), datetime('now')));
          `,
          args: [
            idSiswa,
            kodeKaryawan,
            nama,
            lp,
            statusAktif,
            token,
            qrPayload,
            createdAt,
          ],
        },
        {
          sql: `
            INSERT INTO id_card (id_unik, nama, divisi, idcard_status, tanggal_generate)
            SELECT ?, ?, 'Peserta Didik', 'Belum', date('now','+7 hours')
            WHERE NOT EXISTS (SELECT 1 FROM id_card WHERE id_unik = ?);
          `,
          args: [idSiswa, nama, idSiswa],
        },
      ],
      "write",
    );
    updatedCount++;
  }

  const listRes = await db.execute(
    "SELECT id_unik, token_absensi FROM master_data WHERE token_absensi IS NULL OR token_absensi = '' OR qr_code IS NULL OR qr_code = '' OR status_qr != 'Generated' OR status_qr IS NULL;",
  );

  for (const row of listRes.rows) {
    const id = String(row.id_unik);
    const token = generateRandomToken(10);
    const qrPayload = `${id}|${token}`;

    await db.execute({
      sql: "UPDATE master_data SET token_absensi = ?, qr_code = ?, status_qr = 'Generated' WHERE id_unik = ?;",
      args: [token, qrPayload, id],
    });
    updatedCount++;
  }

  return { sukses: true, total_generated: updatedCount };
}

/**
 * Ganti token kartu satu personil (kartu hilang atau terfoto, T-08/T-16).
 * Padanan `rotate_employee_token` di `operational.rs`.
 */
export async function gantiTokenKartu(idUnik: string) {
  await ensureDbInitialized();
  const id = idUnik.trim();
  const ada = await db.execute({
    sql: "SELECT 1 FROM master_data WHERE id_unik = ? LIMIT 1;",
    args: [id],
  });
  if (!id || ada.rows.length === 0) {
    throw new Error("Personil tidak ditemukan.");
  }
  const token = generateRandomToken(10);
  const qrCode = `${id}|${token}`;
  await db.execute({
    sql: "UPDATE master_data SET token_absensi = ?, qr_code = ?, status_qr = 'Generated' WHERE id_unik = ?;",
    args: [token, qrCode, id],
  });
  return { sukses: true as const, id_unik: id, qr_code: qrCode };
}
