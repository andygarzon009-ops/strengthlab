import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/session";
import { prisma } from "@/lib/db";
import { formatDateKey } from "@/lib/dateFormat";
import { loadDayHeartRate } from "@/lib/dayHeartRate";
import { HealthReauthRequiredError, healthErrorMessage } from "@/lib/googleHealth";

export const maxDuration = 30;

/// Returns all heart-rate samples for a single calendar day in the user's
/// timezone, pulled from Google Health. Used by the /heart-rate page to
/// render the all-day bucketed range chart.
export async function GET(req: NextRequest) {
  const userId = await requireAuth();
  const account = await prisma.healthAccount.findUnique({ where: { userId } });
  if (!account) return Response.json({ connected: false });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true },
  });
  const tz = user?.timezone ?? "UTC";

  // dateKey is a YYYY-MM-DD string in the user's tz. Defaults to today.
  const dateKey =
    new URL(req.url).searchParams.get("date") ?? formatDateKey(new Date(), tz);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || Number.isNaN(Date.parse(dateKey))) {
    return Response.json({ error: "Invalid date" }, { status: 400 });
  }

  try {
    const samples = await loadDayHeartRate(userId, dateKey, tz);
    return Response.json({ connected: true, dateKey, tz, samples });
  } catch (e) {
    if (e instanceof HealthReauthRequiredError) {
      return Response.json({ connected: true, needsReconnect: true, dateKey, tz, samples: [] });
    }
    // Plain words for the athlete; the raw API error goes to the logs.
    const msg = healthErrorMessage(e);
    return Response.json({ error: msg }, { status: 502 });
  }
}
