import { Suspense } from "react";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/session";
import Link from "next/link";
import WeeklyRecap from "@/components/WeeklyRecap";
import PullToRefresh from "@/components/PullToRefresh";
import PendingInvites from "@/components/PendingInvites";
import FeedWorkoutCard from "@/components/FeedWorkoutCard";
import { CardSkeleton, FeedListSkeleton } from "@/components/FeedSkeletons";
import FeedTop, { FeedPRs } from "@/components/FeedTop";
import CrewPulse from "@/components/CrewPulse";
import HeartRateCard from "@/components/HeartRateCard";
import HipRoutineCard from "@/components/HipRoutineCard";
import Wordmark from "@/components/Wordmark";
import NotificationsBell from "@/components/NotificationsBell";
import { loadSessionProgress } from "@/lib/sessionProgress";
import { workoutWhen } from "@/lib/localDay";

export default async function FeedPage() {
  const userId = await requireAuth();
  // The feed is your own training. Friends' sessions live on the Crew page.
  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, timezone: true },
  });
  const tz = currentUser?.timezone || "UTC";
  const now = new Date();
  const part = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).format(now);
  const weekdayLong = part({ weekday: "long" }).toUpperCase();
  const firstName = currentUser?.name?.split(" ")[0] ?? "Athlete";
  const monthDay = part({ month: "short", day: "numeric" }).toUpperCase();

  // The heavy nested workouts query lives inside <FeedList>, wrapped in
  // Suspense, so the page shell paints immediately instead of blocking.

  return (
    <PullToRefresh>
    <div className="relative isolate max-w-lg lg:max-w-5xl mx-auto px-4 lg:px-8 pt-8">
      {/* Name and today's date over the wordmark; notifications on the
          right. New workouts and meals start from the + in the bottom bar. */}
      <div className="flex items-center justify-between mb-5">
        <div className="min-w-0">
          <p className="text-[12px] font-bold truncate" style={{ letterSpacing: "0.1em" }}>
            <span style={{ color: "var(--accent)" }}>{firstName.toUpperCase()}</span>
            <span style={{ color: "var(--fg-muted)" }}> · {weekdayLong} · {monthDay}</span>
          </p>
          <div className="mt-1.5">
            <Wordmark size={30} />
          </div>
        </div>
        <NotificationsBell inline />
      </div>

      {/* Each card streams in independently. The glance rings make live
          Google Health calls — Suspense keeps them from blocking the rest
          of the feed. */}
      {/* A waiting invite outranks everything: somebody is in a gym right
          now waiting on an answer. Streams on its own so it can't be held
          up by anything below it. */}
      <Suspense fallback={null}>
        <PendingInvites userId={userId} />
      </Suspense>
      {/* Today's workout is the first thing on every screen. On a phone it's
          one column, in the order the `order-*` classes give: today, stress and
          heart rate, the week, new PRs, recent sessions, crew. On a desktop the
          two wrappers become real columns, so a short card never leaves a hole
          beside a tall one. */}
      <div className="flex flex-col lg:grid lg:grid-cols-[1.15fr_1fr] lg:gap-6 lg:items-start">
        <div className="contents lg:block lg:min-w-0">
          <div className="order-1">
            <Suspense fallback={<CardSkeleton height={380} />}>
              <FeedTop userId={userId} />
            </Suspense>
          </div>
          <div className="order-6">
            <Suspense fallback={<FeedListSkeleton />}>
              <FeedList userId={userId} tz={tz} />
            </Suspense>
          </div>
        </div>
        <div className="contents lg:block lg:min-w-0">
          <div className="order-2">
            <Suspense fallback={<CardSkeleton height={156} />}>
              <HeartRateCard userId={userId} />
            </Suspense>
          </div>
          {/* Only for athletes who made hip flexors a priority, when one is due. */}
          <div className="order-3">
            <Suspense fallback={null}>
              <HipRoutineCard userId={userId} />
            </Suspense>
          </div>
          <div className="order-4">
            <Suspense fallback={<CardSkeleton height={380} />}>
              <WeeklyRecap userId={userId} />
            </Suspense>
          </div>
          <div className="order-5">
            <Suspense fallback={null}>
              <FeedPRs userId={userId} />
            </Suspense>
          </div>
          <div className="order-7 mt-4 lg:mt-0">
            <Suspense fallback={null}>
              <CrewPulse userId={userId} />
            </Suspense>
          </div>
        </div>
      </div>
    </div>
    </PullToRefresh>
  );
}

/// The workout feed itself — the heaviest query (workouts × exercises × sets ×
/// reactions × comments). Isolated in its own async component so it streams in
/// behind a skeleton rather than blocking the page shell.
/// Only the last few: the Log has every session.
async function FeedList({ userId, tz }: { userId: string; tz: string }) {
  const workouts = await prisma.workout.findMany({
    where: { userId },
    include: {
      user: true,
      exercises: {
        include: { exercise: true, sets: true },
        orderBy: { order: "asc" },
      },
      reactions: { include: { user: true } },
      comments: { include: { user: true }, orderBy: { createdAt: "asc" } },
      _count: { select: { exercises: true } },
      // Who else was in the gym for this one. Only joined members — an invite
      // nobody accepted isn't a training partner.
      session: {
        select: {
          members: {
            where: { status: "JOINED" },
            select: { userId: true, user: { select: { name: true } } },
          },
        },
      },
    },
    // `date` is a day, not a time, so two sessions on one day tie on it.
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 3,
  });

  if (workouts.length === 0) {
    return (
      <div className="text-center py-16 card px-6">
        <div
          className="w-14 h-14 mx-auto mb-5 rounded-2xl flex items-center justify-center"
          style={{
            background: "var(--accent-dim)",
            border: "1px solid rgba(34,197,94,0.25)",
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 4h2v16H6zM16 4h2v16h-2zM3 8h3v8H3zM18 8h3v8h-3zM8 11h8v2H8z" />
          </svg>
        </div>
        <h2 className="text-lg font-semibold tracking-tight mb-1.5">
          Nothing logged yet
        </h2>
        <p className="text-sm mb-6" style={{ color: "var(--fg-muted)" }}>
          Log your first session, or follow friends on the Crew tab to see their workouts.
        </p>
        <Link
          href="/log"
          className="btn-accent inline-block px-6 py-3 rounded-xl text-sm"
        >
          Log First Session
        </Link>
      </div>
    );
  }

  // Best-effort: the cards render fine without their progress row.
  const progress = await loadSessionProgress(userId, workouts).catch(
    () => ({}) as Awaited<ReturnType<typeof loadSessionProgress>>,
  );

  return (
    <>
      <div className="flex items-baseline justify-between mt-4 mb-2.5 px-0.5">
        <h2 className="text-[15px] font-bold">Recent sessions</h2>
        <Link href="/history" className="py-1 text-[13px] font-semibold" style={{ color: "var(--accent)" }}>
          See all in Log ›
        </Link>
      </div>
      <div className="space-y-3">
        {workouts.map((workout) => (
          <FeedWorkoutCard
            key={workout.id}
            workout={workout}
            currentUserId={userId}
            when={workoutWhen(workout, tz)}
            progress={progress[workout.id]}
          />
        ))}
      </div>
    </>
  );
}
