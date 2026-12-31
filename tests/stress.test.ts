// Run with: npm test (node --test; Node 24 strips the types itself).
import test from "node:test";
import assert from "node:assert/strict";
// prettier-ignore
// @ts-expect-error Node resolves the real file name; tsc wants it without .ts.
import { BUCKET_MS, calmLevel, findSpikes, learnedCalm, levelOf, spikeMessage, spikeToAlert, stateRuns, stressBuckets, stressScore, stressSlots, summarize } from "../lib/stress.ts";
// @ts-expect-error As above.
import { stressColor } from "../lib/stressColor.ts";

test("the colour runs green, yellow, orange, red and blends between", () => {
  assert.equal(stressColor(0), "rgb(34, 197, 94)");
  assert.equal(stressColor(1), "rgb(234, 179, 8)");
  assert.equal(stressColor(1.5), "rgb(242, 147, 15)");
  assert.equal(stressColor(2), "rgb(249, 115, 22)");
  assert.equal(stressColor(3), "rgb(239, 68, 68)");
  assert.equal(stressColor(9), stressColor(3));
  assert.equal(stressColor(-1), stressColor(0));
});

test("a phone and a watch counting the same steps don't add up to a walk", () => {
  const move = (points: { source: string; steps: number }[]) =>
    find(
      stressBuckets({
        ...base,
        samples: hr(at(14), at(14, 5), 70),
        movement: points.map((p) => ({ ...p, start: at(14), end: at(14, 5) })),
      }),
      at(14),
    ).state;
  assert.equal(move([{ source: "phone", steps: 60 }, { source: "watch", steps: 60 }]), "rest");
  assert.equal(move([{ source: "watch", steps: 60 }, { source: "watch", steps: 60 }]), "active");
  assert.equal(move([{ source: "phone", steps: 120 }]), "active");
});

const MIN = 60_000;
const HOUR = 60 * MIN;
const start = Date.parse("2026-12-30T06:00:00Z"); // midnight in Edmonton
const at = (h: number, m = 0) => start + h * HOUR + m * MIN;

/// A reading a minute from `from` to `to`.
function hr(from: number, to: number, bpm: number) {
  const out: { t: number; bpm: number }[] = [];
  for (let t = from; t < to; t += MIN) out.push({ t, bpm });
  return out;
}

const base = {
  range: { start, end: start + 24 * HOUR },
  now: at(18),
  restHr: 55,
  maxHr: 185,
  calmHr: null,
  hrvRatio: null,
  exercise: [],
  sleep: [{ start: at(-1), end: at(7) }],
  movement: [],
};
type Bucket = { t: number; state: string; score: number | null };
const find = (b: Bucket[], t: number) => b.find((x) => x.t === t)!;

test("the scale: calm is low, well above calm is high, and it stays within 0 to 3", () => {
  const p = { restHr: 55, maxHr: 185, calm: calmLevel(55, null), hrvRatio: null };
  assert.equal(stressScore(65, p), 0.5);
  assert.equal(levelOf(stressScore(65, p)), "low");
  assert.equal(levelOf(stressScore(78, p)), "medium");
  assert.equal(levelOf(stressScore(95, p)), "high");
  assert.equal(stressScore(170, p), 3);
  assert.equal(stressScore(40, p), 0);
});

test("a poor HRV night raises the same heart rate, a good one lowers it", () => {
  const p = { restHr: 55, maxHr: 185, calm: 65 };
  assert.ok(stressScore(75, { ...p, hrvRatio: 0.7 }) > stressScore(75, { ...p, hrvRatio: 1 }));
  assert.ok(stressScore(75, { ...p, hrvRatio: 1.3 }) < stressScore(75, { ...p, hrvRatio: 1 }));
});

test("calm is learned from three days up, and kept near resting", () => {
  assert.equal(learnedCalm([70, null, 72]), null);
  assert.equal(learnedCalm([70, 72, 74]), 72);
  assert.equal(calmLevel(55, 95), 77);
  assert.equal(calmLevel(55, 50), 59);
});

test("workouts, their cool-down, walking and sleep are not stress", () => {
  const b = stressBuckets({
    ...base,
    samples: hr(start, at(18), 95),
    exercise: [{ start: at(10), end: at(11) }],
    movement: [{ start: at(14), end: at(14, 5), steps: 400 }],
  });
  assert.equal(find(b, at(3)).state, "sleep");
  assert.equal(find(b, at(7, 5)).state, "sleep");
  assert.equal(find(b, at(10, 30)).state, "active");
  assert.equal(find(b, at(11, 25)).state, "active");
  assert.equal(find(b, at(11, 30)).state, "rest");
  assert.equal(find(b, at(14)).state, "active");
  assert.equal(find(b, at(14, 5)).state, "active");
  assert.equal(find(b, at(14, 10)).state, "rest");
});

