import "server-only";

import type { Client } from "@libsql/client";
import { JENIS_EFEKTIF_SQL } from "@/lib/services/nilai-akhir";
import {
  idTautanPenilaianTp,
  turunkanPeranKurikulum,
  validatePeranKurikulum,
} from "@/lib/validations/intrakurikuler";
import { validateTpIds } from "@/lib/validations/master-tp";
import {
  idJenisEfektif,
  jenisWarisan,
  validateBobotPenilaian,
} from "@/lib/validations/nilai-akhir";
import type {
  NilaiSiswaItem,
  PenilaianDetail,
  PenilaianDraft,
  PenilaianFilter,
  PenilaianItem,
  SimpanNilaiDraft,
} from "@/types/grades";
import { JENIS_PENILAIAN, SEMESTER_LIST } from "@/types/grades";
import { pastikanRombelTidakBeku } from "@/lib/services/rapor-beku";

/**
 * Sisi Web modul nilai, cerminan TypeScript dari `grades.rs`.
 * Invarian: `skor` NULL berarti belum dinilai (jangan pakai `?? 0`), dan `kkm` dibekukan saat dibuat.
 */

export class GradeValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "GradeValidationError";
  }
}

export class GradeNotFoundError extends Error {
  readonly code = "NOT_FOUND";
  readonly status = 404;

  constructor(message: string) {
    super(message);
    this.name = "GradeNotFoundError";
  }
}

