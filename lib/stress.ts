/// Daytime stress, 0 to 3, estimated from heart rate.
///
/// The watch only measures HRV overnight, so during the day the signal is how
/// far heart rate sits above the athlete's own calm level while they aren't
/// moving. Everything that raises a heart rate for a good reason is taken out
/// first: workouts and their cool-down, walking around, sleep.
///
/// Pure module: no database, no fetches, no clock of its own. The server side
/// is lib/stressServer.ts; the numbers here are covered by tests/stress.test.ts.

import { zonedFormat } from "@/lib/zone";

const MIN = 60_000;

export const BUCKET_MS = 5 * MIN;

/// Rest of the scale's tuning, in one place.
/// Calm is where a quiet, awake heart sits; it scores CALM_SCORE.
const CALM_SCORE = 0.5;
/// Without history, calm is assumed this far above resting.
const DEFAULT_CALM_ABOVE_REST = 10;
/// Learned calm is kept within this band above resting, so one odd week can't
/// define "calm" as a stressed heart.
const CALM_BAND: [number, number] = [4, 22];
/// The share of heart-rate reserve above calm that spans the rest of the
/// scale. With resting 55 and max 185, 3.0 is about 104 bpm sitting still.
const FULL_SCALE_RESERVE = 0.3;
/// Above this share of reserve, sitting down, is exercise nobody logged.
const EXERTION_RESERVE = 0.55;

const EXERCISE_LEAD_MS = 5 * MIN;
const EXERCISE_COOLDOWN_MS = 30 * MIN;
const WAKE_GRACE_MS = 10 * MIN;
/// Per 5 minutes: about a minute of walking, enough to lift a heart rate for
/// the whole step.
const ACTIVE_STEPS = 100;
const ACTIVE_KCAL = 8;
const MIN_SAMPLES = 2;

/// A reading older than this isn't "now".
export const CURRENT_MS = 45 * MIN;

export type StressLevel = "low" | "medium" | "high";
export type TimeWindow = { start: number; end: number };
export type HrPoint = { t: number; bpm: number };
/// `source` is the device that counted it; two devices count the same walk.
export type MovementPoint = TimeWindow & { source?: string; steps?: number; kcal?: number };

export type StressBucket = {
  t: number;
  /// "rest" is the only state that's scored; the others say why not.
  state: "rest" | "active" | "sleep" | "none";
  bpm: number | null;
  score: number | null;
};

export type StressSpike = TimeWindow & { peak: number; bpm: number };

export type StressSummary = {
  /// The latest scored reading, if it's recent enough to call current.
  now: { score: number; t: number } | null;
  avg: number | null;
  peak: { score: number; t: number } | null;
  lowMin: number;
  mediumMin: number;
  highMin: number;
  /// Where this day's quiet heart rate sat; averaged over days it becomes the
  /// athlete's calm level.
  calmHr: number | null;
};

export type StressInput = {
  range: TimeWindow;
  now: number;
  samples: HrPoint[];
  restHr: number;
  maxHr: number;
  /// Learned calm heart rate, or null while there isn't enough history.
  calmHr: number | null;
  /// Last night's HRV over its baseline (1 = usual); null when it isn't current.
  hrvRatio: number | null;
  exercise: TimeWindow[];
  sleep: TimeWindow[];
  /// Null when the watch's movement data isn't available.
  movement: MovementPoint[] | null;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

function quantile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
}

export function levelOf(score: number): StressLevel {
  return score < 1 ? "low" : score < 2 ? "medium" : "high";
}

/// The athlete's calm heart rate from recent days, or null until three days
/// have one.
export function learnedCalm(days: (number | null)[]): number | null {
  const known = days.filter((d): d is number => d != null);
  return known.length >= 3 ? quantile(known, 0.5) : null;
}

/// The calm level a day is scored against.
export function calmLevel(restHr: number, learned: number | null): number {
  return learned == null
    ? restHr + DEFAULT_CALM_ABOVE_REST
    : clamp(learned, restHr + CALM_BAND[0], restHr + CALM_BAND[1]);
}

/// One reading's score. HRV below its usual nudges the day up a little (up to
/// 0.3) and above it down (up to 0.2): the same heart rate costs more on a
/// night you didn't recover from.
export function stressScore(
  bpm: number,
  p: { restHr: number; maxHr: number; calm: number; hrvRatio: number | null },
): number {
  const reserve = Math.max(60, p.maxHr - p.restHr);
  const raised = (bpm - p.calm) / (FULL_SCALE_RESERVE * reserve);
  const hrv = p.hrvRatio == null ? 0 : clamp(1 - p.hrvRatio, -0.2, 0.3);
  return round2(clamp(CALM_SCORE + (3 - CALM_SCORE) * raised + hrv, 0, 3));
}

