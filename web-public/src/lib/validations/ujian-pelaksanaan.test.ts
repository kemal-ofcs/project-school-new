import { describe, expect, test } from "bun:test";
import {
  acakUrutanDeterministik,
  adalahPelanggaranBerat,
  adalahPenilaianUjianOnline,
  buatTokenRuang,
  formatWaktuWib,
  hitungSkorSetelahRemedial,
  idNilaiSiswaUjian,
  idPenilaianUjian,
  JENIS_PELANGGARAN_BERAT,
  JENIS_PELANGGARAN_RINGAN,
  JENIS_PELANGGARAN_UJIAN,
  jenisWarisanUjian,
  normalisasiTokenRuang,
  PRESET_KEAMANAN_BAWAAN_FORM,
  PRESET_KEAMANAN_UJIAN,
  prioritasPelanggaranBerat,
  selisihDetikUtc,
  skemaAksiPesertaPengawas,
  skemaBuatJadwalUjian,
  skemaBuatRemedialUjian,
  skemaBukaKunciPeserta,
  skemaCatatPelanggaranSiswa,
  skemaMulaiUjianSiswa,
  skemaNilaiKoreksiButir,
  skemaSimpanJawabanSiswa,
  skemaUbahJadwalUjian,
  tingkatPelanggaranUjian,
  utcSqliteKeWibInput,
  validasiPelonggaranKeamananUjian,
  validateBobotPenilaianUjian,
  wibInputKeUtcSqlite,
} from "./ujian-pelaksanaan";

