import { after, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/session";
import { prisma } from "@/lib/db";
import { backfillStress, loadStressHistory } from "@/lib/stressServer";

export const maxDuration = 60;

/// Past days worked out per visit; each is a full day of readings from Google.
const BACKFILL_PER_VISIT = 4;

/// Daily stress for the last 7 or 30 days. Recent days that haven't been
/// worked out yet are filled in after the response; `filling` tells the page
/// to look again in a moment.
export async function GET(req: NextRequest) {
  const userId = await requireAuth();
  const days = req.nextUrl.searchParams.get("days") === "30" ? 30 : 7;
  const [history, account] = await Promise.all([
    loadStressHistory(userId, days),
    prisma.healthAccount.findUnique({ where: { userId }, select: { id: true } }),
  ]);
  const fill = account ? history.missing.slice(0, BACKFILL_PER_VISIT) : [];
  if (fill.length > 0) after(() => backfillStress(userId, fill));
  return Response.json({ days: history.days, filling: fill.length > 0 });
}
