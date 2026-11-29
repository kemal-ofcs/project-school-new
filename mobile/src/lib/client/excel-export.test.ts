import { describe, expect, test } from "bun:test";
import { netralkanFormula } from "./excel-export";

// T-44: sel CSV dari data pengguna tidak boleh dijalankan Excel sebagai formula.
describe("netralkanFormula", () => {
  const kasus: Array<[string, string]> = [
    ['=HYPERLINK("http://x","klik")', `'=HYPERLINK("http://x","klik")`],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
    ["-1+1", "'-1+1"],
    ["\tisi", "'\tisi"],
    ["\risi", "'\risi"],
    ["Budi Santoso", "Budi Santoso"],
    ["-", "-"],
    ["-5", "-5"],
    ["+62812", "+62812"],
    ["-2,5", "-2,5"],
    ["", ""],
  ];
  for (const [masuk, keluar] of kasus) {
    test(JSON.stringify(masuk), () => {
      expect(netralkanFormula(masuk)).toBe(keluar);
    });
  }
});
