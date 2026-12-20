import {
  formatBasisPoinPersen,
  formatNominalKompakId,
  hitungSkalaSumbuY,
} from "@/lib/validations/executive-analytics";

export interface NiceScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

export function computeNiceScale(
  minVal: number,
  maxVal: number,
  targetTicks = 4,
): NiceScale {
  return hitungSkalaSumbuY(minVal, maxVal, targetTicks);
}

export type CompactValueKind = "currency" | "percent_bp" | "count";

export function formatCompactId(value: number, kind: CompactValueKind): string {
  if (kind === "currency") return `Rp ${formatNominalKompakId(value)}`;
  if (kind === "percent_bp") return formatBasisPoinPersen(value);
  return formatNominalKompakId(value);
}

const EXACT_NUMBER_ID = new Intl.NumberFormat("id-ID");

export function formatExactId(value: number, kind: CompactValueKind): string {
  if (kind === "currency") {
    return `Rp ${EXACT_NUMBER_ID.format(Math.trunc(value))}`;
  }
  return formatCompactId(value, kind);
}

export interface BarGeometry {
  top: number;
  height: number;
  isZero: boolean;
}

/**
 * Menghitung posisi vertikal dan tinggi batang presisi terhadap `baseY` (y=0).
 * Nilai 0 dan positif kecil selalu duduk di atas `baseY`, tidak pernah melorot
 * ke bawah garis impas.
 */
export function computeBarGeometry(
  value: number,
  yOfValue: number,
  baseY: number,
): BarGeometry {
  if (value === 0) {
    return { top: baseY - 2, height: 2, isZero: true };
  }
  if (value > 0) {
    const rawH = baseY - yOfValue;
    if (rawH < 2) {
      return { top: baseY - 2, height: 2, isZero: false };
    }
    return { top: yOfValue, height: rawH, isZero: false };
  }
  const rawH = yOfValue - baseY;
  return { top: baseY, height: Math.max(2, rawH), isZero: false };
}

export function maskSensitiveValue(
  text: string,
  privacyMode: boolean,
  kind: CompactValueKind = "currency",
): string {
  if (!privacyMode) return text;
  if (kind === "currency") return "Rp ••••••";
  return "•••";
}

export function maskPersonName(name: string, privacyMode: boolean): string {
  if (!privacyMode) return name;
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return "•••";
  return parts.map((p) => `${p.charAt(0).toUpperCase()}•`).join(" ");
}

/**
 * Memilih indeks label yang aman agar rentang padat (30 hari / layar sempit)
 * hanya menampilkan titik tertinggi, terendah, terakhir, dan pin anomali.
 */
export function selectSmartLabelIndices(
  values: readonly number[],
  anomalyIndices: readonly number[],
  isDenseOrMobile: boolean,
): Set<number> {
  const result = new Set<number>();
  if (values.length === 0) return result;
  if (!isDenseOrMobile && values.length <= 12) {
    for (let i = 0; i < values.length; i++) result.add(i);
    return result;
  }
  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 1; i < values.length; i++) {
    if ((values[i] ?? 0) < (values[minIdx] ?? 0)) minIdx = i;
    if ((values[i] ?? 0) > (values[maxIdx] ?? 0)) maxIdx = i;
  }
  result.add(minIdx);
  result.add(maxIdx);
  result.add(values.length - 1);
  for (const idx of anomalyIndices) {
    if (idx >= 0 && idx < values.length) result.add(idx);
  }
  return result;
}

export interface LabelBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox, pad = 2): boolean {
  return (
    a.x < b.x + b.width + pad &&
    a.x + a.width + pad > b.x &&
    a.y < b.y + b.height + pad &&
    a.y + a.height + pad > b.y
  );
}

/**
 * Algoritma penghindaran tabrakan 2D sederhana: menggeser label yang bertumpuk
 * ke atas (atau ke bawah bila dekat tepi atas) sampai tidak ada yang saling
 * menimpa.
 */
export function resolve2DLabelCollisions(
  boxes: readonly LabelBox[],
  minY = 4,
  obstacles: readonly LabelBox[] = [],
): LabelBox[] {
  const placed: LabelBox[] = [];
  for (const box of boxes) {
    const candidate: LabelBox = { ...box };
    let attempts = 0;
    while (
      (obstacles.some((p) => boxesOverlap(p, candidate)) ||
        placed.some((p) => boxesOverlap(p, candidate))) &&
      attempts < 16
    ) {
      attempts += 1;
      const shiftUp = candidate.y - (candidate.height + 4);
      if (shiftUp >= minY) {
        candidate.y = shiftUp;
      } else {
        candidate.y = candidate.y + candidate.height + 4;
      }
    }
    placed.push(candidate);
  }
  return placed;
}
