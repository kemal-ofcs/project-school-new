import { describe, expect, test } from "bun:test";
import {
  analyticsTargetSchema,
  deteksiAnomaliMovingAverage,
  executiveAnalyticsFilterSchema,
  executiveDrilldownRequestSchema,
  formatBasisPoinPersen,
  formatNominalKompakId,
  hitungNetMovementAkun,
  hitungPersenKehadiranBasisPoin,
  hitungSkalaSumbuY,
  klasifikasiAgingHari,
  normalisasiReasonCode,
} from "./executive-analytics";
import vektor from "./executive-analytics.vektor.json";

describe("executive analytics pure vectors", () => {
  test("kehadiran basis points match shared vectors", () => {
    for (const v of vektor.kehadiran_basis_poin) {
      expect(hitungPersenKehadiranBasisPoin(v.hadir, v.total)).toBe(v.harapan);
    }
    expect(formatBasisPoinPersen(9140)).toBe("91,4%");
  });

  test("aging SPP classification matches shared vectors", () => {
    for (const v of vektor.aging_spp) {
      expect(klasifikasiAgingHari(v.jatuh_tempo, v.hari_ini) as string).toBe(
        v.harapan,
      );
    }
  });

  test("net movement akun ISAK 35 matches shared vectors", () => {
    for (const v of vektor.net_movement_akun) {
      expect(
        hitungNetMovementAkun(
          v.saldo_normal as "Debit" | "Kredit",
          v.debit,
          v.kredit,
        ),
      ).toBe(v.harapan);
    }
  });

  test("moving average anomaly detection matches shared vectors", () => {
    for (const v of vektor.moving_average_anomali) {
      expect(deteksiAnomaliMovingAverage(v.historis, v.saat_ini)).toEqual({
        status: v.status as "NORMAL" | "LONJAKAN" | "ANJLOK",
        rasioPersen: v.rasio_persen,
        rataRata: v.rata_rata,
      });
    }
  });

  test("reason_code normalization matches shared vectors", () => {
    for (const v of vektor.normalisasi_reason_code) {
      expect(
        normalisasiReasonCode(v.reason_code, v.alasan, v.penerima) as string,
      ).toBe(v.harapan);
    }
  });

  test("compact Indonesian currency formatter matches shared vectors", () => {
    for (const v of vektor.format_nominal_kompak) {
      expect(formatNominalKompakId(v.rupiah)).toBe(v.harapan);
    }
  });

  test("nice Y scale produces clean ordered ticks", () => {
    const scale = hitungSkalaSumbuY(0, 142_500_000, 4);
    expect(scale.min).toBeLessThanOrEqual(0);
    expect(scale.max).toBeGreaterThanOrEqual(142_500_000);
    expect(scale.ticks.length).toBeGreaterThanOrEqual(3);
  });

  test("strict Zod schemas reject unknown keys", () => {
    expect(
      executiveAnalyticsFilterSchema.safeParse({
        dateRange: "30_HARI",
        extraEvilField: true,
      }).success,
    ).toBe(false);
    expect(
      executiveDrilldownRequestSchema.safeParse({
        domain: "kehadiran",
        targetId: "EMP001",
        scopeBypass: "ALL",
      }).success,
    ).toBe(false);
    expect(
      analyticsTargetSchema.safeParse({ targetKehadiranPersen: 49 }).success,
    ).toBe(false);
    expect(
      analyticsTargetSchema.safeParse({ targetKehadiranPersen: 90 }).success,
    ).toBe(true);
    expect(
      executiveAnalyticsFilterSchema.safeParse({
        dateRange: "30_HARI",
        personnelGroup: "GURU_PTK",
      }).success,
    ).toBe(false);
    expect(
      executiveAnalyticsFilterSchema.safeParse({
        dateRange: "30_HARI",
        personnelGroup: "PESERTA_DIDIK",
      }).success,
    ).toBe(true);
    expect(
      executiveAnalyticsFilterSchema.safeParse({
        dateRange: "30_HARI",
        personnelGroup: "GURU",
      }).success,
    ).toBe(true);
    expect(
      executiveAnalyticsFilterSchema.safeParse({
        dateRange: "30_HARI",
        personnelGroup: "KARYAWAN",
      }).success,
    ).toBe(true);
  });
});
