import { describe, expect, test } from "bun:test";
import type {
  ButirKoreksiItem,
  JadwalUjianRingkas,
  JawabanPesertaItem,
  PesertaKoreksiItem,
  WorkspaceKoreksiData,
} from "@/lib/services/ujian-jadwal";
import { bangunWorkbookStatistikUjian } from "./ekspor-statistik-excel";
import { hitungStatistikUjian } from "./statistik-ujian";

function buatJadwalDummy(
  parsial?: Partial<JadwalUjianRingkas>,
): JadwalUjianRingkas {
  return {
    idJadwal: "jdw-1",
    idPaket: "pkt-1",
    judulPaket: "Paket Latihan Matematika",
    idTahunAjaran: "ta-2026",
    semester: "Ganjil",
    idRombel: "rmb-7a",
    namaRombel: "VII-A",
    tingkat: 7,
    idMapel: "mpl-mtk",
    namaMapel: "Matematika",
    idJenis: "jns-uh",
    namaJenis: "Ulangan Harian",
    idPenilaian: "pnl-ujn-jdw-1",
    idJadwalInduk: null,
    kebijakanRemedial: null,
    adalahRemedial: false,
    namaPenilaian: "UH Bab 1 Aljabar",
    tanggalNilai: "2026-10-12",
    bobotPenilaian: 20,
    mulaiAt: "2026-10-12 01:00:00",
    selesaiAt: "2026-10-12 03:00:00",
    durasiMenit: 60,
    nilaiMaks: 100,
    kkm: 75,
    acakSoal: true,
    acakOpsi: true,
    tokenRuang: null,
    modeHasil: "skor_pembahasan",
    status: "Ditutup",
    modeKeamanan: "standar",
    batasPelanggaran: 5,
    aksiPelanggaran: "peringatan",
    wajibFullscreen: false,
    kunciPerangkat: false,
    blokirSalinTempel: false,
    watermarkLayar: false,
    jumlahSiswaRombel: 6,
    jumlahPesertaMulai: 5,
    jumlahTerkunci: 0,
    jumlahSelesai: 4,
    jumlahMenungguUraian: 0,
    jumlahTersinkron: 4,
    createdAt: "2026-10-11 00:00:00",
    updatedAt: "2026-10-12 03:00:00",
    ...parsial,
  };
}

function buatPeserta(
  id: string,
  nama: string,
  skorAkhir: number | null,
  statusKoreksi: PesertaKoreksiItem["statusKoreksi"] = "Selesai",
): PesertaKoreksiItem {
  return {
    idSiswa: id,
    namaSiswa: nama,
    nis: `10${id}`,
    nisn: `0099${id}`,
    idPeserta: statusKoreksi === "Belum_Mulai" ? null : `ups-jdw-1-${id}`,
    mulaiAt: statusKoreksi === "Belum_Mulai" ? null : "2026-10-12 01:05:00",
    kumpulAt: statusKoreksi === "Selesai" ? "2026-10-12 01:45:00" : null,
    batasAt: "2026-10-12 02:05:00",
    jumlahPindahTab: 0,
    pelanggaranEfektif: 0,
    isTerkunci: false,
    alasanTerkunci: null,
    statusKoreksi,
    skorAkhir,
    disinkronNilaiAt:
      statusKoreksi === "Selesai" ? "2026-10-12 01:45:00" : null,
  };
}

function buatJawaban(
  idSiswa: string,
  idButir: string,
  skorPoin: number | null,
  opts?: { pilihanPg?: string | null; jawabanTeks?: string | null },
): JawabanPesertaItem {
  return {
    idJawaban: `ujw-ups-jdw-1-${idSiswa}-${idButir}`,
    idPeserta: `ups-jdw-1-${idSiswa}`,
    idButir,
    pilihanPg: opts?.pilihanPg ?? null,
    jawabanTeks: opts?.jawabanTeks ?? null,
    idGambarJawaban: null,
    skorPoin,
    dinilaiOtomatis: true,
    catatanGuru: null,
    updatedAt: "2026-10-12 01:45:00",
  };
}

