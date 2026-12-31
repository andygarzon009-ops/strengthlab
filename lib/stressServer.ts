import "server-only";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/db";
import { formatDateKey } from "@/lib/dateFormat";
import { loadDayHeartRate } from "@/lib/dayHeartRate";
import { getCachedSessions } from "@/lib/fitbitDetect";
import { listHeartRateBetween, listMovement } from "@/lib/googleHealth";
import { ageFromBirthDate, estimateMaxHr } from "@/lib/hrZones";
import { localHour } from "@/lib/inactivityNudge";
import { localDayRange, localDayStart, shiftDateKey, tzOffsetMinutes } from "@/lib/localDay";
import { notify } from "@/lib/notify";
import {
  calmLevel,
  findSpikes,
  learnedCalm,
  spikeMessage,
  spikeToAlert,
  stressBuckets,
  summarize,
  type HrPoint,
  type MovementPoint,
  type StressBucket,
  type StressSpike,
  type StressSummary,
  type TimeWindow,
} from "@/lib/stress";

// The database and Google Health side of the stress score. The scoring itself
// is lib/stress.ts.
//
// Every read and write of the two stress tables is allowed to fail: until
// migration 0054 is applied the live score still works, just without history,
// a learned calm level or alerts.

const MIN = 60_000;
const HOUR = 60 * MIN;
/// Detected workouts are only cached this far back, so an older day would score
/// unlogged training as stress. Those days stay blank instead.
const BACKFILL_DAYS = 13;
/// Used as the wake time when there's no sleep history to go by.
const DEFAULT_WAKE_MIN = 7 * 60;
/// How far back an alert check looks: long enough to see a whole spike and
/// what led into it, short enough to be a couple of requests.
const ALERT_LOOKBACK_MS = 3 * HOUR;

type Night = { startUtc?: string; endUtc?: string };

type Context = {
  tz: string;
  restHr: number | null;
  maxHr: number;
  hrvMs: number | null;
  hrvBaselineMs: number | null;
  sleepNightKey: string | null;
  nights: Night[];
  calmDays: { dateKey: string; calmHr: number | null }[];
};

async function loadContext(userId: string): Promise<Context | null> {
  const [account, user, observed, calmDays] = await Promise.all([
    prisma.healthAccount.findUnique({
      where: { userId },
      select: {
        restingHr: true,
        restingBaselineHr: true,
        hrvMs: true,
        hrvBaselineMs: true,
        sleepNightKey: true,
        sleepSummary: true,
        sleepHistory: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true, birthDate: true, restingHR: true },
    }),
    prisma.workout.aggregate({
      where: { userId, maxHeartRate: { not: null } },
      _max: { maxHeartRate: true },
    }),
    prisma.stressDay
      .findMany({
        where: { userId, calmHr: { not: null } },
        orderBy: { dateKey: "desc" },
        take: 45,
        select: { dateKey: true, calmHr: true },
      })
      .catch(() => []),
  ]);
  if (!account) return null;
  const summary = account.sleepSummary as Night | null;
  const history = (account.sleepHistory as Night[] | null) ?? [];
  return {
    tz: user?.timezone || "UTC",
    restHr: account.restingBaselineHr ?? account.restingHr ?? user?.restingHR ?? null,
    maxHr: estimateMaxHr(ageFromBirthDate(user?.birthDate), observed._max.maxHeartRate ?? null),
    hrvMs: account.hrvMs,
    hrvBaselineMs: account.hrvBaselineMs,
    sleepNightKey: account.sleepNightKey,
    // Last night is usually in the history as well.
    nights: summary
      ? [...history.filter((n) => n.endUtc !== summary.endUtc), summary]
      : history,
    calmDays,
  };
}

/// The nights that touch a day. Before last night has synced, the morning is
/// assumed asleep until the usual wake time, so a sleeping heart isn't scored
/// (and a restless one isn't called stressed).
function sleepWindows(ctx: Context, dateKey: string): TimeWindow[] {
  const windows: TimeWindow[] = [];
  const wakeMins: number[] = [];
  let haveNight = false;
  for (const n of ctx.nights) {
    const start = Date.parse(n.startUtc ?? "");
    const end = Date.parse(n.endUtc ?? "");
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    windows.push({ start, end });
    if (formatDateKey(new Date(end), ctx.tz) === dateKey) haveNight = true;
    // On the athlete's clock, like the midnight it's added to below. The
    // night's own offset is wherever the phone was, which differs after travel.
    const local = new Date(end + tzOffsetMinutes(ctx.tz, new Date(end)) * MIN);
    wakeMins.push(local.getUTCHours() * 60 + local.getUTCMinutes());
  }
  if (!haveNight) {
    const midnight = localDayStart(dateKey, ctx.tz).getTime();
    wakeMins.sort((a, b) => a - b);
    const wake = wakeMins.length ? wakeMins[Math.floor(wakeMins.length / 2)] : DEFAULT_WAKE_MIN;
    windows.push({ start: midnight, end: midnight + Math.min(wake, 12 * 60) * MIN });
  }
  return windows;
}