describe("ujian-pelaksanaan validations & pure helpers", () => {
  test("jenisWarisanUjian memetakan 5 jenis bawaan dan fallback Tugas untuk kustom", () => {
    expect(jenisWarisanUjian("jns-tugas")).toBe("Tugas");
    expect(jenisWarisanUjian("jns-uh")).toBe("Ulangan Harian");
    expect(jenisWarisanUjian("jns-praktik")).toBe("Praktik");
    expect(jenisWarisanUjian("jns-uts")).toBe("UTS");
    expect(jenisWarisanUjian("jns-uas")).toBe("UAS");
    expect(jenisWarisanUjian("jns-kuis-kustom")).toBe("Tugas");
  });

  test("validateBobotPenilaianUjian menjaga kuota 100% per jenis", () => {
    expect(validateBobotPenilaianUjian(25, 75)).toEqual({
      ok: true,
      value: 25,
    });
    const penuh = validateBobotPenilaianUjian(10, 100);
    expect(penuh.ok).toBe(false);
    const lebih = validateBobotPenilaianUjian(30, 80);
    expect(lebih.ok).toBe(false);
    expect(validateBobotPenilaianUjian(0, 0).ok).toBe(false);
  });

  test("hitungSkorSetelahRemedial menerapkan 3 kebijakan remedial K-8", () => {
    // maks_kkm: naik tapi dibatasi KKTP
    expect(hitungSkorSetelahRemedial(55, 92, 75, 100, "maks_kkm")).toBe(75);
    // maks_kkm: jika remedial lebih rendah dari awal, tetap ambil yang lebih baik <= KKTP
    expect(hitungSkorSetelahRemedial(68, 60, 75, 100, "maks_kkm")).toBe(68);
    // maks_kkm: jika awal sudah >= KKM, pertahankan skor awal
    expect(hitungSkorSetelahRemedial(85, 70, 75, 100, "maks_kkm")).toBe(85);
    // nilai_terbaik: ambil maksimum
    expect(hitungSkorSetelahRemedial(60, 88, 75, 100, "nilai_terbaik")).toBe(
      88,
    );
    expect(hitungSkorSetelahRemedial(72, 65, 75, 100, "nilai_terbaik")).toBe(
      72,
    );
    expect(hitungSkorSetelahRemedial(null, 80, 75, 100, "nilai_terbaik")).toBe(
      80,
    );
    // nilai_terakhir: selalu ambil skor remedial
    expect(hitungSkorSetelahRemedial(72, 65, 75, 100, "nilai_terakhir")).toBe(
      65,
    );
  });

  test("konversi waktu WIB <-> UTC SQLite konsisten tanpa drift OS", () => {
    const utc = wibInputKeUtcSqlite("2026-12-08T08:30");
    expect(utc).toBe("2026-12-08 01:30:00");
    expect(utcSqliteKeWibInput("2026-12-08 01:30:00")).toBe("2026-12-08T08:30");
    expect(formatWaktuWib("2026-12-08 01:30:00")).toBe(
      "08 Des 2026, 08:30 WIB",
    );
    expect(selisihDetikUtc("2026-12-08 01:30:00", "2026-12-08 02:00:00")).toBe(
      1800,
    );
    expect(selisihDetikUtc("2026-12-08 02:00:00", "2026-12-08 01:30:00")).toBe(
      0,
    );
    expect(wibInputKeUtcSqlite("2026-02-30T08:00")).toBeNull();
  });

  test("acakUrutanDeterministik stabil untuk seed sama dan berbeda antar seed", async () => {
    const daftar = ["b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8"];
    const a1 = await acakUrutanDeterministik(daftar, "jdw-1:sis-1", (x) => x);
    const a2 = await acakUrutanDeterministik(daftar, "jdw-1:sis-1", (x) => x);
    const b1 = await acakUrutanDeterministik(daftar, "jdw-1:sis-2", (x) => x);
    expect(a1).toEqual(a2);
    expect(a1).toHaveLength(daftar.length);
    expect(new Set(a1)).toEqual(new Set(daftar));
    expect(b1).not.toEqual(a1);
  });

  test("token ruang & penamaan ID deterministik", () => {
    const token = buatTokenRuang();
    expect(token).toHaveLength(6);
    expect(normalisasiTokenRuang(` ${token.toLowerCase()} `)).toBe(token);
    expect(normalisasiTokenRuang("AB12")).toBeNull();

    expect(idPenilaianUjian("jdw-1")).toBe("pnl-ujn-jdw-1");
    expect(idNilaiSiswaUjian("jdw-1", "sis-1")).toBe("ns-ujn-jdw-1-sis-1");
    expect(adalahPenilaianUjianOnline("pnl-ujn-jdw-1", null)).toBe(true);
    expect(
      adalahPenilaianUjianOnline("nil-123", "[Ujian Online] Matematika"),
    ).toBe(true);
    expect(adalahPenilaianUjianOnline("nil-123", "Manual")).toBe(false);
  });

  test("skema Zod .strict() menolak field asing dan waktu terbalik", () => {
    const sah = skemaBuatJadwalUjian.safeParse({
      idPaket: "pkt-1",
      rombelIds: ["rmb-1", "rmb-2"],
      idJenis: "jns-uh",
      namaPenilaian: "UH Aljabar",
      tanggalNilai: "2026-12-08",
      bobotPenilaian: 20,
      mulaiWib: "2026-12-08T08:00",
      selesaiWib: "2026-12-08T10:00",
      durasiMenit: 60,
      nilaiMaks: 100,
      kkm: 75,
      acakSoal: true,
      acakOpsi: true,
      pakaiToken: false,
      modeHasil: "skor_saja",
      terbitkanLangsung: true,
    });
    expect(sah.success).toBe(true);

    const terbalik = skemaBuatJadwalUjian.safeParse({
      idPaket: "pkt-1",
      rombelIds: ["rmb-1"],
      idJenis: "jns-uh",
      namaPenilaian: "UH Aljabar",
      tanggalNilai: "2026-12-08",
      bobotPenilaian: 20,
      mulaiWib: "2026-12-08T10:00",
      selesaiWib: "2026-12-08T08:00",
      durasiMenit: 60,
      nilaiMaks: 100,
      kkm: 75,
      acakSoal: true,
      acakOpsi: true,
      pakaiToken: false,
      modeHasil: "skor_saja",
      terbitkanLangsung: false,
    });
    expect(terbalik.success).toBe(false);

    expect(
      skemaBuatRemedialUjian.safeParse({
        idJadwalInduk: "jdw-1",
        idPaket: "pkt-2",
        kebijakanRemedial: "maks_kkm",
        mulaiWib: "2026-12-09T08:00",
        selesaiWib: "2026-12-09T10:00",
        durasiMenit: 45,
        acakSoal: true,
        acakOpsi: true,
        pakaiToken: false,
        modeHasil: "skor_saja",
        terbitkanLangsung: true,
      }).success,
    ).toBe(true);

    expect(
      skemaMulaiUjianSiswa.safeParse({ tokenRuang: "ABC123", extra: 1 })
        .success,
    ).toBe(false);
    expect(
      skemaSimpanJawabanSiswa.safeParse({ items: [], hack: true }).success,
    ).toBe(false);
    expect(
      skemaNilaiKoreksiButir.safeParse({
        idPeserta: "p1",
        idButir: "b1",
        skorPoin: 10,
      }).success,
    ).toBe(true);
  });

  test("klasifikasi tingkat & prioritas deduplikasi pelanggaran mencakup 10 jenis K-2", () => {
    expect(JENIS_PELANGGARAN_UJIAN).toHaveLength(10);
    for (const jenis of JENIS_PELANGGARAN_BERAT) {
      expect(tingkatPelanggaranUjian(jenis)).toBe("berat");
      expect(adalahPelanggaranBerat(jenis)).toBe(true);
    }
    for (const jenis of JENIS_PELANGGARAN_RINGAN) {
      expect(tingkatPelanggaranUjian(jenis)).toBe("ringan");
      expect(adalahPelanggaranBerat(jenis)).toBe(false);
    }
    expect(prioritasPelanggaranBerat("split_screen")).toBeGreaterThan(
      prioritasPelanggaranBerat("pindah_tab"),
    );
    expect(prioritasPelanggaranBerat("pindah_tab")).toBeGreaterThan(
      prioritasPelanggaranBerat("keluar_fullscreen"),
    );
    expect(prioritasPelanggaranBerat("keluar_fullscreen")).toBeGreaterThan(
      prioritasPelanggaranBerat("hilang_fokus"),
    );
  });

  test("preset bawaan form adalah Ketat (D-1) dan validasi pelonggaran menegakkan D-3", () => {
    expect(PRESET_KEAMANAN_BAWAAN_FORM).toEqual(PRESET_KEAMANAN_UJIAN.ketat);
    expect(PRESET_KEAMANAN_BAWAAN_FORM.modeKeamanan).toBe("ketat");
    expect(PRESET_KEAMANAN_BAWAAN_FORM.batasPelanggaran).toBe(3);
    expect(PRESET_KEAMANAN_BAWAAN_FORM.aksiPelanggaran).toBe("kunci_pengawas");

    const ketat = PRESET_KEAMANAN_UJIAN.ketat;
    expect(validasiPelonggaranKeamananUjian(ketat, ketat).ok).toBe(true);
    expect(
      validasiPelonggaranKeamananUjian(ketat, PRESET_KEAMANAN_UJIAN.standar).ok,
    ).toBe(true);
    expect(
      validasiPelonggaranKeamananUjian(ketat, {
        ...ketat,
        batasPelanggaran: 5,
        aksiPelanggaran: "peringatan",
        wajibFullscreen: false,
      }).ok,
    ).toBe(true);

    // Ditolak: memperketat mode, menurunkan batas, menaikkan aksi, menyalakan sakelar
    expect(
      validasiPelonggaranKeamananUjian(
        PRESET_KEAMANAN_UJIAN.standar,
        PRESET_KEAMANAN_UJIAN.ketat,
      ).ok,
    ).toBe(false);
    expect(
      validasiPelonggaranKeamananUjian(ketat, {
        ...ketat,
        batasPelanggaran: 2,
      }).ok,
    ).toBe(false);
    expect(
      validasiPelonggaranKeamananUjian(ketat, {
        ...ketat,
        aksiPelanggaran: "auto_kumpul",
      }).ok,
    ).toBe(false);
    expect(
      validasiPelonggaranKeamananUjian(PRESET_KEAMANAN_UJIAN.standar, {
        ...PRESET_KEAMANAN_UJIAN.standar,
        watermarkLayar: true,
      }).ok,
    ).toBe(false);
  });

  test("skema keamanan baru & opsi keamanan jadwal menegakkan .strict() dan batas nilai", () => {
    expect(
      skemaCatatPelanggaranSiswa.safeParse({
        jenis: "pindah_tab",
        detail: "Tab berganti",
      }).success,
    ).toBe(true);
    expect(
      skemaCatatPelanggaranSiswa.safeParse({
        jenis: "akses_perangkat_lain",
      }).success,
    ).toBe(false);
    expect(
      skemaCatatPelanggaranSiswa.safeParse({
        jenis: "pindah_tab",
        extra: 1,
      }).success,
    ).toBe(false);

    expect(
      skemaBukaKunciPeserta.safeParse({
        idPeserta: "ups-1",
        mode: "reset_nol",
      }).success,
    ).toBe(true);
    expect(
      skemaBukaKunciPeserta.safeParse({
        idPeserta: "ups-1",
        mode: "satu_kesempatan",
        extra: true,
      }).success,
    ).toBe(false);

    expect(
      skemaAksiPesertaPengawas.safeParse({ idPeserta: "ups-1" }).success,
    ).toBe(true);
    expect(skemaAksiPesertaPengawas.safeParse({ idPeserta: "" }).success).toBe(
      false,
    );

    expect(
      skemaUbahJadwalUjian.safeParse({
        modeKeamanan: "ketat",
        batasPelanggaran: 0,
      }).success,
    ).toBe(false);
    expect(
      skemaUbahJadwalUjian.safeParse({
        modeKeamanan: "ketat",
        batasPelanggaran: 21,
      }).success,
    ).toBe(false);
    expect(
      skemaUbahJadwalUjian.safeParse({
        modeKeamanan: "ketat",
        batasPelanggaran: 5,
        aksiPelanggaran: "kunci_pengawas",
        wajibFullscreen: true,
      }).success,
    ).toBe(true);
  });
});
