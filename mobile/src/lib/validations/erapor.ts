import {
  AngkaExcel,
  createXlsxWorkbook,
  createZipArchive,
  type LembarXlsx,
} from "@/lib/client/xlsx-writer";
import type { BahanErapor } from "@/types/grades";
import type {
  EraporExportProfileItem,
  SumberKolomErapor,
} from "./erapor-profile";
import { potongUnicode } from "./intrakurikuler";
import { hitungSemesterIdDapodik, labelKelompokMapel } from "./jenjang";
import { bulatAkhir } from "./nilai-akhir";

/**
 * Penyusun berkas ekspor e-Rapor (Fase N3). Fungsi murni yang berjalan di
 * klien ketiga build dari bahan `erapor` (Rust maupun TS), sehingga satu
 * aturan saja yang menentukan isi berkas. Judul kolom mengikuti templat yang
 * diberikan sekolah apa adanya.
 */

export interface PemetaanErapor {
  /** Jenis penilaian untuk Sumatif Lingkup Materi. */
  lm: string;
  /** Jenis untuk Sumatif Tengah Semester. */
  sts: string;
  /** Jenis untuk Sumatif Akhir Semester. */
  sas: string;
}

export const PEMETAAN_BAWAAN: PemetaanErapor = {
  lm: "jns-uh",
  sts: "jns-uts",
  sas: "jns-uas",
};

/** Jumlah kolom Sumatif LM di templat; lebih banyak LM menambah kolom. */
export const KOLOM_LM_TEMPLAT = 3;

const KOLOM_AWAL = [
  "ID_Nilai",
  "Tahun_Ajaran",
  "Semester",
  "Tingkat_Kelas",
  "Rombel",
  "NISN",
  "NIPD / NIS",
  "Nama_Peserta_Didik",
  "Kode_Mapel",
  "Nama_Mata_Pelajaran",
  "Nama_Guru_Pengampu",
];

const KOLOM_AKHIR = [
  "Rata_Sumatif_LM (Auto)",
  "Sumatif_Tengah_Semester (STS)",
  "Sumatif_Akhir_Semester (SAS)",
  "Nilai_Akhir_Rapor (Auto)",
  "Kode_TP_Tercapai (Max)",
  "Kode_TP_Perlu_Bimbingan (Min)",
  "Capaian_Kompetensi_Tertinggi (Deskripsi Auto/Edit)",
  "Capaian_Kompetensi_Terendah (Deskripsi Auto/Edit)",
];

const ROMAWI = [
  "",
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
  "XIII",
];

export function labelTingkat(tingkat: number): string {
  const romawi = ROMAWI[tingkat];
  return romawi ? `${romawi} (${tingkat})` : String(tingkat);
}

export function labelSemester(semester: string): string {
  return semester === "Genap" ? "2 (Genap)" : "1 (Ganjil)";
}

/** Skor ke skala 0-100, dibulatkan seperti nilai akhir N2. */
export function skalaSeratus(skor: number, nilaiMaks: number): number {
  return bulatAkhir((skor * 100) / Math.max(nilaiMaks, 1));
}

interface NilaiLm {
  nama: string;
  nilai: number;
  kkm: number;
}

/** Kalimat capaian tertinggi: >= 90 sangat baik, >= KKTP baik, lainnya perlu bimbingan. */
export function capaianTertinggi(item: NilaiLm): string {
  if (item.nilai >= 90) {
    return `Menunjukkan penguasaan yang sangat baik dalam ${item.nama}.`;
  }
  if (item.nilai >= item.kkm) {
    return `Menunjukkan penguasaan yang baik dalam ${item.nama}.`;
  }
  return `Mulai memahami ${item.nama}, tetapi masih perlu bimbingan.`;
}

/** Kalimat capaian terendah, dengan batas yang sama. */
export function capaianTerendah(item: NilaiLm): string {
  if (item.nilai < item.kkm) return `Perlu bimbingan dalam ${item.nama}.`;
  if (item.nilai < 90) return `Perlu penguatan dalam ${item.nama}.`;
  return `Dapat ditantang lebih jauh dalam ${item.nama}.`;
}

