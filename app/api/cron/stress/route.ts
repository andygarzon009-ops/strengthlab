import { prisma } from "@/lib/db";
import { localHour } from "@/lib/inactivityNudge";
import { ALERT_HOURS } from "@/lib/stress";
import { checkStressAlert } from "@/lib/stressServer";

/// Scheduled sweep for stress spikes, so an alert can arrive without the app
/// open. Runs once a day, mid-afternoon in Alberta; see `crons` in vercel.json.
/// Vercel's Hobby plan refuses to deploy anything more frequent. A spike is
/// only worth an alert within the hour, so most alerts come from the other
/// path: /api/health/stress checks whenever the app loads the day's stress.
///
/// Safe to call twice: checkStressAlert claims the athlete's alert row before
/// sending, and holds to a cooldown and a daily limit.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const AT_ONCE = 4;
/// Stop starting new athletes here, so the run ends itself rather than being
/// cut off. Whoever is left waits for the next run, or their next visit.
const BUDGET_MS = 45_000;

export async function GET(req: Request) {
  // Same gate as the nudge: without the secret configured this stays shut.
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return Response.json({ error: "CRON_SECRET not configured" }, { status: 503 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  const users = await prisma.user.findMany({
    where: { healthAccount: { isNot: null }, pushSubscriptions: { some: {} } },
    select: { id: true, timezone: true },
  });
  const awake = users
    .filter((u) => {
      const hour = localHour(new Date(started), u.timezone);
      return hour >= ALERT_HOURS[0] && hour < ALERT_HOURS[1];
    })
    // A different order each run, so a long list doesn't always leave out the
    // same people.
    .sort(() => Math.random() - 0.5);

  const results: Record<string, number> = {};
  const count = (key: string) => {
    results[key] = (results[key] ?? 0) + 1;
  };
  while (awake.length > 0 && Date.now() - started < BUDGET_MS) {
    await Promise.all(
      awake.splice(0, AT_ONCE).map((u) =>
        // One athlete's expired connection must never stop the sweep.
        checkStressAlert(u.id).then(count, (e) => {
          count("error");
          console.warn("[stress] check failed:", e instanceof Error ? e.name : "unknown");
        }),
      ),
    );
  }

  return Response.json({ ok: true, users: users.length, notReached: awake.length, results });
}
