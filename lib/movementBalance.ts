/// What KIND of work the last sessions were — front- or back-of-leg led, heavy
/// or not, how much of it single-leg, side-to-side or rotational — and what
/// that makes the next one. Worked out here rather than left to the coach: it
/// sees every set but reliably repeats the last session's shape instead of
/// counting. Pure; the trainer route passes in the logged workouts.

import { shapeForType } from "@/lib/exercises";
import { isMainCompoundLift } from "@/lib/workoutPlan";

export type MovementKind = {
  /// Which side of the body's main patterns the lift loads.
  pattern:
    | "anterior"
    | "posterior"
    | "press-horizontal"
    | "press-vertical"
    | "pull-horizontal"
    | "pull-vertical"
    | null;
  /// Multi-joint work that can lead a session.
  compound: boolean;
  singleLeg: boolean;
  /// Side-to-side (frontal plane): Cossacks, lateral and curtsy lunges.
  lateral: boolean;
  /// Rotation and anti-rotation.
  rotational: boolean;
};

const LEG_ISOLATION =
  /\b(?:leg curl|curl|leg extension|kickback|kick|abduct\w*|adduct\w*|clamshell|calf|calves|tibialis)\b/;

export function movementKind(rawName: string): MovementKind {
  const n = rawName.toLowerCase().replace(/[‐-―-]/g, " ").replace(/\s+/g, " ");
  const cuff = /\b(?:external|internal) rotation\b/.test(n);
  const rotational =
    !cuff &&
    /\brotation(?:al)?\b|\btwists?\b|\bwood ?chop(?:s|per)?\b|\bchops?\b|\bpallof\b|\bwindmill\b|\bturkish\b/.test(n);
  const lateral =
    /\bcossack\b|\b(?:lateral|side) (?:lunges?|squats?|step ?ups?|bounds?)\b|\bcurtsy\b|\bskater\b/.test(n);
  const singleLeg =
    !LEG_ISOLATION.test(n) &&
    (lateral ||
      /\b(?:single|one|1) leg(?:ged)?\b|\bb stance\b|\bkickstand\b|\bbulgarians?\b|\bsplit squats?\b|\blunges?\b|\bstep ?ups?\b|\bpistol\b|\bshrimp\b/.test(n));

  let pattern: MovementKind["pattern"] = null;
  let compound = false;
  if (/\bdeadlifts?\b|\brdls?\b|\bhip thrusts?\b|\bgood ?mornings?\b|\bswings?\b|\bpull through\b|\bglute bridges?\b/.test(n)) {
    pattern = "posterior";
    compound = true;
  } else if (/\b(?:back|hip) extensions?\b|\bleg curls?\b|\bnordic\b|\bglute ham\b|\bghr\b|\bkickbacks?\b(?!.*tricep)/.test(n) && !/\btricep/.test(n)) {
    pattern = "posterior";
  } else if (/\bsquats?\b|\bleg press\b|\bsingle leg press\b|\blunges?\b|\bstep ?ups?\b|\bbulgarians?\b/.test(n)) {
    pattern = "anterior";
    compound = true;
  } else if (/\bleg extensions?\b/.test(n)) {
    pattern = "anterior";
  } else if (/\b(?:pull ?ups?|chin ?ups?|pull ?downs?)\b/.test(n) && !/\btricep/.test(n)) {
    pattern = "pull-vertical";
    compound = true;
  } else if (/\brows?\b/.test(n) && !/\bupright\b/.test(n)) {
    pattern = "pull-horizontal";
    compound = true;
  } else if (/\b(?:overhead|shoulder|military|arnold|push|landmine|z) press\b|\boverhead barbell press\b|\bohp\b/.test(n)) {
    pattern = "press-vertical";
    compound = true;
  } else if ((/\bpress\b/.test(n) && !/\bpallof\b/.test(n)) || /\bpush ?ups?\b|\bdips?\b/.test(n)) {
    pattern = "press-horizontal";
    compound = true;
  }
  return { pattern, compound: compound || isMainCompoundLift(rawName), singleLeg, lateral, rotational };
}