describe("statistik-ujian & ekspor excel", () => {
  test("menghitung statistik kelas, histogram, ketuntasan KKTP, pengecoh PG, jawaban salah tersering, dan anomali", () => {
    const butir: ButirKoreksiItem[] = [
      {
        idButir: "b1",
        urutan: 1,
        tipe: "pg",
        pertanyaanTeks: "Berapakah $2 + 3$?",
        idGambarSoal: null,
        idVideoSoal: null,
        opsi: [
          { kunci: "A", teks: "4", idGambar: null },
          { kunci: "B", teks: "5", idGambar: null },
          { kunci: "C", teks: "6", idGambar: null },
          { kunci: "D", teks: "7", idGambar: null },
        ],
        kunci: { jawaban: "B" },
        pembahasanTeks: "2 + 3 = 5",
        bobotPoin: 1,
        izinkanFotoJawaban: false,
        isAnulir: false,
      },
      {
        idButir: "b2",
        urutan: 2,
        tipe: "pg",
        pertanyaanTeks: "Soal dengan pengecoh kuat & salah kunci",
        idGambarSoal: null,
        idVideoSoal: null,
        opsi: [
          { kunci: "A", teks: "10", idGambar: null },
          { kunci: "B", teks: "20", idGambar: null },
          { kunci: "C", teks: "30", idGambar: null },
          { kunci: "D", teks: "40", idGambar: null },
        ],
        kunci: { jawaban: "D" },
        pembahasanTeks: "Pembahasan",
        bobotPoin: 1,
        izinkanFotoJawaban: false,
        isAnulir: false,
      },
      {
        idButir: "b3",
        urutan: 3,
        tipe: "isian_angka",
        pertanyaanTeks: "Luas segitiga alas 6 tinggi 4?",
        idGambarSoal: null,
        idVideoSoal: null,
        opsi: null,
        kunci: {
          nilai: 12,
          toleransi: 0,
          izinkanPecahan: false,
          satuan: "cm²",
        },
        pembahasanTeks: "0.5 * 6 * 4 = 12",
        bobotPoin: 1,
        izinkanFotoJawaban: false,
        isAnulir: false,
      },
      {
        idButir: "b4",
        urutan: 4,
        tipe: "pg",
        pertanyaanTeks: "Soal dianulir",
        idGambarSoal: null,
        idVideoSoal: null,
        opsi: [
          { kunci: "A", teks: "X", idGambar: null },
          { kunci: "B", teks: "Y", idGambar: null },
          { kunci: "C", teks: "Z", idGambar: null },
          { kunci: "D", teks: "W", idGambar: null },
        ],
        kunci: { jawaban: "A" },
        pembahasanTeks: null,
        bobotPoin: 1,
        izinkanFotoJawaban: false,
        isAnulir: true,
      },
    ];

    const peserta: PesertaKoreksiItem[] = [
      buatPeserta("s1", "Andi", 90),
      buatPeserta("s2", "Budi", 80),
      buatPeserta("s3", "Citra", 60),
      buatPeserta("s4", "Dodi", 50),
      buatPeserta("s5", "Eka", null, "Menunggu_Uraian"),
      buatPeserta("s6", "Fajar", null, "Belum_Mulai"),
    ];

    const jawaban: JawabanPesertaItem[] = [
      // b1 (mudah: 3/4 = 0.75, D = (1 - 0.5) = 0.5)
      buatJawaban("s1", "b1", 1, { pilihanPg: "B" }),
      buatJawaban("s2", "b1", 1, { pilihanPg: "B" }),
      buatJawaban("s3", "b1", 1, { pilihanPg: "B" }),
      buatJawaban("s4", "b1", 0, { pilihanPg: "C" }),
      // b2 (0/4 = 0 -> anomali < 20%; pengecoh A dipilih 3 siswa melebihi kunci D)
      buatJawaban("s1", "b2", 0, { pilihanPg: "A" }),
      buatJawaban("s2", "b2", 0, { pilihanPg: "A" }),
      buatJawaban("s3", "b2", 0, { pilihanPg: "A" }),
      buatJawaban("s4", "b2", 0, { pilihanPg: "B" }),
      // b3 (atas salah semua, bawah s4 benar -> daya pembeda negatif & P=0.25)
      buatJawaban("s1", "b3", 0, { jawabanTeks: "24" }),
      buatJawaban("s2", "b3", 0, { jawabanTeks: "24" }),
      buatJawaban("s3", "b3", 0, { jawabanTeks: "10" }),
      buatJawaban("s4", "b3", 1, { jawabanTeks: "12" }),
      // b4 (dianulir -> tetap masuk kategori Anulir, bukan anomali)
      buatJawaban("s1", "b4", 0, { pilihanPg: "B" }),
      buatJawaban("s2", "b4", 0, { pilihanPg: "B" }),
      buatJawaban("s3", "b4", 0, { pilihanPg: "B" }),
      buatJawaban("s4", "b4", 0, { pilihanPg: "B" }),
    ];

    const workspace: WorkspaceKoreksiData = {
      jadwal: buatJadwalDummy(),
      semesterTerkunci: false,
      butir,
      peserta,
      jawaban,
    };

    const hasil = hitungStatistikUjian(workspace);

    expect(hasil.kelas.totalSiswaRombel).toBe(6);
    expect(hasil.kelas.jumlahHadir).toBe(5);
    expect(hasil.kelas.jumlahBelumMengerjakan).toBe(1);
    expect(hasil.kelas.jumlahSelesai).toBe(4);
    expect(hasil.kelas.jumlahMenungguUraian).toBe(1);
    expect(hasil.kelas.rataRata).toBe(70);
    expect(hasil.kelas.median).toBe(70);
    expect(hasil.kelas.tertinggi).toBe(90);
    expect(hasil.kelas.terendah).toBe(50);
    expect(hasil.kelas.simpanganBaku).toBe(15.81);
    expect(hasil.kelas.jumlahTuntas).toBe(2);
    expect(hasil.kelas.jumlahRemedial).toBe(2);
    expect(hasil.kelas.persentaseTuntas).toBe(50);
    expect(hasil.kelas.daftarTuntas.map((p) => p.namaSiswa)).toEqual([
      "Andi",
      "Budi",
    ]);
    expect(hasil.kelas.daftarRemedial.map((p) => p.namaSiswa)).toEqual([
      "Dodi",
      "Citra",
    ]);

    const b1 = hasil.butir.find((b) => b.idButir === "b1");
    expect(b1?.tingkatKesukaran).toBe(0.75);
    expect(b1?.kategoriKesukaran).toBe("Mudah");
    expect(b1?.dayaPembeda).toBe(1);
    expect(b1?.anomali).toHaveLength(0);

    const b2 = hasil.butir.find((b) => b.idButir === "b2");
    expect(b2?.tingkatKesukaran).toBe(0);
    expect(b2?.kategoriKesukaran).toBe("Sukar");
    expect(b2?.anomali.length).toBeGreaterThan(0);
    const opsiA = b2?.distribusiPg?.find((o) => o.kunci === "A");
    expect(opsiA?.jumlahPemilih).toBe(3);
    expect(opsiA?.persentase).toBe(75);
    expect(opsiA?.melebihiKunci).toBe(true);

    const b3 = hasil.butir.find((b) => b.idButir === "b3");
    expect(b3?.dayaPembeda).toBe(-1);
    expect(b3?.anomali.some((a) => a.includes("Daya pembeda negatif"))).toBe(
      true,
    );
    expect(b3?.jawabanSalahTersering[0]).toEqual({
      teks: "24",
      jumlah: 2,
      persentase: 50,
    });

    const b4 = hasil.butir.find((b) => b.idButir === "b4");
    expect(b4?.kategoriKesukaran).toBe("Anulir");
    expect(b4?.anomali).toHaveLength(0);
    expect(hasil.jumlahAnomali).toBe(2);

    const xlsxBytes = bangunWorkbookStatistikUjian(hasil);
    expect(xlsxBytes[0]).toBe(0x50); // 'P'
    expect(xlsxBytes[1]).toBe(0x4b); // 'K'
    const teksZip = new TextDecoder().decode(xlsxBytes);
    expect(teksZip).toContain("Ringkasan Kelas");
    expect(teksZip).toContain("Daftar Nilai Siswa");
    expect(teksZip).toContain("Analisis Butir");
    expect(teksZip).toContain("UH Bab 1 Aljabar");
  });

  test("menangani kelas kosong tanpa NaN atau error pembagian nol", () => {
    const hasil = hitungStatistikUjian({
      jadwal: buatJadwalDummy({ jumlahSelesai: 0 }),
      semesterTerkunci: false,
      butir: [],
      peserta: [buatPeserta("s1", "Andi", null, "Belum_Mulai")],
      jawaban: [],
    });

    expect(hasil.kelas.rataRata).toBeNull();
    expect(hasil.kelas.median).toBeNull();
    expect(hasil.kelas.tertinggi).toBeNull();
    expect(hasil.kelas.terendah).toBeNull();
    expect(hasil.kelas.simpanganBaku).toBeNull();
    expect(hasil.kelas.persentaseTuntas).toBe(0);
    expect(hasil.kelas.sebaran).toHaveLength(10);
    expect(hasil.jumlahAnomali).toBe(0);
  });

  test("ekspor Excel membersihkan karakter kontrol XML 1.0 dan nama sheet ilegal", () => {
    const hasil = hitungStatistikUjian({
      jadwal: buatJadwalDummy({
        namaPenilaian: "UH\x00\x0b/Bab:1*[Aljabar]",
      }),
      semesterTerkunci: false,
      butir: [
        {
          idButir: "b-ctrl",
          urutan: 1,
          tipe: "isian_singkat",
          pertanyaanTeks: "Tulis\x07 jawaban",
          idGambarSoal: null,
          idVideoSoal: null,
          pembahasanTeks: null,
          bobotPoin: 1,
          izinkanFotoJawaban: false,
          isAnulir: false,
          opsi: null,
          kunci: { jawabanBenar: ["ok\x0c"] },
        },
      ],
      peserta: [buatPeserta("s1", "Budi\x08", 0, "Selesai")],
      jawaban: [
        {
          idJawaban: "j-ctrl",
          idPeserta: "s1",
          idButir: "b-ctrl",
          pilihanPg: null,
          jawabanTeks: "salah\x00\x1b",
          idGambarJawaban: null,
          skorPoin: 0,
          dinilaiOtomatis: true,
          catatanGuru: null,
          updatedAt: "2026-10-01 01:00:00",
        },
      ],
    });
    const bytes = bangunWorkbookStatistikUjian(hasil);
    const teksZip = new TextDecoder().decode(bytes);
    expect(teksZip).toContain("Budi");
    expect(teksZip).not.toContain("Budi\x08");
    expect(teksZip).not.toContain("Tulis\x07");
    expect(teksZip).not.toContain("ok\x0c");
    expect(teksZip).not.toContain("salah\x00");
  });
});
