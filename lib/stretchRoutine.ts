// Shared parsing for the coach's structured stretch-routine block. Mirrors
// lib/workoutPlan.ts: one implementation used by both the client (to decide
// whether to render the "Do this stretching routine" button) and, if ever
// needed, the trainer API route — so the two sides always agree on what
// counts as a valid routine.
//
// A routine is a short, hands-free sequence the athlete performs live: each
// item is a timed hold/movement, with a little rest between so they can move
// into the next position. Items can be static stretches, dynamic mobility
// drills, foam rolling / soft-tissue work, or breathing — whatever the coach
// prescribed for the athlete's soreness, prehab goal, or time budget. Per-side
// items (hamstring stretch, quad foam roll) get done left then right with a
// quick switch in between.

import { drillSteps, normalizeSteps, type DrillSteps } from "./drillSteps";
import { DRILLS } from "./mobilityLibrary";
import { coercePose, type StretchPose } from "./stretchPoses";

export type StretchSide = "both" | "left" | "right";

// The modality of an item — drives the label/color in the live player so a
// mixed routine (foam roll → dynamic → static) reads clearly. Everything is
// still timed; "dynamic" just means keep moving for the window rather than
// holding a position.
export type StretchKind =
  | "static"
  | "dynamic"
  | "loaded"
  | "foamroll"
  | "breathing";

export type Stretch = {
  name: string;
  durationSec: number; // hold/work time per side, clamped 5–300
  side?: StretchSide | null; // "both" = do left then right; null/undefined = symmetric, once
  kind?: StretchKind | null; // modality label; defaults to a plain static hold
  instructions?: string;
  // Which animated figure to show in the player. The coach picks one from the
  // closed enum in lib/stretchPoses.ts; when it's missing or unrecognized,
  // resolvePose() falls back to the drill's name and then its modality, so a
  // routine without any poses still animates.
  pose?: StretchPose | null;
  // The coach's own step-by-step, for a drill our guides don't cover.
  how?: DrillSteps | null;
};

export type StretchRoutine = {
  title?: string;
  // Rest between distinct stretches (transition time to reposition), seconds.
  restSec?: number;
  stretches: Stretch[];
};

// Default rest windows (seconds). restSec is the gap between two different
// stretches; SWITCH_SEC is the shorter gap between the left and right side of
// the SAME stretch; GET_READY_SEC leads into the very first hold so the
// athlete has time to get into position before the clock moves.
export const DEFAULT_REST_SEC = 15;
export const SWITCH_SEC = 7;
export const GET_READY_SEC = 10;
// The lead-in to a drill that has step-by-step instructions: long enough to
// read them and get into position. The player's "I'm ready" cuts it short.
export const READ_SEC = 30;

const VALID_SIDES = new Set<StretchSide>(["both", "left", "right"]);
const VALID_KINDS = new Set<StretchKind>([
  "static",
  "dynamic",
  "loaded",
  "foamroll",
  "breathing",
]);

// Map the model's likely kind synonyms onto our set so a "mobility" or
// "smr"/"roll" tag still colors correctly instead of falling back to static.
function coerceKind(v: unknown): StretchKind | null {
  if (typeof v !== "string") return null;
  const k = v.trim().toLowerCase().replace(/[\s_-]/g, "");
  if (VALID_KINDS.has(k as StretchKind)) return k as StretchKind;
  if (k === "mobility" || k === "movement" || k === "activation") return "dynamic";
  // Loaded / active-flexibility work — strengthening the end range rather than
  // relaxing into it (Jefferson curl, 90/90 isometrics, weighted butterfly).
  if (
    k === "load" ||
    k === "weighted" ||
    k === "active" ||
    k === "isometric" ||
    k === "isometrics" ||
    k === "eccentric" ||
    k === "strength"
  )
    return "loaded";
  if (k === "foamrolling" || k === "smr" || k === "roll" || k === "release")
    return "foamroll";
  if (k === "breath" || k === "breathwork" || k === "downregulation") return "breathing";
  if (k === "hold" || k === "stretch") return "static";
  return null;
}

function clampDuration(v: unknown): number | null {
  let n: number | null = null;
  if (typeof v === "number" && Number.isFinite(v)) n = v;
  else if (typeof v === "string") {
    const p = parseFloat(v.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(p)) n = p;
  }
  if (n === null || n <= 0) return null;
  return Math.min(300, Math.max(5, Math.round(n)));
}

const LIBRARY = new Map(
  Object.values(DRILLS)
    .flat()
    .map((d) => [d.name.toLowerCase(), d]),
);

