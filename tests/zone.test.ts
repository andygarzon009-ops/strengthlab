// Run with: npm test (node --test; Node 24 strips the types itself).
import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node resolves the real file name; tsc wants it without .ts.
import { zonedFormat } from "../lib/zone.ts";
// @ts-expect-error As above.
import { localDayRange, localDayStart, tzOffsetMinutes } from "../lib/localDay.ts";
// @ts-expect-error As above.
import { formatDateKey } from "../lib/dateFormat.ts";

const tz = "America/Edmonton";
const options = {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
} as const;
const clock = (iso: string, timeZone = tz) =>
  zonedFormat("en-GB", { timeZone, ...options }).format(new Date(iso));
const offset = (iso: string) => tzOffsetMinutes(tz, new Date(iso)) / 60;

test("January 2026: Alberta was on UTC-7", () => {
  assert.equal(offset("2026-01-15T18:00:00Z"), -7);
  assert.equal(clock("2026-01-15T18:00:00Z"), "15/01, 11:00");
});

test("July 2026: UTC-6", () => {
  assert.equal(offset("2026-07-15T18:00:00Z"), -6);
  assert.equal(clock("2026-07-15T18:00:00Z"), "15/07, 12:00");
});

test("December 2026 and later: still UTC-6", () => {
  assert.equal(offset("2026-12-15T18:00:00Z"), -6);
  // The end of the Dec 31 night, as the phone stamped it: 9:51 AM.
  assert.equal(clock("2026-12-31T15:51:00Z"), "31/12, 09:51");
  assert.equal(offset("2027-02-01T18:00:00Z"), -6);
  assert.equal(offset("2027-07-01T18:00:00Z"), -6);
});

test("a January 2026 day runs from 07:00 UTC to 07:00 UTC", () => {
  const { start, end } = localDayRange("2026-01-15", tz);
  assert.equal(start.toISOString(), "2026-01-15T07:00:00.000Z");
  assert.equal(end.toISOString(), "2026-01-16T07:00:00.000Z");
  assert.equal(formatDateKey(new Date(start.getTime() - 1), tz), "2026-01-14");
  assert.equal(formatDateKey(start, tz), "2026-01-15");
  // 11:30 PM: a fixed UTC-6 would already call this the 16th.
  assert.equal(formatDateKey("2026-01-16T06:30:00Z", tz), "2026-01-15");
});

test("the clocks went forward in March 2026 and did not go back in November", () => {
  const hours = (key: string) => {
    const { start, end } = localDayRange(key, tz);
    return (end.getTime() - start.getTime()) / 3_600_000;
  };
  assert.equal(hours("2026-03-08"), 23);
  assert.equal(hours("2026-11-01"), 24);
  assert.equal(clock("2026-11-01T07:59:00Z"), "01/11, 01:59");
  assert.equal(clock("2026-11-01T08:00:00Z"), "01/11, 02:00");
  assert.equal(localDayStart("2026-12-31", tz).toISOString(), "2026-12-31T06:00:00.000Z");
});

test("every hour of 2025 to 2027 is on the right side", () => {
  // The rule written out by hand, so newer or older zone data can't change it.
  const summer = [
    ["2025-03-09T09:00:00Z", "2025-11-02T08:00:00Z"],
    ["2026-03-08T09:00:00Z", "2999-01-01T00:00:00Z"],
  ].map((pair) => pair.map((iso) => Date.parse(iso)));
  const at = zonedFormat("en-GB", { timeZone: tz, ...options, year: "numeric" });
  const utc = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options, year: "numeric" });
  for (let t = Date.UTC(2025, 0, 1); t < Date.UTC(2028, 0, 1); t += 3_600_000) {
    const hours = summer.some(([from, to]) => t >= from && t < to) ? -6 : -7;
    assert.equal(at.format(t), utc.format(t + hours * 3_600_000), new Date(t).toISOString());
  }
});

test("a device set to Edmonton gets the same clock without naming the zone", () => {
  const before = process.env.TZ;
  process.env.TZ = tz;
  try {
    const own = zonedFormat("en-GB", options);
    assert.equal(own.format(new Date("2026-01-15T18:00:00Z")), "15/01, 11:00");
    assert.equal(own.format(new Date("2026-12-31T15:51:00Z")), "31/12, 09:51");
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("other zones keep their own rules", () => {
  assert.equal(clock("2026-12-31T15:51:00Z", "America/Denver"), "31/12, 08:51");
  assert.equal(clock("2026-12-31T15:51:00Z", "America/Toronto"), "31/12, 10:51");
  assert.equal(clock("2026-12-31T15:51:00Z", "UTC"), "31/12, 15:51");
});
