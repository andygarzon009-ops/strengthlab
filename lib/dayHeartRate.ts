import "server-only";
import { unstable_cache } from "next/cache";
import { listHeartRateBetween } from "@/lib/googleHealth";
import { localDayRange } from "@/lib/localDay";

export type DaySample = { t: string; bpm: number };

/// Cache the (slow) Google Health pull per user+day for 2 minutes, so
/// reopening a page returns instantly instead of re-fetching every time, and
/// the heart-rate chart and the stress score share one pull. The key is
/// [userId, startISO, endISO], stable for the day, so within the window every
/// request hits the cache; "until now" is worked out inside at run time.
const cachedSamples = unstable_cache(
  async (userId: string, startISO: string, endISO: string): Promise<DaySample[]> => {
    const end = Date.parse(endISO) > Date.now() ? new Date().toISOString() : endISO;
    const samples = await listHeartRateBetween(userId, startISO, end);
    return samples.map((s) => ({ t: s.timestamp.toISOString(), bpm: s.bpm }));
  },
  ["daily-hr-v2"],
  { revalidate: 120 },
);

/// Every heart-rate reading of one local calendar day. Throws when Google
/// can't be reached or needs reconnecting.
export function loadDayHeartRate(userId: string, dateKey: string, tz: string): Promise<DaySample[]> {
  const { start, end } = localDayRange(dateKey, tz);
  return cachedSamples(userId, start.toISOString(), end.toISOString());
}
