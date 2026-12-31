/// Keeps the coach's words in line with the coach's numbers.
///
/// "Heavy triple" means three reps. The model picks phrases like that up as
/// style and attaches them to a set of four, so the note under a lift ends up
/// contradicting the prescription right above it. The prompt asks it not to;
/// this checks. Only wording about THIS session is touched: "after last week's
/// triple" describes a set that really was a triple, and stays.
///
/// Pure module: the same check runs on display and before a reply is stored.

type RepSet = { type?: string; reps?: number | string | null };
type Lift = { name: string; sets: RepSet[] };

const REPS_OF: Record<string, number> = { single: 1, double: 2, triple: 3 };

/// Words that put a clause in the past for a plan that hasn't happened yet.
const PAST_PLAN =
  /\b(?:last|previous(?:ly)?|prior|ago|yesterday|earlier|before|since|after|from|(?<!back[- ])off|beat|was|were|had|hit|did|got|made|moved|managed|stalled|missed|failed|ground|grinded|instead of|rather than|no more|not|never|pr|record|history|(?:mon|tues|wednes|thurs|fri|satur|sun)day(?:'s)?)\b/i;
/// A recap is all in the past tense, so only an explicit "last time" counts.
const PAST_RECAP =
  /\b(?:last|previous(?:ly)?|prior|ago|yesterday|earlier|before|since|from|instead of|rather than)\b/i;

/// "single" and "double" are everyday words ("every single set", "double
/// progression"), so they only count beside lifting words or a load. "Triple"
/// is a set of three unless it's part of another term.
const REP_WORD =
  /\b(?:((?:heavy|top|hard|max|paused?|clean|big) )(single|double|triple)(s?)\b(?!-)|(single|double|triple)(s?)(?= (?:at|@) ?\d)|(triple)(s?)\b(?![- ](?:extension|digit|drop|check|threat)))/gi;
const SETS_OF = /\b(sets? of )(\d{1,2})\b(?![\d\-–]| ?(?:sec|s\b|min))/gi;
const SCHEME = /(^|[^\d.])(\d{1,2}\s?[x×]\s?)(\d{1,2})(?![\d\-–]| ?(?:lb|kg|sec|min))/g;
/// Clause breaks, kept in the output.
const BREAK = /([,;:.!?()\n]\s*|\s[—–-]\s|\s(?:so|but|then|now|today)\s)/i;

const repsNumber = (v: RepSet["reps"]): number | null => {
  const n = typeof v === "string" ? parseInt(v, 10) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

/// Working-set reps in order: the first one is the top set.
function workingReps(sets: RepSet[]): number[] {
  return sets
    .filter((s) => s?.type !== "WARMUP")
    .map((s) => repsNumber(s?.reps))
    .filter((n): n is number => n !== null);
}

/// Rewrites rep words in `text` that no working set of `reps` matches.
export function fixRepTalk(
  text: string,
  reps: number[],
  tense: "plan" | "recap" = "plan",
): string {
  if (reps.length === 0) return text;
  const top = reps[0];
  const past = tense === "plan" ? PAST_PLAN : PAST_RECAP;
  // Clause by clause, so "up from last week's triple, a heavy triple today"
  // fixes only its second half.
  return text
    .split(BREAK)
    .map((clause) =>
      past.test(clause)
        ? clause
        : clause
            .replace(
              REP_WORD,
              (
                m: string,
                lead: string | undefined,
                k1: string | undefined,
                p1: string | undefined,
                k2: string | undefined,
                p2: string | undefined,
                k3: string | undefined,
                p3: string | undefined,
              ) => {
                const kind = (k1 ?? k2 ?? k3 ?? "").toLowerCase();
                if (reps.includes(REPS_OF[kind])) return m;
                return `${lead ?? ""}${p1 || p2 || p3 ? "sets" : "set"} of ${top}`;
              },
            )
            .replace(SETS_OF, (m: string, lead: string, n: string) =>
              reps.includes(Number(n)) ? m : `${lead}${top}`,
            )
            .replace(SCHEME, (m: string, pre: string, lead: string, n: string) =>
              reps.includes(Number(n)) ? m : `${pre}${lead}${top}`,
            ),
    )
    .join("");
}

/// Words shared by too many lifts to say which one a line is about.
const GENERIC = new Set([
  "barbell", "dumbbell", "machine", "cable", "smith", "press", "raise", "extension",
  "weighted", "seated", "standing", "lying", "incline", "decline", "single", "double",
  "grip", "close", "wide", "back", "front", "leg", "arm", "chest", "shoulder", "the", "and", "with",
]);

/// The one lift a line is about, or null when it names none or several.
function liftIn(line: string, lifts: Lift[]): Lift | null {
  const l = line.toLowerCase();
  const exact = lifts.filter((x) => l.includes(x.name.toLowerCase()));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const words = (x: Lift) =>
    x.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !GENERIC.has(w));
  const named = lifts.filter((x) => words(x).some((w) => new RegExp(`\\b${w}s?\\b`).test(l)));
  return named.length === 1 ? named[0] : null;
}

/// The same check over free text: each line is held to the lift it names. A
/// line naming no single lift is only corrected when nothing in the session
/// has those reps, and then to the first lift's top set.
export function fixRepTalkInProse(
  text: string,
  lifts: Lift[],
  tense: "plan" | "recap" = "plan",
): string {
  const all = lifts.flatMap((x) => workingReps(x.sets));
  if (all.length === 0) return text;
  return text
    .split("\n")
    .map((line) => {
      const own = workingReps(liftIn(line, lifts)?.sets ?? []);
      return fixRepTalk(line, own.length > 0 ? own : all, tense);
    })
    .join("\n");
}

/// Reasons under a lift ("why") are held to that lift's own working sets.
export const fixWhy = (why: string, sets: RepSet[]): string =>
  fixRepTalk(why, workingReps(sets));
