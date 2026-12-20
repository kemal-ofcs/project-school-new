"use client";

interface MiniSparklineProps {
  values: readonly number[];
  colorVar?: string;
}

export function MiniSparkline({
  values,
  colorVar = "--chart-tepat",
}: MiniSparklineProps) {
  if (values.length < 2) return null;
  const width = 88;
  const height = 24;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - 2 - ((v - min) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      className="h-6 w-[88px] shrink-0"
    >
      <polyline
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
        style={{ stroke: `var(${colorVar})` }}
      />
    </svg>
  );
}
