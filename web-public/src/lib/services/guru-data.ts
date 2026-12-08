import type { Client } from "@libsql/client";

export interface TahunAjaranAktif {
  idTahunAjaran: string;
  namaTahun: string;
  semester: "Ganjil" | "Genap";
}

export interface PenugasanGuruItem {
  idPenugasan: string;
  idTahunAjaran: string;
  namaTahun: string;
  semester: string;
  tahunAktif: boolean;
  idRombel: string;
  namaRombel: string;
  tingkat: number;
  namaUnit: string | null;
  idMapel: string;
  kodeMapel: string;
  namaMapel: string;
  kkm: number;
  jumlahSiswa: number;
}

export interface JenisNilaiAktif {
  idJenis: string;
  nama: string;
  bobot: number;
  urutan: number;
}

export interface KonteksAkademikGuru {
  tahunAktif: TahunAjaranAktif | null;
  penugasanAktif: PenugasanGuruItem[];
  penugasanRiwayat: PenugasanGuruItem[];
  jenisNilai: JenisNilaiAktif[];
  ringkasan: {
    totalMapelAktif: number;
    totalRombelAktif: number;
    totalSiswaAktif: number;
  };
}

async function muatPenugasanGuru(client: Client, idGuru: string) {
  const sqlDenganUnit = `SELECT gm.id_penugasan, gm.id_tahun_ajaran,
                                ta.nama_tahun, ta.semester, ta.is_aktif AS tahun_aktif,
                                r.id_rombel, r.nama_rombel, r.tingkat,
                                u.nama_unit AS nama_unit,
                                m.id_mapel, m.kode_mapel, m.nama_mapel, m.kkm,
                                (SELECT COUNT(*)
                                   FROM siswa_data sd
                                  WHERE sd.id_rombel = r.id_rombel AND sd.status = 'Aktif') AS jumlah_siswa
                           FROM akademik_guru_mapel gm
                           JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = gm.id_tahun_ajaran
                           JOIN akademik_rombel r ON r.id_rombel = gm.id_rombel
                      LEFT JOIN akademik_unit u ON u.id_unit = r.id_unit
                           JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel
                          WHERE gm.id_guru = ?
                            AND r.is_aktif = 1
                            AND m.is_aktif = 1
                          ORDER BY ta.is_aktif DESC, ta.nama_tahun DESC, r.tingkat ASC, r.nama_rombel ASC, m.nama_mapel ASC
                          LIMIT 500;`;
  try {
    return await client.execute({ sql: sqlDenganUnit, args: [idGuru] });
  } catch (error) {
    const pesan = error instanceof Error ? error.message : String(error);
    if (!/no such table|no such column/i.test(pesan)) {
      throw error;
    }
    return client.execute({
      sql: `SELECT gm.id_penugasan, gm.id_tahun_ajaran,
                   ta.nama_tahun, ta.semester, ta.is_aktif AS tahun_aktif,
                   r.id_rombel, r.nama_rombel, r.tingkat,
                   NULL AS nama_unit,
                   m.id_mapel, m.kode_mapel, m.nama_mapel, m.kkm,
                   (SELECT COUNT(*)
                      FROM siswa_data sd
                     WHERE sd.id_rombel = r.id_rombel AND sd.status = 'Aktif') AS jumlah_siswa
              FROM akademik_guru_mapel gm
              JOIN akademik_tahun_ajaran ta ON ta.id_tahun_ajaran = gm.id_tahun_ajaran
              JOIN akademik_rombel r ON r.id_rombel = gm.id_rombel
              JOIN akademik_mapel m ON m.id_mapel = gm.id_mapel
             WHERE gm.id_guru = ?
               AND r.is_aktif = 1
               AND m.is_aktif = 1
             ORDER BY ta.is_aktif DESC, ta.nama_tahun DESC, r.tingkat ASC, r.nama_rombel ASC, m.nama_mapel ASC
             LIMIT 500;`,
      args: [idGuru],
    });
  }
}

export async function muatKonteksAkademikGuru(
  client: Client,
  idGuru: string,
): Promise<KonteksAkademikGuru> {
  const [taRes, tugasRes, jenisRes] = await Promise.all([
    client.execute(
      `SELECT id_tahun_ajaran, nama_tahun, semester
         FROM akademik_tahun_ajaran
        WHERE is_aktif = 1
        LIMIT 1;`,
    ),
    muatPenugasanGuru(client, idGuru),
    client.execute(
      `SELECT id_jenis, nama, bobot, urutan
         FROM nilai_jenis
        WHERE is_aktif = 1
        ORDER BY urutan ASC, nama ASC
        LIMIT 50;`,
    ),
  ]);

  const taRow = taRes.rows[0];
  const tahunAktif: TahunAjaranAktif | null = taRow
    ? {
        idTahunAjaran: String(taRow.id_tahun_ajaran),
        namaTahun: String(taRow.nama_tahun ?? ""),
        semester: String(taRow.semester) === "Genap" ? "Genap" : "Ganjil",
      }
    : null;

  const semuaTugas: PenugasanGuruItem[] = tugasRes.rows.map((baris) => ({
    idPenugasan: String(baris.id_penugasan),
    idTahunAjaran: String(baris.id_tahun_ajaran),
    namaTahun: String(baris.nama_tahun ?? ""),
    semester: String(baris.semester ?? ""),
    tahunAktif: Number(baris.tahun_aktif ?? 0) === 1,
    idRombel: String(baris.id_rombel),
    namaRombel: String(baris.nama_rombel ?? ""),
    tingkat: Number(baris.tingkat ?? 0),
    namaUnit: baris.nama_unit ? String(baris.nama_unit) : null,
    idMapel: String(baris.id_mapel),
    kodeMapel: String(baris.kode_mapel ?? ""),
    namaMapel: String(baris.nama_mapel ?? ""),
    kkm: Number(baris.kkm ?? 75),
    jumlahSiswa: Number(baris.jumlah_siswa ?? 0),
  }));

  const penugasanAktif = semuaTugas.filter((t) =>
    tahunAktif ? t.idTahunAjaran === tahunAktif.idTahunAjaran : t.tahunAktif,
  );
  const penugasanRiwayat = semuaTugas.filter((t) =>
    tahunAktif ? t.idTahunAjaran !== tahunAktif.idTahunAjaran : !t.tahunAktif,
  );

  const mapelUnik = new Set(penugasanAktif.map((t) => t.idMapel));
  const rombelUnik = new Map<string, number>();
  for (const t of penugasanAktif) {
    if (!rombelUnik.has(t.idRombel)) {
      rombelUnik.set(t.idRombel, t.jumlahSiswa);
    }
  }
  let totalSiswaAktif = 0;
  for (const jml of rombelUnik.values()) totalSiswaAktif += jml;

  const jenisNilai: JenisNilaiAktif[] = jenisRes.rows.map((baris) => ({
    idJenis: String(baris.id_jenis),
    nama: String(baris.nama ?? ""),
    bobot: Number(baris.bobot ?? 0),
    urutan: Number(baris.urutan ?? 0),
  }));

  return {
    tahunAktif,
    penugasanAktif,
    penugasanRiwayat,
    jenisNilai,
    ringkasan: {
      totalMapelAktif: mapelUnik.size,
      totalRombelAktif: rombelUnik.size,
      totalSiswaAktif,
    },
  };
}
