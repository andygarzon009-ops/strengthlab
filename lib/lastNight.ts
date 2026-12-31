// Is the newest sleep on record last night's, and if not, what to say about it.
//
// The stored snapshot keeps the latest night Google Health has, which can be an
// older one when the watch wasn't worn. Every screen that shows sleep or the
// score built on it asks here, so an old night is never passed off as last
// night's. Pure module: safe on client and server.

import { zonedFormat } from "@/lib/zone";

const DAY_MS = 86_400_000;
const DEFAULT_WAKE_MIN = 7 * 60;
/// After this the night is settled: no sleep by now means none was recorded.
const SYNC_GRACE_MIN = 10 * 60;

export const NO_SLEEP_TEXT = "No sleep recorded — watch may not have been worn";
export const SLEEP_PENDING_TEXT = "No sleep recorded yet — it may still be syncing";

export type LastNight = {
  /// "recorded": the newest night is last night. "missing": it isn't.
  /// "pending": it isn't, but it's early and we haven't synced since the
  /// usual wake time, so it may still turn up.
  state: "recorded" | "missing" | "pending";
  /// What to say about last night; null when it was recorded.
  text: string | null;
  /// The older night on record ("Dec 29–30"); null when it is last night's or
  /// there is none.
  olderNight: string | null;
};

/// The night that ended on this wake date: "Dec 29–30", "Dec 31 – Jan 1".
/// Both dates, because nights are keyed by the morning and spoken of by the
/// evening.
export function nightLabel(wakeKey: string): string {
  const wake = new Date(`${wakeKey}T12:00:00Z`);
  const bed = new Date(wake.getTime() - DAY_MS);
  const md = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return bed.getUTCMonth() === wake.getUTCMonth()
    ? `${md(bed)}–${wake.getUTCDate()}`
    : `${md(bed)} – ${md(wake)}`;
}

function local(at: Date, tz: string): { key: string; min: number } {
  const parts = zonedFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    key: `${get("year")}-${get("month")}-${get("day")}`,
    min: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

export type NightTimes = { endUtc?: string; offsetSec?: number };

/// Median local wake time over the nights on record.
function usualWakeMin(nights: NightTimes[]): number {
  const mins: number[] = [];
  for (const n of nights) {
    const end = Date.parse(n.endUtc ?? "");
    if (Number.isNaN(end)) continue;
    const at = new Date(end + (n.offsetSec ?? 0) * 1000);
    mins.push(at.getUTCHours() * 60 + at.getUTCMinutes());
  }
  mins.sort((a, b) => a - b);
  return mins.length ? mins[Math.floor(mins.length / 2)] : DEFAULT_WAKE_MIN;
}

export function lastNightStatus({
  nightKey,
  syncedAt,
  nights,
  tz,
  now = new Date(),
}: {
  /// Wake date of the newest night on record.
  nightKey: string | null | undefined;
  /// Last successful pull from Google Health.
  syncedAt: Date | null | undefined;
  /// Recent nights, for the usual wake time.
  nights: NightTimes[] | null | undefined;
  tz: string | null | undefined;
  now?: Date;
}): LastNight {
  const zone = tz || "UTC";
  const today = local(now, zone);
  // Nights are keyed by the day you woke up, so last night's key is today.
  if (nightKey && nightKey >= today.key) {
    return { state: "recorded", text: null, olderNight: null };
  }
  const sync = syncedAt ? local(syncedAt, zone) : null;
  const syncedSinceWaking =
    sync != null && sync.key === today.key && sync.min >= usualWakeMin(nights ?? []);
  const pending = today.min < SYNC_GRACE_MIN && !syncedSinceWaking;
  return {
    state: pending ? "pending" : "missing",
    text: pending ? SLEEP_PENDING_TEXT : NO_SLEEP_TEXT,
    olderNight: nightKey ? nightLabel(nightKey) : null,
  };
}