/// The four sides of the trunk. The lower back is its own entry because heavy
/// squats and pulls brace it without training it through a range.
export type TrunkSide = "lower back" | "front" | "side" | "hip flexors";

export function trunkSide(rawName: string): TrunkSide | null {
  const n = rawName.toLowerCase().replace(/[‐-―-]/g, " ").replace(/\s+/g, " ");
  if (/\btricep|\bstretch\b|\bfoam\b/.test(n)) return null;
  if (/\bback extensions?\b|\bhyper ?extensions?\b|\breverse hypers?\b|\bbird dog\b/.test(n)) return "lower back";
  if (/\bsuitcase\b|\bside (?:plank|bend)s?\b|\boblique\b|\bcopenhagen plank\b/.test(n)) return "side";
  if (/\b(?:leg|knee) raises?\b|\bleg raise machine\b|\bpsoas\b|\bhip flex(?:ion|or)s?\b|\breverse squats?\b|\bv ups?\b/.test(n)) return "hip flexors";
  if (/\bplanks?\b|\bcrunch(?:es)?\b|\bsit ?ups?\b|\bdead ?bugs?\b|\bab wheel\b|\brollouts?\b|\bhollow\b/.test(n)) return "front";
  return null;
}

type LoggedSet = { type: string; weight: number | null; reps: number | null };
export type LoggedWorkout = {
  title: string;
  type: string;
  /// Whole local days before today; 0 = today.
  daysAgo: number;
  exercises: { name: string; sets: LoggedSet[] }[];
};

const HARD = new Set(["WORKING", "SUPERSET", "DROP_SET"]);
const e1rm = (w: number, r: number) => w * (1 + Math.min(r, 12) / 30);

type Session = {
  title: string;
  daysAgo: number;
  /// The set that made it heavy, or null.
  heavy: string | null;
  heavySquat: boolean;
  anterior: number;
  posterior: number;
  /// Compound work only, heavy lifts counted double: what led the session.
  lead: { anterior: number; posterior: number };
  topOf: Partial<Record<NonNullable<MovementKind["pattern"]>, string>>;
  singleLeg: number;
  lateral: number;
  rotational: number;
};

/// `workouts` newest first. A session is heavy when a loaded compound had a
/// set of 6 reps or fewer at 85%+ of that lift's best — so a light set of five
/// isn't. The deload tag is ignored on purpose: what was lifted
/// decides, and a real deload is too light to pass.
function readSessions(workouts: LoggedWorkout[]): Session[] {
  const strength = workouts.filter((w) => shapeForType(w.type) === "STRENGTH");
  const best = new Map<string, number>();
  for (const w of strength) {
    if (w.daysAgo > 180) continue;
    for (const e of w.exercises) {
      for (const s of e.sets) {
        if (!HARD.has(s.type) || !s.weight || !s.reps) continue;
        const k = e.name.toLowerCase();
        best.set(k, Math.max(best.get(k) ?? 0, e1rm(s.weight, s.reps)));
      }
    }
  }
  return strength
    .filter((w) => w.daysAgo <= 28)
    .map((w) => {
      const out: Session = {
        title: w.title, daysAgo: w.daysAgo, heavy: null, heavySquat: false, anterior: 0, posterior: 0,
        lead: { anterior: 0, posterior: 0 }, topOf: {}, singleLeg: 0, lateral: 0, rotational: 0,
      };
      let heaviest = 0;
      const tops = new Map<string, number>();
      for (const e of w.exercises) {
        const sets = e.sets.filter((s) => HARD.has(s.type) && (s.reps ?? 0) > 0);
        if (sets.length === 0) continue;
        const k = movementKind(e.name);
        if (k.singleLeg) out.singleLeg += sets.length;
        if (k.lateral) out.lateral += sets.length;
        if (k.rotational) out.rotational += sets.length;
        const top = sets.reduce((a, b) => ((b.weight ?? 0) > (a.weight ?? 0) ? b : a));
        const label = top.weight ? `${e.name} ${top.weight}lb×${top.reps}` : `${e.name} ×${top.reps}`;
        const b = best.get(e.name.toLowerCase()) ?? 0;
        // Cable and pulldown fives don't tax the body the way a bar does.
        const heavySet = !k.compound || /\b(?:cable|pull-? ?downs?)\b/i.test(e.name)
          ? undefined
          : sets.find((s) => (s.weight ?? 0) > 0 && s.reps! <= 6 && e1rm(s.weight!, s.reps!) >= 0.85 * b);
        if (heavySet && k.pattern === "anterior" && isMainCompoundLift(e.name)) out.heavySquat = true;
        if (heavySet && heavySet.weight! > heaviest) {
          heaviest = heavySet.weight!;
          out.heavy = `${e.name} ${heavySet.weight}lb×${heavySet.reps}`;
        }
        if (!k.pattern) continue;
        // Quoted as the reason for the call, so it's the heaviest lift of its kind.
        const held = tops.get(k.pattern) ?? -1;
        if (k.compound && (top.weight ?? 0) > held && (top.weight || !/ant|post/.test(k.pattern))) {
          tops.set(k.pattern, top.weight ?? 0);
          out.topOf[k.pattern] = label;
        }
        if (k.pattern === "anterior" || k.pattern === "posterior") {
          out[k.pattern] += sets.length;
          // Unloaded squats and lunges are warm-up or mobility, not the lead.
          const loaded = sets.filter((s) => (s.weight ?? 0) > 0).length;
          if (k.compound) out.lead[k.pattern] += loaded * (heavySet ? 2 : 1);
        }
      }
      return out;
    });
}