// Normalize a parsed routine into a shape every consumer can trust. Drops
// nameless / durationless stretches (a stretch with no hold time is useless)
// and coerces side into the known set. Returns null if nothing usable
// survives — same contract as normalizePlan in workoutPlan.ts.
function normalizeRoutine(parsed: unknown): StretchRoutine | null {
  if (!parsed || typeof parsed !== "object") return null;
  const o = parsed as Record<string, unknown>;
  if (!Array.isArray(o.stretches)) return null;

  const stretches: Stretch[] = [];
  for (const raw of o.stretches) {
    if (!raw || typeof raw !== "object") continue;
    const s = raw as Record<string, unknown>;
    const name = typeof s.name === "string" ? s.name.trim().slice(0, 80) : "";
    if (!name) continue;
    const durationSec = clampDuration(s.durationSec ?? s.duration ?? s.seconds);
    if (durationSec === null) continue;
    const known = LIBRARY.get(name.toLowerCase());
    // The model sometimes writes the kind into "side" ({"side":"loaded"}). It
    // only sends a side for one-side-at-a-time drills, so that means both.
    const misplacedKind = coerceKind(s.side);
    let side: StretchSide | null =
      typeof s.side === "string" && VALID_SIDES.has(s.side as StretchSide)
        ? (s.side as StretchSide)
        : s.side === "each" || misplacedKind
          ? "both"
          : null;
    // We know which library drills are done per side. Trust that over the
    // model, unless it asked for one particular side.
    if (known && side !== "left" && side !== "right") side = known.side ?? null;
    const kind = coerceKind(s.kind) ?? misplacedKind ?? known?.kind ?? null;
    const instructions =
      typeof s.instructions === "string"
        ? s.instructions.trim().slice(0, 500) || undefined
        : undefined;
    const pose = known?.pose ?? coercePose(s.pose);
    stretches.push({ name, durationSec, side, kind, instructions, pose, how: normalizeSteps(s.how) });
  }
  if (stretches.length === 0) return null;

  const restSec =
    typeof o.restSec === "number" && o.restSec >= 0 // NaN falls to the default
      ? Math.min(60, Math.round(o.restSec))
      : DEFAULT_REST_SEC;
  const title =
    typeof o.title === "string" ? o.title.trim().slice(0, 80) || undefined : undefined;

  return { title, restSec, stretches: demoteFoamRollPileup(stretches).slice(0, 20) };
}

// Soft-tissue work is a preamble, not the routine. The coach has a habit of
// opening a "my glutes and hamstrings are sore" routine with three or four
// per-side foam rolls — six-plus minutes on the clock before the athlete ever
// stretches the muscle they asked about, which reads as "it gave me no
// stretches, just foam rolling". Keep at most the first two rolls up front and
// slot the rest in after the first real stretch, preserving their relative
// order. Nothing is dropped — only reordered.
const LEADING_ROLL_LIMIT = 2;

function demoteFoamRollPileup(stretches: Stretch[]): Stretch[] {
  let lead = 0;
  while (lead < stretches.length && stretches[lead].kind === "foamroll") lead++;
  if (lead <= LEADING_ROLL_LIMIT) return stretches;
  // Something has to follow the rolls, or there is nothing to demote them past.
  if (lead >= stretches.length) return stretches;
  return [
    ...stretches.slice(0, LEADING_ROLL_LIMIT),
    stretches[lead],
    ...stretches.slice(LEADING_ROLL_LIMIT, lead),
    ...stretches.slice(lead + 1),
  ];
}

// Parse a JSON string into a StretchRoutine, tolerating the most common model
// glitch (trailing commas). Returns null unless the result is routine-shaped.
export function tryParseRoutine(jsonRaw: string): StretchRoutine | null {
  if (!jsonRaw) return null;
  const cleaned = jsonRaw.replace(/,(\s*[}\]])/g, "$1");
  for (const candidate of [jsonRaw, cleaned]) {
    try {
      const normalized = normalizeRoutine(JSON.parse(candidate));
      if (normalized) return normalized;
    } catch {
      // try next candidate
    }
  }
  return salvageRoutine(cleaned);
}

// One brace too many or too few (easy to do inside a nested "how") used to
// cost the athlete the whole routine and its button. Read the items one at a
// time instead, closing each one properly, and drop only what can't be read.
function salvageRoutine(json: string): StretchRoutine | null {
  const start = json.search(/"stretches"\s*:\s*\[/);
  if (start === -1) return null;
  const items: unknown[] = [];
  for (const part of json.slice(start).split(/(?=\{\s*"name"\s*:)/).slice(1)) {
    const body = part.replace(/[\s,\]}]+$/, "");
    // Closers were trimmed off the end, so put back whatever is still open.
    const open: string[] = [];
    let inString = false;
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (inString) {
        if (c === "\\") i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{") open.push("}");
      else if (c === "[") open.push("]");
      else if (c === "}" || c === "]") open.pop();
    }
    try {
      items.push(JSON.parse(body + (inString ? '"' : "") + open.reverse().join("")));
    } catch {
      // Keep the drill without its steps rather than losing it.
      try {
        items.push(JSON.parse(body.replace(/,\s*"how"[\s\S]*$/, "") + "}"));
      } catch {
        // unreadable
      }
    }
  }
  const head = json.slice(0, start);
  return normalizeRoutine({
    title: head.match(/"title"\s*:\s*"([^"]*)"/)?.[1],
    restSec: Number(head.match(/"restSec"\s*:\s*(\d+)/)?.[1] ?? NaN),
    stretches: items,
  });
}

