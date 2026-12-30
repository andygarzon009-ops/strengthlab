"use client";

// The prescribed session, rendered from the plan the coach emitted rather
// than from prose. The JSON was already being parsed to drive the "Do this
// workout" button — it carries every load, rep and rest — so the athlete was
// reading a markdown bullet list that restated data we had in structured form.
//
// Everything that happens before the working sets is collected into one
// warm-up section at the top: the coach's prep drills, and the ramp sets that
// climb to the main lift. That's the order the session is actually performed
// in, and it keeps each lift's line about the work.

import { formatPlates } from "@/lib/exercises";
import {
  applyPicks,
  type WorkoutPlan,
  type WorkoutPlanSet,
} from "@/lib/workoutPlan";

function num(v: number | string | null | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/// "225 lb", "4 plates" on a plate-loaded apparatus, or "BW" for an unloaded
/// movement. The load is prescribed in whatever the athlete will be reading
/// off the machine when they go to set it up.
function load(name: string, weight: number | null): string {
  if (!weight || weight <= 0) return "BW";
  return formatPlates(name, weight) || `${weight} lb`;
}

type Group = { count: number; reps: number | null; weight: number | null; rir: number | null };

/// Collapse a run of identical sets into "3×5" instead of listing it three
/// times. The plan emits one entry per set so the athlete can tick each one
/// off; that's the right shape for logging and the wrong shape for reading.
function group(sets: WorkoutPlanSet[]): Group[] {
  const out: Group[] = [];
  for (const s of sets) {
    const reps = num(s.reps);
    const weight = num(s.weight);
    const rir = num(s.rir);
    const last = out[out.length - 1];
    if (last && last.reps === reps && last.weight === weight && last.rir === rir) {
      last.count += 1;
    } else {
      out.push({ count: 1, reps, weight, rir });
    }
  }
  return out;
}

function workingLabel(name: string, g: Group): string {
  const scheme = `${g.count}×${g.reps ?? "?"}`;
  const rir = g.rir != null ? ` RIR${g.rir}` : "";
  return `${scheme} @ ${load(name, g.weight)}${rir}`;
}

/// Ramp sets drop the unit — five of them in a row reads as noise, and the
/// working line right above has already established the scale.
function warmupLabel(name: string, g: Group): string {
  const w =
    g.weight && g.weight > 0
      ? formatPlates(name, g.weight) || String(g.weight)
      : "BW";
  const each = `${w}×${g.reps ?? "?"}`;
  return g.count > 1 ? `${each} ×${g.count}` : each;
}

function restLabel(seconds: number | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m}:00` : `${m}:${String(s).padStart(2, "0")}`;
}

/// "5:00" for a timed drill, "8 reps" for a counted one.
function drillLabel(item: {
  durationSec?: number;
  reps?: number;
}): string | null {
  if (item.durationSec && item.durationSec > 0) {
    const m = Math.floor(item.durationSec / 60);
    const s = item.durationSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }
  if (item.reps && item.reps > 0) return `${item.reps} reps`;
  return null;
}

/// One lift's choices: the coach's pick first, then the alternatives, each
/// with its work and the reason behind it. Tapping one swaps it into the
/// session above.
function LiftOptions({
  ex,
  picked,
  onPick,
}: {
  ex: WorkoutPlan["exercises"][number];
  picked: number;
  onPick: (option: number) => void;
}) {
  const choices = [ex, ...(ex.options ?? [])];
  return (
    <div className="mt-2 ml-[18px] space-y-1.5" role="radiogroup" aria-label={`Options for ${ex.name}`}>
      {choices.map((c, i) => {
        const on = picked === i - 1;
        const work = group(c.sets.filter((s) => s.type !== "WARMUP"));
        return (
          <button
            key={c.name}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onPick(i - 1)}
            className="w-full text-left rounded-xl px-3 py-2 active:scale-[0.99] transition-transform"
            style={{
              background: on ? "var(--bg-elevated)" : "transparent",
              border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`,
            }}
          >
            <span className="flex items-baseline justify-between gap-2">
              <span
                className="text-[12px] font-semibold leading-tight"
                style={{ color: on ? "var(--fg)" : "var(--fg-muted)" }}
              >
                {c.name}
              </span>
              {i === 0 && (
                <span
                  className="text-[10px] font-semibold shrink-0"
                  style={{ color: "var(--accent)" }}
                >
                  Coach&apos;s pick
                </span>
              )}
            </span>
            <span
              className="nums block text-[11px] mt-0.5"
              style={{
                color: on ? "var(--accent)" : "var(--fg-dim)",
                fontFamily: "var(--font-geist-mono)",
              }}
            >
              {work.map((g) => workingLabel(c.name, g)).join(" · ")}
            </span>
            {c.why && (
              <span
                className="block text-[11px] mt-1 leading-snug"
                style={{ color: "var(--fg-muted)" }}
              >
                {c.why}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/// `picks` / `onPick` are only passed where the athlete can still choose;
/// without them the card shows the coach's session as is.
export default function CoachPlanCard({
  plan: source,
  picks = {},
  onPick,
}: {
  plan: WorkoutPlan;
  picks?: Record<number, number>;
  onPick?: (exercise: number, option: number) => void;
}) {
  // Shown as is when there's nothing to choose: applyPicks re-checks the
  // barbell ramp, which a mid-session adjustment must never have added.
  const plan = onPick ? applyPicks(source, picks) : source;
  const totalSets = plan.exercises.reduce((n, e) => n + (e.sets?.length ?? 0), 0);
  const exerciseCount = plan.exercises.length;

  // Prep drills the coach attached to the session, if any.
  const drills = (plan.warmup?.items ?? []).filter(
    (it) => typeof it?.name === "string" && it.name.trim().length > 0,
  );

  // Ramp sets, lifted out of their exercises and attributed by lift so the
  // reader knows what they're ramping toward.
  const ramps = plan.exercises
    .map((ex) => ({
      name: ex.name,
      sets: group((ex.sets ?? []).filter((s) => s.type === "WARMUP")),
    }))
    .filter((r) => r.sets.length > 0);

  const hasWarmup = drills.length > 0 || ramps.length > 0;

  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border-strong)",
      }}
    >
      <div
        className="px-3.5 py-2.5 flex items-baseline justify-between gap-3"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        <h3 className="text-[14px] font-bold tracking-tight truncate">
          {plan.title?.trim() || "Today's session"}
        </h3>
        <span
          className="label nums text-[10px] shrink-0"
          style={{ color: "var(--fg-dim)" }}
        >
          {exerciseCount} ex · {totalSets} set{totalSets === 1 ? "" : "s"}
        </span>
      </div>

      {hasWarmup && (
        <div
          className="px-3.5 py-2.5"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          <div className="label text-[10px] mb-1.5" style={{ color: "var(--fg-dim)" }}>
            Warm-up
          </div>
          <ul className="space-y-1">
            {drills.map((it, i) => {
              const detail = drillLabel(it);
              return (
                <li
                  key={`d${i}`}
                  className="flex items-baseline justify-between gap-3 text-[12px]"
                >
                  <span className="min-w-0 truncate">{it.name}</span>
                  {detail && (
                    <span
                      className="nums text-[11px] shrink-0"
                      style={{
                        color: "var(--fg-dim)",
                        fontFamily: "var(--font-geist-mono)",
                      }}
                    >
                      {detail}
                    </span>
                  )}
                </li>
              );
            })}
            {ramps.map((r, i) => (
              <li key={`r${i}`} className="text-[12px]">
                <span style={{ color: "var(--fg-muted)" }}>{r.name}</span>
                <div
                  className="nums text-[11px] mt-0.5"
                  style={{
                    color: "var(--fg-dim)",
                    fontFamily: "var(--font-geist-mono)",
                  }}
                >
                  {r.sets.map((g) => warmupLabel(r.name, g)).join(" · ")}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ol>
        {plan.exercises.map((ex, i) => {
          const sets = ex.sets ?? [];
          // Ramp sets live in the warm-up section above; this line is the work.
          const work = group(sets.filter((s) => s.type !== "WARMUP"));
          const rest = restLabel(ex.restSeconds);
          const choosing = !!onPick && !!source.exercises[i].options?.length;

          return (
            <li
              key={i}
              className="px-3.5 py-2.5"
              style={i > 0 ? { borderTop: "1px solid var(--border)" } : undefined}
            >
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span
                    className="nums text-[11px] shrink-0"
                    style={{
                      color: "var(--fg-dim)",
                      fontFamily: "var(--font-geist-mono)",
                    }}
                  >
                    {i + 1}
                  </span>
                  <span className="text-[13px] font-semibold leading-tight">
                    {ex.name}
                  </span>
                </div>
                {rest && (
                  <span
                    className="label nums text-[10px] shrink-0"
                    style={{
                      color: "var(--fg-dim)",
                      fontFamily: "var(--font-geist-mono)",
                    }}
                  >
                    rest {rest}
                  </span>
                )}
              </div>

              {choosing && (
                <LiftOptions
                  ex={source.exercises[i]}
                  picked={picks[i] ?? -1}
                  onPick={(o) => onPick(i, o)}
                />
              )}

              {!choosing && work.length > 0 && (
                <div
                  className="nums text-[13px] mt-1 ml-[18px]"
                  style={{
                    color: "var(--accent)",
                    fontFamily: "var(--font-geist-mono)",
                  }}
                >
                  {work.map((g) => workingLabel(ex.name, g)).join(" · ")}
                </div>
              )}

            </li>
          );
        })}
      </ol>
    </div>
  );
}
