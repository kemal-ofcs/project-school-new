import { describe, expect, test } from "bun:test";
import {
  adalahPintasanTerlarang,
  buatDeduplikatorPelanggaranBerat,
  buatPengelolaIzinKamera,
  deteksiSplitScreen,
  evaluasiPesanTab,
} from "./pengawas-ujian";

describe("pengawas-ujian (logika anti-false-positive & deduplikasi)", () => {
  test("deteksiSplitScreen mengabaikan keyboard virtual HP saat mengetik di input/textarea", () => {
    const keyboardNaik = deteksiSplitScreen({
      availWidth: 390,
      availHeight: 844,
      outerWidth: 390,
      outerHeight: 844,
      innerWidth: 390,
      innerHeight: 420,
      visualViewportHeight: 420,
      inputSedangFokus: true,
    });
    expect(keyboardNaik).toBe(false);

    // Meski inputSedangFokus false, bila visualViewport jauh lebih kecil dari innerHeight (keyboard transisi), tidak dianggap split screen.
    const transisiKeyboard = deteksiSplitScreen({
      availWidth: 390,
      availHeight: 844,
      outerWidth: 390,
      outerHeight: 844,
      innerWidth: 390,
      innerHeight: 500,
      visualViewportHeight: 380,
      inputSedangFokus: false,
    });
    expect(transisiKeyboard).toBe(false);
  });

  test("deteksiSplitScreen mendeteksi split-screen portrait, jendela kecil desktop, dan sidebar AI/DevTools", () => {
    expect(
      deteksiSplitScreen({
        availWidth: 390,
        availHeight: 844,
        outerWidth: 390,
        outerHeight: 420,
        innerWidth: 390,
        innerHeight: 400,
        visualViewportHeight: 400,
        inputSedangFokus: false,
      }),
    ).toBe(true);

    expect(
      deteksiSplitScreen({
        availWidth: 1440,
        availHeight: 900,
        outerWidth: 800,
        outerHeight: 900,
        innerWidth: 780,
        innerHeight: 820,
        inputSedangFokus: false,
      }),
    ).toBe(true);

    // Sidebar AI / DevTools docked lebar > 180px
    expect(
      deteksiSplitScreen({
        availWidth: 1440,
        availHeight: 900,
        outerWidth: 1440,
        outerHeight: 900,
        innerWidth: 1100,
        innerHeight: 820,
        inputSedangFokus: false,
      }),
    ).toBe(true);

    // Layar penuh desktop normal
    expect(
      deteksiSplitScreen({
        availWidth: 1440,
        availHeight: 900,
        outerWidth: 1440,
        outerHeight: 900,
        innerWidth: 1420,
        innerHeight: 820,
        inputSedangFokus: false,
      }),
    ).toBe(false);
  });

  test("deduplikasi 2,5 detik menggabungkan rentetan blur + visibilitychange + split_screen menjadi 1 insiden", () => {
    const dedup = buatDeduplikatorPelanggaranBerat(2500);
    const e1 = dedup.evaluasi("hilang_fokus", 1000);
    expect(e1.kirimKeServer).toBe(true);
    expect(e1.jenisTampil).toBe("hilang_fokus");

    const e2 = dedup.evaluasi("pindah_tab", 1150);
    expect(e2.kirimKeServer).toBe(false);
    expect(e2.jenisTampil).toBe("pindah_tab");

    const e3 = dedup.evaluasi("split_screen", 1300);
    expect(e3.kirimKeServer).toBe(false);
    expect(e3.jenisTampil).toBe("split_screen");

    // Setelah cooldown 2,5 detik berlalu, event baru dikirim ke server.
    const e4 = dedup.evaluasi("pindah_tab", 3600);
    expect(e4.kirimKeServer).toBe(true);
    expect(e4.jenisTampil).toBe("pindah_tab");
  });

  test("pengelola izin kamera membuka grace window 45 detik dan membatasi 3x per butir", () => {
    const cam = buatPengelolaIzinKamera(45_000, 3);
    expect(cam.mulai("b1", 1000)).toBe(true);
    expect(cam.sedangAktif(20_000)).toBe(true);
    expect(cam.sedangAktif(46_001)).toBe(false);

    expect(cam.mulai("b1", 50_000)).toBe(true);
    expect(cam.mulai("b1", 100_000)).toBe(true);
    expect(cam.mulai("b1", 150_000)).toBe(false);
    expect(cam.sisaKuota("b1")).toBe(0);

    // Butir lain tetap punya kuota 3x
    expect(cam.mulai("b2", 150_000)).toBe(true);
    cam.akhiri();
    expect(cam.sedangAktif(151_000)).toBe(false);
  });

  test("adalahPintasanTerlarang mendeteksi F12, PrintScreen, Ctrl+Shift+I/J/C, Ctrl+P/U/S", () => {
    expect(
      adalahPintasanTerlarang({
        key: "F12",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      adalahPintasanTerlarang({
        key: "I",
        ctrlKey: true,
        metaKey: false,
        shiftKey: true,
      }),
    ).toBe(true);
    expect(
      adalahPintasanTerlarang({
        key: "p",
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      adalahPintasanTerlarang({
        key: "c",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
      }),
    ).toBe(false);
  });

  test("evaluasiPesanTab hanya memblokir tab baru dan tidak menendang tab pertama yang aktif", () => {
    expect(
      evaluasiPesanTab({ tipe: "CLAIM", id: "tab-2" }, "tab-1", false),
    ).toBe("balas_exist");
    expect(
      evaluasiPesanTab(
        { tipe: "EXIST", id: "tab-1", target: "tab-2" },
        "tab-2",
        false,
      ),
    ).toBe("tandai_ganda");
    expect(
      evaluasiPesanTab({ tipe: "CLAIM", id: "tab-1" }, "tab-1", false),
    ).toBe("abaikan");
    expect(
      evaluasiPesanTab(
        { tipe: "EXIST", id: "tab-1", target: "tab-3" },
        "tab-2",
        false,
      ),
    ).toBe("abaikan");
    expect(
      evaluasiPesanTab({ tipe: "CLAIM", id: "tab-3" }, "tab-2", true),
    ).toBe("abaikan");
  });
});
