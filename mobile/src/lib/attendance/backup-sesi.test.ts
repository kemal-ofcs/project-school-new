import { describe, expect, test } from "bun:test";
import vektor from "../validations/backup-sesi.vektor.json";
import { pilihSesiBackupAtauNormal } from "./backup-sesi";

// Vektor kembar `tests_backup_sesi` di desktop/scanner.rs.
describe("pilihSesiBackupAtauNormal (vektor)", () => {
  for (const kasus of vektor.kasus) {
    test(kasus.nama, () => {
      expect(pilihSesiBackupAtauNormal(kasus.normal, kasus.kandidat)).toBe(
        kasus.hasil,
      );
    });
  }
});