/**
 * Deskripsi capaian dari penilaian LM yang sudah dinilai: skor tertinggi
 * dan terendah (yang pertama menurut tanggal bila sama). Terendah hanya ada
 * bila ada sedikitnya dua penilaian LM bernilai.
 */
export function deskripsiCapaian(lm: readonly NilaiLm[]): [string, string] {
  if (lm.length === 0) return ["", ""];
  let tinggi = 0;
  lm.forEach((item, i) => {
    if (item.nilai > (lm[tinggi]?.nilai ?? -1)) tinggi = i;
  });
  let rendah = -1;
  lm.forEach((item, i) => {
    if (i === tinggi) return;
    if (rendah < 0 || item.nilai < (lm[rendah]?.nilai ?? 101)) rendah = i;
  });
  const atas = lm[tinggi];
  const bawah = rendah >= 0 ? lm[rendah] : undefined;
  return [
    atas ? capaianTertinggi(atas) : "",
    bawah ? capaianTerendah(bawah) : "",
  ];
}

export type SelErapor = string | number;

export interface PeringatanErapor {
  tanpaNisn: number;
  skorKosong: number;
  tanpaSts: string[];
  tanpaSas: string[];
  lebihTigaLm: string[];
}

export interface BerkasErapor {
  kolom: string[];
  baris: SelErapor[][];
  peringatan: PeringatanErapor;
}

export function adaPeringatan(p: PeringatanErapor): boolean {
  return (
    p.tanpaNisn > 0 ||
    p.skorKosong > 0 ||
    p.tanpaSts.length > 0 ||
    p.tanpaSas.length > 0 ||
    p.lebihTigaLm.length > 0
  );
}

/**
 * Baris berkas: satu baris per mapel × siswa aktif rombel, urut mapel lalu
 * siswa. Skor yang belum diisi menjadi sel kosong; rata dan nilai akhir dari
 * rekap N2 (keputusan E1) dan kosong bila jenisnya belum punya skor sama
 * sekali untuk siswa itu.
 */
