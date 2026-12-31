import Link from "next/link";
import { formatPlates } from "@/lib/exercises";
import { loadTodayPlan, type TodayPlan } from "@/lib/todayPlan";
import { loadRecentPRs, type RecentPR } from "@/lib/recentPRs";
import { loadPhase, DELOAD_BLUE, PhaseLine, phaseChips } from "@/components/PhaseCard";
import type { ResolvedBlock } from "@/lib/blockStamp";
import SharePRButton from "@/components/SharePRButton";
import DoneSummary from "@/components/DoneSummary";
import DailyGlance, { type ActivityGlance, type RecoveryGlance } from "@/components/DailyGlance";
import { loadGlance } from "@/lib/glance";

export const PR_LIME = "#a3e635";

// The top of the feed: today's workout and one button to start it. Where the
// athlete is in their cycle and the day's readings sit underneath, inside the
// same card, so nothing competes with it for the first look.
export default async function FeedTop({ userId }: { userId: string }) {
  const [plan, phase, glance] = await Promise.all([
    loadTodayPlan(userId),
    loadPhase(userId).catch(() => null),
    loadGlance(userId).catch(() => null),
  ]);

  return (
    <TodayCard
      plan={plan}
      phase={phase}
      deload={!!phase?.state.isDeloadWeek}
      deloadPct={phase?.config.deloadReductionPct ?? 40}
      recovery={glance?.recovery ?? null}
      activity={glance?.activity ?? null}
    />
  );
}

/// New weight PRs, for 48 h after they're set.
export async function FeedPRs({ userId }: { userId: string }) {
  const prs = await loadRecentPRs(userId).catch(() => []);
  return prs.length > 0 ? <PRCard prs={prs} /> : null;
}

