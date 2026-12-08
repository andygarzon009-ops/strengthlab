import { prisma } from "@/lib/db";
import {
  DEFAULT_PACE,
  RAMP_SET_SEC,
  warmupBlockSec,
  type SessionPace,
  type WarmupItemLike,
} from "@/lib/sessionPace";

/// The athlete's own pace from their recent live strength sessions: the
/// average set-to-set gap across them, and the median lead-in (clock start
/// to first tick, less the warm-up block and ramp sets). Needs three usable
/// sessions; DEFAULT_PACE until then.
export async function loadSessionPace(userId: string): Promise<SessionPace> {
  const workouts = await prisma.workout.findMany({
    where: {
      userId,
      startedAt: { not: null },
      type: { in: ["WEIGHT_TRAINING", "CALISTHENICS"] },
      duration: { gt: 20 * 60 },
    },
    orderBy: { startedAt: "desc" },
    take: 12,
    select: {
      startedAt: true,
      warmup: true,
      exercises: {
        select: { order: true, sets: { select: { type: true, loggedAt: true } } },
      },
    },
  });

  let phaseSec = 0;
  let gapCount = 0;
  const leads: number[] = [];
  for (const w of workouts) {
    if (!w.startedAt) continue;
    let ramp = 0;
    const ticks: number[] = [];
    for (const ex of w.exercises) {
      for (const s of ex.sets) {
        if (s.type === "WARMUP") ramp++;
        else if (s.loggedAt) ticks.push(s.loggedAt.getTime());
      }
    }
    if (ticks.length < 5) continue;
    ticks.sort((a, b) => a - b);
    phaseSec += (ticks[ticks.length - 1] - ticks[0]) / 1000;
    gapCount += ticks.length - 1;
    const items = (w.warmup as { items?: WarmupItemLike[] } | null)?.items;
    const lead =
      (ticks[0] - w.startedAt.getTime()) / 1000 -
      warmupBlockSec(items) -
      ramp * RAMP_SET_SEC;
    leads.push(lead);
  }

  if (leads.length < 3 || gapCount === 0) return DEFAULT_PACE;
  leads.sort((a, b) => a - b);
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return {
    gapSec: Math.round(clamp(phaseSec / gapCount, 90, 300)),
    leadSec: Math.round(clamp(leads[Math.floor(leads.length / 2)], 120, 900)),
    personal: true,
  };
}
