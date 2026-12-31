/// Weight PRs from the last 48 hours, for the feed's PR card: the new number
/// and the record it beat.

import { cache } from "react";
import { prisma } from "@/lib/db";
import { workoutWhen } from "@/lib/localDay";

const WINDOW_MS = 48 * 60 * 60 * 1000;

export type RecentPR = {
  id: string;
  exercise: string;
  value: number;
  reps: number | null;
  /// "today" / "yesterday", decided here rather than while rendering.
  when: string;
  workoutId: string | null;
  previous: { value: number; reps: number | null } | null;
};

export const loadRecentPRs = cache(async (userId: string): Promise<RecentPR[]> => {
  const [user, prs] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
    prisma.personalRecord.findMany({
      where: {
        userId,
        type: "WEIGHT",
        date: { gte: new Date(Date.now() - WINDOW_MS) },
      },
      include: { exercise: { select: { name: true } } },
      orderBy: { date: "desc" },
      take: 5,
    }),
  ]);

  return Promise.all(
    prs.map(async (pr) => ({
      id: pr.id,
      exercise: pr.exercise.name,
      value: pr.value,
      reps: pr.reps,
      // By calendar day: the record carries its workout's day, not a time.
      when: workoutWhen({ date: pr.date }, user?.timezone),
      workoutId: pr.workoutId,
      previous: await prisma.personalRecord.findFirst({
        where: {
          userId,
          type: "WEIGHT",
          exerciseId: pr.exerciseId,
          date: { lt: pr.date },
          NOT: { id: pr.id },
        },
        orderBy: { date: "desc" },
        select: { value: true, reps: true },
      }),
    })),
  );
});
