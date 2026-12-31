// Run with: node --test tests/*.test.ts (Node 24 strips the types itself).
import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node resolves the real file name; tsc wants it without .ts.
import { fixRepTalk,fixRepTalkInProse } from "../lib/repTalk.ts";

test("a rep word that contradicts the prescription is rewritten", () => {
  assert.equal(
    fixRepTalk("Same heavy triple, more quad drive out of the bottom", [4]),
    "Same heavy set of 4, more quad drive out of the bottom",
  );
  assert.equal(fixRepTalk("Heavy triple with two back-off sets", [4, 8]), "Heavy set of 4 with two back-off sets");
  assert.equal(fixRepTalk("1x3 at 275", [4]), "1x4 at 275");
});

test("a rep word that matches stays", () => {
  assert.equal(fixRepTalk("Same heavy triple, more drive", [3, 8]), "Same heavy triple, more drive");
});

test("past sets keep their own reps", () => {
  assert.equal(
    fixRepTalk("Up from last week's triple, a heavy triple today", [4]),
    "Up from last week's triple, a heavy set of 4 today",
  );
});

test("everyday uses and rep ranges are left alone", () => {
  for (const s of [
    "Every single set counts, double progression on rows",
    "Single-leg work evens you out",
    "Triple extension carries over to jumps",
    "sets of 8-10 near failure",
  ]) {
    assert.equal(fixRepTalk(s, [6]), s);
  }
});

const lifts = [
  { name: "Barbell Back Squat", sets: [{ type: "WARMUP", reps: 3 }, { type: "WORKING", reps: 4 }] },
  { name: "Leg Press", sets: [{ type: "WORKING", reps: 10 }] },
];

test("prose is held to the lift each line names", () => {
  assert.equal(
    fixRepTalkInProse("- **Squat** — heavy triple at 275\n- **Leg Press** — 3x10", lifts),
    "- **Squat** — heavy set of 4 at 275\n- **Leg Press** — 3x10",
  );
});

test("a recap is checked even though it is in the past tense", () => {
  assert.equal(
    fixRepTalkInProse("Strong day: you hit a heavy triple at 275 on squat.", lifts, "recap"),
    "Strong day: you hit a heavy set of 4 at 275 on squat.",
  );
});