/// Everything known to be training: logged with a clock, detected by the
/// watch, or on the log screen right now.
async function exerciseWindows(
  userId: string,
  range: TimeWindow,
  forceSessions: boolean,
): Promise<{ windows: TimeWindow[]; training: boolean }> {
  const now = Date.now();
  const [workouts, detected, draft] = await Promise.all([
    prisma.workout.findMany({
      where: {
        userId,
        startedAt: { gte: new Date(range.start - 12 * HOUR), lt: new Date(range.end) },
      },
      select: { startedAt: true, endedAt: true, duration: true },
    }),
    getCachedSessions(userId, { forceRefresh: forceSessions }),
    prisma.workoutDraft.findUnique({
      where: { userId },
      select: { payload: true, updatedAt: true },
    }),
  ]);
  const windows: TimeWindow[] = [];
  for (const w of workouts) {
    const start = w.startedAt!.getTime();
    windows.push({
      start,
      end: w.endedAt?.getTime() ?? start + (w.duration ?? 60 * 60) * 1000,
    });
  }
  for (const s of detected.sessions) {
    windows.push({ start: Date.parse(s.startTime), end: Date.parse(s.endTime) });
  }
  // A draft with a clock is a workout in progress. One nobody has touched for
  // hours was abandoned, and stops counting from its last edit.
  let training = false;
  const startedAt = (draft?.payload as { startedAt?: string | null } | null)?.startedAt;
  const start = startedAt ? Date.parse(startedAt) : NaN;
  if (draft && !Number.isNaN(start)) {
    training = now - draft.updatedAt.getTime() < HOUR;
    windows.push({ start, end: training ? now : draft.updatedAt.getTime() });
  }
  return { windows, training };
}

const cachedMovement = unstable_cache(
  async (userId: string, startISO: string, endISO: string) => {
    const points = await listMovement(userId, startISO, endISO);
    return (
      points?.map((p) => ({ ...p, start: p.start.getTime(), end: p.end.getTime() })) ?? null
    );
  },
  ["stress-movement-v2"],
  { revalidate: 300 },
);

/// Movement is a refinement: without it the score still stands, with a higher
/// bar for calling something a spike.
function loadMovement(
  userId: string,
  startISO: string,
  endISO: string,
): Promise<MovementPoint[] | null> {
  return cachedMovement(userId, startISO, endISO).catch(() => null);
}

type Analysis = {
  buckets: StressBucket[];
  summary: StressSummary;
  spikes: StressSpike[];
  restHr: number;
  movementKnown: boolean;
  basis: StressBasis;
};

/// What a day was scored against. Only scripts/stress-check.ts reads it.
type StressBasis = {
  restHr: number;
  maxHr: number;
  calm: number;
  /// Null while there aren't enough days on record to learn it.
  learnedCalm: number | null;
  hrvRatio: number | null;
  exercise: TimeWindow[];
  sleep: TimeWindow[];
  movement: MovementPoint[] | null;
};

async function analyse(
  userId: string,
  ctx: Context,
  dateKey: string,
  range: TimeWindow,
  samples: HrPoint[],
  movement: MovementPoint[] | null,
  exercise: TimeWindow[],
): Promise<Analysis | null> {
  const now = Date.now();
  // No resting heart rate on record yet: the day's lowest readings stand in.
  const sorted = samples.map((s) => s.bpm).sort((a, b) => a - b);
  const restHr =
    ctx.restHr ?? (sorted.length >= 60 ? sorted[Math.floor(sorted.length * 0.05)] : null);
  if (restHr == null) return null;

  // HRV belongs to the night that ended that morning. Today's comes from the
  // snapshot, a past day's from its recovery row.
  let hrv = ctx.sleepNightKey === dateKey ? ctx.hrvMs : null;
  if (hrv == null && dateKey !== formatDateKey(new Date(now), ctx.tz)) {
    const day = await prisma.recoveryDay.findUnique({
      where: { userId_dateKey: { userId, dateKey } },
      select: { hrvMs: true },
    });
    hrv = day?.hrvMs ?? null;
  }

  // Learned from the days before this one, so a day can't set its own bar.
  const calmHr = learnedCalm(
    ctx.calmDays.filter((d) => d.dateKey < dateKey).slice(0, 14).map((d) => d.calmHr),
  );
  const hrvRatio = hrv != null && ctx.hrvBaselineMs ? hrv / ctx.hrvBaselineMs : null;
  const sleep = sleepWindows(ctx, dateKey);
  const buckets = stressBuckets({
    range,
    now,
    samples,
    restHr,
    maxHr: ctx.maxHr,
    calmHr,
    hrvRatio,
    exercise,
    sleep,
    movement,
  });
  const movementKnown = movement != null;
  return {
    buckets,
    summary: summarize(buckets, now),
    spikes: findSpikes(buckets, { now, movementKnown }),
    restHr,
    movementKnown,
    basis: {
      restHr,
      maxHr: ctx.maxHr,
      calm: calmLevel(restHr, calmHr),
      learnedCalm: calmHr,
      hrvRatio,
      exercise,
      sleep,
      movement,
    },
  };
}

