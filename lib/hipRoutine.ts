// "It's been a while since your hips": the reminder to do a hip strengthening
// routine. On for athletes whose coaching notes mention their hip flexors, so
// nobody else is nagged about a priority that isn't theirs.

import { localDateKey } from "@/lib/blockStamp";
import { DRILLS } from "@/lib/mobilityLibrary";

export const HIP_ROUTINE_HREF = "/stretch?routine=hip-flexor-strength";

/// Whole days without one before it's suggested: done Monday, back Wednesday.
export const HIP_DUE_DAYS = 2;

export function wantsHipRoutine(coachNotes: string | null | undefined): boolean {
  return /\bhip[- ]flexors?\b/i.test(coachNotes ?? "");
}

const HIP_STRENGTH = new Set(
  Object.entries(DRILLS)
    .filter(([group]) => /^hip/i.test(group))
    .flatMap(([, drills]) => drills)
    .filter((d) => d.kind === "loaded")
    .map((d) => d.name.toLowerCase()),
);

/// A logged guided session counts when at least two of its drills load the
/// hips. One couch stretch at the end of a cool-down doesn't.
export function isHipStrengthRoutine(w: { type: string; notes: string | null }): boolean {
  if (w.type !== "MOBILITY" || !w.notes) return false;
  const drills = w.notes
    .split("\n")
    .filter((l) => l.startsWith("•"))
    .map((l) => l.slice(1).split(" — ")[0].trim().toLowerCase());
  return new Set(drills.filter((n) => HIP_STRENGTH.has(n))).size >= 2;
}

export type HipRoutineStatus = {
  /// Local calendar days since the last one, null if never (or not recently).
  daysSince: number | null;
  due: boolean;
};

export function hipRoutineStatus(
  workouts: { type: string; notes: string | null; date: Date }[],
  tz: string,
  now = new Date(),
): HipRoutineStatus {
  const day = (d: Date) => Date.parse(localDateKey(d, tz));
  let daysSince: number | null = null;
  for (const w of workouts) {
    if (!isHipStrengthRoutine(w)) continue;
    const n = Math.max(0, Math.round((day(now) - day(w.date)) / 86_400_000));
    if (daysSince === null || n < daysSince) daysSince = n;
  }
  return { daysSince, due: daysSince === null || daysSince >= HIP_DUE_DAYS };
}
