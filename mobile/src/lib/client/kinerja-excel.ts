"use client";

/**
 * Ekspor Excel penilaian kinerja (HRIS Fase 5): satu pegawai atau beberapa
 * pegawai terpilih ke dua sheet (Ringkasan & Rincian Aspek). Angka disimpan
 * sebagai `AngkaExcel` agar mudah diolah ulang di spreadsheet.
 */
import {
  type AspekKinerja,
  kalimatRincian,
  type RincianKinerja,
  STATUS_FINAL,
  TIPE_MANUAL,
  uraiRincian,
} from "@/lib/validations/hr-kinerja";
import { type DownloadResult, saveFileWithPicker } from "./download";
import { AngkaExcel, createXlsxWorkbook, type LembarXlsx } from "./xlsx";

const angka = (v: number | null) => (v === null ? "" : new AngkaExcel(v));

function tanggalWib(createdAt: string): string {
  const bersih = createdAt.trim();
  if (!bersih) return "";
  const iso = bersih.includes("T") ? bersih : `${bersih.replace(" ", "T")}Z`;
  const waktu = new Date(iso);
  if (Number.isNaN(waktu.getTime())) return "";
  return new Date(waktu.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Susun dua sheet Excel (Ringkasan + Rincian Aspek) untuk penilaian Final. */
export function lembarExcelKinerja(
  daftar: readonly RincianKinerja[],
): LembarXlsx[] {
  if (daftar.length === 0) {
    throw new Error("Pilih minimal satu penilaian Final untuk diekspor.");
  }
  const ringkasanRows: unknown[][] = [];
  const aspekRows: unknown[][] = [];

  for (const [indeks, r] of daftar.entries()) {
    if (r.status !== STATUS_FINAL) {
      throw new Error("Hanya penilaian Final yang bisa diekspor.");
    }
    const p = r.penilaian;
    const keputusanFinal = r.keputusan
      .filter((k) => k.jenis === STATUS_FINAL)
      .at(-1);
    const tglFinal = tanggalWib(keputusanFinal?.created_at ?? "");
    const nilaiPersen =
      r.nilai_akhir === null ? null : Math.round(r.nilai_akhir) / 100;

    ringkasanRows.push([
      new AngkaExcel(indeks + 1),
      p.nama,
      p.kelompok,
      p.unit,
      p.jabatan,
      p.status_kepegawaian,
      p.periode_nama,
      `${p.periode_mulai} s.d. ${p.periode_selesai}`,
      p.template_nama,
      p.id_ref ? "Koreksi" : "Awal",
      angka(nilaiPersen),
      r.predikat ?? "",
      p.penilai_nama,
      tglFinal,
      p.catatan,
    ]);

    for (const b of r.nilai) {
      const otomatis = b.tipe !== TIPE_MANUAL;
      const terurai = otomatis ? uraiRincian(b.rincian) : null;
      const rumus = terurai
        ? `${kalimatRincian(terurai)} Dihitung sampai ${terurai.sampai}.`
        : "";
      aspekRows.push([
        p.nama,
        p.periode_nama,
        p.kelompok,
        b.aspek_nama,
        b.tipe,
        new AngkaExcel(b.bobot),
        angka(b.skor),
        angka(b.skor_hitung),
        angka(b.skor === null ? null : (b.skor - 1) * 25),
        b.catatan ?? "",
        rumus,
      ]);
    }
  }

  return [
    {
      nama: "Ringkasan",
      headers: [
        "No",
        "Nama",
        "Kelompok",
        "Unit",
        "Jabatan",
        "Status kepegawaian",
        "Periode",
        "Rentang tanggal",
        "Template",
        "Jenis",
        "Nilai akhir",
        "Predikat",
        "Penilai",
        "Tanggal final",
        "Catatan penilai",
      ],
      kolomBeku: 2,
      rows: ringkasanRows,
    },
    {
      nama: "Rincian Aspek",
      headers: [
        "Nama",
        "Periode",
        "Kelompok",
        "Aspek",
        "Tipe",
        "Bobot",
        "Skor (1-5)",
        "Skor hitungan",
        "Nilai aspek (0-100)",
        "Catatan aspek",
        "Rumus aspek otomatis",
      ],
      kolomBeku: 1,
      rows: aspekRows,
    },
  ];
}

/** Simpan workbook penilaian kinerja terpilih sebagai `.xlsx`. */
export async function unduhExcelKinerja(
  daftar: readonly RincianKinerja[],
  namaBerkas: string,
): Promise<DownloadResult> {
  const bytes = createXlsxWorkbook(lembarExcelKinerja(daftar));
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  return await saveFileWithPicker(blob, namaBerkas, {
    description: "Excel Spreadsheet (*.xlsx)",
    accept: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [
        ".xlsx",
      ],
    },
  });
}

export interface IsianManualSalinan {
  skor: Record<string, { skor: string; catatan: string }>;
  catatanUmum: string;
  tersalin: number;
}

/**
 * Ambil skor & catatan aspek manual dari penilaian acuan untuk template tujuan
 * (dipakai fitur Penilaian Cepat). Aspek otomatis tidak pernah disalin agar
 * tiap pegawai tetap mengikuti hitungan datanya sendiri.
 */
export function salinIsianManualDari(
  sumber: Pick<RincianKinerja, "penilaian" | "nilai">,
  aspekTujuan: readonly Pick<
    AspekKinerja,
    "id_aspek" | "nama" | "tipe" | "is_aktif"
  >[],
): IsianManualSalinan {
  const manualSumber = sumber.nilai.filter((n) => n.tipe === TIPE_MANUAL);
  const perId = new Map(manualSumber.map((n) => [n.id_aspek, n]));
  const perNama = new Map(
    manualSumber.map((n) => [n.aspek_nama.trim().toLowerCase(), n]),
  );

  const skor: Record<string, { skor: string; catatan: string }> = {};
  let tersalin = 0;

  for (const a of aspekTujuan) {
    if (a.is_aktif !== 1 || a.tipe !== TIPE_MANUAL) continue;
    const cocok =
      perId.get(a.id_aspek) ?? perNama.get(a.nama.trim().toLowerCase());
    if (!cocok) continue;
    skor[a.id_aspek] = {
      skor: cocok.skor === null ? "" : String(cocok.skor),
      catatan: cocok.catatan ?? "",
    };
    if (cocok.skor !== null || (cocok.catatan ?? "").trim() !== "") {
      tersalin++;
    }
  }

  return {
    skor,
    catatanUmum: sumber.penilaian.catatan ?? "",
    tersalin,
  };
}
