import { prisma } from "@/lib/db";
import { localDateKey } from "@/lib/blockStamp";
import { isWorkingSet, shapeForType } from "@/lib/exercises";
import Link from "next/link";
import { loadTodayPlan, splitLabel, weekKeys } from "@/lib/todayPlan";
import { loadRhythm } from "@/lib/rhythm";
import { MAJOR_GROUPS, recoveryView, type RecoveryView } from "@/lib/recoveryView";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

// The feed's This week card: the goal streak, days trained against the goal,
// a day strip named by what was trained (today, if not trained yet, shows the
// split the Today card suggests), PRs and sets, muscle recovery as bars. Heart
// rate has one card on the feed and it isn't this one. The body map itself
// lives on Progress, which the card opens.
export default async function WeeklyRecap({ userId }: { userId: string }) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true, trainingDays: true, sex: true },
  });
  const tz = user?.timezone || "UTC";
  const keys = weekKeys(tz);
  const todayKey = localDateKey(new Date(), tz);

  const [workouts, plan, rhythm] = await Promise.all([
    prisma.workout.findMany({
      // A day of slack either side; filtered to the local week below.
      where: {
        userId,
        date: {
          gte: new Date(Date.parse(`${keys[0]}T00:00:00Z`) - 86_400_000),
          lte: new Date(Date.parse(`${keys[6]}T23:59:59Z`) + 86_400_000),
        },
      },
      select: {
        id: true,
        type: true,
        split: true,
        date: true,
        exercises: { select: { sets: { select: { type: true } } } },
      },
      orderBy: { date: "asc" },
    }),
    loadTodayPlan(userId),
    loadRhythm(userId, user?.trainingDays, user?.sex).catch(() => null),
  ]);
  const week = workouts.filter((w) => keys.includes(localDateKey(w.date, tz)));

  const prCount =
    week.length === 0
      ? 0
      : await prisma.personalRecord.count({
          where: {
            userId,
            type: "WEIGHT",
            workoutId: { in: week.map((w) => w.id) },
          },
        });

  const sets = week.reduce(
    (n, w) =>
      n +
      w.exercises.reduce((m, e) => m + e.sets.filter(isWorkingSet).length, 0),
    0,
  );

  const days = keys.map((key, i) => {
    const on = week.filter((w) => localDateKey(w.date, tz) === key);
    const strength = on.find((w) => shapeForType(w.type) === "STRENGTH");
    const done = on.length > 0;
    const isToday = key === todayKey;
    const tag = done
      ? strength
        ? dayName(strength.split)
        : "Cardio"
      : isToday && plan.restDay
        ? "Rest"
        : isToday && plan.next
          ? dayName(plan.next.split)
          : "";
    return { label: WEEKDAYS[i], tag, done, isToday };
  });
  const daysHit = days.filter((d) => d.done).length;
  const goal = Math.max(1, user?.trainingDays ?? 4);
  const toGo = Math.max(0, goal - daysHit);

  const streak = rhythm?.streak ?? 0;
  const rec = rhythm ? recoveryView(rhythm.load, tz) : null;

  return (
    // The card opens Progress from anywhere on it, via a link stretched
    // across the whole card underneath.
    <section aria-label="This week" className="card relative p-4 mb-3">
      <Link
        href="/strength"
        aria-label="Open progress"
        className="absolute inset-0 rounded-[inherit]"
      />
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-bold">This week</h2>
        <span
          className="flex items-center gap-1 text-[13px] font-semibold nums"
          style={{ color: "#fb923c", fontFamily: "var(--font-geist-mono)" }}
          title={`Consecutive weeks meeting your ${goal}-day training goal`}
        >
          {streak > 0 ? `🔥 ${streak} wk streak` : ""}
          <Chevron />
        </span>
      </div>

      <div className="flex items-baseline gap-2 mt-2.5">
        <span
          className="text-[34px] font-semibold leading-none nums"
          style={{ fontFamily: "var(--font-geist-mono)", letterSpacing: "-0.05em" }}
        >
          {daysHit}
          <span className="text-[18px]" style={{ color: "var(--fg-dim)", letterSpacing: "-0.02em" }}>
            /{goal}
          </span>
        </span>
        <span className="text-[14px]" style={{ color: "var(--fg-muted)" }}>
          days trained
        </span>
        <span
          className="ml-auto text-[13px] font-semibold nums"
          style={{
            color: toGo === 0 ? "var(--accent)" : "var(--fg-muted)",
            fontFamily: "var(--font-geist-mono)",
          }}
        >
          {toGo === 0 ? "Goal hit ✓" : `${toGo} to go`}
        </span>
      </div>

      <div className="grid grid-cols-7 gap-[5px] mt-3">
        {days.map((d, i) => (
          <div key={i} className="flex flex-col items-stretch gap-1.5 text-center min-w-0">
            <span
              className="h-11 rounded-xl flex items-center justify-center text-[11px] font-extrabold"
              style={
                d.done
                  ? {
                      background: "linear-gradient(180deg, #34d36b, #16a34a)",
                      color: "#04210f",
                      boxShadow: "0 6px 18px -8px rgba(34,197,94,0.8), inset 0 1px 0 rgba(255,255,255,0.25)",
                      outline: d.isToday ? "1.5px solid rgba(255,255,255,0.6)" : undefined,
                      outlineOffset: 2,
                    }
                  : d.isToday
                    ? { border: "1.5px solid var(--accent)", color: "var(--accent)" }
                    : { background: "var(--bg-elevated)", border: "1px solid var(--border)" }
              }
            >
              {d.tag}
            </span>
            <span
              className="text-[12px] font-semibold"
              style={{ color: d.isToday ? "var(--fg)" : "var(--fg-muted)" }}
            >
              {d.label}
            </span>
          </div>
        ))}
      </div>

      <p className="mt-3.5 text-[14px]" style={{ color: "var(--fg-muted)" }}>
        <Num>{sets}</Num> working sets
        {prCount > 0 && (
          <>
            {" · "}
            <Num>{prCount}</Num> {prCount === 1 ? "PR" : "PRs"}
          </>
        )}
      </p>

      {rec && <RecoveryBars view={rec} />}
    </section>
  );
}