const overlaps = (w: TimeWindow, start: number, end: number) => w.start < end && w.end > start;

/// The day in 5-minute steps, each scored or marked with why it isn't.
export function stressBuckets(input: StressInput): StressBucket[] {
  const { range, now, restHr, maxHr } = input;
  const end = Math.min(range.end, now);
  const count = Math.max(0, Math.ceil((end - range.start) / BUCKET_MS));
  const calm = calmLevel(restHr, input.calmHr);
  const exertion = restHr + EXERTION_RESERVE * Math.max(60, maxHr - restHr);

  const bpms: number[][] = Array.from({ length: count }, () => []);
  for (const s of input.samples) {
    const i = Math.floor((s.t - range.start) / BUCKET_MS);
    if (i >= 0 && i < count) bpms[i].push(s.bpm);
  }

  // Movement points come in whatever length the watch sends; share each across
  // the steps it covers. Each device is judged on its own: a phone and a watch
  // both count the same walk, and adding them doubled it.
  const moving = new Array<boolean>(count).fill(false);
  const bySource = new Map<string, MovementPoint[]>();
  for (const m of input.movement ?? []) {
    const key = m.source ?? "";
    bySource.set(key, [...(bySource.get(key) ?? []), m]);
  }
  for (const points of bySource.values()) {
    const steps = new Array<number>(count).fill(0);
    const kcal = new Array<number>(count).fill(0);
    for (const m of points) {
      const span = Math.max(1, m.end - m.start);
      const first = Math.max(0, Math.floor((m.start - range.start) / BUCKET_MS));
      const last = Math.min(count - 1, Math.floor((m.end - 1 - range.start) / BUCKET_MS));
      for (let i = first; i <= last; i++) {
        const t = range.start + i * BUCKET_MS;
        const share = Math.max(0, Math.min(m.end, t + BUCKET_MS) - Math.max(m.start, t)) / span;
        steps[i] += (m.steps ?? 0) * share;
        kcal[i] += (m.kcal ?? 0) * share;
      }
    }
    for (let i = 0; i < count; i++) moving[i] ||= steps[i] >= ACTIVE_STEPS || kcal[i] >= ACTIVE_KCAL;
  }

  const exercise = input.exercise.map((w) => ({
    start: w.start - EXERCISE_LEAD_MS,
    end: w.end + EXERCISE_COOLDOWN_MS,
  }));
  const sleep = input.sleep.map((w) => ({ start: w.start, end: w.end + WAKE_GRACE_MS }));

  const medians = bpms.map((b) => (b.length >= MIN_SAMPLES ? Math.round(quantile(b, 0.5)) : null));
  const exerted = medians.map((b, i) => moving[i] || (b != null && b >= exertion));

  return medians.map((bpm, i) => {
    const t = range.start + i * BUCKET_MS;
    const state: StressBucket["state"] = sleep.some((w) => overlaps(w, t, t + BUCKET_MS))
      ? "sleep"
      : // The step after moving is the heart coming back down, not stress.
        exerted[i] || (i > 0 && exerted[i - 1]) || exercise.some((w) => overlaps(w, t, t + BUCKET_MS))
        ? "active"
        : bpm == null
          ? "none"
          : "rest";
    return {
      t,
      state,
      bpm,
      score:
        state === "rest" && bpm != null
          ? stressScore(bpm, { restHr, maxHr, calm, hrvRatio: input.hrvRatio })
          : null,
    };
  });
}

export function summarize(buckets: StressBucket[], now: number): StressSummary {
  const scored = buckets.filter(
    (b): b is StressBucket & { score: number; bpm: number } => b.score != null && b.bpm != null,
  );
  const minutes = { low: 0, medium: 0, high: 0 };
  let peak: StressSummary["peak"] = null;
  for (const b of scored) {
    minutes[levelOf(b.score)] += BUCKET_MS / MIN;
    if (!peak || b.score > peak.score) peak = { score: b.score, t: b.t };
  }
  const last = scored[scored.length - 1];
  return {
    now: last && now - last.t <= CURRENT_MS ? { score: last.score, t: last.t } : null,
    avg: scored.length ? round2(scored.reduce((s, b) => s + b.score, 0) / scored.length) : null,
    peak,
    lowMin: minutes.low,
    mediumMin: minutes.medium,
    highMin: minutes.high,
    // An hour of quiet readings, at least, before a day gets a say in "calm".
    calmHr: scored.length >= 12 ? Math.round(quantile(scored.map((b) => b.bpm), 0.25)) : null,
  };
}

