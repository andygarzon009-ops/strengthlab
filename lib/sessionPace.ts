// How long a strength session takes, for the coach's plan card ("~75 min")
// and the live header's "~32 min left". One model for both, so the number
// the coach quotes is the number the clock counts down from.
//
// Backtested on 25 real live sessions (2026-12): the old card formula
// (45s/set + prescribed rest, no warm-up block) ran 19 min short on average.
// This one sits within ~8 min with no bias. Time goes to:
//   - the guided warm-up block, item by item
//   - ramp-up sets on the main lift (~1 min each; rarely ticked)
//   - a lead-in: walking to the rack, loading, the first working set
//   - one set-to-set gap per working set after the first (set + rest +
//     change-overs between exercises, all in one measured number)
//
// The gap and lead-in come from the athlete's own history when there is
// enough of it (lib/sessionPaceServer.ts); DEFAULT_PACE otherwise.
// Pure module: safe to import from client components.

export type SessionPace = {
  /// Seconds from one ticked working set to the next.
  gapSec: number;
  /// Seconds from the end of the warm-up block and ramp to the first
  /// working set being ticked.
  leadSec: number;
  /// True when gapSec/leadSec come from this athlete's own sessions.
  personal: boolean;
};

export const DEFAULT_PACE: SessionPace = {
  gapSec: 165,
  leadSec: 420,
  personal: false,
};

export const RAMP_SET_SEC = 60;
/// The last set's own work time (no rest after it).
export const LAST_SET_SEC = 60;
/// A counted warm-up drill (reps, no duration) and the shuffle between items.
const WARMUP_REPS_ITEM_SEC = 45;
const WARMUP_ITEM_CHANGE_SEC = 15;

export type WarmupItemLike = { durationSec?: number | null; reps?: number | null };

export function warmupBlockSec(items: WarmupItemLike[] | null | undefined): number {
  if (!items) return 0;
  return items.reduce(
    (n, it) =>
      n +
      (typeof it.durationSec === "number" && it.durationSec > 0
        ? it.durationSec
        : WARMUP_REPS_ITEM_SEC) +
      WARMUP_ITEM_CHANGE_SEC,
    0
  );
}

export function estimateSessionSec(
  args: {
    warmupItems?: WarmupItemLike[] | null;
    rampSets: number;
    workingSets: number;
  },
  pace: SessionPace = DEFAULT_PACE
): number {
  if (args.workingSets <= 0 && args.rampSets <= 0) {
    return warmupBlockSec(args.warmupItems);
  }
  return (
    warmupBlockSec(args.warmupItems) +
    args.rampSets * RAMP_SET_SEC +
    pace.leadSec +
    Math.max(0, args.workingSets - 1) * pace.gapSec +
    LAST_SET_SEC
  );
}

type PlanLike = {
  warmup?: { items?: WarmupItemLike[] } | null;
  exercises: { sets?: { type?: string }[] }[];
};

export function estimatePlanSec(plan: PlanLike, pace: SessionPace = DEFAULT_PACE): number {
  let ramp = 0;
  let working = 0;
  for (const ex of plan.exercises) {
    for (const s of ex.sets ?? []) {
      if (s?.type === "WARMUP") ramp++;
      else working++;
    }
  }
  return estimateSessionSec(
    { warmupItems: plan.warmup?.items, rampSets: ramp, workingSets: working },
    pace
  );
}

/// Rounded to 5 minutes: it's an estimate, and "~37 min" claims more than that.
/// "1h 5m" past the hour, so the unit is unambiguous.
export function formatDurationLabel(seconds: number): string {
  const mins = Math.max(5, Math.round(seconds / 60 / 5) * 5);
  if (mins < 60) return `~${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `~${h}h ${m}m` : `~${h}h`;
}

/// A plan's size as the coach's card states it: lifts, sets (ramp-up sets
/// included, since they're ticked off too) and length. The feed's Today card
/// uses this same function, so the two can't quote different sessions.
export function planSize(
  plan: PlanLike,
  pace: SessionPace = DEFAULT_PACE,
): { lifts: number; sets: number; duration: string } {
  return {
    lifts: plan.exercises.length,
    sets: plan.exercises.reduce((n, e) => n + (e.sets?.length ?? 0), 0),
    duration: formatDurationLabel(estimatePlanSec(plan, pace)),
  };
}

/// Live "time left". `ticks` are the epoch-ms stamps of ticked working sets.
/// Before the first working set: the planned total minus time already spent,
/// but never less than the working sets themselves need. After it: sets left
/// x pace, counting down through the current rest. Pace is this session's
/// median gap once there are three, otherwise the athlete's usual gap.
export function estimateTimeLeftSec(args: {
  now: number;
  startedAt: number;
  ticks: number[];
  workingTotal: number;
  workingDone: number;
  /// Ramp sets still to do (exercises with no working set ticked yet).
  rampLeft: number;
  /// Seconds of guided warm-up still ahead, and the block's full length
  /// (the clock starts with the warm-up, so its time is already elapsed).
  warmupLeftSec: number;
  warmupTotalSec: number;
  pace: SessionPace;
}): number {
  const { now, startedAt, ticks, workingTotal, workingDone, pace } = args;
  const setsLeft = Math.max(0, workingTotal - workingDone);
  if (setsLeft === 0) return 0;
  const rampSec = args.rampLeft * RAMP_SET_SEC;

  if (ticks.length === 0) {
    // Nothing ticked: warm-up still to finish (or under way), then lead-in.
    const work = Math.max(0, setsLeft - 1) * pace.gapSec + LAST_SET_SEC;
    if (args.warmupLeftSec > 0) {
      return args.warmupLeftSec + rampSec + pace.leadSec + work;
    }
    // Warm-up done (or none): the lead-in burns down with the clock, but the
    // sets still need their time even if the lead-in is running long.
    const spentOnLead = Math.max(
      0,
      (now - startedAt) / 1000 - args.warmupTotalSec
    );
    return work + rampSec + Math.max(0, pace.leadSec - spentOnLead);
  }

  const sorted = [...ticks].sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const g = (sorted[i] - sorted[i - 1]) / 1000;
    if (g > 0) gaps.push(g);
  }
  gaps.sort((a, b) => a - b);
  const gap =
    gaps.length >= 3
      ? Math.min(360, Math.max(60, gaps[Math.floor(gaps.length / 2)]))
      : pace.gapSec;
  // Count down through the rest in progress, but don't let a long break pull
  // the next set's time below a minute.
  const sinceLast = Math.max(0, (now - sorted[sorted.length - 1]) / 1000);
  const current = Math.max(60, gap - sinceLast);
  return current + (setsLeft - 1) * gap + rampSec;
}
