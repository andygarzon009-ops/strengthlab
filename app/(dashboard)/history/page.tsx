import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/session";
import { isWorkingSet, labelForType, shapeForType, formatDuration } from "@/lib/exercises";
import Link from "next/link";
import HistoryCalendar from "@/components/HistoryCalendar";
import ProgressRow from "@/components/ProgressRow";
import { loadSessionProgress } from "@/lib/sessionProgress";
import StretchResumeCard from "@/components/StretchResumeCard";
import { formatShortDate, formatDateKey } from "@/lib/dateFormat";

export default async function HistoryPage() {
  const userId = await requireAuth();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true },
  });
  const tz = user?.timezone ?? null;

  const workouts = await prisma.workout.findMany({
    where: { userId },
    include: {
      exercises: {
        include: { sets: true, exercise: true },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { date: "desc" },
  });

  // Each strength session's headline lift against last time — the same row
  // the feed shows, and the one place that decides whether a session is a PR.
  // Best-effort: the list renders fine without it.
  const progress = await loadSessionProgress(userId, workouts).catch(
    () => ({}) as Awaited<ReturnType<typeof loadSessionProgress>>,
  );

  const now = new Date();
  const todayKey = formatDateKey(now, tz);
  const workoutDateStrings = workouts.map((w) => formatDateKey(w.date, tz));
  // Days trained as a deload show in deload blue on the calendar.
  const deloadDateStrings = workouts
    .filter((w) => w.isDeload)
    .map((w) => formatDateKey(w.date, tz));
  // Build a date → workoutId map so calendar days are clickable. When
  // multiple workouts share a day, pick the most recent (workouts are
  // already ordered by date desc).
  const workoutIdByDate: Record<string, string> = {};
  for (const w of workouts) {
    const key = formatDateKey(w.date, tz);
    if (!workoutIdByDate[key]) workoutIdByDate[key] = w.id;
  }
  const earliestYear =
    workouts.length > 0
      ? new Date(workouts[workouts.length - 1].date).getFullYear()
      : now.getFullYear();

  const avgPerWeek =
    workouts.length > 0
      ? (
          workouts.length /
          Math.max(
            1,
            Math.ceil(
              (now.getTime() -
                new Date(workouts[workouts.length - 1].date).getTime()) /
                (7 * 24 * 60 * 60 * 1000)
            )
          )
        ).toFixed(1)
      : "0";

  const stats = [
    { label: "All Time", value: workouts.length },
    {
      label: "This Month",
      // The athlete's month, by the same date keys the calendar uses. The
      // server's own month boundaries are UTC.
      value: workoutDateStrings.filter((k) => k.slice(0, 7) === todayKey.slice(0, 7)).length,
    },
    { label: "Per Week", value: avgPerWeek },
  ];

  return (
    <div className="max-w-lg mx-auto px-4 pt-8">
      <div className="mb-8">
        <p className="label">History</p>
        <h1 className="text-[28px] font-bold tracking-tight leading-none mt-1">
          Every session
        </h1>
      </div>

      <StretchResumeCard />

      <HistoryCalendar
        workoutDates={workoutDateStrings}
        deloadDates={deloadDateStrings}
        workoutIdByDate={workoutIdByDate}
        earliestYear={earliestYear}
        todayKey={todayKey}
      />

      <div
        className="grid grid-cols-3 gap-px mb-6 card overflow-hidden"
        style={{ background: "var(--border)", padding: 0 }}
      >
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="px-3 py-4 text-center"
            style={{ background: "var(--bg-card)" }}
          >
            <p
              className="font-semibold text-[20px] leading-none tracking-tight nums"
              style={{ fontFamily: "var(--font-geist-mono)" }}
            >
              {stat.value}
            </p>
            <p
              className="text-[12px] mt-1.5"
              style={{ color: "var(--fg-muted)" }}
            >
              {stat.label}
            </p>
          </div>
        ))}
      </div>

      {workouts.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-[14px]" style={{ color: "var(--fg-muted)" }}>
            No workouts logged yet.
          </p>
          <Link
            href="/log"
            className="text-[13px] mt-3 inline-block font-semibold"
            style={{ color: "var(--accent)" }}
          >
            Log your first →
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          {workouts.map((workout) => {
            const typeLabel = labelForType(workout.type);
            const shape = shapeForType(workout.type);
            const workingSets = workout.exercises.flatMap((e) =>
              e.sets.filter(isWorkingSet)
            );

            return (
              <Link
                key={workout.id}
                href={`/workout/${workout.id}`}
                className="card p-4 block transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className="text-[12px]"
                        style={{ color: "var(--fg-muted)" }}
                      >
                        {typeLabel}
                      </span>
                      {workout.isDeload && (
                        <span
                          className="text-[12px] font-semibold"
                          style={{ color: "#60a5fa" }}
                        >
                          · Deload
                        </span>
                      )}
                      {progress[workout.id]?.isPR && (
                        <span
                          className="text-[12px] font-semibold"
                          style={{ color: "var(--accent)" }}
                        >
                          · PR
                        </span>
                      )}
                    </div>
                    <h3 className="font-semibold text-[15px] tracking-tight truncate">
                      {workout.title}
                    </h3>
                    <p
                      className="text-[13px] mt-1 nums"
                      style={{
                        color: "var(--fg-muted)",
                        fontFamily: "var(--font-geist-mono)",
                      }}
                    >
                      {formatShortDate(workout.date, tz)}
                    </p>
                  </div>
                  <div
                    className="text-right nums"
                    style={{ fontFamily: "var(--font-geist-mono)" }}
                  >
                    {shape === "STRENGTH" ? (
                      <>
                        <p className="font-semibold text-[15px] leading-tight">
                          {workout.exercises.length}
                          <span
                            className="text-[10px] ml-0.5 font-normal"
                            style={{ color: "var(--fg-dim)" }}
                          >
                            ex
                          </span>
                        </p>
                        <p
                          className="text-[13px] mt-0.5"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          {workingSets.length} sets
                        </p>
                      </>
                    ) : shape === "DISTANCE" ? (
                      <>
                        <p className="font-semibold text-[15px] leading-tight">
                          {workout.distance ?? "—"}
                          {workout.distance && (
                            <span
                              className="text-[10px] ml-0.5 font-normal"
                              style={{ color: "var(--fg-dim)" }}
                            >
                              km
                            </span>
                          )}
                        </p>
                        <p
                          className="text-[13px] mt-0.5"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          {formatDuration(workout.duration)}
                        </p>
                        {workout.pace && (
                          <p
                            className="text-[11px]"
                            style={{ color: "var(--fg-dim)" }}
                          >
                            {workout.pace}/km
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="font-semibold text-[15px] leading-tight">
                          {formatDuration(workout.duration)}
                        </p>
                        {workout.rounds && (
                          <p
                            className="text-[11px] mt-0.5"
                            style={{ color: "var(--fg-dim)" }}
                          >
                            {workout.rounds} rounds
                          </p>
                        )}
                        {workout.rpe && (
                          <p
                            className="text-[11px]"
                            style={{ color: "var(--fg-dim)" }}
                          >
                            RPE {workout.rpe}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {progress[workout.id] && (
                  <ProgressRow progress={progress[workout.id]} />
                )}
                {shape === "STRENGTH" && (
                  <div className="flex gap-1 mt-3 flex-wrap">
                    {workout.exercises.slice(0, 3).map((ex) => (
                      <span
                        key={ex.id}
                        className="text-[12px] px-2 py-0.5 rounded"
                        style={{
                          background: "var(--bg-elevated)",
                          color: "var(--fg-muted)",
                        }}
                      >
                        {ex.exercise.name}
                      </span>
                    ))}
                    {workout.exercises.length > 3 && (
                      <span
                        className="text-[12px] px-2 py-0.5"
                        style={{ color: "var(--fg-muted)" }}
                      >
                        +{workout.exercises.length - 3}
                      </span>
                    )}
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
