import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/session";
import { logout } from "@/lib/actions/auth";
import Link from "next/link";
import ProfileForm from "@/components/ProfileForm";
import { type PeriodizationConfig } from "@/lib/periodization";
import { localDateKey } from "@/lib/blockStamp";
import { advancesTrainingCycle } from "@/lib/exercises";
import TutorialLauncher from "@/components/TutorialLauncher";
import ChangePasswordCard from "@/components/ChangePasswordCard";
import FriendWorkoutNotifyToggle from "@/components/FriendWorkoutNotifyToggle";
import InactivityNotifyToggle from "@/components/InactivityNotifyToggle";
import StressAlertToggle from "@/components/StressAlertToggle";
import { stressAlertsEnabled } from "@/lib/stressServer";

export default async function ProfilePage() {
  const userId = await requireAuth();

  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) return null;

  const checkIns = await prisma.bodyMeasurement.count({ where: { userId } });
  const health = await prisma.healthAccount.findUnique({
    where: { userId },
    select: { restingBaselineHr: true, restingHr: true },
  });
  const stressAlerts = await stressAlertsEnabled(userId);
  const watchRestingHR = health?.restingBaselineHr ?? health?.restingHr ?? null;

  // Local dates of everything logged in the last 18 months. The cycle editor's
  // "right now your coach sees" preview has to run the same trained-week
  // arithmetic the coach does, or the athlete reads one week here and gets
  // programmed for another.
  const logged = await prisma.workout.findMany({
    where: { userId, date: { gte: new Date(Date.now() - 540 * 86_400_000) } },
    select: { date: true, type: true, isDeload: true },
    orderBy: { date: "asc" },
  });
  const tz = user.timezone || "UTC";
  const lifting = logged.filter((w) => advancesTrainingCycle(w.type));
  const trainedDates = [
    ...new Set(lifting.map((w) => localDateKey(w.date, tz))),
  ];
  const deloadDates = [
    ...new Set(
      lifting.filter((w) => w.isDeload).map((w) => localDateKey(w.date, tz)),
    ),
  ];

  return (
    <div className="max-w-lg mx-auto px-4 pt-8">
      <div className="flex items-center gap-4 mb-8">
        <div
          className="w-14 h-14 rounded-2xl flex items-center justify-center text-[22px] font-semibold"
          style={{
            background: "var(--accent-dim)",
            color: "var(--accent)",
            border: "1px solid rgba(34,197,94,0.25)",
          }}
        >
          {user.name[0].toUpperCase()}
        </div>
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-tight leading-none truncate">
            {user.name}
          </h1>
          <p
            className="text-[12px] mt-1 truncate"
            style={{ color: "var(--fg-dim)" }}
          >
            {user.email}
          </p>
        </div>
      </div>

      <ProfileForm
        trainedDates={trainedDates}
        deloadDates={deloadDates}
        watchRestingHR={watchRestingHR}
        checkIns={checkIns}
        user={{
          name: user.name,
          email: user.email,
          username: user.username,
          image: user.image,
          coverImage: user.coverImage,
          birthDate: user.birthDate ? user.birthDate.toISOString() : null,
          sex: user.sex,
          bodyweight: user.bodyweight,
          preferredSplit: user.preferredSplit,
          bio: user.bio,
          experienceLevel: user.experienceLevel,
          primaryFocus: user.primaryFocus,
          trainingPhase: user.trainingPhase,
          trainingDays: user.trainingDays,
          moveGoalKcal: user.moveGoalKcal,
          exerciseGoalMin: user.exerciseGoalMin,
          injuries: user.injuries,
          coachPrompt: user.coachPrompt,
          periodization: (user.periodization as PeriodizationConfig | null) ?? null,
          height: user.height,
          restingHR: user.restingHR,
          waist: user.waist,
          hips: user.hips,
          chest: user.chest,
          shoulders: user.shoulders,
          neck: user.neck,
          arm: user.arm,
          forearm: user.forearm,
          thigh: user.thigh,
          calf: user.calf,
        }}
      />

      <div className="space-y-2">
        <TutorialLauncher />

        <Link
          href="/exercises"
          className="card flex items-center justify-between px-4 py-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: "var(--bg-elevated)" }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--fg-muted)"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 4h2v16H6zM16 4h2v16h-2zM3 8h3v8H3zM18 8h3v8h-3zM8 11h8v2H8z" />
              </svg>
            </div>
            <span className="font-medium text-[14px]">Exercise library</span>
          </div>
          <span style={{ color: "var(--fg-dim)" }}>→</span>
        </Link>

        <Link
          href="/profile/fuel"
          className="card flex items-center justify-between px-4 py-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: "var(--bg-elevated)" }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--fg-muted)"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 21V3c-2 1.5-3 4-3 7s1 4 3 4" />
              </svg>
            </div>
            <span className="font-medium text-[14px]">Macros settings</span>
          </div>
          <span style={{ color: "var(--fg-dim)" }}>→</span>
        </Link>

        <Link
          href="/health"
          className="card flex items-center justify-between px-4 py-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: "var(--bg-elevated)" }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--fg-muted)"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </div>
            <span className="font-medium text-[14px]">Health &amp; Fitbit</span>
          </div>
          <span style={{ color: "var(--fg-dim)" }}>→</span>
        </Link>

        {health && (
          <Link
            href="/stress"
            className="card flex items-center justify-between px-4 py-4 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                style={{ background: "var(--bg-elevated)" }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--fg-muted)"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 12h4l3-8 4 16 3-8h4" />
                </svg>
              </div>
              <span className="font-medium text-[14px]">Stress</span>
            </div>
            <span style={{ color: "var(--fg-dim)" }}>→</span>
          </Link>
        )}

        <FriendWorkoutNotifyToggle
          initialEnabled={user.notifyFriendWorkouts}
        />

        <InactivityNotifyToggle initialEnabled={user.notifyInactivity} />

        {health && stressAlerts != null && (
          <StressAlertToggle initialEnabled={stressAlerts} />
        )}

        <ChangePasswordCard />

        <form action={logout}>
          <button
            type="submit"
            className="w-full card flex items-center justify-between px-4 py-4 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                style={{ background: "rgba(239,68,68,0.08)" }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#f87171"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <path d="M16 17l5-5-5-5M21 12H9" />
                </svg>
              </div>
              <span
                className="font-medium text-[14px]"
                style={{ color: "#f87171" }}
              >
                Sign out
              </span>
            </div>
          </button>
        </form>
      </div>
    </div>
  );
}

