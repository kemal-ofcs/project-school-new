import { AngkaExcel, createXlsxWorkbook } from "@/lib/client/xlsx-writer";
import type { RaporBundleData } from "./rapor-bundle";

/**
 * Generator Leger Nilai Kelas format Excel `.xlsx` (Fase 3C, FR-27).
 * Memakai `xlsx-writer.ts` zero-dependency (tanpa ExcelJS).
 */
export function buatXlsxLegerNilai(bundle: RaporBundleData): Uint8Array {
  const headers = [
    "No",
    "NIS",
    "NISN",
    "Nama Peserta Didik",
    ...bundle.mapel.map((m) => m.nama_mapel),
    "Jumlah",
    "Rata-Rata",
    "Sakit",
    "Izin",
    "Alfa",
    ...(bundle.semester === "Genap" ? ["Keputusan", "Tujuan Kelas"] : []),
  ];

  const rows = bundle.siswa.map((s, idx) => {
    const nilaiList = bundle.mapel.map((m) => {
      const found = bundle.nilai_mapel.find(
        (n) => n.id_mapel === m.id_mapel && n.id_siswa === s.id_siswa,
      );
      return found?.nilai_akhir ?? null;
    });
    const terisi = nilaiList.filter((v): v is number => v !== null);
    const jumlah = terisi.reduce((a, b) => a + b, 0);
    const rata =
      terisi.length > 0 ? Number((jumlah / terisi.length).toFixed(2)) : null;
    const had = bundle.kehadiran.find((h) => h.id_siswa === s.id_siswa);
    const cat = bundle.catatan_wali.find((c) => c.id_siswa === s.id_siswa);

    return [
      new AngkaExcel(idx + 1),
      s.nis ?? "",
      s.nisn ?? "",
      s.nama_lengkap,
      ...nilaiList.map((v) => (v === null ? "" : new AngkaExcel(v))),
      terisi.length > 0 ? new AngkaExcel(jumlah) : "",
      rata !== null ? new AngkaExcel(rata) : "",
      new AngkaExcel(had?.sakit ?? 0),
      new AngkaExcel(had?.izin ?? 0),
      new AngkaExcel(had?.alfa ?? 0),
      ...(bundle.semester === "Genap"
        ? [cat?.keputusan ?? "", cat?.tujuan_kelas ?? ""]
        : []),
    ];
  });

  const ringkasanRows = bundle.mapel.map((m, idx) => [
    new AngkaExcel(idx + 1),
    m.kode_mapel ?? "",
    m.kode_mapel_dapodik ?? "",
    m.nama_mapel,
    m.kelompok,
    m.guru,
  ]);

  return createXlsxWorkbook([
    {
      nama: "Leger Nilai",
      prefixRows: [
        [
          "LEGER NILAI KELAS",
          bundle.rombel.nama_rombel,
          `${bundle.nama_tahun} (${bundle.semester})`,
          bundle.is_beku ? `Rapor Beku v${bundle.versi ?? 1}` : "DRAF",
        ],
      ],
      barisHeader: 2,
      barisMulaiData: 3,
      headers,
      rows,
      kolomBeku: 4,
    },
    {
      nama: "Daftar Mapel",
      headers: [
        "No",
        "Kode Mapel",
        "Kode Dapodik",
        "Nama Mata Pelajaran",
        "Kelompok",
        "Guru Pengampu",
      ],
      rows: ringkasanRows,
    },
  ]);
}