export type StressDayData = {
  dateKey: string;
  tz: string;
  range: TimeWindow;
  restHr: number | null;
  buckets: StressBucket[];
  summary: StressSummary | null;
  spikes: StressSpike[];
};

async function computeDay(
  userId: string,
  ctx: Context,
  dateKey: string,
): Promise<{ day: StressDayData; basis: StressBasis | null }> {
  const { start, end } = localDayRange(dateKey, ctx.tz);
  const range = { start: start.getTime(), end: end.getTime() };
  const [raw, movement, exercise] = await Promise.all([
    loadDayHeartRate(userId, dateKey, ctx.tz),
    loadMovement(userId, start.toISOString(), end.toISOString()),
    exerciseWindows(userId, range, false),
  ]);
  const samples = raw.map((s) => ({ t: Date.parse(s.t), bpm: s.bpm }));
  const a = await analyse(userId, ctx, dateKey, range, samples, movement, exercise.windows);
  return {
    day: {
      dateKey,
      tz: ctx.tz,
      range,
      restHr: a?.restHr ?? null,
      buckets: a?.buckets ?? [],
      summary: a?.summary ?? null,
      spikes: a?.spikes ?? [],
    },
    basis: a?.basis ?? null,
  };
}

/// A day with its workings, nothing saved. For scripts/stress-check.ts.
export async function inspectStressDay(userId: string, dateKey: string) {
  const ctx = await loadContext(userId);
  return ctx ? computeDay(userId, ctx, dateKey) : null;
}

/// One day's stress for the athlete, or null with no watch connected. Throws
/// when Google Health can't be read, like the other health loaders.
export async function loadStressDay(
  userId: string,
  dateKey?: string,
): Promise<StressDayData | null> {
  const ctx = await loadContext(userId);
  if (!ctx) return null;
  return (await computeDay(userId, ctx, dateKey ?? formatDateKey(new Date(), ctx.tz))).day;
}

export async function saveStressDay(userId: string, day: StressDayData): Promise<void> {
  const s = day.summary;
  const data = {
    avgScore: s?.avg ?? null,
    peakScore: s?.peak?.score ?? null,
    peakAt: s?.peak ? new Date(s.peak.t) : null,
    lowMin: s?.lowMin ?? 0,
    mediumMin: s?.mediumMin ?? 0,
    highMin: s?.highMin ?? 0,
    calmHr: s?.calmHr ?? null,
    spikes: day.spikes.length,
  };
  await prisma.stressDay
    .upsert({
      where: { userId_dateKey: { userId, dateKey: day.dateKey } },
      create: { userId, dateKey: day.dateKey, ...data },
      update: data,
    })
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// History

export type StressHistoryDay = {
  dateKey: string;
  avg: number | null;
  peak: number | null;
  lowMin: number;
  mediumMin: number;
  highMin: number;
  spikes: number;
};

/// The last `days` local days, oldest first, and which recent ones still need
/// working out: missing, or last written before the day was over and its
/// night had time to sync.
export async function loadStressHistory(
  userId: string,
  days: number,
): Promise<{ days: StressHistoryDay[]; missing: string[] }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true },
  });
  const tz = user?.timezone || "UTC";
  const today = formatDateKey(new Date(), tz);
  const from = shiftDateKey(today, -(days - 1));
  const rows = await prisma.stressDay
    .findMany({ where: { userId, dateKey: { gte: from } } })
    .catch(() => null);
  const byKey = new Map((rows ?? []).map((r) => [r.dateKey, r]));

  const out: StressHistoryDay[] = [];
  const missing: string[] = [];
  for (let i = 0; i < days; i++) {
    const dateKey = shiftDateKey(from, i);
    const r = byKey.get(dateKey);
    out.push({
      dateKey,
      avg: r?.avgScore ?? null,
      peak: r?.peakScore ?? null,
      lowMin: r?.lowMin ?? 0,
      mediumMin: r?.mediumMin ?? 0,
      highMin: r?.highMin ?? 0,
      spikes: r?.spikes ?? 0,
    });
    if (dateKey === today || dateKey < shiftDateKey(today, -BACKFILL_DAYS)) continue;
    const settled = localDayRange(dateKey, tz).end.getTime() + 3 * HOUR;
    if (!r || (r.updatedAt.getTime() < settled && Date.now() > settled)) missing.push(dateKey);
  }
  // Without the table there is nowhere to keep them.
  return { days: out, missing: rows ? missing.reverse() : [] };
}

