import { describe, expect, test } from "bun:test";
import {
  cariJamPulangKhususTanggal,
  cariModeUjianTanggal,
  gabungTanpaKbmDenganHariKhusus,
  type HariKhususItem,
  MAKS_HARI_KHUSUS,
  parseDaftarHariKhusus,
  parseKbmKunciJadwal,
  validasiDaftarHariKhusus,
} from "./hari-khusus";
import vektor from "./hari-khusus.vektor.json";

// Vektor kembar `tests` di `web-desktop/src-tauri/src/desktop/hari_khusus.rs`.
describe("hari-khusus (vektor kembar)", () => {
  test("validasi daftar hari khusus yang sah", () => {
    const res = validasiDaftarHariKhusus(vektor.validasi_sukses);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toHaveLength(2);
    }
  });

  for (const kasus of vektor.validasi_gagal) {
    test(`tolak: ${kasus.nama}`, () => {
      const res = validasiDaftarHariKhusus(kasus.items);
      expect(res.ok).toBe(false);
    });
  }

  test(`lebih dari ${MAKS_HARI_KHUSUS} item ditolak`, () => {
    const banyak = Array.from({ length: MAKS_HARI_KHUSUS + 1 }, (_, i) => ({
      id: `id_${i}`,
      nama: `Rentang ${i}`,
      tanggal_mulai: "2026-12-01",
      tanggal_selesai: "2026-12-01",
      mode_kbm: "ujian",
      maks_jam_ke: null,
      jam_pulang_khusus: null,
      target_pulang: "semua",
    }));
    expect(validasiDaftarHariKhusus(banyak).ok).toBe(false);
  });

  test("parseDaftarHariKhusus dan parseKbmKunciJadwal aman untuk input kosong/korup", () => {
    expect(parseDaftarHariKhusus(null)).toEqual([]);
    expect(parseDaftarHariKhusus("{bukan-array}")).toEqual([]);
    expect(
      parseDaftarHariKhusus(JSON.stringify(vektor.validasi_sukses)),
    ).toHaveLength(2);
    expect(parseKbmKunciJadwal(null)).toBe(false);
    expect(parseKbmKunciJadwal("0")).toBe(false);
    expect(parseKbmKunciJadwal("1")).toBe(true);
  });

  for (const kasus of vektor.mode_ujian_kasus) {
    test(`mode ujian: ${kasus.nama}`, () => {
      const hasil = cariModeUjianTanggal(
        kasus.tanggal,
        kasus.daftar as HariKhususItem[],
        kasus.tanpa_kbm_lama,
      );
      expect(hasil).toEqual(kasus.hasil);
    });
  }

  for (const kasus of vektor.jam_pulang_kasus) {
    test(`jam pulang khusus: ${kasus.nama}`, () => {
      expect(
        cariJamPulangKhususTanggal(
          kasus.tanggal,
          true,
          kasus.daftar as HariKhususItem[],
        ),
      ).toBe(kasus.hasil_siswa);
      expect(
        cariJamPulangKhususTanggal(
          kasus.tanggal,
          false,
          kasus.daftar as HariKhususItem[],
        ),
      ).toBe(kasus.hasil_pegawai);
    });
  }

  test("gabungTanpaKbmDenganHariKhusus hanya menambah mode_kbm ujian", () => {
    const lama = [{ mulai: "2026-11-01", selesai: "2026-11-02", nama: "Lama" }];
    const gabung = gabungTanpaKbmDenganHariKhusus(
      lama,
      vektor.validasi_sukses as HariKhususItem[],
    );
    expect(gabung).toEqual([
      { mulai: "2026-11-01", selesai: "2026-11-02", nama: "Lama" },
      { mulai: "2026-12-01", selesai: "2026-12-07", nama: "PAS Ganjil" },
    ]);
  });
});
