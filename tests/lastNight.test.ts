// Run with: npm test (node --test; Node 24 strips the types itself).
import test from "node:test";
import assert from "node:assert/strict";
// prettier-ignore
// @ts-expect-error Node resolves the real file name; tsc wants it without .ts.
import { NO_SLEEP_TEXT, SLEEP_PENDING_TEXT, lastNightStatus, nightLabel } from "../lib/lastNight.ts";

const tz = "America/Edmonton"; // UTC-6 all year since November 2026
const at = (hhmm: string) => new Date(`2026-12-31T${hhmm}:00-06:00`);
// Usually up at 7:00 local.
const nights = ["28", "29", "30"].map((d) => ({
  endUtc: `2026-12-${d}T13:00:00Z`,
  offsetSec: -6 * 3600,
}));
const status = (nightKey: string | null, now: Date, syncedAt: Date | null) =>
  lastNightStatus({ nightKey, syncedAt, nights, tz, now });

test("a night is labelled by both its dates", () => {
  assert.equal(nightLabel("2026-12-30"), "Dec 29–30");
  assert.equal(nightLabel("2027-01-01"), "Dec 31 – Jan 1");
});

test("sleep that ended today is last night's", () => {
  assert.deepEqual(status("2026-12-31", at("09:00"), at("08:55")), {
    state: "recorded",
    text: null,
    olderNight: null,
  });
});

test("synced after waking with nothing there: no sleep, and the older night is named", () => {
  assert.deepEqual(status("2026-12-30", at("08:30"), at("08:20")), {
    state: "missing",
    text: NO_SLEEP_TEXT,
    olderNight: "Dec 29–30",
  });
});

test("early, and not synced since the usual wake time: may still be syncing", () => {
  for (const synced of [at("06:30"), new Date("2026-12-31T04:00:00Z"), null]) {
    const s = status("2026-12-30", at("08:30"), synced);
    assert.equal(s.state, "pending");
    assert.equal(s.text, SLEEP_PENDING_TEXT);
  }
});

test("from 10 AM it is simply missing, however old the sync", () => {
  assert.equal(status("2026-12-30", at("10:00"), at("06:30")).state, "missing");
});

test("today is the athlete's day, not UTC's", () => {
  // 8 PM on the 31st in Edmonton is already Jan 1 in UTC.
  assert.equal(status("2026-12-31", at("20:00"), at("19:50")).state, "recorded");
});

test("no nights on record: nothing older to name", () => {
  assert.equal(status(null, at("12:00"), at("11:50")).olderNight, null);
});
