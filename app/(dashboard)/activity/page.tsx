import { requireAuth } from "@/lib/session";
import { prisma } from "@/lib/db";
import ActivityView from "@/components/ActivityView";
import BackButton from "@/components/BackButton";
import { formatDateKey } from "@/lib/dateFormat";
import { localDayRange, shiftDateKey } from "@/lib/localDay";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const userId = await requireAuth();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      timezone: true,
      moveGoalKcal: true,
      exerciseGoalMin: true,
    },
  });
  const tz = user?.timezone ?? "UTC";

  // Today's totals — server-renders the D view with non-empty data.
  const now = new Date();
  const dayKey = formatDateKey(now, tz);
  const { start, end } = localDayRange(dayKey, tz);

  const todayWorkouts = await prisma.workout.findMany({
    where: { userId, date: { gte: start, lt: end } },
    select: { calories: true, activeZoneMin: true, duration: true },
  });
  const todayMove = todayWorkouts.reduce(
    (s, w) => s + (w.calories ?? 0),
    0,
  );
  const todayEx = Math.round(
    todayWorkouts.reduce((s, w) => {
      if (w.activeZoneMin && w.activeZoneMin > 0) return s + w.activeZoneMin;
      if (w.duration && w.duration > 0) return s + w.duration / 60;
      return s;
    }, 0),
  );

  // Year of workouts feeds the per-range list below the chart, same
  // pattern as /heart-rate.
  const yearAgo = localDayRange(shiftDateKey(dayKey, -364), tz).start;
  const recentWorkouts = await prisma.workout.findMany({
    where: { userId, date: { gte: yearAgo } },
    orderBy: { date: "desc" },
    select: {
      id: true,
      title: true,
      date: true,
      startedAt: true,
      endedAt: true,
      calories: true,
      activeZoneMin: true,
      duration: true,
    },
  });

  return (
    <div className="max-w-lg mx-auto px-4 pt-8">
      <div className="flex items-center gap-3 mb-5">
        <BackButton href="/" ariaLabel="Back to feed" />
        <h1 className="text-[22px] font-bold tracking-tight">Activity</h1>
      </div>

      <ActivityView
        initial={{
          range: "D",
          tz,
          moveGoal: user?.moveGoalKcal ?? 500,
          exerciseGoal: user?.exerciseGoalMin ?? 30,
          sessionGoal: 1,
          days: [
            {
              dateKey: dayKey,
              moveKcal: todayMove,
              exerciseMin: todayEx,
              sessions: todayWorkouts.length,
            },
          ],
        }}
        workouts={recentWorkouts.map((w) => ({
          id: w.id,
          title: w.title,
          date: w.date.toISOString(),
          startedAt: w.startedAt ? w.startedAt.toISOString() : null,
          endedAt: w.endedAt ? w.endedAt.toISOString() : null,
          calories: w.calories,
          activeZoneMin: w.activeZoneMin,
          duration: w.duration,
        }))}
      />
    </div>
  );
}