test("exertion nobody logged is activity, and gaps are not scored", () => {
  const b = stressBuckets({
    ...base,
    samples: [...hr(at(9), at(9, 30), 150), ...hr(at(12), at(12, 30), 65)],
  });
  assert.equal(find(b, at(9, 10)).state, "active");
  assert.equal(find(b, at(10)).state, "none");
  assert.equal(find(b, at(10)).score, null);
  assert.equal(find(b, at(12)).state, "rest");
});

test("the summary counts minutes per level and only calls a recent reading current", () => {
  const b = stressBuckets({
    ...base,
    samples: [...hr(at(9), at(11), 65), ...hr(at(11), at(11, 20), 95)],
  });
  const s = summarize(b, at(11, 25));
  assert.equal(s.lowMin, 120);
  assert.equal(s.highMin, 20);
  assert.equal(s.peak?.t, at(11));
  assert.ok(s.now);
  assert.equal(summarize(b, at(18)).now, null);
  assert.equal(s.calmHr, 65);
});

test("a spike is ten minutes or more, on finished steps", () => {
  const spikes = (min: number, movementKnown = true, bpm = 95) =>
    findSpikes(stressBuckets({ ...base, samples: hr(at(14, 40), at(14, 40 + min), bpm) }), {
      now: base.now,
      movementKnown,
    });
  assert.equal(spikes(5).length, 0);
  assert.equal(spikes(15).length, 1);
  assert.equal(spikes(15)[0].start, at(14, 40));
  assert.equal(spikes(15)[0].end, at(14, 40) + 3 * BUCKET_MS);
  // 90 bpm is high, but without movement data it could be a stroll.
  assert.equal(spikes(15, true, 90).length, 1);
  assert.equal(spikes(15, false, 90).length, 0);
});

test("alerts: fresh, in waking hours, spaced out, three a day", () => {
  const spike = { start: at(14, 40), end: at(14, 55), peak: 2.4, bpm: 96 };
  const none = { lastAlertAt: null, dayKey: null, alertsToday: 0 };
  const now = { now: at(15), hour: 15, dayKey: "2026-12-30" };
  assert.equal(spikeToAlert([spike], none, now), spike);
  assert.equal(spikeToAlert([], none, now), null);
  assert.equal(spikeToAlert([spike], none, { ...now, now: at(16, 30) }), null);
  assert.equal(spikeToAlert([spike], none, { ...now, hour: 23 }), null);
  assert.equal(spikeToAlert([spike], { ...none, lastAlertAt: at(13) }, now), null);
  assert.equal(spikeToAlert([spike], { lastAlertAt: at(10), dayKey: "2026-12-30", alertsToday: 3 }, now), null);
  assert.equal(spikeToAlert([spike], { lastAlertAt: at(-5), dayKey: "2026-12-29", alertsToday: 3 }, now), spike);
});

test("one long spell is only alerted once", () => {
  const long = { start: at(9), end: at(13), peak: 2.6, bpm: 98 };
  const state = { lastAlertAt: at(9, 15), dayKey: "2026-12-30", alertsToday: 1 };
  assert.equal(spikeToAlert([long], state, { now: at(13), hour: 13, dayKey: "2026-12-30" }), null);
});

test("the message names the local time and what to do", () => {
  const m = spikeMessage({ start: at(14, 40), end: at(14, 55), peak: 2.4, bpm: 96 }, "America/Edmonton");
  assert.equal(m.title, "Stress spike at 2:40 PM");
  assert.match(m.body, /96 for 15 min/);
  assert.match(m.body, /5 slow deep breaths/);
});

test("half hours average their scored steps and say why the rest are empty", () => {
  const step = (i: number, state: "rest" | "active" | "sleep" | "none", score: number | null) => ({ t: i * BUCKET_MS, state, bpm: 60, score });
  const buckets = [
    ...[0, 1, 2, 3, 4, 5].map((i) => step(i, "sleep", null)),
    step(6, "sleep", null),
    step(7, "rest", 1),
    step(8, "rest", 2),
    step(12, "none", null),
    step(13, "active", null),
    step(14, "active", null),
  ];
  assert.deepEqual(stressSlots(buckets, 0), [
    { t: 0, avg: null, peak: null, state: "sleep" },
    { t: 6 * BUCKET_MS, avg: 1.5, peak: 2, state: "rest" },
    { t: 12 * BUCKET_MS, avg: null, peak: null, state: "active" },
  ]);
  assert.deepEqual(stateRuns(buckets, "sleep"), [{ start: 0, end: 7 * BUCKET_MS }]);
  assert.deepEqual(stateRuns(buckets, "active"), [{ start: 13 * BUCKET_MS, end: 15 * BUCKET_MS }]);
});