// Strip the fenced stretch-routine block from displayed coach text and return
// the parsed routine if present. Tolerates streaming partials and fence-tag
// variants (stretch-routine / stretch_routine / stretchroutine, any case).
// Mirrors extractPlan's Pass 1 in workoutPlan.ts.
export function extractStretchRoutine(raw: string): {
  text: string;
  routine: StretchRoutine | null;
} {
  const fenceRe = /```[ \t]*stretch[-_ ]?routine[ \t]*\r?\n?/gi;
  let routine: StretchRoutine | null = null;
  let sawFence = false;
  const kept: string[] = [];
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(raw)) !== null) {
    sawFence = true;
    const openStart = m.index;
    const openEnd = openStart + m[0].length;
    const closeAt = raw.indexOf("```", openEnd);
    kept.push(raw.slice(cursor, openStart));
    if (closeAt === -1) {
      // Still streaming — hide everything from the opening fence onward.
      cursor = raw.length;
      break;
    }
    if (!routine) routine = tryParseRoutine(raw.slice(openEnd, closeAt).trim());
    cursor = closeAt + 3;
    fenceRe.lastIndex = cursor;
  }
  if (!sawFence) return { text: raw, routine: null };
  kept.push(raw.slice(cursor));
  const text = kept
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n\n");
  return { text, routine };
}

// True when the raw text already carries a parseable routine.
export function hasValidRoutine(raw: string): boolean {
  return extractStretchRoutine(raw).routine !== null;
}

// --- Live player step expansion -----------------------------------------
// The player is fully hands-free after the first tap: it walks a flat list of
// timed steps. A "hold" is the stretch itself; a "rest" is the gap before it
// (get-ready before the first, a transition before each later stretch, and a
// quick switch between the two sides of a per-side stretch). Building the
// sequence here (not in the component) keeps it testable and lets both the
// player and the summary agree on total duration.

export type StretchStep =
  | {
      kind: "hold";
      name: string;
      durationSec: number;
      side?: "left" | "right" | null;
      modality?: StretchKind | null; // the item's kind (static/dynamic/loaded/foamroll/breathing)
      instructions?: string;
      pose?: StretchPose | null; // animated figure to show for this hold
      stretchIndex: number; // which stretch (0-based) this hold belongs to
    }
  | {
      kind: "rest";
      durationSec: number;
      // What the athlete should be moving into during this rest.
      nextName: string;
      nextSide?: "left" | "right" | null;
      variant: "getReady" | "transition" | "switch";
      // First time this drill comes up and it has a guide: show the steps.
      teach?: boolean;
      stretchIndex: number; // the stretch this rest leads into
    };

export function buildStretchSteps(routine: StretchRoutine): StretchStep[] {
  const rest = routine.restSec ?? DEFAULT_REST_SEC;
  const steps: StretchStep[] = [];
  const taught = new Set<string>();

  routine.stretches.forEach((s, i) => {
    const perSide = s.side === "both";
    // A second round of the same drill gets the normal rest.
    const key = s.name.toLowerCase();
    const teach = !taught.has(key) && drillSteps(s) !== null;
    taught.add(key);
    // Lead-in rest before this stretch: get-ready for the very first, a normal
    // transition otherwise. A zero rest still gets a get-ready lead-in so the
    // athlete isn't thrown straight into the first hold cold.
    if (i === 0) {
      steps.push({
        kind: "rest",
        durationSec: teach ? READ_SEC : GET_READY_SEC,
        teach,
        nextName: s.name,
        nextSide: perSide
          ? "left"
          : s.side === "left" || s.side === "right"
            ? s.side
            : null,
        variant: "getReady",
        stretchIndex: i,
      });
    } else if (rest > 0 || teach) {
      steps.push({
        kind: "rest",
        durationSec: teach ? Math.max(rest, READ_SEC) : rest,
        teach,
        nextName: s.name,
        nextSide: perSide
          ? "left"
          : s.side === "left" || s.side === "right"
            ? s.side
            : null,
        variant: "transition",
        stretchIndex: i,
      });
    }

    if (perSide) {
      steps.push({
        kind: "hold",
        name: s.name,
        durationSec: s.durationSec,
        side: "left",
        modality: s.kind,
        instructions: s.instructions,
        pose: s.pose,
        stretchIndex: i,
      });
      steps.push({
        kind: "rest",
        durationSec: SWITCH_SEC,
        nextName: s.name,
        nextSide: "right",
        variant: "switch",
        stretchIndex: i,
      });
      steps.push({
        kind: "hold",
        name: s.name,
        durationSec: s.durationSec,
        side: "right",
        modality: s.kind,
        instructions: s.instructions,
        pose: s.pose,
        stretchIndex: i,
      });
    } else {
      steps.push({
        kind: "hold",
        name: s.name,
        durationSec: s.durationSec,
        side: s.side === "left" || s.side === "right" ? s.side : null,
        modality: s.kind,
        instructions: s.instructions,
        pose: s.pose,
        stretchIndex: i,
      });
    }
  });

  return steps;
}

// Rough total wall-clock seconds for the whole routine (for the summary line).
export function routineDurationSec(routine: StretchRoutine): number {
  return buildStretchSteps(routine).reduce((sum, s) => sum + s.durationSec, 0);
}
