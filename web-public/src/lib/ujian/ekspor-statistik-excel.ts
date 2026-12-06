import {
  AngkaExcel,
  createXlsxWorkbook,
  type LembarXlsx,
} from "@/lib/client/xlsx-writer";
import type { JadwalUjianRingkas } from "@/lib/services/ujian-jadwal";
import type {
  AnalisisButirItem,
  StatistikUjianLengkap,
  StatusKktpSiswa,
} from "@/lib/ujian/statistik-ujian";
import { LABEL_TIPE_BUTIR } from "@/lib/validations/ujian-bank-soal";
import { formatWaktuWib } from "@/lib/validations/ujian-pelaksanaan";

function labelStatusKktp(status: StatusKktpSiswa): string {
  if (status === "tuntas") return "Tuntas";
  if (status === "remedial") return "Perlu Remedial";
  return "Belum Selesai";
}

function ringkasDistribusiAtauSalah(butir: AnalisisButirItem): string {
  if (butir.distribusiPg && butir.distribusiPg.length > 0) {
    return butir.distribusiPg
      .map(
        (o) =>
          `${o.kunci}${o.adalahKunci ? "*" : ""}: ${o.persentase}% (${o.jumlahPemilih})`,
      )
      .join(" | ");
  }
  if (butir.jawabanSalahTersering.length > 0) {
    return butir.jawabanSalahTersering
      .map((j) => `"${j.teks}" (${j.jumlah}x)`)
      .join(", ");
  }
  return "-";
}

export function namaBerkasStatistikExcel(jadwal: JadwalUjianRingkas): string {
  const dasar =
    `${jadwal.namaMapel}-${jadwal.namaRombel}-${jadwal.namaPenilaian}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 70);
  return `statistik-${dasar || "ujian"}.xlsx`;
}

export function bangunLembarStatistikUjian(
  data: StatistikUjianLengkap,
): LembarXlsx[] {
  const { jadwal, kelas, peserta, butir } = data;

  const ringkasanRows: Array<readonly unknown[]> = [
    ["Nama Penilaian", jadwal.namaPenilaian],
    ["Mata Pelajaran", jadwal.namaMapel],
    ["Rombel", `Kelas ${jadwal.tingkat} ${jadwal.namaRombel}`.trim()],
    ["Jenis Penilaian", `${jadwal.namaJenis} (${jadwal.bobotPenilaian}%)`],
    [
      "Waktu Ujian",
      `${formatWaktuWib(jadwal.mulaiAt)} s.d. ${formatWaktuWib(jadwal.selesaiAt)}`,
    ],
    ["KKTP / Nilai Maks", `${kelas.kkm} / ${kelas.nilaiMaks}`],
    ["Total Siswa Rombel", new AngkaExcel(kelas.totalSiswaRombel)],
    ["Peserta Hadir", new AngkaExcel(kelas.jumlahHadir)],
    ["Selesai Dinilai", new AngkaExcel(kelas.jumlahSelesai)],
    ["Menunggu Koreksi Uraian", new AngkaExcel(kelas.jumlahMenungguUraian)],
    ["Belum Mengerjakan", new AngkaExcel(kelas.jumlahBelumMengerjakan)],
    [
      "Rata-rata Kelas",
      kelas.rataRata !== null ? new AngkaExcel(kelas.rataRata) : "-",
    ],
    ["Median", kelas.median !== null ? new AngkaExcel(kelas.median) : "-"],
    [
      "Nilai Tertinggi",
      kelas.tertinggi !== null ? new AngkaExcel(kelas.tertinggi) : "-",
    ],
    [
      "Nilai Terendah",
      kelas.terendah !== null ? new AngkaExcel(kelas.terendah) : "-",
    ],
    [
      "Simpangan Baku",
      kelas.simpanganBaku !== null ? new AngkaExcel(kelas.simpanganBaku) : "-",
    ],
    ["Siswa Tuntas KKTP", new AngkaExcel(kelas.jumlahTuntas)],
    ["Siswa Perlu Remedial", new AngkaExcel(kelas.jumlahRemedial)],
    ["Persentase Ketuntasan (%)", new AngkaExcel(kelas.persentaseTuntas)],
    ["", ""],
    ["Sebaran Rentang Nilai", "Jumlah Siswa"],
    ...kelas.sebaran.map((b) => [b.label, new AngkaExcel(b.jumlah)]),
  ];

  const siswaRows: Array<readonly unknown[]> = peserta.map((p, idx) => [
    new AngkaExcel(idx + 1),
    p.namaSiswa,
    p.nis ?? "-",
    p.nisn ?? "-",
    p.statusKoreksi.replace("_", " "),
    p.kumpulAt ? formatWaktuWib(p.kumpulAt) : "-",
    new AngkaExcel(p.jumlahPindahTab),
    p.skorAkhir !== null ? new AngkaExcel(p.skorAkhir) : "-",
    labelStatusKktp(p.statusKktp),
    p.disinkronNilaiAt ? "Tersinkron" : "Belum",
  ]);

  const butirRows: Array<readonly unknown[]> = butir.map((b) => [
    new AngkaExcel(b.urutan),
    LABEL_TIPE_BUTIR[b.tipe],
    new AngkaExcel(b.bobotPoin),
    b.isAnulir ? "Anulir" : "Aktif",
    new AngkaExcel(b.jumlahMenjawab),
    new AngkaExcel(b.jumlahBenar),
    b.tingkatKesukaran !== null ? new AngkaExcel(b.tingkatKesukaran) : "-",
    b.kategoriKesukaran,
    b.dayaPembeda !== null ? new AngkaExcel(b.dayaPembeda) : "-",
    b.kunciRingkas,
    ringkasDistribusiAtauSalah(b),
    b.anomali.length > 0 ? b.anomali.join(" ") : "-",
  ]);

  return [
    {
      nama: "Ringkasan Kelas",
      headers: ["Keterangan", "Nilai"],
      rows: ringkasanRows,
      lebar: [32, 48],
      kolomBeku: 0,
    },
    {
      nama: "Daftar Nilai Siswa",
      headers: [
        "No",
        "Nama Siswa",
        "NIPD",
        "NISN",
        "Status Pengerjaan",
        "Waktu Kumpul (WIB)",
        "Pindah Tab",
        "Skor Akhir",
        "Status KKTP",
        "Buku Nilai",
      ],
      rows: siswaRows,
      lebar: [6, 30, 14, 14, 18, 24, 12, 12, 16, 14],
      kolomBeku: 2,
    },
    {
      nama: "Analisis Butir",
      headers: [
        "No",
        "Tipe Soal",
        "Bobot",
        "Status",
        "Dijawab",
        "Benar",
        "Kesukaran (P)",
        "Kategori P",
        "Daya Pembeda (D)",
        "Kunci Jawaban",
        "Distribusi PG / Salah Tersering",
        "Catatan Anomali",
      ],
      rows: butirRows,
      lebar: [6, 16, 10, 10, 10, 10, 14, 14, 16, 26, 42, 44],
      kolomBeku: 2,
    },
  ];
}

export function bangunWorkbookStatistikUjian(
  data: StatistikUjianLengkap,
): Uint8Array {
  return createXlsxWorkbook(bangunLembarStatistikUjian(data));
}
