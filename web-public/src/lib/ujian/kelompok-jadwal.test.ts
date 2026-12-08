import { describe, expect, test } from "bun:test";
import type { JadwalUjianRingkas } from "@/lib/services/ujian-jadwal";
import { kelompokkanJadwalUjian } from "./kelompok-jadwal";

function buatJadwalContoh(
  override: Partial<JadwalUjianRingkas> = {},
): JadwalUjianRingkas {
  return {
    idJadwal: "jdw-1",
    idPaket: "pkt-1",
    judulPaket: "UH 1",
    idTahunAjaran: "TA-2026",
    semester: "Ganjil",
    idRombel: "r-7a",
    namaRombel: "7 A",
    tingkat: 7,
    idMapel: "m-mtk",
    namaMapel: "Matematika",
    idJenis: "jns-uh",
    namaJenis: "Ulangan Harian",
    idPenilaian: "pen-1",
    idJadwalInduk: null,
    kebijakanRemedial: null,
    adalahRemedial: false,
    namaPenilaian: "Ulangan Harian 1",
    tanggalNilai: "2026-12-08",
    bobotPenilaian: 10,
    mulaiAt: "2026-12-08 01:00:00",
    selesaiAt: "2026-12-08 03:00:00",
    durasiMenit: 60,
    nilaiMaks: 100,
    kkm: 75,
    acakSoal: true,
    acakOpsi: true,
    tokenRuang: "ABC123",
    modeHasil: "skor_saja",
    status: "Terbit",
    modeKeamanan: "standar",
    batasPelanggaran: 5,
    aksiPelanggaran: "peringatan",
    wajibFullscreen: false,
    kunciPerangkat: false,
    blokirSalinTempel: false,
    watermarkLayar: false,
    jumlahSiswaRombel: 8,
    jumlahPesertaMulai: 2,
    jumlahTerkunci: 0,
    jumlahSelesai: 1,
    jumlahMenungguUraian: 1,
    jumlahTersinkron: 1,
    createdAt: "2026-12-08 00:00:00",
    updatedAt: "2026-12-08 00:00:00",
    ...override,
  };
}

describe("kelompokkanJadwalUjian", () => {
  test("mengelompokkan beberapa rombel ujian yang sama ke satu grup terurut dengan agregat akurat", () => {
    const daftar = [
      buatJadwalContoh({
        idJadwal: "jdw-9a",
        idRombel: "r-9a",
        namaRombel: "9 A",
        tingkat: 9,
        jumlahSiswaRombel: 8,
        jumlahPesertaMulai: 3,
        jumlahTerkunci: 1,
        jumlahSelesai: 2,
        jumlahMenungguUraian: 1,
        jumlahTersinkron: 2,
      }),
      buatJadwalContoh({
        idJadwal: "jdw-7a",
        idRombel: "r-7a",
        namaRombel: "7 A",
        tingkat: 7,
        jumlahSiswaRombel: 8,
        jumlahPesertaMulai: 5,
        jumlahTerkunci: 0,
        jumlahSelesai: 4,
        jumlahMenungguUraian: 2,
        jumlahTersinkron: 3,
      }),
    ];

    const hasil = kelompokkanJadwalUjian(daftar);
    expect(hasil).toHaveLength(1);
    const grup = hasil[0];
    expect(grup.anggota.map((a) => a.idJadwal)).toEqual(["jdw-7a", "jdw-9a"]);
    expect(grup.totalSiswaRombel).toBe(16);
    expect(grup.totalPesertaMulai).toBe(8);
    expect(grup.totalTerkunci).toBe(1);
    expect(grup.totalSelesai).toBe(6);
    expect(grup.totalMenungguUraian).toBe(3);
    expect(grup.totalTersinkron).toBe(5);
    expect(grup.semuaSamaStatus).toBe("Terbit");
    expect(grup.semuaSamaKeamanan).toBe(true);
    expect(grup.tokenBersama).toBe("ABC123");
  });

  test("membiarkan jadwal remedial tetap terpisah walau paket dan waktunya sama", () => {
    const daftar = [
      buatJadwalContoh({
        idJadwal: "jdw-rem-1",
        idRombel: "r-7a",
        idJadwalInduk: "jdw-1",
        adalahRemedial: true,
      }),
      buatJadwalContoh({
        idJadwal: "jdw-rem-2",
        idRombel: "r-9a",
        idJadwalInduk: "jdw-2",
        adalahRemedial: true,
      }),
    ];

    const hasil = kelompokkanJadwalUjian(daftar);
    expect(hasil).toHaveLength(2);
  });

  test("memisahkan ujian yang berbeda nama penilaian, waktu, atau paket", () => {
    const daftar = [
      buatJadwalContoh({ idJadwal: "jdw-1", namaPenilaian: "UH 1" }),
      buatJadwalContoh({ idJadwal: "jdw-2", namaPenilaian: "UH 2" }),
      buatJadwalContoh({
        idJadwal: "jdw-3",
        mulaiAt: "2026-12-09 01:00:00",
      }),
      buatJadwalContoh({ idJadwal: "jdw-4", idPaket: "pkt-2" }),
    ];

    const hasil = kelompokkanJadwalUjian(daftar);
    expect(hasil).toHaveLength(4);
  });

  test("tokenBersama menjadi null bila token antar rombel berbeda atau kosong", () => {
    const bedaToken = kelompokkanJadwalUjian([
      buatJadwalContoh({ idJadwal: "j1", tokenRuang: "AAA111" }),
      buatJadwalContoh({
        idJadwal: "j2",
        idRombel: "r-8a",
        namaRombel: "8 A",
        tingkat: 8,
        tokenRuang: "BBB222",
      }),
    ]);
    expect(bedaToken[0]?.tokenBersama).toBeNull();

    const sebagianKosong = kelompokkanJadwalUjian([
      buatJadwalContoh({ idJadwal: "j1", tokenRuang: "AAA111" }),
      buatJadwalContoh({
        idJadwal: "j2",
        idRombel: "r-8a",
        namaRombel: "8 A",
        tingkat: 8,
        tokenRuang: null,
      }),
    ]);
    expect(sebagianKosong[0]?.tokenBersama).toBeNull();
  });

  test("menghitung status campuran dan keamanan berbeda dengan tepat", () => {
    const hasil = kelompokkanJadwalUjian([
      buatJadwalContoh({
        idJadwal: "j1",
        status: "Terbit",
        modeKeamanan: "ketat",
      }),
      buatJadwalContoh({
        idJadwal: "j2",
        idRombel: "r-8a",
        namaRombel: "8 A",
        tingkat: 8,
        status: "Draf",
        modeKeamanan: "standar",
      }),
      buatJadwalContoh({
        idJadwal: "j3",
        idRombel: "r-9a",
        namaRombel: "9 A",
        tingkat: 9,
        status: "Ditutup",
        modeKeamanan: "ketat",
      }),
    ]);

    expect(hasil).toHaveLength(1);
    expect(hasil[0]?.semuaSamaStatus).toBeNull();
    expect(hasil[0]?.jumlahTerbit).toBe(1);
    expect(hasil[0]?.jumlahDraf).toBe(1);
    expect(hasil[0]?.jumlahDitutup).toBe(1);
    expect(hasil[0]?.semuaSamaKeamanan).toBe(false);
  });
});
