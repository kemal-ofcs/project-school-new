import { describe, expect, test } from "bun:test";
import {
  type AspekKinerja,
  type BarisNilai,
  type PenilaianKinerja,
  type RincianKinerja,
  STATUS_DIAJUKAN,
  STATUS_FINAL,
  TIPE_KEHADIRAN,
  TIPE_MANUAL,
} from "@/lib/validations/hr-kinerja";
import { lembarExcelKinerja, salinIsianManualDari } from "./kinerja-excel";
import { AngkaExcel, createXlsxWorkbook } from "./xlsx";

function contohRincian(isi: Partial<RincianKinerja> = {}): RincianKinerja {
  const penilaian: PenilaianKinerja = {
    id_penilaian: "knj-1",
    id_karyawan: "G1",
    nama: "Guru Satu",
    id_ref: "",
    alasan_koreksi: "",
    periode_jenis: "Semester",
    periode_kunci: "TA-1",
    periode_nama: "2026/2027 Semester Ganjil",
    periode_mulai: "2026-07-01",
    periode_selesai: "2026-12-20",
    id_template: "tpl-guru",
    template_nama: "Guru Bawaan",
    kelompok: "Guru",
    unit: "SMP",
    jabatan: "Guru Mapel",
    status_kepegawaian: "GTY",
    id_penilai: "K1",
    penilai_nama: "Kepala SMP",
    penilai_oleh: "kepsek",
    catatan: "Baik secara umum",
    dihitung_sampai: "2026-12-20",
    dibuat_oleh: "kepsek",
    created_at: "2026-12-20 08:00:00",
    updated_at: "2026-12-20 08:00:00",
  };
  const nilai: BarisNilai[] = [
    {
      id_aspek: "a-hadir",
      aspek_nama: "Kehadiran",
      tipe: TIPE_KEHADIRAN,
      bobot: 40,
      urutan: 1,
      skor: 4,
      skor_hitung: 4,
      catatan: null,
      rincian: "K|10|9|1|0|0|0|950|950,900,800,700|2026-12-20",
    },
    {
      id_aspek: "a-supervisi",
      aspek_nama: "Supervisi kelas",
      tipe: TIPE_MANUAL,
      bobot: 60,
      urutan: 2,
      skor: 5,
      skor_hitung: null,
      catatan: "RPP rapi",
      rincian: null,
    },
  ];
  return {
    penilaian,
    status: STATUS_FINAL,
    tanda: [],
    nilai,
    keputusan: [
      {
        id_keputusan: "kpk-1",
        id_penilaian: "knj-1",
        urut: 1,
        jenis: "Final",
        alasan: "",
        nilai_akhir: 9000,
        predikat: "Sangat Baik",
        oleh: "kepsek",
        id_karyawan_oleh: "K1",
        created_at: "2026-12-21 18:30:00",
      },
    ],
    nilai_akhir: 9000,
    predikat: "Sangat Baik",
    kehadiran: null,
    mengajar: null,
    hidup: {},
    rentang: { mulai: "2026-07-01", akhir: "2026-12-20", penuh: true },
    keluarga: [],
    berlaku: "knj-1",
    sp: [],
    penilai_bawaan: null,
    pengaturan: { ambang: [950, 900, 800, 700], predikat: [], tanpa_kbm: [] },
    unit_pegawai: "SMP",
    sendiri: false,
    hari_ini: "2026-12-22",
    ...isi,
  };
}

describe("lembarExcelKinerja", () => {
  test("menolak daftar kosong dan status non-Final", () => {
    expect(() => lembarExcelKinerja([])).toThrow(
      "Pilih minimal satu penilaian Final untuk diekspor.",
    );
    expect(() =>
      lembarExcelKinerja([contohRincian({ status: STATUS_DIAJUKAN })]),
    ).toThrow("Hanya penilaian Final yang bisa diekspor.");
  });

  test("menyusun sheet Ringkasan dan Rincian Aspek yang valid sebagai XLSX", () => {
    const kedua = contohRincian({
      penilaian: {
        ...contohRincian().penilaian,
        id_penilaian: "knj-2",
        id_karyawan: "G2",
        nama: "Guru Dua",
        id_ref: "knj-2-awal",
      },
      nilai_akhir: 7250,
      predikat: "Cukup",
    });
    const lembar = lembarExcelKinerja([contohRincian(), kedua]);
    expect(lembar).toHaveLength(2);
    expect(lembar[0]?.nama).toBe("Ringkasan");
    expect(lembar[0]?.rows).toHaveLength(2);
    // Nilai akhir 9000 (x100) -> 90; tanggal Final UTC 18:30 -> WIB H+1 (2026-12-22).
    expect(lembar[0]?.rows[0]?.[9]).toBe("Awal");
    expect(lembar[0]?.rows[0]?.[10]).toEqual(new AngkaExcel(90));
    expect(lembar[0]?.rows[0]?.[13]).toBe("2026-12-22");
    expect(lembar[0]?.rows[1]?.[9]).toBe("Koreksi");
    expect(lembar[0]?.rows[1]?.[10]).toEqual(new AngkaExcel(72.5));

    expect(lembar[1]?.nama).toBe("Rincian Aspek");
    expect(lembar[1]?.rows).toHaveLength(4);
    expect(String(lembar[1]?.rows[0]?.[10])).toContain(
      "Dihitung sampai 2026-12-20.",
    );

    const bytes = createXlsxWorkbook(lembar);
    expect(bytes.byteLength).toBeGreaterThan(200);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
});

describe("salinIsianManualDari", () => {
  test("hanya menyalin aspek manual (cocok id_aspek lalu nama) dan melewati aspek otomatis", () => {
    const sumber = contohRincian();
    const tujuan: Pick<
      AspekKinerja,
      "id_aspek" | "nama" | "tipe" | "is_aktif"
    >[] = [
      {
        id_aspek: "a-hadir",
        nama: "Kehadiran",
        tipe: TIPE_KEHADIRAN,
        is_aktif: 1,
      },
      {
        id_aspek: "a-supervisi",
        nama: "Supervisi kelas",
        tipe: TIPE_MANUAL,
        is_aktif: 1,
      },
      {
        id_aspek: "a-nonaktif",
        nama: "Supervisi kelas",
        tipe: TIPE_MANUAL,
        is_aktif: 0,
      },
      {
        id_aspek: "a-lain",
        nama: "  supervisi kelas ",
        tipe: TIPE_MANUAL,
        is_aktif: 1,
      },
    ];
    const hasil = salinIsianManualDari(sumber, tujuan);
    expect(hasil.skor["a-hadir"]).toBeUndefined();
    expect(hasil.skor["a-nonaktif"]).toBeUndefined();
    expect(hasil.skor["a-supervisi"]).toEqual({
      skor: "5",
      catatan: "RPP rapi",
    });
    expect(hasil.skor["a-lain"]).toEqual({ skor: "5", catatan: "RPP rapi" });
    expect(hasil.catatanUmum).toBe("Baik secara umum");
    expect(hasil.tersalin).toBe(2);
  });
});
