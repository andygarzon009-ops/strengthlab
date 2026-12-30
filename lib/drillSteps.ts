// Full how-to for a drill, where a one-line cue isn't enough to do it right.
//
// The slant-board drills live here, keyed on pose: each of those poses is used
// by exactly one drill. Everything else is matched by name in drillGuides.ts.

import { guideByName } from "./drillGuides";
import { resolvePose, type StretchPose } from "./stretchPoses";

export type DrillSteps = {
  setup: string;
  steps: string[];
  feel: string;
  easier: string;
  avoid: string;
};

const STEPS: Partial<Record<StretchPose, DrillSteps>> = {
  "slant-calf-raise": {
    setup:
      "Board at its lowest angle, high edge facing a wall. Stand on it facing the wall, toes pointing up the slope, feet hip-width, whole foot on the board. Fingertips on the wall.",
    steps: [
      "Start with your heels down and knees straight but not locked.",
      "Push through your big toes and lift your heels as high as you can, taking 2 seconds.",
      "Lower for 3 seconds until your heels are fully back on the board.",
      "Go straight into the next one. Expect about 9 slow reps.",
    ],
    feel: "Calves working on the way up, stretching at the bottom.",
    easier: "Lift only halfway and lean more on the wall.",
    avoid: "Bouncing at the bottom or rolling onto your little toes.",
  },
  "slant-calf": {
    setup:
      "Same position: facing the wall, toes up the slope, feet hip-width and pointing straight ahead. One or both hands on the wall.",
    steps: [
      "Press both heels into the board and keep them there.",
      "Straighten your knees without locking them.",
      "Stand tall and lightly squeeze your glutes so your hips sit over your feet.",
      "If you need more stretch, lean your whole body slightly toward the wall.",
      "Hold still and breathe slowly through your nose until the timer ends.",
    ],
    feel: "Upper calf, just below the back of the knee.",
    easier: "Lower the angle, or stretch one leg with the other foot on the floor.",
    avoid: "Bending at the waist or letting your heels lift.",
  },
  "slant-soleus": {
    setup:
      "Stay on the board exactly as you were for the straight-knee stretch, with your hands on the wall.",
    steps: [
      "Keep both heels pressed down.",
      "Slowly bend both knees forward, in line with your second toe.",
      "Stop just before your heels want to lift.",
      "Keep your chest up and the arches of your feet lifted.",
      "Hold there. On each breath out, let your knees drift slightly further forward if it's comfortable.",
    ],
    feel: "Low in the calf, near the Achilles. It's a milder stretch than the last one.",
    easier: "Bend your knees less, or lower the angle.",
    avoid: "Knees falling inward, or pushing into a pinch at the front of the ankle.",
  },
  "slant-hinge": {
    setup:
      "Toes up the slope, feet hip-width. Put a chair in front of you to hold if you need it. No weight.",
    steps: [
      "Soften your knees slightly and keep that same bend throughout.",
      "Push your hips straight back, as if closing a car door behind you.",
      "Let your chest tip forward with your back flat, hands sliding down your thighs.",
      "Stop when your hamstrings feel tight, before your back rounds. Pause for 3 seconds.",
      "Squeeze your glutes to stand up tall. Expect about 6 or 7 reps.",
    ],
    feel: "Back of the thighs, and some in the calves.",
    easier: "Hold the chair and go only a third of the way down.",
    avoid: "Reaching for your toes, rounding your back or locking your knees.",
  },
  "slant-squat": {
    setup:
      "Step off and turn around, so your heels are on the high side and your toes point down the slope. Feet shoulder-width. Hold a doorframe or sturdy chair if you're unsteady.",
    steps: [
      "Stand tall with your arms out in front for balance.",
      "Bend your knees and lower straight down for 3 seconds, chest up.",
      "Keep both knees in line with your toes. It's fine for them to travel forward.",
      "Stop at the lowest point that is comfortable and pause for 1 second.",
      "Push through your whole foot to stand. Expect about 8 to 10 reps.",
    ],
    feel: "Front of the thighs, with your hips and ankles moving freely.",
    easier: "Put a chair behind you and squat only until you touch it.",
    avoid: "Knee pain, knees caving in, or dropping fast. Go shallower if your knees complain.",
  },
};

// Our own guide first, then the steps the coach wrote for a drill outside the
// library. Null means the one-line cue is all there is.
export function drillSteps(drill: {
  name: string;
  pose?: StretchPose | null;
  kind?: string | null;
  how?: DrillSteps | null;
}): DrillSteps | null {
  return (
    guideByName(drill.name) ??
    STEPS[resolvePose(drill.pose, drill.name, drill.kind)] ??
    drill.how ??
    null
  );
}

// Coach-written steps, or null unless they're complete enough to follow.
export function normalizeSteps(raw: unknown): DrillSteps | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  const steps = (Array.isArray(o.steps) ? o.steps : [])
    .map((s) => text(s, 240).replace(/^\d+[.)]\s*/, ""))
    .filter(Boolean)
    .slice(0, 8);
  const setup = text(o.setup, 400);
  if (!setup || steps.length < 2) return null;
  return {
    setup,
    steps,
    feel: text(o.feel, 240),
    easier: text(o.easier, 240),
    avoid: text(o.avoid, 240),
  };
}