export const SLOT_MS = 30 * MIN;

export type StressSlot = {
  t: number;
  /// Average and highest score in the half hour; null when none was scored.
  avg: number | null;
  peak: number | null;
  /// "rest" when anything was scored, otherwise the most common reason not.
  state: StressBucket["state"];
};

/// The day so far in half hours, for a chart that can be read at a glance.
export function stressSlots(buckets: StressBucket[], start: number): StressSlot[] {
  const groups = new Map<number, StressBucket[]>();
  for (const b of buckets) {
    const i = Math.floor((b.t - start) / SLOT_MS);
    groups.set(i, [...(groups.get(i) ?? []), b]);
  }
  return [...groups].map(([i, g]) => {
    const scores = g.flatMap((b) => (b.score == null ? [] : [b.score]));
    const count = (s: StressBucket["state"]) => g.filter((b) => b.state === s).length;
    return {
      t: start + i * SLOT_MS,
      avg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      peak: scores.length ? Math.max(...scores) : null,
      state: scores.length
        ? "rest"
        : (["sleep", "active", "none"] as const).reduce((a, b) => (count(b) > count(a) ? b : a)),
    };
  });
}

/// Unbroken stretches of one state, such as a night's sleep or a workout.
export function stateRuns(buckets: StressBucket[], state: StressBucket["state"]): TimeWindow[] {
  const out: TimeWindow[] = [];
  for (const b of buckets) {
    if (b.state !== state) continue;
    const last = out[out.length - 1];
    if (last && last.end === b.t) last.end = b.t + BUCKET_MS;
    else out.push({ start: b.t, end: b.t + BUCKET_MS });
  }
  return out;
}

/// Runs of high stress lasting ten minutes or more, using finished steps only.
/// Without movement data a brisk walk looks the same as stress, so the bar for
/// calling it is higher.
export function findSpikes(
  buckets: StressBucket[],
  opts: { now: number; movementKnown: boolean },
): StressSpike[] {
  const threshold = opts.movementKnown ? 2 : 2.5;
  const spikes: StressSpike[] = [];
  let run: StressBucket[] = [];
  const close = () => {
    if (run.length >= 2) {
      spikes.push({
        start: run[0].t,
        end: run[run.length - 1].t + BUCKET_MS,
        peak: Math.max(...run.map((b) => b.score!)),
        bpm: Math.round(run.reduce((s, b) => s + b.bpm!, 0) / run.length),
      });
    }
    run = [];
  };
  for (const b of buckets) {
    if (b.score != null && b.score >= threshold && b.t + BUCKET_MS <= opts.now) run.push(b);
    else close();
  }
  close();
  return spikes;
}

// ---------------------------------------------------------------------------
// Alerts

const ALERT_FRESH_MS = 60 * MIN;
const ALERT_COOLDOWN_MS = 3 * 60 * MIN;
const ALERTS_PER_DAY = 3;
export const ALERT_HOURS: [number, number] = [7, 22];

export type AlertState = {
  lastAlertAt: number | null;
  /// Local day `alertsToday` counts.
  dayKey: string | null;
  alertsToday: number;
};

/// The spike worth interrupting someone for, or null. One that just happened,
/// not during quiet hours, no more than one every three hours or three a day.
export function spikeToAlert(
  spikes: StressSpike[],
  state: AlertState,
  at: { now: number; hour: number; dayKey: string },
): StressSpike | null {
  if (at.hour < ALERT_HOURS[0] || at.hour >= ALERT_HOURS[1]) return null;
  if (state.lastAlertAt != null && at.now - state.lastAlertAt < ALERT_COOLDOWN_MS) return null;
  if (state.dayKey === at.dayKey && state.alertsToday >= ALERTS_PER_DAY) return null;
  const last = spikes[spikes.length - 1];
  if (!last || at.now - last.end > ALERT_FRESH_MS) return null;
  // A long spell already alerted on isn't a new one when the cooldown ends.
  if (state.lastAlertAt != null && last.start <= state.lastAlertAt) return null;
  return last;
}

export function spikeMessage(spike: StressSpike, tz: string): { title: string; body: string } {
  const time = zonedFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(spike.start))
    // Newer ICU puts a narrow no-break space before AM/PM.
    .replace(/\s/g, " ");
  const min = Math.round((spike.end - spike.start) / MIN);
  return {
    title: `Stress spike at ${time}`,
    body: `Heart rate near ${spike.bpm} for ${min} min while you were still. Take 5 slow deep breaths.`,
  };
}
