import { describe, expect, test } from "bun:test";
import {
  defaultEraporProfiles,
  pilihProfilUntukJenjang,
  validateEraporProfileDraft,
} from "./erapor-profile";

/**
 * Vektor uji kembar dengan `desktop/erapor_profile.rs` (`mod tests`).
 */
describe("erapor-profile (vektor kembar Rust)", () => {
  test("memuat 6 profil bawaan resmi", () => {
    const list = defaultEraporProfiles();
    expect(list.map((p) => p.kode_profile)).toEqual([
      "erapor_sd_2026",
      "erapor_smp_2026",
      "erapor_sma_2026",
      "erapor_smk_2026",
      "erapor_generik_v1",
      "erapor_kemendikdasmen_2026",
    ]);
    expect(pilihProfilUntukJenjang(list, "SMK")?.kode_profile).toBe(
      "erapor_smk_2026",
    );
    expect(pilihProfilUntukJenjang(list, "PAUD")?.kode_profile).toBe(
      "erapor_generik_v1",
    );
    expect(pilihProfilUntukJenjang(list, null)?.kode_profile).toBe(
      "erapor_generik_v1",
    );
  });

  test("validasi menolak baris_mulai_data <= baris_header dan kode invalid", () => {
    const base = {
      kode_profile: "erapor_sd_custom",
      nama_profile: "e-Rapor SD Kustom",
      jenjang: "SD",
      versi_template: "2026",
      config: {
        nama_sheet: "Nilai",
        baris_header: 2,
        baris_mulai_data: 2,
        maks_karakter_deskripsi: 300,
        prefix_rows: [["Header"]],
        kolom: [{ judul: "NISN", sumber: "nisn", tipe: "teks", lebar: 14 }],
      },
    };
    const badRow = validateEraporProfileDraft(base);
    expect(badRow.ok).toBe(false);

    const badCode = validateEraporProfileDraft({
      ...base,
      kode_profile: "invalid-code!",
      config: { ...base.config, baris_mulai_data: 3 },
    });
    expect(badCode.ok).toBe(false);

    const ok = validateEraporProfileDraft({
      ...base,
      config: { ...base.config, baris_mulai_data: 3 },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.id_profile).toBe("erp-erapor_sd_custom");
    }
  });
});
