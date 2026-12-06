import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SISWA_KREDENSIAL_CABUT_SESI_SQL,
  SISWA_KREDENSIAL_CEK_SISWA_SQL,
  SISWA_KREDENSIAL_STATUS_SQL,
  SISWA_KREDENSIAL_UPSERT_SQL,
  statusKredensialSiswa,
  studentCredentialsRequestSchema,
} from "./siswa-kredensial";

function bacaRust(relatif: string): string {
  return readFileSync(
    join(import.meta.dir, "../../../src-tauri/src", relatif),
    "utf-8",
  );
}

describe("Validasi & Paritas SQL Kredensial Ujian Siswa", () => {
  test("statusKredensialSiswa memetakan keberadaan hash", () => {
    expect(statusKredensialSiswa(true)).toBe("terbit");
    expect(statusKredensialSiswa(false)).toBe("belum_ada");
  });

  test("studentCredentialsRequestSchema menolak field asing (.strict)", () => {
    expect(
      studentCredentialsRequestSchema.safeParse({
        action: "bulk_issue",
        terbitkan_ulang: false,
        id_siswa_list: ["S-1"],
      }).success,
    ).toBe(true);

    expect(
      studentCredentialsRequestSchema.safeParse({
        action: "status",
        id_siswa: "S-1",
        ekstra: true,
      }).success,
    ).toBe(false);
  });

  test("SQL kembar identik harfiah dengan siswa_kredensial.rs", () => {
    const rust = bacaRust("desktop/siswa_kredensial.rs");
    expect(rust).toContain(`"${SISWA_KREDENSIAL_STATUS_SQL}"`);
    expect(rust).toContain(`"${SISWA_KREDENSIAL_CEK_SISWA_SQL}"`);
    expect(rust).toContain(`"${SISWA_KREDENSIAL_UPSERT_SQL}"`);
    expect(rust).toContain(`"${SISWA_KREDENSIAL_CABUT_SESI_SQL}"`);
  });
});
