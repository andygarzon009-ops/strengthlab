import type { StressLevel } from "@/lib/stress";

/// Stress's one colour scale, shared by the Home dial and the Stress page:
/// green at 0, yellow at 1, orange at 2, red at 3, blended in between.
const STOPS = [
  [34, 197, 94],
  [234, 179, 8],
  [249, 115, 22],
  [239, 68, 68],
];

export function stressColor(score: number): string {
  const s = Math.max(0, Math.min(3, score));
  const i = Math.min(2, Math.floor(s));
  const mix = STOPS[i].map((c, k) => Math.round(c + (STOPS[i + 1][k] - c) * (s - i)));
  return `rgb(${mix.join(", ")})`;
}

export const LEVEL_LABEL: Record<StressLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

/// A level as a whole: the ends of the scale, and the middle of it.
export const LEVEL_COLOR: Record<StressLevel, string> = {
  low: stressColor(0),
  medium: stressColor(1.5),
  high: stressColor(3),
};