function TodayCard({
  plan,
  phase,
  deload,
  deloadPct,
  recovery,
  activity,
}: {
  plan: TodayPlan;
  /// The training cycle, drawn as one line. Null with no cycle set up.
  phase: ResolvedBlock | null;
  deload: boolean;
  deloadPct: number;
  recovery: RecoveryGlance | null;
  activity: ActivityGlance | null;
}) {
  const done = plan.doneToday;
  const rest = plan.restDay;
  const written = done ? null : plan.coachPlan;
  // On a rest day the rotation's next split isn't "up"; it only backs the
  // optional train-anyway link.
  const next = rest ? null : plan.next;
  const chips = phase && !done && !rest ? phaseChips(phase) : null;
  const eyebrow = done
    ? "Done today"
    : deload && !rest
      ? `Today · ${plan.dayLabel} · Deload`
      : `Today · ${plan.dayLabel}`;
  const title = done
    ? done.title
    : written
      ? written.title
      : rest
        ? "Rest day"
        : next
          ? `${next.label} day`
          : "Your call today";
  // Numbers only for a session that exists: the one logged, or the one the
  // coach has written. Quoting the last session of the split here is how the
  // card came to promise 7 lifts and 75 min for a 4-lift, 55-min plan.
  const meta = done
    ? [`${done.lifts} lifts`, done.minutes ? `${done.minutes} min` : null]
    : written
      ? [`${written.lifts} lifts`, `${written.sets} sets`, written.duration]
      : rest
        ? [`${rest.daysTrained}/${rest.goal} days this week`, "goal hit"]
        : [];

  // With a plan written, Start opens that plan. Without one it opens the coach
  // with the ask already sent, so the session is the coach's prescription —
  // warm-up, loads, rest — and not a copy of the last session of that split.
  const ask = next
    ? `Plan today's ${next.label} workout for me${deload ? " — it's a deload week" : ""}. Include the warm-up.`
    : "Plan a workout for me today. Include the warm-up.";
  const href = written
    ? `/?coach=1&plan=${written.writtenAt}`
    : `/?coach=1&ask=${encodeURIComponent(ask)}`;
  const cta = written ? "Start workout" : next ? `Start ${next.label} day` : "Start a session";
  // A deload overrides the readiness advice: however good the numbers look,
  // this is not the week to push.
  const line =
    deload && !done && !rest
      ? `Same lifts, about ${deloadPct}% less work — nothing near failure. Use the light sets to clean up technique.`
      : plan.readiness.line;

  return (
    <section
      aria-label="Today"
      className="mb-3 rounded-[26px] p-5"
      style={{
        background:
          "radial-gradient(120% 80% at 0% 0%, rgba(34,197,94,0.10), transparent 60%), var(--bg-card)",
        border: "1px solid var(--border-strong)",
      }}
    >
      <p
        className="text-[12px] font-bold uppercase"
        style={{
          color: deload && !done ? DELOAD_BLUE : "var(--accent)",
          letterSpacing: "0.12em",
        }}
      >
        {eyebrow}
      </p>
      <h2
        className="font-black leading-[1.05] mt-1.5 break-words"
        style={{ fontSize: 30, letterSpacing: "-0.035em" }}
      >
        {title}
      </h2>
      {meta.length > 0 && (
        <p
          className="text-[15px] font-semibold mt-2 tabular-nums"
          style={{ fontFamily: "var(--font-geist-mono)" }}
        >
          {meta.filter(Boolean).join(" · ")}
        </p>
      )}
      <p className="mt-2 text-[14px] leading-snug" style={{ color: "var(--fg-muted)" }}>
        {done ? (done.coachSummary ?? <DoneSummary workoutId={done.id} fallback={line} />) : line}
      </p>

      {chips && (
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {chips.map(([v, l]) => (
            <span key={l} className="whitespace-nowrap">
              <b className="tabular-nums" style={{ fontFamily: "var(--font-geist-mono)" }}>
                {v}
              </b>{" "}
              <span style={{ color: "var(--fg-muted)" }}>{l}</span>
            </span>
          ))}
        </p>
      )}

      {done ? (
        <Link
          href={`/workout/${done.id}`}
          className="mt-4 min-h-[48px] rounded-2xl flex items-center justify-center text-[15px] font-bold active:scale-[0.99] transition-transform"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-strong)", color: "var(--accent)" }}
        >
          View session
        </Link>
      ) : rest ? (
        <Link
          href={href}
          className="mt-3 inline-block py-2 text-[14px] font-semibold"
          style={{ color: "var(--fg-muted)" }}
        >
          Feeling fresh? Train anyway ›
        </Link>
      ) : (
        <Link
          href={href}
          className="mt-4 min-h-[56px] text-[17px] rounded-[17px] flex items-center justify-center gap-2 font-extrabold active:scale-[0.99] transition-transform"
          style={{
            background: "linear-gradient(160deg, #4ade80, #16a34a)",
            color: "#052e14",
            border: "1px solid rgba(255,255,255,0.28)",
            boxShadow: "0 12px 30px rgba(34,197,94,0.32), inset 0 1px 0 rgba(255,255,255,0.45)",
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M7 4v16l13-8z" />
          </svg>
          {cta}
        </Link>
      )}

      {phase && (
        <div className="mt-4">
          <PhaseLine phase={phase} />
        </div>
      )}
      <DailyGlance recovery={recovery} activity={activity} />
    </section>
  );
}

function prLoad(pr: { exercise: string }, value: number) {
  return formatPlates(pr.exercise, value) || `${value} lb`;
}

/// What a PR beat the old record by. The same weight for more reps is a reps
/// PR: "360 → 360" read as nothing having changed.
function prGain(pr: RecentPR): string | null {
  if (!pr.previous) return null;
  const gain = Math.round((pr.value - pr.previous.value) * 10) / 10;
  if (gain > 0) return `+${gain} lb`;
  const reps = (pr.reps ?? 1) - (pr.previous.reps ?? pr.reps ?? 1);
  return gain === 0 && reps > 0 ? `+${reps} rep${reps === 1 ? "" : "s"}` : null;
}

function PRCard({ prs }: { prs: RecentPR[] }) {
  return (
    <section aria-label="New personal records" className="card px-4 py-3 mb-3">
      <h2 className="flex items-center gap-1.5 text-[14px] font-bold">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={PR_LIME} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" />
          <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
        </svg>
        New PR{prs.length > 1 ? "s" : ""}
      </h2>
      <ul>
        {prs.map((pr) => {
          const load = `${prLoad(pr, pr.value)} × ${pr.reps ?? 1}`;
          const gain = prGain(pr);
          const shareText = `New PR: ${pr.exercise} ${load}${gain ? ` (${gain})` : ""}`;
          const body = (
            <>
              <span className="block text-[14px] leading-snug break-words">{pr.exercise}</span>
              <span className="block text-[13px] nums mt-0.5" style={{ fontFamily: "var(--font-geist-mono)" }}>
                <b>{load}</b>
                <span style={{ color: "var(--fg-muted)" }}>
                  {gain ? ` · ${gain}` : ""} · {pr.when}
                </span>
              </span>
            </>
          );
          return (
            <li key={pr.id} className="flex items-center gap-3 pt-2">
              {pr.workoutId ? (
                <Link
                  href={`/workout/${pr.workoutId}`}
                  aria-label={`${shareText}. See the session`}
                  className="min-w-0 flex-1 active:opacity-70"
                >
                  {body}
                </Link>
              ) : (
                <div className="min-w-0 flex-1">{body}</div>
              )}
              <SharePRButton text={shareText} icon />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
