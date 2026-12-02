import { describe, expect, test } from "bun:test";
import {
  pesanAturanBpjsTidakSah,
  pesanAturanLemburTidakSah,
  pesanAturanPajakTidakSah,
} from "./payroll-policy";

describe("validasi konfigurasi payroll (A2-53)", () => {
  test("pesanAturanLemburTidakSah menolak nilai di luar batas", () => {
    const valid = {
      rule_type: "HARI_KERJA",
      tier_order: 1,
      hour_start: 0,
      hour_end: 1,
      multiplier: 1.5,
      is_active: 1,
    };
    expect(pesanAturanLemburTidakSah(valid)).toBeNull();
    expect(
      pesanAturanLemburTidakSah({ ...valid, rule_type: "LAIN" }),
    ).not.toBeNull();
    expect(
      pesanAturanLemburTidakSah({ ...valid, tier_order: 0 }),
    ).not.toBeNull();
    expect(
      pesanAturanLemburTidakSah({ ...valid, hour_start: 2, hour_end: 2 }),
    ).not.toBeNull();
    expect(
      pesanAturanLemburTidakSah({ ...valid, multiplier: 0.9 }),
    ).not.toBeNull();
    expect(
      pesanAturanLemburTidakSah({ ...valid, is_active: 2 }),
    ).not.toBeNull();
  });

  test("pesanAturanPajakTidakSah menolak bracket terbalik, desimal berlebih, dan tanggal tidak sah", () => {
    const valid = {
      category: "TER_A",
      bracket_min: 0,
      bracket_max: 5_400_000,
      rate_percentage: 0.25,
      effective_date: "2026-01-01",
    };
    expect(pesanAturanPajakTidakSah(valid)).toBeNull();
    expect(
      pesanAturanPajakTidakSah({ ...valid, bracket_max: null }),
    ).toBeNull();
    expect(
      pesanAturanPajakTidakSah({ ...valid, category: "TER_Z" }),
    ).not.toBeNull();
    expect(
      pesanAturanPajakTidakSah({
        ...valid,
        bracket_min: 500,
        bracket_max: 500,
      }),
    ).not.toBeNull();
    expect(
      pesanAturanPajakTidakSah({ ...valid, rate_percentage: 1.234 }),
    ).not.toBeNull();
    expect(
      pesanAturanPajakTidakSah({ ...valid, rate_percentage: 101 }),
    ).not.toBeNull();
    expect(
      pesanAturanPajakTidakSah({ ...valid, effective_date: "2026-02-30" }),
    ).not.toBeNull();
  });

  test("pesanAturanBpjsTidakSah menolak tarif > 100%, wage_cap negatif, atau tanggal cacat", () => {
    const valid = {
      component_code: "BPJS_KES_EMP",
      component_name: "BPJS Kesehatan Pekerja",
      rate_percentage: 1,
      wage_cap: 12_000_000,
      effective_date: "2026-01-01",
    };
    expect(pesanAturanBpjsTidakSah(valid)).toBeNull();
    expect(pesanAturanBpjsTidakSah({ ...valid, wage_cap: null })).toBeNull();
    expect(
      pesanAturanBpjsTidakSah({ ...valid, component_code: "  " }),
    ).not.toBeNull();
    expect(
      pesanAturanBpjsTidakSah({ ...valid, rate_percentage: -1 }),
    ).not.toBeNull();
    expect(
      pesanAturanBpjsTidakSah({ ...valid, rate_percentage: 1.555 }),
    ).not.toBeNull();
    expect(
      pesanAturanBpjsTidakSah({ ...valid, wage_cap: -100 }),
    ).not.toBeNull();
    expect(
      pesanAturanBpjsTidakSah({ ...valid, effective_date: "invalid" }),
    ).not.toBeNull();
  });
});
