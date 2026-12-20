import { describe, expect, test } from "bun:test";
import {
  computeBarGeometry,
  computeNiceScale,
  formatCompactId,
  formatExactId,
  type LabelBox,
  maskPersonName,
  maskSensitiveValue,
  resolve2DLabelCollisions,
  selectSmartLabelIndices,
} from "./chart-layout";

describe("chart-layout utilities", () => {
  test("computeNiceScale returns clean ticks covering data range", () => {
    const scale = computeNiceScale(0, 9500, 4);
    expect(scale.min).toBeLessThanOrEqual(0);
    expect(scale.max).toBeGreaterThanOrEqual(9500);
    expect(scale.ticks.length).toBeGreaterThanOrEqual(3);
  });

  test("formatCompactId and privacy masking", () => {
    expect(formatCompactId(142_500_000, "currency")).toBe("Rp 142,5 jt");
    expect(formatCompactId(9140, "percent_bp")).toBe("91,4%");
    expect(maskSensitiveValue("Rp 142,5 jt", true, "currency")).toBe(
      "Rp ••••••",
    );
    expect(maskSensitiveValue("Rp 142,5 jt", false, "currency")).toBe(
      "Rp 142,5 jt",
    );
    expect(maskPersonName("Budi Santoso", true)).toBe("B• S•");
    expect(maskPersonName("Budi Santoso", false)).toBe("Budi Santoso");
  });

  test("selectSmartLabelIndices keeps min, max, last, and anomalies on dense data", () => {
    const vals = Array.from({ length: 30 }, (_, i) => i * 10);
    vals[5] = 999;
    const picked = selectSmartLabelIndices(vals, [12], true);
    expect(picked.has(0)).toBe(true);
    expect(picked.has(5)).toBe(true);
    expect(picked.has(12)).toBe(true);
    expect(picked.has(29)).toBe(true);
    expect(picked.size).toBe(4);
  });

  test("resolve2DLabelCollisions displaces overlapping boxes", () => {
    const boxes: LabelBox[] = [
      { id: "a", x: 10, y: 50, width: 40, height: 14 },
      { id: "b", x: 15, y: 52, width: 40, height: 14 },
      { id: "c", x: 20, y: 54, width: 40, height: 14 },
    ];
    const resolved = resolve2DLabelCollisions(boxes);
    for (let i = 0; i < resolved.length; i++) {
      for (let j = i + 1; j < resolved.length; j++) {
        const a = resolved[i];
        const b = resolved[j];
        const overlaps =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y;
        expect(overlaps).toBe(false);
      }
    }
  });

  test("resolve2DLabelCollisions avoids fixed reference label obstacles", () => {
    const obstacle: LabelBox = {
      id: "ref",
      x: 500,
      y: 180,
      width: 72,
      height: 14,
    };
    const boxes: LabelBox[] = [
      { id: "p1", x: 520, y: 178, width: 44, height: 16 },
    ];
    const resolved = resolve2DLabelCollisions(boxes, 4, [obstacle]);
    const a = resolved[0];
    const overlaps =
      a.x < obstacle.x + obstacle.width &&
      a.x + a.width > obstacle.x &&
      a.y < obstacle.y + obstacle.height &&
      a.y + a.height > obstacle.y;
    expect(overlaps).toBe(false);
  });

  test("computeBarGeometry anchors positive, zero, and negative bars accurately", () => {
    // baseY = 200 (y axis increases downward)
    expect(computeBarGeometry(0, 200, 200)).toEqual({
      top: 198,
      height: 2,
      isZero: true,
    });
    expect(computeBarGeometry(265_000, 40, 200)).toEqual({
      top: 40,
      height: 160,
      isZero: false,
    });
    expect(computeBarGeometry(100, 199.4, 200)).toEqual({
      top: 198,
      height: 2,
      isZero: false,
    });
    expect(computeBarGeometry(-50_000, 230, 200)).toEqual({
      top: 200,
      height: 30,
      isZero: false,
    });
  });

  test("formatExactId formats full Indonesian currency", () => {
    expect(formatExactId(265_000, "currency")).toBe("Rp 265.000");
    expect(formatExactId(9140, "percent_bp")).toBe("91,4%");
  });

  test("resolve2DLabelCollisions avoids tall bar obstacles", () => {
    const tallBar: LabelBox = {
      id: "bar-s",
      x: 331,
      y: 50,
      width: 16,
      height: 150,
    };
    const zeroPill: LabelBox = {
      id: "lbl-p",
      x: 300,
      y: 178,
      width: 44,
      height: 16,
    };
    const resolved = resolve2DLabelCollisions([zeroPill], 4, [tallBar]);
    const a = resolved[0];
    const overlaps =
      a.x < tallBar.x + tallBar.width &&
      a.x + a.width > tallBar.x &&
      a.y < tallBar.y + tallBar.height &&
      a.y + a.height > tallBar.y;
    expect(overlaps).toBe(false);
  });
});