function buatIdNilai(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}${Math.floor(Date.now() / 1000)}-${hex}`;
}

function jenisTidakDikenal(jenis: string): GradeValidationError {
  return new GradeValidationError(
    `Jenis penilaian '${jenis}' tidak dikenal. Gunakan salah satu dari: ${JENIS_PENILAIAN.join(", ")}.`,
  );
}

/** Cermin `jenis_saringan`: nama jenis lama → id bawaan, `jns-...` apa adanya, lainnya ditolak. */
function jenisSaringan(raw: string): string {
  if (raw.startsWith("jns-")) return raw;
  const id = (JENIS_PENILAIAN as readonly string[]).includes(raw)
    ? idJenisEfektif(null, raw)
    : null;
  if (!id) throw jenisTidakDikenal(raw);
  return id;
}

function teksWajib(nilai: unknown, pesan: string): string {
  const teks = String(nilai ?? "").trim();
  if (!teks) throw new GradeValidationError(pesan);
  return teks;
}

/**
 * Cerminan `assessment_list_query` di `grades.rs`: filter kosong diabaikan
 * (rombel kosong = semua rombel), jenis asing DITOLAK, `LIMIT` selalu ada.
 */
export async function listAssessments(
  client: Client,
  filter: PenilaianFilter,
  opsi?: { idGuruCakupan?: string },
): Promise<{ items: PenilaianItem[] }> {
  let query = `
    SELECT p.id_penilaian, p.id_tahun_ajaran, p.semester, p.id_rombel,
           p.id_mapel, p.id_guru, p.jenis, p.nama_penilaian, p.tanggal,
           p.bobot, p.kkm, p.nilai_maks, p.catatan, p.created_at, p.updated_at,
           COALESCE(m.nama_mapel, '') AS nama_mapel,
           COALESCE(r.nama_rombel, '') AS nama_rombel,
           (SELECT COUNT(*) FROM nilai_siswa n WHERE n.id_penilaian = p.id_penilaian)
             AS jumlah_siswa,
           (SELECT COUNT(*) FROM nilai_siswa n
             WHERE n.id_penilaian = p.id_penilaian AND n.skor IS NOT NULL)
             AS jumlah_dinilai,
           (SELECT AVG(n.skor) FROM nilai_siswa n
             WHERE n.id_penilaian = p.id_penilaian AND n.skor IS NOT NULL)
             AS rata_rata,
           ${JENIS_EFEKTIF_SQL} AS id_jenis,
           COALESCE(j.nama, p.jenis) AS nama_jenis,
           p.peran_kurikulum
      FROM nilai_penilaian p
      LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
      LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
      LEFT JOIN nilai_jenis j ON j.id_jenis = ${JENIS_EFEKTIF_SQL}
     WHERE p.id_tahun_ajaran = ? AND p.semester = ?`;
  const args: string[] = [filter.id_tahun_ajaran, filter.semester];

  const rombel = String(filter.id_rombel ?? "").trim();
  if (rombel) {
    query += " AND p.id_rombel = ?";
    args.push(rombel);
  }
  const mapel = String(filter.id_mapel ?? "").trim();
  if (mapel) {
    query += " AND p.id_mapel = ?";
    args.push(mapel);
  }
  const jenis = String(filter.jenis ?? "").trim();
  if (jenis) {
    query += ` AND ${JENIS_EFEKTIF_SQL} = ?`;
    args.push(jenisSaringan(jenis));
  }
  const idGuruCakupan = String(opsi?.idGuruCakupan ?? "").trim();
  if (idGuruCakupan) {
    query +=
      " AND (EXISTS (SELECT 1 FROM akademik_guru_mapel gm WHERE gm.id_guru = ? AND gm.id_mapel = p.id_mapel AND gm.id_rombel = p.id_rombel) OR r.id_wali_kelas = ?)";
    args.push(idGuruCakupan, idGuruCakupan);
  }
  query += " ORDER BY p.tanggal DESC, p.created_at DESC LIMIT 300;";

  const res = await client.execute({ sql: query, args });
  const items = res.rows.map((row) => {
    const idJenis = row.id_jenis == null ? null : String(row.id_jenis);
    const peranRaw =
      row.peran_kurikulum == null ? null : String(row.peran_kurikulum);
    return {
      ...(row as unknown as PenilaianItem),
      peran_kurikulum: turunkanPeranKurikulum(peranRaw, idJenis),
      tp_ids: [] as string[],
    };
  });
  if (items.length > 0) {
    const ids = items.map((item) => item.id_penilaian);
    const placeholders = ids.map(() => "?").join(", ");
    const linkRes = await client.execute({
      sql: `SELECT id_penilaian, id_tp FROM nilai_penilaian_tp WHERE id_penilaian IN (${placeholders});`,
      args: ids,
    });
    const linkMap = new Map<string, string[]>();
    for (const row of linkRes.rows) {
      const idP = String(row.id_penilaian);
      const arr = linkMap.get(idP) ?? [];
      arr.push(String(row.id_tp));
      linkMap.set(idP, arr);
    }
    for (const item of items) {
      item.tp_ids = linkMap.get(item.id_penilaian) ?? [];
    }
  }
  return { items };
}

/**
 * Satu penilaian beserta roster lengkap rombelnya.
 *
 * Roster diambil dari `siswa_data` dan di-LEFT JOIN ke `nilai_siswa`, bukan
 * sebaliknya: siswa yang belum punya baris nilai tetap harus muncul di layar
 * guru dengan kolom kosong. Mengambil dari `nilai_siswa` saja menyembunyikan
 * anak yang justru paling perlu dinilai.
 */
export async function getAssessment(
  client: Client,
  idPenilaian: string,
): Promise<PenilaianDetail> {
  const kepala = await client.execute({
    sql: `SELECT p.id_penilaian, p.id_tahun_ajaran, p.semester, p.id_rombel,
                 p.id_mapel, p.id_guru, p.jenis, p.nama_penilaian, p.tanggal,
                 p.bobot, p.kkm, p.nilai_maks, p.catatan,
                 p.created_at, p.updated_at,
                 COALESCE(m.nama_mapel, '') AS nama_mapel,
                 COALESCE(r.nama_rombel, '') AS nama_rombel,
                 ${JENIS_EFEKTIF_SQL} AS id_jenis,
                 COALESCE(j.nama, p.jenis) AS nama_jenis,
                 p.peran_kurikulum
            FROM nilai_penilaian p
            LEFT JOIN akademik_mapel m ON m.id_mapel = p.id_mapel
            LEFT JOIN akademik_rombel r ON r.id_rombel = p.id_rombel
            LEFT JOIN nilai_jenis j ON j.id_jenis = ${JENIS_EFEKTIF_SQL}
           WHERE p.id_penilaian = ?
           LIMIT 1;`,
    args: [idPenilaian],
  });

  const baris = kepala.rows[0];
  if (!baris) throw new GradeNotFoundError("Penilaian tidak ditemukan.");
  const linkRes = await client.execute({
    sql: "SELECT id_tp FROM nilai_penilaian_tp WHERE id_penilaian = ?;",
    args: [idPenilaian],
  });
  const idJenisPenilaian =
    baris.id_jenis == null ? null : String(baris.id_jenis);
  const peranRaw =
    baris.peran_kurikulum == null ? null : String(baris.peran_kurikulum);
  const penilaian = {
    ...(baris as unknown as PenilaianDetail["penilaian"]),
    peran_kurikulum: turunkanPeranKurikulum(peranRaw, idJenisPenilaian),
    tp_ids: linkRes.rows.map((r) => String(r.id_tp)),
  };

  const roster = await client.execute({
    sql: `SELECT s.id_siswa, s.nama_lengkap, COALESCE(s.nis, '') AS nis,
                 n.id_nilai, n.skor, n.keterangan
            FROM siswa_data s
            LEFT JOIN nilai_siswa n
                   ON n.id_siswa = s.id_siswa AND n.id_penilaian = ?
           WHERE s.id_rombel = ? AND s.status = 'Aktif'
        ORDER BY s.nama_lengkap ASC
           LIMIT 200;`,
    args: [idPenilaian, String(baris.id_rombel)],
  });

  return {
    penilaian,
    items: roster.rows as unknown as NilaiSiswaItem[],
  };
}

/**
 * Cermin `jenis_untuk_simpan`: klien baru mengirim `id_jenis`, klien lama
 * hanya `jenis`. Kolom `jenis` tetap terisi nama yang lolos CHECK lama.
 */
async function jenisUntukSimpan(
  client: Client,
  draft: PenilaianDraft,
  idPenilaian: string,
  baru: boolean,
): Promise<{ idJenis: string; jenis: string }> {
  const idJenis = String(draft.id_jenis ?? "").trim();
  if (!idJenis) {
    const lama = String(draft.jenis ?? "");
    const id = (JENIS_PENILAIAN as readonly string[]).includes(lama)
      ? idJenisEfektif(null, lama)
      : null;
    if (!id) throw jenisTidakDikenal(lama);
    return { idJenis: id, jenis: lama };
  }
  const baris = await client.execute({
    sql: "SELECT is_aktif FROM nilai_jenis WHERE id_jenis = ?;",
    args: [idJenis],
  });
  if (!baris.rows[0]) {
    throw new GradeValidationError("Jenis penilaian tidak ditemukan.");
  }
  if (Number(baris.rows[0].is_aktif) !== 1) {
    const tersimpan = baru
      ? null
      : await client.execute({
          sql: `SELECT ${JENIS_EFEKTIF_SQL} AS id_jenis FROM nilai_penilaian p WHERE p.id_penilaian = ?;`,
          args: [idPenilaian],
        });
    if (String(tersimpan?.rows[0]?.id_jenis ?? "") !== idJenis) {
      throw new GradeValidationError("Jenis penilaian ini nonaktif.");
    }
  }
  return { idJenis, jenis: jenisWarisan(idJenis) };
}

export async function saveAssessment(
  client: Client,
  draft: PenilaianDraft,
): Promise<{ idPenilaian: string }> {
  const idMasuk = String(draft.id_penilaian ?? "").trim();
  const baru = !idMasuk;
  const id = idMasuk || buatIdNilai("nil-");

  const idTahunAjaran = teksWajib(
    draft.id_tahun_ajaran,
    "Tahun ajaran wajib diisi.",
  );
  const idRombel = teksWajib(draft.id_rombel, "Rombel wajib diisi.");
  const idMapel = teksWajib(draft.id_mapel, "Mata pelajaran wajib diisi.");
  const idGuru = teksWajib(draft.id_guru, "Guru pengampu wajib diisi.");
  const nama = teksWajib(draft.nama_penilaian, "Nama penilaian wajib diisi.");
  const tanggal = teksWajib(draft.tanggal, "Tanggal penilaian wajib diisi.");

  // Tolak enum asing (jangan dinormalkan) agar tidak gagal CHECK constraint saat INSERT/push.
  if (!(SEMESTER_LIST as readonly string[]).includes(draft.semester)) {
    throw new GradeValidationError("Semester tidak dikenal.");
  }
  await pastikanRombelTidakBeku(
    client,
    idTahunAjaran,
    draft.semester,
    idRombel,
  );
  const { idJenis, jenis } = await jenisUntukSimpan(client, draft, id, baru);

  const bobotRaw =
    draft.bobot === undefined || draft.bobot === null ? 1 : Number(draft.bobot);
  const nilaiMaks =
    draft.nilai_maks === undefined || draft.nilai_maks === null
      ? 100
      : Number(draft.nilai_maks);
  if (!Number.isInteger(nilaiMaks) || nilaiMaks < 1 || nilaiMaks > 1000) {
    throw new GradeValidationError(
      "Nilai maksimum harus bilangan bulat 1 sampai 1000.",
    );
  }

  const terpakaiRes = await client.execute({
    sql: `SELECT COALESCE(SUM(p.bobot), 0) AS terpakai
            FROM nilai_penilaian p
           WHERE p.id_tahun_ajaran = ?1 AND p.semester = ?2 AND p.id_rombel = ?3
             AND p.id_mapel = ?4 AND ${JENIS_EFEKTIF_SQL} = ?5
             AND p.id_penilaian <> ?6;`,
    args: [idTahunAjaran, draft.semester, idRombel, idMapel, idJenis, id],
  });
  const terpakaiLain = Number(terpakaiRes.rows[0]?.terpakai ?? 0);

  let bobotLama: number | null = null;
  if (!baru) {
    const lamaRes = await client.execute({
      sql: `SELECT p.bobot, p.id_tahun_ajaran, p.semester, p.id_rombel, p.id_mapel,
                   ${JENIS_EFEKTIF_SQL} AS id_jenis_lama,
                   (SELECT MAX(n.skor) FROM nilai_siswa n
                     WHERE n.id_penilaian = p.id_penilaian AND n.skor IS NOT NULL) AS maks_skor
              FROM nilai_penilaian p
             WHERE p.id_penilaian = ?1
             LIMIT 1;`,
      args: [id],
    });
    const lama = lamaRes.rows[0];
    if (lama) {
      const maksSkor =
        lama.maks_skor === null || lama.maks_skor === undefined
          ? null
          : Number(lama.maks_skor);
      if (maksSkor !== null && nilaiMaks < maksSkor) {
        throw new GradeValidationError(
          `Nilai maksimum tidak boleh lebih kecil dari skor siswa yang sudah tercatat (${maksSkor}).`,
        );
      }
      if (
        String(lama.id_tahun_ajaran) === idTahunAjaran &&
        String(lama.semester) === draft.semester &&
        String(lama.id_rombel) === idRombel &&
        String(lama.id_mapel) === idMapel &&
        String(lama.id_jenis_lama ?? "") === idJenis
      ) {
        bobotLama = Number(lama.bobot);
      }
    }
  }

  const validBobot = validateBobotPenilaian(bobotRaw, terpakaiLain, bobotLama);
  if (!validBobot.ok) {
    throw new GradeValidationError(validBobot.error);
  }
  const bobot = validBobot.value;

  // Keunikan ditegakkan di APLIKASI, bukan UNIQUE constraint: tabel ini
  // melewati outbox pada jalur Desktop, dan UNIQUE akan mematikan push
  // perangkat kedua secara permanen.
  const bentrok = await client.execute({
    sql: `SELECT nama_penilaian FROM nilai_penilaian
           WHERE id_tahun_ajaran = ? AND semester = ? AND id_rombel = ?
             AND id_mapel = ? AND LOWER(TRIM(nama_penilaian)) = LOWER(TRIM(?))
             AND id_penilaian <> ?
           LIMIT 1;`,
    args: [idTahunAjaran, draft.semester, idRombel, idMapel, nama, id],
  });
  if (bentrok.rows[0]) {
    throw new GradeValidationError(
      `Penilaian bernama '${String(bentrok.rows[0].nama_penilaian)}' sudah ada pada mata pelajaran dan rombel ini di semester yang sama.`,
    );
  }

  // KKM dibekukan: hanya diambil dari draft/mapel saat baris BARU dibuat.
  let kkm: number;
  if (baru) {
    const bawaan = await client.execute({
      sql: "SELECT kkm FROM akademik_mapel WHERE id_mapel = ? LIMIT 1;",
      args: [idMapel],
    });
    kkm = Math.min(
      100,
      Math.max(0, Number(draft.kkm ?? bawaan.rows[0]?.kkm ?? 75)),
    );
  } else {
    const tersimpan = await client.execute({
      sql: "SELECT kkm FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
      args: [id],
    });
    kkm = Number(tersimpan.rows[0]?.kkm ?? 75);
  }

  const peranCheck = validatePeranKurikulum(draft.peran_kurikulum);
  if (!peranCheck.ok) {
    throw new GradeValidationError(peranCheck.error);
  }
  let peranKurikulum = peranCheck.value;
  if (!peranKurikulum) {
    if (baru) {
      peranKurikulum = turunkanPeranKurikulum(null, idJenis);
    } else {
      const lamaPeran = await client.execute({
        sql: "SELECT peran_kurikulum FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
        args: [id],
      });
      const raw =
        lamaPeran.rows[0]?.peran_kurikulum == null
          ? null
          : String(lamaPeran.rows[0].peran_kurikulum);
      peranKurikulum = turunkanPeranKurikulum(raw, idJenis);
    }
  }

  await client.execute({
    sql: `INSERT INTO nilai_penilaian (
            id_penilaian, id_tahun_ajaran, semester, id_rombel, id_mapel, id_guru,
            jenis, nama_penilaian, tanggal, bobot, kkm, nilai_maks, catatan,
            created_at, updated_at, id_jenis, peran_kurikulum
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), ?, ?)
          ON CONFLICT(id_penilaian) DO UPDATE SET
            id_jenis = excluded.id_jenis,
            peran_kurikulum = excluded.peran_kurikulum,
            id_tahun_ajaran = excluded.id_tahun_ajaran,
            semester = excluded.semester,
            id_rombel = excluded.id_rombel,
            id_mapel = excluded.id_mapel,
            id_guru = excluded.id_guru,
            jenis = excluded.jenis,
            nama_penilaian = excluded.nama_penilaian,
            tanggal = excluded.tanggal,
            bobot = excluded.bobot,
            nilai_maks = excluded.nilai_maks,
            catatan = excluded.catatan,
            updated_at = excluded.updated_at;`,
    args: [
      id,
      idTahunAjaran,
      draft.semester,
      idRombel,
      idMapel,
      idGuru,
      jenis,
      nama,
      tanggal,
      bobot,
      kkm,
      nilaiMaks,
      draft.catatan?.trim() || null,
      idJenis,
      peranKurikulum,
    ],
  });

  if (draft.tp_ids !== undefined) {
    const tpCheck = validateTpIds(draft.tp_ids);
    if (!tpCheck.ok) throw new GradeValidationError(tpCheck.error);
    if (tpCheck.value.length > 0) {
      const placeholders = tpCheck.value.map(() => "?").join(", ");
      const cekRes = await client.execute({
        sql: `SELECT COUNT(*) AS jumlah FROM master_tp WHERE id_tp IN (${placeholders});`,
        args: tpCheck.value,
      });
      if (Number(cekRes.rows[0]?.jumlah ?? 0) !== tpCheck.value.length) {
        throw new GradeValidationError(
          "Sebagian TP yang dipilih tidak ditemukan di Master TP.",
        );
      }
    }
    await client.execute({
      sql: "DELETE FROM nilai_penilaian_tp WHERE id_penilaian = ?;",
      args: [id],
    });
    for (const idTp of tpCheck.value) {
      await client.execute({
        sql: `INSERT INTO nilai_penilaian_tp (id_tautan, id_penilaian, id_tp, created_at)
              VALUES (?, ?, ?, datetime('now'))
              ON CONFLICT(id_tautan) DO NOTHING;`,
        args: [idTautanPenilaianTp(id, idTp), id, idTp],
      });
    }
  }

  return { idPenilaian: id };
}

/**
 * Simpan skor satu kelas sekaligus, dalam SATU batch transaksional.
 *
 * Kegagalan di tengah tidak boleh meninggalkan separuh kelas tersimpan: guru
 * tidak punya cara mengetahui mana yang sudah masuk.
 */
export async function saveScores(
  client: Client,
  draft: SimpanNilaiDraft,
): Promise<{ tersimpan: number }> {
  const idPenilaian = teksWajib(
    draft.id_penilaian,
    "Penilaian wajib dipilih sebelum menyimpan nilai.",
  );

  const kepala = await client.execute({
    sql: "SELECT nilai_maks, id_tahun_ajaran, semester, id_rombel FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
    args: [idPenilaian],
  });
  const barisKepala = kepala.rows[0];
  if (!barisKepala) throw new GradeNotFoundError("Penilaian tidak ditemukan.");
  await pastikanRombelTidakBeku(
    client,
    String(barisKepala.id_tahun_ajaran),
    String(barisKepala.semester),
    String(barisKepala.id_rombel),
  );
  const nilaiMaks = Number(barisKepala.nilai_maks ?? 100);

  const tersedia = await client.execute({
    sql: "SELECT id_nilai, id_siswa FROM nilai_siswa WHERE id_penilaian = ? LIMIT 400;",
    args: [idPenilaian],
  });
  const idPerSiswa = new Map<string, string>(
    tersedia.rows.map((baris) => [
      String(baris.id_siswa),
      String(baris.id_nilai),
    ]),
  );

  const pernyataan = [];
  for (const item of draft.items ?? []) {
    const idSiswa = String(item.id_siswa ?? "").trim();
    if (!idSiswa) continue;

    // `null` DISIMPAN sebagai NULL, bukan dilewati dan bukan diubah jadi nol.
    // Guru yang mengosongkan kembali sebuah nilai berhak mengembalikan anak itu
    // ke keadaan "belum dinilai".
    const skor =
      item.skor === null || item.skor === undefined ? null : Number(item.skor);
    if (
      skor !== null &&
      (!Number.isFinite(skor) || skor < 0 || skor > nilaiMaks)
    ) {
      throw new GradeValidationError(
        `Nilai ${item.skor} di luar rentang yang diizinkan (0 sampai ${nilaiMaks}).`,
      );
    }

    const idNilai = idPerSiswa.get(idSiswa) ?? buatIdNilai("nis-");
    pernyataan.push({
      sql: `INSERT INTO nilai_siswa (
              id_nilai, id_penilaian, id_siswa, skor, keterangan, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(id_nilai) DO UPDATE SET
              skor = excluded.skor,
              keterangan = excluded.keterangan,
              updated_at = excluded.updated_at;`,
      args: [
        idNilai,
        idPenilaian,
        idSiswa,
        skor,
        item.keterangan?.trim() || null,
      ],
    });
  }

  if (pernyataan.length > 0) {
    await client.batch(pernyataan, "write");
  }
  return { tersimpan: pernyataan.length };
}

/** Hapus penilaian beserta detail nilainya secara atomik dalam satu batch (tabel tersinkron tanpa FK). */
export async function deleteAssessment(
  client: Client,
  idPenilaian: string,
): Promise<void> {
  const ada = await client.execute({
    sql: "SELECT id_penilaian, id_tahun_ajaran, semester, id_rombel FROM nilai_penilaian WHERE id_penilaian = ? LIMIT 1;",
    args: [idPenilaian],
  });
  const adaRow = ada.rows[0];
  if (!adaRow) throw new GradeNotFoundError("Penilaian tidak ditemukan.");
  await pastikanRombelTidakBeku(
    client,
    String(adaRow.id_tahun_ajaran),
    String(adaRow.semester),
    String(adaRow.id_rombel),
  );

  await client.batch(
    [
      {
        sql: "DELETE FROM nilai_penilaian_tp WHERE id_penilaian = ?;",
        args: [idPenilaian],
      },
      {
        sql: "DELETE FROM nilai_siswa WHERE id_penilaian = ?;",
        args: [idPenilaian],
      },
      {
        sql: "DELETE FROM nilai_penilaian WHERE id_penilaian = ?;",
        args: [idPenilaian],
      },
    ],
    "write",
  );
}