const STRIP_NAME: Record<string, string> = { FULL_BODY: "Full" };
function dayName(split: string | null | undefined): string {
  if (!split) return "Lift";
  return STRIP_NAME[split] ?? splitLabel(split) ?? "Lift";
}

function Num({ children }: { children: React.ReactNode }) {
  return (
    <b className="nums" style={{ color: "var(--fg)", fontFamily: "var(--font-geist-mono)" }}>
      {children}
    </b>
  );
}

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--fg-dim)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

const ROW_COLOR = { over: "#ef4444", recovering: "#3b82f6", ready: "#22c55e" } as const;

/// What isn't ready yet, each as a bar with the one time it will be; what is
/// ready shares a line, since a full bar beside "Ready" six times over says
/// one thing six times. Same numbers as the body map on Progress.
function RecoveryBars({ view }: { view: RecoveryView }) {
  const waiting = view.rows.filter((r) => r.state !== "ready");
  const ready = view.rows.filter((r) => r.state === "ready").map((r) => r.name);
  return (
    <div className="mt-3.5 pt-3.5" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="flex items-baseline justify-between">
        <h3 className="text-[14px] font-semibold">Muscle recovery</h3>
        <span className="text-[13px] nums" style={{ color: "var(--fg-muted)", fontFamily: "var(--font-geist-mono)" }}>
          {view.readyMajors}/{MAJOR_GROUPS.length} ready
        </span>
      </div>
      {waiting.length > 0 && (
        <ul className="flex flex-col gap-2 mt-2.5">
          {waiting.map((r) => (
            <li
              key={r.name}
              className="grid items-center gap-x-2.5"
              style={{ gridTemplateColumns: "minmax(88px, auto) 1fr auto" }}
            >
              <span className="text-[13px] font-semibold">
                {r.name}
                {r.state === "over" && (
                  <span className="font-normal" style={{ color: "#f87171" }}> overworked</span>
                )}
              </span>
              <span className="relative h-1.5 rounded-full" style={{ background: "var(--border)" }} aria-hidden>
                <span
                  className="absolute inset-y-0 left-0 rounded-full"
                  style={{ width: `${r.fraction * 100}%`, background: ROW_COLOR[r.state] }}
                />
              </span>
              <span className="text-[13px] text-right whitespace-nowrap" style={{ color: "var(--fg-muted)" }}>
                {r.label}
              </span>
            </li>
          ))}
        </ul>
      )}
      {ready.length > 0 && (
        <p className="text-[13px] leading-snug mt-2.5" style={{ color: "var(--fg-muted)" }}>
          <span className="font-semibold" style={{ color: "#4ade80" }}>Ready</span>{" "}
          {ready.join(", ")}
        </p>
      )}
      {view.small.length > 0 && (
        <p className="text-[13px] leading-snug mt-1" style={{ color: "var(--fg-muted)" }}>
          <span className="font-semibold" style={{ color: "#60a5fa" }}>Smaller muscles</span>{" "}
          {view.small.map((m) => `${m.name} ${m.label}`).join(", ")}
        </p>
      )}
    </div>
  );
}
