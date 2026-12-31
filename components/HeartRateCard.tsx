import Link from "next/link";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { refreshRecovery } from "@/lib/recovery";
import { workoutWhen } from "@/lib/localDay";

// Refresh the stored resting HR at most this often (background, post-response).
const RESTING_STALE_MS = 2 * 60 * 60 * 1000; // 2 hours

export default async function HeartRateCard({ userId }: { userId: string }) {
  // Read last-known resting HR straight from the DB — instant, no Google call.
  const [account, user, lastWorkout] = await Promise.all([
    prisma.healthAccount.findUnique({
      where: { userId },
      select: {
        restingHr: true,
        restingDelta: true,
        restingSource: true,
        restingHrAt: true,
      },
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
        title: true,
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

  const restingNow = account.restingHr;
  const restingDelta = account.restingDelta;
  const restingSource = account.restingSource;

  // Nothing useful to show yet.
  if (!lastWorkout && restingNow === null) return null;

  const trendColor =
    restingDelta === null
      ? "var(--fg-dim)"
      : restingDelta < 0
        ? "var(--accent)"
        : restingDelta > 0
          ? "#f97316"
          : "var(--fg-dim)";
  const trendArrow =
    restingDelta === null
      ? ""
      : restingDelta < 0
        ? "↓"
        : restingDelta > 0
          ? "↑"
          : "·";

  const label = "text-[9px] uppercase tracking-wider font-semibold";
  const when = lastWorkout ? workoutWhen(lastWorkout, user?.timezone) : null;

  // A title, then one row with two readings. Each side used to stack four
  // lines deep; now it's label, number, one line of context.
  return (
    <Link
      href="/heart-rate"
      aria-label="Open heart rate"
      className="card block px-4 py-3 mb-3 active:scale-[0.99] transition-transform"
    >
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <svg
            className="heartbeat shrink-0"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="#ef4444"
            aria-hidden
            style={{ filter: "drop-shadow(0 0 4px rgba(239,68,68,0.5))" }}
          >
            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
          </svg>
          <h3 className="text-[14px] font-bold tracking-tight">Heart rate</h3>
        </div>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--fg-dim)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M9 6l6 6-6 6" />
        </svg>
      </div>

      <div className="flex items-stretch gap-3">
        {restingNow !== null && (
          <div className="shrink-0 min-w-0">
            <p className={label} style={{ color: "var(--fg-dim)" }}>
              Resting HR
            </p>
            <p className="tabular-nums mt-0.5 leading-none">
              <span className="text-[22px] font-bold">{restingNow}</span>
              <span
                className="text-[10px] ml-1"
                style={{ color: "var(--fg-dim)" }}
              >
                bpm
              </span>
            </p>
            <p
              className="text-[10px] mt-1 whitespace-nowrap"
              style={{ color: trendColor }}
            >
              {restingDelta !== null && restingDelta !== 0
                ? `${trendArrow} ${Math.abs(restingDelta)} vs last week`
                : restingSource === "computed"
                  ? "estimated today"
                  : "today"}
            </p>
          </div>
        )}

        {restingNow !== null && lastWorkout && (
          <div
            className="w-px shrink-0"
            style={{ background: "var(--border)" }}
          />
        )}

        {lastWorkout && (
          <div className="flex-1 min-w-0">
            <p
              className={`${label} truncate`}
              style={{ color: "var(--fg-dim)" }}
            >
              Last session · {when}
            </p>
            <p className="tabular-nums mt-0.5 leading-none">
              {lastWorkout.avgHeartRate && (
                <>
                  <span className="text-[22px] font-bold">
                    {lastWorkout.avgHeartRate}
                  </span>
                  <span
                    className="text-[10px] ml-1 mr-3"
                    style={{ color: "var(--fg-dim)" }}
                  >
                    avg
                  </span>
                </>
              )}
              {lastWorkout.maxHeartRate && (
                <>
                  <span className="text-[22px] font-bold">
                    {lastWorkout.maxHeartRate}
                  </span>
                  <span
                    className="text-[10px] ml-1"
                    style={{ color: "var(--fg-dim)" }}
                  >
                    max
                  </span>
                </>
              )}
            </p>
            <p
              className="text-[10px] mt-1 truncate"
              style={{ color: "var(--fg-dim)" }}
            >
              {lastWorkout.title}
            </p>
          </div>
        )}
      </div>
    </Link>
  );
}
