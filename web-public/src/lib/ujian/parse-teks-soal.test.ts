import { describe, expect, test } from "bun:test";
import { parseInlineSoal, parseTeksSoal } from "./parse-teks-soal";

describe("Parser Teks Soal (KaTeX & Tabel)", () => {
  test("memisahkan teks biasa, rumus inline, dan escape \\$", () => {
    const token = parseInlineSoal(
      "Harga barang \\$5000 dan luasnya $\\frac{1}{2} \\times a \\times t$ cm².",
    );
    expect(token).toEqual([
      { jenis: "teks", nilai: "Harga barang $5000 dan luasnya " },
      { jenis: "rumus_inline", nilai: "\\frac{1}{2} \\times a \\times t" },
      { jenis: "teks", nilai: " cm²." },
    ]);
  });

  test("memparsing rumus blok $$...$$ dan tabel data statistika", () => {
    const blok = parseTeksSoal(
      [
        "Perhatikan tabel nilai berikut:",
        "",
        "| Nilai | Frekuensi |",
        "| --- | --- |",
        "| 70 | 4 |",
        "| 80 | 6 |",
        "",
        "$$\\bar{x} = \\frac{\\sum f_i x_i}{\\sum f_i}$$",
      ].join("\n"),
    );

    expect(blok).toHaveLength(3);
    expect(blok[0]?.jenis).toBe("paragraf");
    expect(blok[1]).toEqual({
      jenis: "tabel",
      header: ["Nilai", "Frekuensi"],
      baris: [
        ["70", "4"],
        ["80", "6"],
      ],
    });
    expect(blok[2]).toEqual({
      jenis: "rumus_blok",
      nilai: "\\bar{x} = \\frac{\\sum f_i x_i}{\\sum f_i}",
    });
  });
});
