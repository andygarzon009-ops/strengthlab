// The body scan as recovery bars for the feed's This week card: the six
// major muscle groups, plus anything overworked, each as how far along its
// recovery is. Every number comes from lib/bodyScan on the per-muscle
// recovery windows in lib/muscleRecovery (the research is cited there).
import {
  hoursToRecovered,
  isOverworked,
  recoveryWindow,
  type MuscleStat,
} from "@/lib/bodyScan";

type Load = Record<string, MuscleStat | undefined>;

/// A group reads as its least-recovered muscle: back isn't ready while the
/// lats still are recovering, however fresh the rhomboids are.
export const MAJOR_GROUPS: { name: string; muscles: string[] }[] = [
  { name: "Chest", muscles: ["Pec Major"] },
  { name: "Back", muscles: ["Lats", "Rhomboids"] },
  { name: "Shoulders", muscles: ["Front Delts", "Side Delts"] },
  { name: "Quads", muscles: ["Quads"] },
  { name: "Hamstrings", muscles: ["Hamstrings"] },
  { name: "Glutes", muscles: ["Glutes"] },
];

/// The smaller muscles listed under the bars, by their display names.
const SMALL: [string, string][] = [
  ["Biceps", "Biceps"],
  ["Triceps", "Triceps"],
  ["Rear Delts", "Rear delts"],
  ["Traps", "Traps"],
  ["Calves", "Calves"],
  ["Abs", "Abs"],
];

export type RecoveryRow = {
  name: string;
  state: "over" | "recovering" | "ready";
  /// 0–1, how far through recovery; 1 only when ready. An overworked
  /// muscle shows its progress too, in red — it's still recovering.
  fraction: number;
  /// The one thing said about it: "Ready", or when it will be ("Fri morning").
  /// It used to carry the hours as well, which is the same fact twice.
  label: string;
};

/// How far through its recovery window a muscle is, kept off the very ends
/// so a bar never reads as empty or as ready.
function progress(m: MuscleStat): number {
  return Math.min(0.95, Math.max(0.05, 1 - hoursToRecovered(m) / recoveryWindow(m)));
}

function overRow(name: string, m: MuscleStat, tz: string): RecoveryRow {
  return {
    name,
    state: "over",
    fraction: progress(m),
    label: whenReady(hoursToRecovered(m), tz),
  };
}

/// "this evening", "tomorrow morning", "Fri evening" — when `hours` from now
/// lands, in the athlete's timezone.
export function whenReady(hours: number, tz: string, now = new Date()): string {
  const at = new Date(now.getTime() + hours * 3_600_000);
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(at),
  );
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const today = day(now);
  const tomorrow = day(new Date(now.getTime() + 86_400_000));
  if (day(at) === today) return part === "evening" ? "tonight" : `this ${part}`;
  if (day(at) === tomorrow) return `tomorrow ${part}`;
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at);
  return `${wd} ${part}`;
}

function groupRow(name: string, muscles: string[], load: Load, tz: string): RecoveryRow {
  const stats = muscles.map((m) => load[m]);
  const over = stats.find((m) => m && isOverworked(m));
  if (over) return overRow(name, over, tz);
  let worst: MuscleStat | undefined;
  let left = 0;
  for (const m of stats) {
    const h = hoursToRecovered(m);
    if (h > left) {
      left = h;
      worst = m;
    }
  }
  if (worst && left > 0) {
    return {
      name,
      state: "recovering",
      fraction: progress(worst),
      label: whenReady(left, tz),
    };
  }
  return { name, state: "ready", fraction: 1, label: "Ready" };
}

export type RecoveryView = {
  rows: RecoveryRow[];
  readyMajors: number;
  /// Smaller muscles still recovering, slowest first.
  small: { name: string; label: string }[];
};

export function recoveryView(load: Load, tz: string): RecoveryView {
  const majors = MAJOR_GROUPS.map((g) => groupRow(g.name, g.muscles, load, tz));
  const inMajors = new Set(MAJOR_GROUPS.flatMap((g) => g.muscles));
  // Any other overworked muscle joins the bars, at the top with the major
  // groups that are over: that's the thing to act on.
  const otherOver: RecoveryRow[] = SMALL.filter(([m]) => !inMajors.has(m) && isOverworked(load[m])).map(
    ([m, label]) => overRow(label, load[m]!, tz),
  );
  const rows = [
    ...otherOver,
    ...majors.filter((r) => r.state === "over"),
    ...majors.filter((r) => r.state !== "over"),
  ];
  const small = SMALL.filter(([m]) => !isOverworked(load[m]))
    .map(([m, name]) => ({ name, h: hoursToRecovered(load[m]) }))
    .filter((x) => x.h > 0)
    .sort((a, b) => b.h - a.h)
    .map(({ name, h }) => ({ name, label: whenReady(h, tz) }));
  return { rows, readyMajors: majors.filter((r) => r.state === "ready").length, small };
}