export function susunErapor(
  bahan: BahanErapor,
  pemetaan: PemetaanErapor,
  idMapel: string | null = null,
): BerkasErapor {
  const mapel = bahan.mapel.filter((m) => !idMapel || m.id_mapel === idMapel);
  const nLm = Math.max(
    KOLOM_LM_TEMPLAT,
    ...mapel.map(
      (m) => m.penilaian.filter((p) => p.id_jenis === pemetaan.lm).length,
    ),
  );
  const kolom = [
    ...KOLOM_AWAL,
    ...Array.from({ length: nLm }, (_, i) => `Sumatif_LM_${i + 1}`),
    ...KOLOM_AKHIR,
  ];
  const tahunAwal = (/^\d{4}/.exec(bahan.tahun_ajaran) ?? [""])[0];
  const noSemester = bahan.semester === "Genap" ? 2 : 1;
  const peringatan: PeringatanErapor = {
    tanpaNisn: bahan.siswa.filter((s) => !s.nisn.trim()).length,
    skorKosong: 0,
    tanpaSts: [],
    tanpaSas: [],
    lebihTigaLm: [],
  };
  const baris: SelErapor[][] = [];
  let urut = 0;
  for (const m of mapel) {
    const lm = m.penilaian.filter((p) => p.id_jenis === pemetaan.lm);
    const sts = m.penilaian.filter((p) => p.id_jenis === pemetaan.sts);
    const sas = m.penilaian.filter((p) => p.id_jenis === pemetaan.sas);
    if (sts.length === 0) peringatan.tanpaSts.push(m.nama_mapel);
    if (sas.length === 0) peringatan.tanpaSas.push(m.nama_mapel);
    if (lm.length > KOLOM_LM_TEMPLAT) peringatan.lebihTigaLm.push(m.nama_mapel);
    const skor = new Map(
      m.skor.map((s) => [`${s.id_penilaian}|${s.id_siswa}`, s.skor]),
    );
    const rekap = new Map(m.rekap.map((r) => [r.id_siswa, r]));
    for (const s of bahan.siswa) {
      const nilaiDari = (id: string) => skor.get(`${id}|${s.id_siswa}`);
      const terisi = (daftar: typeof lm) =>
        daftar.some((p) => nilaiDari(p.id_penilaian) !== undefined);
      for (const p of [...lm, ...sts, ...sas]) {
        if (nilaiDari(p.id_penilaian) === undefined) peringatan.skorKosong += 1;
      }
      const r = rekap.get(s.id_siswa);
      const rata = (jenis: string, daftar: typeof lm): SelErapor => {
        const nilai = r?.rata[jenis];
        return terisi(daftar) && nilai !== null && nilai !== undefined
          ? bulatAkhir(nilai)
          : "";
      };
      const lmBernilai: NilaiLm[] = [];
      const selLm: SelErapor[] = lm.map((p) => {
        const mentah = nilaiDari(p.id_penilaian);
        if (mentah === undefined) return "";
        const nilai = skalaSeratus(mentah, p.nilai_maks);
        lmBernilai.push({ nama: p.nama_penilaian, nilai, kkm: p.kkm });
        return nilai;
      });
      while (selLm.length < nLm) selLm.push("");
      const [autoTertinggi, autoTerendah] = deskripsiCapaian(lmBernilai);
      const tersimpanDes = m.deskripsi?.find((d) => d.id_siswa === s.id_siswa);
      const tertinggi =
        tersimpanDes?.deskripsi_tertinggi.trim() || autoTertinggi;
      const terendah = tersimpanDes?.deskripsi_terendah.trim() || autoTerendah;
      const kodeTpMax = tersimpanDes?.kode_tp_max ?? "";
      const kodeTpMin = tersimpanDes?.kode_tp_min ?? "";
      urut += 1;
      baris.push([
        `NMP-${tahunAwal}${noSemester}-${String(urut).padStart(3, "0")}`,
        bahan.tahun_ajaran,
        labelSemester(bahan.semester),
        labelTingkat(bahan.tingkat),
        bahan.rombel,
        s.nisn,
        s.nis,
        s.nama,
        m.kode_mapel,
        m.nama_mapel,
        m.guru,
        ...selLm,
        rata(pemetaan.lm, lm),
        rata(pemetaan.sts, sts),
        rata(pemetaan.sas, sas),
        r?.nilai_akhir ?? "",
        kodeTpMax,
        kodeTpMin,
        tertinggi,
        terendah,
      ]);
    }
  }
  return { kolom, baris, peringatan };
}

/** Isi berkas teks bertab seperti templat; tab dan baris baru di sel diganti spasi. */
export function teksBertab(berkas: BerkasErapor): string {
  const sel = (nilai: SelErapor) => String(nilai).replace(/[\t\r\n]+/g, " ");
  return [berkas.kolom, ...berkas.baris]
    .map((baris) => baris.map(sel).join("\t"))
    .join("\n");
}

function isiTokenPrefix(
  teks: string,
  bahan: BahanErapor,
  mapelDipilih: BahanErapor["mapel"][number] | null,
): string {
  const semesterId =
    hitungSemesterIdDapodik(bahan.tahun_ajaran, bahan.semester) ?? "";
  return teks
    .replaceAll("{nama_unit}", bahan.nama_unit?.trim() || "-")
    .replaceAll("{tahun_ajaran}", bahan.tahun_ajaran)
    .replaceAll("{semester}", bahan.semester)
    .replaceAll("{semester_id}", semesterId || "-")
    .replaceAll("{rombel}", bahan.rombel)
    .replaceAll("{fase}", bahan.fase?.trim() || "-")
    .replaceAll(
      "{nama_mapel}",
      mapelDipilih ? mapelDipilih.nama_mapel : "Semua Mata Pelajaran",
    )
    .replaceAll(
      "{kode_mapel_dapodik}",
      mapelDipilih?.kode_mapel_dapodik?.trim() ||
        mapelDipilih?.kode_mapel ||
        "-",
    );
}

