import { describe, expect, test } from "bun:test";
import { buildScannerSpeech } from "./audio";

describe("buildScannerSpeech", () => {
  test("mengembalikan ucapan Inggris konsisten untuk Siswa masuk & pulang", () => {
    expect(
      buildScannerSpeech({
        sukses: true,
        nama: "Budi Santoso",
        jenisPersonil: "SISWA",
        jenisScan: "Masuk",
        pesan: "Absen masuk berhasil",
      }),
    ).toEqual({
      tone: "chime",
      text: "Welcome Budi, have a great day learning.",
    });

    expect(
      buildScannerSpeech({
        sukses: true,
        nama: "Budi Santoso",
        jenisPersonil: "Siswa",
        jenisScan: "Pulang",
        pesan: "Absen pulang berhasil",
      }),
    ).toEqual({
      tone: "chime",
      text: "Thank you Budi, have a safe trip home.",
    });
  });

  test("mengembalikan ucapan Inggris konsisten untuk Guru & Pegawai", () => {
    expect(
      buildScannerSpeech({
        sukses: true,
        nama: "Siti Aminah",
        jenisPersonil: "GURU",
        jenisScan: "Masuk",
      }),
    ).toEqual({
      tone: "chime",
      text: "Welcome Siti, have a great day teaching.",
    });

    expect(
      buildScannerSpeech({
        sukses: true,
        nama: "Andi",
        jenisPersonil: "Pegawai",
        jenisScan: "Pulang",
      }),
    ).toEqual({
      tone: "success",
      text: "Thank you Andi. Check out recorded.",
    });
  });

  test("mengembalikan peringatan Inggris untuk scan ganda/cooldown dan error untuk penolakan", () => {
    expect(
      buildScannerSpeech({
        sukses: false,
        pesan: "Scan ganda terdeteksi dalam masa cooldown.",
      }),
    ).toEqual({
      tone: "warning",
      text: "Duplicate scan detected. Please wait a moment.",
    });

    expect(
      buildScannerSpeech({
        sukses: false,
        pesan: "Kartu tidak terdaftar.",
      }),
    ).toEqual({
      tone: "error",
      text: "Scan rejected.",
    });
  });
});
