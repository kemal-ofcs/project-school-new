import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  aturKunci,
  KUNCI_NILAI_TERKUNCI,
  PERIODE_PENILAIAN_SQL,
  PESAN_NILAI_TERKUNCI,
  semesterTerkunci,
} from "./kunci-nilai";

// Vektor kembar `kunci_nilai_kembar` di `grades.rs` (T-40).
describe("semesterTerkunci", () => {
  const kasus: Array<[string | null, string, string, boolean]> = [
    [null, "ta-1", "Ganjil", false],
    ['["ta-1|Ganjil"]', "ta-1", "Ganjil", true],
    ['["ta-1|Ganjil"]', "ta-1", "Genap", false],
    ['["ta-1|Ganjil"]', "ta-2", "Ganjil", false],
    ['[" ta-1|Ganjil "]', " ta-1 ", "Ganjil", true],
    ['["ta-1|Ganjil", 5, null]', "ta-1", "Ganjil", true],
    ["rusak", "ta-1", "Ganjil", false],
    ["", "ta-1", "Ganjil", false],
  ];
  for (const [teks, tahun, semester, terkunci] of kasus) {
    test(`${teks}/${tahun}/${semester}`, () => {
      expect(semesterTerkunci(teks, tahun, semester)).toBe(terkunci);
    });
  }

  test("aturKunci", () => {
    expect(
      aturKunci('["ta-2|Genap","ta-2|Genap"]', "ta-1", "Ganjil", true),
    ).toEqual(["ta-1|Ganjil", "ta-2|Genap"]);
    expect(
      aturKunci('["ta-1|Ganjil","ta-2|Genap"]', "ta-1", "Ganjil", false),
    ).toEqual(["ta-2|Genap"]);
    expect(aturKunci(null, "ta-1", "Genap", false)).toEqual([]);
  });
});

// Salinan Mobile tidak membawa berkas Rust desktop; di sana dilewati.
let rust = "";
try {
  rust = readFileSync(
    join(import.meta.dir, "../../../src-tauri/src/desktop/grades.rs"),
    "utf8",
  );
} catch {
  rust = "";
}

describe("kembaran Rust", () => {
  test.skipIf(!rust)("konstanta dieja sama persis", () => {
    for (const teks of [
      KUNCI_NILAI_TERKUNCI,
      PESAN_NILAI_TERKUNCI,
      PERIODE_PENILAIAN_SQL,
    ]) {
      expect(rust).toContain(`"${teks}"`);
    }
  });
});