/**
 * Menyusun `LembarXlsx` sesuai profil mapper 4 jenjang (`FR-26`).
 * Kolom `teks` menjaga NISN/NIS tetap string (nol depan tidak hilang).
 */
export function susunLembarEraporProfil(
  bahan: BahanErapor,
  profil: EraporExportProfileItem,
  pemetaan: PemetaanErapor,
  idMapel: string | null = null,
): LembarXlsx {
  const mapel = bahan.mapel.filter((m) => !idMapel || m.id_mapel === idMapel);
  const mapelTunggal = mapel.length === 1 ? (mapel[0] ?? null) : null;
  const tahunAwal = (/^\d{4}/.exec(bahan.tahun_ajaran) ?? [""])[0];
  const noSemester = bahan.semester === "Genap" ? 2 : 1;
  const semesterId =
    hitungSemesterIdDapodik(bahan.tahun_ajaran, bahan.semester) ?? "";
  const maksKarakter =
    profil.maks_karakter_deskripsi || bahan.maks_karakter_deskripsi || 300;

  const prefixRows = profil.prefix_rows.map((baris) =>
    baris.map((sel) => isiTokenPrefix(sel, bahan, mapelTunggal)),
  );
  const headers = profil.kolom.map((k) => k.judul);
  const lebar = profil.kolom.map((k) => k.lebar);
  const rows: unknown[][] = [];

  let urut = 0;
  for (const m of mapel) {
    const lm = m.penilaian.filter((p) => p.id_jenis === pemetaan.lm);
    const sts = m.penilaian.filter((p) => p.id_jenis === pemetaan.sts);
    const sas = m.penilaian.filter((p) => p.id_jenis === pemetaan.sas);
    const skor = new Map(
      m.skor.map((s) => [`${s.id_penilaian}|${s.id_siswa}`, s.skor]),
    );
    const rekap = new Map(m.rekap.map((r) => [r.id_siswa, r]));
    const kelompokLabel = labelKelompokMapel(
      m.kelompok ?? "Wajib",
      bahan.jenjang,
    );

    for (const s of bahan.siswa) {
      urut += 1;
      const nilaiDari = (id: string) => skor.get(`${id}|${s.id_siswa}`);
      const terisi = (daftar: typeof lm) =>
        daftar.some((p) => nilaiDari(p.id_penilaian) !== undefined);
      const r = rekap.get(s.id_siswa);
      const rataAngka = (jenis: string, daftar: typeof lm): number | null => {
        const nilai = r?.rata[jenis];
        return terisi(daftar) && nilai !== null && nilai !== undefined
          ? bulatAkhir(nilai)
          : null;
      };
      const lmBernilai: NilaiLm[] = [];
      for (const p of lm) {
        const mentah = nilaiDari(p.id_penilaian);
        if (mentah === undefined) continue;
        lmBernilai.push({
          nama: p.nama_penilaian,
          nilai: skalaSeratus(mentah, p.nilai_maks),
          kkm: p.kkm,
        });
      }
      const [autoTertinggi, autoTerendah] = deskripsiCapaian(lmBernilai);
      const tersimpanDes = m.deskripsi?.find((d) => d.id_siswa === s.id_siswa);
      const tertinggi = potongUnicode(
        tersimpanDes?.deskripsi_tertinggi.trim() || autoTertinggi,
        maksKarakter,
      );
      const terendah = potongUnicode(
        tersimpanDes?.deskripsi_terendah.trim() || autoTerendah,
        maksKarakter,
      );

      const nilaiSumber = (
        sumber: SumberKolomErapor,
      ): string | number | null => {
        switch (sumber) {
          case "no":
            return urut;
          case "id_nilai":
            return `NMP-${tahunAwal}${noSemester}-${String(urut).padStart(3, "0")}`;
          case "tahun_ajaran":
            return bahan.tahun_ajaran;
          case "semester":
            return labelSemester(bahan.semester);
          case "semester_id":
            return semesterId;
          case "tingkat":
            return labelTingkat(bahan.tingkat);
          case "fase":
            return bahan.fase ?? "";
          case "rombel":
            return bahan.rombel;
          case "nisn":
            return s.nisn;
          case "nis":
            return s.nis;
          case "nama_siswa":
            return s.nama;
          case "kelompok_mapel":
            return kelompokLabel;
          case "kode_mapel":
            return m.kode_mapel;
          case "kode_mapel_dapodik":
            return m.kode_mapel_dapodik?.trim() || m.kode_mapel;
          case "nama_mapel":
            return m.nama_mapel;
          case "nama_mapel_dapodik":
            return m.nama_mapel_dapodik?.trim() || m.nama_mapel;
          case "guru":
            return m.guru;
          case "rata_lm":
            return rataAngka(pemetaan.lm, lm);
          case "sts":
            return rataAngka(pemetaan.sts, sts);
          case "sas":
            return rataAngka(pemetaan.sas, sas);
          case "nilai_akhir": {
            const na = r?.nilai_akhir;
            if (na === null || na === undefined) return null;
            return Math.max(0, Math.min(100, Math.round(na)));
          }
          case "kode_tp_max":
            return tersimpanDes?.kode_tp_max ?? "";
          case "kode_tp_min":
            return tersimpanDes?.kode_tp_min ?? "";
          case "deskripsi_tertinggi":
            return tertinggi;
          case "deskripsi_terendah":
            return terendah;
        }
      };

      rows.push(
        profil.kolom.map((k) => {
          const val = nilaiSumber(k.sumber);
          if (val === null || val === undefined || val === "") return "";
          if (k.tipe === "angka" && typeof val === "number") {
            return new AngkaExcel(val);
          }
          return String(val);
        }),
      );
    }
  }

  return {
    nama: profil.nama_sheet,
    prefixRows,
    barisHeader: profil.baris_header,
    barisMulaiData: profil.baris_mulai_data,
    headers,
    rows,
    lebar,
    kolomBeku: Math.min(3, Math.max(0, headers.length - 1)),
  };
}