const ago = (d: number) => (d <= 0 ? "earlier today" : d === 1 ? "yesterday" : `${d} days ago`);

/// Heavy sessions in a week after which the accessories turn athletic. The main
/// lift and the split never change for it.
export const HEAVY_CAP = 3;

export type MovementBalance = {
  /// The readout for the system prompt.
  block: string;
  /// The one or two sentences that decide today, repeated by the message.
  call: string;
  heavyThisWeek: number;
  athletic: boolean;
  /// What should lead the next leg session, null when there's nothing to go on.
  legLead: "anterior" | "posterior" | null;
};

export function movementBalance(
  workouts: LoggedWorkout[],
  isDeloadWeek: boolean,
): MovementBalance | null {
  const sessions = readSessions(workouts);
  if (sessions.length === 0) return null;

  const week = sessions.filter((s) => s.daysAgo < 7);
  const heavy = week.filter((s) => s.heavy);
  const athletic = !isDeloadWeek && heavy.length >= HEAVY_CAP;

  // A real leg session: one heavy leg lift, or two lifts' worth of loaded
  // sets. A few lunges tacked onto a push day don't set the next leg day.
  const legs = sessions.find((s) => s.lead.anterior + s.lead.posterior >= 6);
  let legLead: MovementBalance["legLead"] = null;
  let legWhy = "";
  if (legs) {
    const { anterior: a, posterior: p } = legs.lead;
    const led = a >= p * 1.5 ? "anterior" : p >= a * 1.5 ? "posterior" : null;
    if (led) {
      legLead = led === "anterior" ? "posterior" : "anterior";
      legWhy = `the last leg session (${ago(legs.daysAgo)}) was ${led}-led: ${legs.topOf[led]}`;
    } else {
      // An even session settles nothing; the fortnight does.
      const recent = sessions.filter((s) => s.daysAgo < 14);
      const sum = (k: "anterior" | "posterior") => recent.reduce((n, s) => n + s[k], 0);
      const [ta, tp] = [sum("anterior"), sum("posterior")];
      if (ta !== tp) {
        legLead = ta > tp ? "posterior" : "anterior";
        legWhy = `the last leg session was even, but the last 14 days hold ${ta} anterior sets to ${tp} posterior`;
      }
    }
  }

  const since = (k: "singleLeg" | "lateral" | "rotational") =>
    sessions.find((s) => s[k] > 0)?.daysAgo ?? null;
  const gaps = (
    [
      ["single-leg", since("singleLeg")],
      ["side-to-side", since("lateral")],
      ["rotational", since("rotational")],
    ] as const
  ).filter(([, d]) => d === null || d >= 10);

  const upper = sessions.find((s) => s.daysAgo <= 4 && s.heavy && (s.topOf["press-horizontal"] || s.topOf["press-vertical"] || s.topOf["pull-horizontal"] || s.topOf["pull-vertical"]));

  // Any session type counts: core work is often logged on its own day.
  const trunk = (["lower back", "front", "side", "hip flexors"] as const).map((side) => {
    const hit = workouts.find(
      (w) =>
        w.daysAgo <= 28 &&
        w.exercises.some(
          (e) => trunkSide(e.name) === side && e.sets.some((s) => HARD.has(s.type)),
        ),
    );
    return { side, last: hit ? hit.daysAgo : null };
  });

  const calls: string[] = [];
  if (isDeloadWeek) {
    calls.push("Deload week: nothing heavy. Easy single-leg, side-to-side and rotational work fits well here.");
  } else if (athletic) {
    calls.push(
      `ATHLETIC MIX: ${heavy.length} heavy sessions are already in the last 7 days. Keep the split and the day's main lift heavy as planned, and make TWO of the accessory lifts loaded athletic work (single-leg, single-arm, side-to-side or rotational) in place of more of the usual, not on top of it.`,
    );
  }
  // The squat keeps its heavy work: a posterior day may lead with a hinge, but
  // not at the price of a week without a heavy squat for someone who squats.
  const squatted = sessions.find((s) => s.heavySquat);
  const squatDue = !!squatted && squatted.daysAgo >= 6;
  if (legLead) {
    calls.push(
      isDeloadWeek
        ? `If it's legs, lean ${legLead}: ${legWhy}.`
        : legLead === "posterior" && squatDue
          ? `If it's legs, the heavy squat is due (last ${squatted.daysAgo} days ago), so it stays and stays heavy, and the second compound is a hard POSTERIOR one that spares the spine (hip thrust, Single-Leg Romanian Deadlift), not a second heavy barbell hinge: ${legWhy}.`
          : `If it's legs, open with a HEAVY ${legLead.toUpperCase()} compound: ${legWhy}.`,
    );
  }
  if (!athletic && !isDeloadWeek && gaps.length > 0) {
    calls.push(
      `Work in one loaded ${gaps.map(([g]) => g).join(" or ")} lift: ${gaps
        .map(([g, d]) => `${g} ${d === null ? "not in the last 4 weeks" : `last done ${d} days ago`}`)
        .join(", ")}.`,
    );
  }
  // The core slot goes to a side that has been left alone, with a lift to use.
  const stale = trunk
    .filter((t) => t.last === null || t.last >= 10)
    .map((t) => ({
      "lower back": "lower back (Back Extension)",
      front: "front (Dead Bug)",
      side: "side (Suitcase Carry)",
      "hip flexors": "hip flexors (Hanging Knee Raise)",
    })[t.side]);
  if (stale.length > 0) {
    calls.push(`If the session has a core slot, it goes to the ${stale.slice(0, 2).join(" or the ")}, untrained for 10+ days.`);
  }
  if (calls.length === 0) calls.push("Well balanced lately: nothing to correct.");

  const line = (s: Session) =>
    `- ${ago(s.daysAgo)}, "${s.title}": ${s.heavy ? `HEAVY (${s.heavy})` : "not heavy"} · anterior ${s.anterior} sets, posterior ${s.posterior} · single-leg ${s.singleLeg}, side-to-side ${s.lateral}, rotational ${s.rotational}`;
  const block = [
    `Heavy sessions in the last 7 days: ${heavy.length}`,
    ...sessions.slice(0, 6).map(line),
    ...(upper
      ? [`Last heavy upper session (${ago(upper.daysAgo)}): ${Object.entries(upper.topOf).filter(([k]) => /press|pull/.test(k)).map(([k, v]) => `${k.replace("-", " ")}: ${v}`).join("; ")}`]
      : []),
    `Trunk, last trained directly: ${trunk.map((t) => `${t.side} ${t.last === null ? "not in the last 4 weeks" : ago(t.last)}`).join(", ")}`,
    `CALL: ${calls.join(" ")}`,
  ].join("\n");

  return { block, call: calls.join(" "), heavyThisWeek: heavy.length, athletic, legLead };
}
