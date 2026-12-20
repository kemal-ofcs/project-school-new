import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  bangunSeriTanggal,
  evaluasiStatusWaktu,
  formatPesanMorningDigest,
  type HasilStatusWaktu,
  hitungBatasBayarReimburse,
  KalenderQuerySchema,
  type PolaPengulangan,
  parseIngatkanHari,
  SQL_RADAR_AGENDA,
  SQL_RADAR_CICILAN,
  SQL_RADAR_INVENTARIS_PENGAJUAN,
  SQL_RADAR_INVENTARIS_RENCANA,
  SQL_RADAR_INVENTARIS_SERVIS,
  SQL_RADAR_KASBON,
  SQL_RADAR_LIBUR,
  SQL_RADAR_PMB,
  SQL_RADAR_TAGIHAN_AGREGAT,
  SQL_RADAR_TAHUN_AJARAN,
  sudahWaktunyaDigest,
} from "./agenda-radar";
import vektor from "./agenda-radar.vektor.json";

describe("agenda-radar aturan murni (vektor kembar TS↔Rust)", () => {
  for (const kasus of vektor.evaluasiStatusWaktu) {
    test(`evaluasiStatusWaktu: ${kasus.nama}`, () => {
      const hasil = evaluasiStatusWaktu(
        kasus.tanggalTarget,
        kasus.hariIni,
        kasus.jendelaHMinus,
        kasus.sudahSelesai,
        kasus.dibatalkan,
      );
      expect(hasil).toEqual(kasus.harapan as HasilStatusWaktu);
    });
  }

  for (const kasus of vektor.hitungBatasBayarReimburse) {
    test(`hitungBatasBayarReimburse: ${kasus.nama}`, () => {
      const hasil = hitungBatasBayarReimburse(
        kasus.tanggalDisetujui,
        kasus.batasBayarManual,
        kasus.slaHari,
      );
      expect(hasil).toBe(kasus.harapan);
    });
  }

  for (const kasus of vektor.bangunSeriTanggal) {
    test(`bangunSeriTanggal: ${kasus.nama}`, () => {
      const hasil = bangunSeriTanggal(
        kasus.tanggalMulai,
        kasus.tanggalSelesai,
        kasus.pola as PolaPengulangan,
        kasus.jumlah,
      );
      expect(hasil).toEqual(kasus.harapan);
    });
  }

  for (const kasus of vektor.parseIngatkanHari) {
    test(`parseIngatkanHari: ${kasus.nama}`, () => {
      expect(parseIngatkanHari(kasus.raw)).toEqual(kasus.harapan);
    });
  }

  for (const kasus of vektor.sudahWaktunyaDigest) {
    test(`sudahWaktunyaDigest: ${kasus.nama}`, () => {
      expect(sudahWaktunyaDigest(kasus.jamSekarang, kasus.jamTarget)).toBe(
        kasus.harapan,
      );
    });
  }

  test("formatPesanMorningDigest mengembalikan null saat kosong", () => {
    expect(
      formatPesanMorningDigest("2026-12-20", {
        tagihanTerlambat: 0,
        tagihanHariIni: 0,
        cicilanMendesak: 0,
        reimburseSiapBayar: 0,
        reimburseMenunggu: 0,
        rencanaBelanja7Hari: 0,
        pengingatHris: 0,
        agendaHariIni: [],
      }),
    ).toBeNull();
  });

  test("formatPesanMorningDigest hanya memuat agregat bebas PII", () => {
    const pesan = formatPesanMorningDigest("2026-12-20", {
      tagihanTerlambat: 2,
      tagihanHariIni: 1,
      cicilanMendesak: 1,
      reimburseSiapBayar: 3,
      reimburseMenunggu: 0,
      rencanaBelanja7Hari: 1,
      pengingatHris: 2,
      agendaHariIni: ["Rapat Persiapan Ujian Semester"],
    });
    expect(pesan).not.toBeNull();
    expect(pesan).toContain("[Digest 2026-12-20] Ringkasan Pagi Radar Sekolah");
    expect(pesan).toContain("2 kelompok");
    expect(pesan).toContain("3 klaim");
    expect(pesan).toContain("Rapat Persiapan Ujian Semester");
    expect(pesan).not.toContain("Rp ");
  });

  test("KalenderQuerySchema membatasi rentang maksimal 90 hari", () => {
    expect(
      KalenderQuerySchema.safeParse({
        mode: "kalender",
        tanggal_mulai: "2026-01-01",
        tanggal_selesai: "2026-03-31",
      }).success,
    ).toBe(true);

    expect(
      KalenderQuerySchema.safeParse({
        mode: "kalender",
        tanggal_mulai: "2026-01-01",
        tanggal_selesai: "2026-05-01",
      }).success,
    ).toBe(false);
  });

  test("SQL agregator kembar harfiah dengan agenda_radar.rs", () => {
    const desktopPath = join(
      __dirname,
      "../../../src-tauri/src/desktop/agenda_radar.rs",
    );
    const mobilePath = join(
      __dirname,
      "../../../src-tauri/src/mobile/agenda_radar.rs",
    );
    const rustPath = existsSync(desktopPath) ? desktopPath : mobilePath;
    const rust = readFileSync(rustPath, "utf8");
    for (const [nama, sql] of [
      ["SQL_RADAR_TAGIHAN_AGREGAT", SQL_RADAR_TAGIHAN_AGREGAT],
      ["SQL_RADAR_CICILAN", SQL_RADAR_CICILAN],
      ["SQL_RADAR_KASBON", SQL_RADAR_KASBON],
      ["SQL_RADAR_INVENTARIS_RENCANA", SQL_RADAR_INVENTARIS_RENCANA],
      ["SQL_RADAR_INVENTARIS_PENGAJUAN", SQL_RADAR_INVENTARIS_PENGAJUAN],
      ["SQL_RADAR_INVENTARIS_SERVIS", SQL_RADAR_INVENTARIS_SERVIS],
      ["SQL_RADAR_AGENDA", SQL_RADAR_AGENDA],
      ["SQL_RADAR_LIBUR", SQL_RADAR_LIBUR],
      ["SQL_RADAR_PMB", SQL_RADAR_PMB],
      ["SQL_RADAR_TAHUN_AJARAN", SQL_RADAR_TAHUN_AJARAN],
    ] as const) {
      expect(rust).toContain(`pub const ${nama}: &str = "${sql}";`);
    }
  });
});
