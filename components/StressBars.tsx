import { BUCKET_MS, levelOf, type StressBucket, type StressLevel } from "@/lib/stress";

/// Colour never carries the level alone: bar height says the same thing, and
/// every number is named beside it.
export const LEVEL_COLOR: Record<StressLevel, string> = {
  low: "#0ea5e9",
  medium: "#d97706",
  high: "#f43f5e",
};
export const LEVEL_LABEL: Record<StressLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export type StressColumn = {
  start: number;
  end: number;
  score: number | null;
  /// Why there's no score. "ahead" is the rest of the day.
  why: "active" | "sleep" | "none" | "ahead" | null;
};

/// The day's 5-minute steps gathered into `count` equal columns.
export function stressColumns(
  buckets: StressBucket[],
  range: { start: number; end: number },
  count: number,
): StressColumn[] {
  const width = (range.end - range.start) / count;
  const groups: StressBucket[][] = Array.from({ length: count }, () => []);
  for (const b of buckets) {
    const i = Math.floor((b.t + BUCKET_MS / 2 - range.start) / width);
    if (i >= 0 && i < count) groups[i].push(b);
  }
  return groups.map((g, i) => {
    const start = range.start + i * width;
    const scores = g.flatMap((b) => (b.score == null ? [] : [b.score]));
    const why = g.length === 0
      ? "ahead"
      : g.some((b) => b.state === "sleep")
        ? "sleep"
        : g.some((b) => b.state === "active")
          ? "active"
          : "none";
    return {
      start,
      end: start + width,
      score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      why: scores.length ? null : why,
    };
  });
}

/// The bars themselves, stretched to whatever box they're put in. Time that
/// isn't scored sits as a low grey stub, so a workout reads as left out rather
/// than as calm.
export default function StressBars({
  columns,
  label,
  grid = false,
  active = null,
}: {
  columns: StressColumn[];
  label: string;
  /// Lines at the level boundaries.
  grid?: boolean;
  /// The column being read, when the chart is scrubbed.
  active?: number | null;
}) {
  const n = columns.length;
  return (
    <svg
      viewBox={`0 0 ${n} 3`}
      preserveAspectRatio="none"
      className="block w-full h-full"
      role="img"
      aria-label={label}
    >
      {grid &&
        [1, 2, 3].map((g) => (
          <line
            key={g}
            x1={0}
            x2={n}
            y1={3 - g}
            y2={3 - g}
            stroke="var(--border-strong)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      {columns.map((c, i) => {
        if (c.why === "ahead" || c.why === "none") return null;
        const h = c.score == null ? 0.1 : Math.max(0.14, c.score);
        return (
          <rect
            key={i}
            x={i + 0.12}
            width={0.76}
            y={3 - h}
            height={h}
            fill={c.score == null ? "#3f3f46" : LEVEL_COLOR[levelOf(c.score)]}
            opacity={active != null && active !== i ? 0.45 : 1}
          />
        );
      })}
    </svg>
  );
}
