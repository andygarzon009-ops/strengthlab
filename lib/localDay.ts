/// The one place that turns instants into the athlete's calendar days and back,
/// and says how long ago a workout was.
///
/// Pages used to do this themselves: rolling 24 h windows labelled "Today",
/// UTC month boundaries on the server, and "13 hours ago" counted from a
/// timestamp that was never a time. Pure module: safe on client and server.

import { formatDateKey } from "@/lib/dateFormat";
import { zonedFormat } from "@/lib/zone";

const DAY_MS = 86_400_000;

/// Minutes the zone's wall clock is ahead of UTC at that instant (-420 for MST).
export function tzOffsetMinutes(tz: string, at: Date): number {
  const parts = zonedFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/// A date key moved by whole calendar days.
export function shiftDateKey(key: string, days: number): string {
  return new Date(Date.parse(`${key}T12:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/// Calendar days from one key to another (b − a).
export function daysBetweenKeys(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS,
  );
}

/// The instant a local calendar day begins. The offset is read twice because
/// the first guess can sit on the wrong side of a DST change.
export function localDayStart(dateKey: string, tz: string): Date {
  const wall = Date.parse(`${dateKey}T00:00:00Z`);
  let at = wall - tzOffsetMinutes(tz, new Date(wall)) * 60_000;
  at = wall - tzOffsetMinutes(tz, new Date(at)) * 60_000;
  return new Date(at);
}

/// [start, end) of a local calendar day: 23 or 25 hours long on DST days.
export function localDayRange(dateKey: string, tz: string): { start: Date; end: Date } {
  return {
    start: localDayStart(dateKey, tz),
    end: localDayStart(shiftDateKey(dateKey, 1), tz),
  };
}

type WorkoutTimes = {
  date: Date | string;
  startedAt?: Date | string | null;
  endedAt?: Date | string | null;
};

/// When a workout happened, for sorting within a day.
export function workoutInstant(w: WorkoutTimes): Date {
  return new Date(w.endedAt ?? w.startedAt ?? w.date);
}

/// How long ago a workout was, worded the same on every screen.
///
/// `Workout.date` is the calendar DAY of the session, saved as local noon, so
/// hours counted from it are fiction. Only a real start or end time earns
/// "3h ago"; anything else is described by its day.
export function workoutWhen(
  w: WorkoutTimes,
  tz: string | null | undefined,
  now: Date = new Date(),
): string {
  const real = w.endedAt ?? w.startedAt;
  if (real) {
    const min = Math.floor((now.getTime() - new Date(real).getTime()) / 60_000);
    if (min < 1) return "just now";
    if (min < 60) return `${min}m ago`;
    if (min < 24 * 60) return `${Math.floor(min / 60)}h ago`;
  }
  const days = daysBetweenKeys(
    formatDateKey(real ?? w.date, tz),
    formatDateKey(now, tz),
  );
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  if (days < 35) return `${Math.floor(days / 7)}w ago`;
  return zonedFormat("en-US", {
    timeZone: tz ?? "UTC",
    month: "short",
    day: "numeric",
  }).format(new Date(real ?? w.date));
}