export function buatBufferXlsxProfil(
  bahan: BahanErapor,
  profil: EraporExportProfileItem,
  pemetaan: PemetaanErapor,
  idMapel: string | null = null,
): Uint8Array {
  return createXlsxWorkbook([
    susunLembarEraporProfil(bahan, profil, pemetaan, idMapel),
  ]);
}

function slugNamaBerkas(teks: string): string {
  return teks
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Bundel `.zip` satu rombel: 1 berkas `.xlsx` per mata pelajaran + ringkasan.txt.
 */
export function buatBundelZipErapor(
  bahan: BahanErapor,
  profil: EraporExportProfileItem,
  pemetaan: PemetaanErapor,
): Uint8Array {
  const encoder = new TextEncoder();
  const zipEntries = bahan.mapel.map((m, idx) => {
    const nomor = String(idx + 1).padStart(2, "0");
    const namaSlug = slugNamaBerkas(m.nama_mapel) || m.id_mapel;
    const xlsx = buatBufferXlsxProfil(bahan, profil, pemetaan, m.id_mapel);
    return {
      name: `${nomor}-${namaSlug}.xlsx`,
      data: xlsx,
    };
  });
  const ringkasan = [
    `Bundel Ekspor e-Rapor`,
    `Profil: ${profil.nama_profile} (${profil.kode_profile})`,
    `Jenjang: ${bahan.jenjang ?? "-"} | Rombel: ${bahan.rombel} | Fase: ${bahan.fase ?? "-"}`,
    `Tahun Ajaran: ${bahan.tahun_ajaran} | Semester: ${bahan.semester}`,
    `Jumlah Mapel: ${bahan.mapel.length} | Jumlah Siswa: ${bahan.siswa.length}`,
    `Dicetak: ${bahan.dicetak} WIB`,
  ].join("\n");
  zipEntries.push({
    name: "ringkasan-ekspor.txt",
    data: encoder.encode(ringkasan),
  });
  return createZipArchive(zipEntries);
}