/// Work out a few past days, newest first. Each is a full day of readings from
/// Google, so it's a handful per visit and never in the way of a response.
export async function backfillStress(userId: string, dateKeys: string[]): Promise<void> {
  const ctx = await loadContext(userId).catch(() => null);
  if (!ctx) return;
  for (const key of dateKeys) {
    try {
      await saveStressDay(userId, (await computeDay(userId, ctx, key)).day);
    } catch {
      return; // Google is unavailable or needs reconnecting: next visit.
    }
  }
}

// ---------------------------------------------------------------------------
// Alerts

/// Look at the last few hours and send one alert if a spike deserves it.
/// Called by the daily cron and whenever the day's stress is loaded; claiming
/// the alert row first is what stops the two from both sending.
export async function checkStressAlert(userId: string): Promise<string> {
  const now = Date.now();
  const ctx = await loadContext(userId);
  if (!ctx) return "not-connected";
  const dayKey = formatDateKey(new Date(now), ctx.tz);
  const at = { now, hour: localHour(new Date(now), ctx.tz), dayKey };

  // Throws without the table, and an alert that can't be recorded can't be
  // rate-limited, so there is none.
  const row = await prisma.stressAlertState.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
  if (!row.alertsEnabled) return "off";
  const state = {
    lastAlertAt: row.lastAlertAt?.getTime() ?? null,
    dayKey: row.alertDayKey,
    alertsToday: row.alertsToday,
  };
  // The cheap gates first: quiet hours, cooldown and the daily limit don't
  // need heart rate.
  const probe: StressSpike = { start: now, end: now, peak: 3, bpm: 0 };
  if (!spikeToAlert([probe], state, at)) return "resting";

  const range = { start: now - ALERT_LOOKBACK_MS, end: now };
  const [startISO, endISO] = [new Date(range.start).toISOString(), new Date(now).toISOString()];
  const [hr, movement, first] = await Promise.all([
    listHeartRateBetween(userId, startISO, endISO),
    listMovement(userId, startISO, endISO).catch(() => null),
    exerciseWindows(userId, range, false),
  ]);
  if (first.training) return "training";
  const samples = hr.map((s) => ({ t: s.timestamp.getTime(), bpm: s.bpm }));
  const moves =
    movement?.map((m) => ({ ...m, start: m.start.getTime(), end: m.end.getTime() })) ?? null;
  const find = async (exercise: TimeWindow[]) => {
    const a = await analyse(userId, ctx, dayKey, range, samples, moves, exercise);
    return a ? spikeToAlert(a.spikes, state, at) : null;
  };

  if (!(await find(first.windows))) return "calm";
  // Before buzzing anyone, ask Google again for sessions: the cached list can
  // be an hour old, and the "spike" may be the walk or class it's missing.
  const latest = await exerciseWindows(userId, range, true);
  const spike = await find(latest.windows);
  if (!spike) return "exercise";

  const claimed = await prisma.stressAlertState.updateMany({
    where: { userId, alertsEnabled: true, lastAlertAt: row.lastAlertAt },
    data: {
      lastAlertAt: new Date(now),
      alertDayKey: dayKey,
      alertsToday: row.alertDayKey === dayKey ? row.alertsToday + 1 : 1,
    },
  });
  if (claimed.count === 0) return "already-sent";

  const { title, body } = spikeMessage(spike, ctx.tz);
  await notify({
    userId,
    type: "STRESS_SPIKE",
    body: `${title}. ${body}`,
    url: "/stress",
    push: { title, body, tag: "stress-spike" },
  });
  return "sent";
}

/// Whether spike alerts are on, or null before the table exists.
export async function stressAlertsEnabled(userId: string): Promise<boolean | null> {
  try {
    const row = await prisma.stressAlertState.findUnique({
      where: { userId },
      select: { alertsEnabled: true },
    });
    return row?.alertsEnabled ?? true;
  } catch {
    return null;
  }
}
