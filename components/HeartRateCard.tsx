import { after } from "next/server";
import { prisma } from "@/lib/db";
import { refreshRecovery } from "@/lib/recovery";
import { workoutWhen } from "@/lib/localDay";
import VitalsCard from "@/components/VitalsCard";

// Refresh the stored resting HR at most this often (background, post-response).
const RESTING_STALE_MS = 2 * 60 * 60 * 1000; // 2 hours

/// The feed's stress and heart-rate card. Resting and the last session come
/// from the database, so the card paints at once; today's stress is a live
/// Google Health read, which the client half fetches.
export default async function HeartRateCard({ userId }: { userId: string }) {
  const [account, user, last] = await Promise.all([
    prisma.healthAccount.findUnique({
      where: { userId },
      select: { restingHr: true, restingDelta: true, restingHrAt: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
    prisma.workout.findFirst({
      where: {
        userId,
        OR: [{ avgHeartRate: { not: null } }, { maxHeartRate: { not: null } }],
      },
      // `date` is a day, not a time: two sessions on one day tie on it.
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: {
        date: true,
        startedAt: true,
        endedAt: true,
        avgHeartRate: true,
        maxHeartRate: true,
      },
    }),
  ]);
  if (!account) return null;

  // If it's stale, kick off a refresh AFTER the response is sent — never blocks
  // the feed. The new value shows up on the next load / sync.
  const stale =
    !account.restingHrAt ||
    new Date().getTime() - account.restingHrAt.getTime() > RESTING_STALE_MS;
  if (stale) after(() => refreshRecovery(userId));

  return (
    <VitalsCard
      heart={{
        resting: account.restingHr,
        restingDelta: account.restingDelta,
        last: last
          ? {
              avg: last.avgHeartRate,
              max: last.maxHeartRate,
              when: workoutWhen(last, user?.timezone),
            }
          : null,
      }}
    />
  );
}
