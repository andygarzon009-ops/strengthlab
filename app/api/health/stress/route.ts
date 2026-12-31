import { after } from "next/server";
import { requireAuth } from "@/lib/session";
import { HealthReauthRequiredError, healthErrorMessage } from "@/lib/googleHealth";
import { checkStressAlert, loadStressDay, saveStressDay } from "@/lib/stressServer";

export const maxDuration = 60;

/// Today's stress so far, for the feed card and the /stress page. Once the
/// response is out, today's row is saved for the history and the last few
/// hours are checked for a spike worth an alert.
export async function GET() {
  const userId = await requireAuth();
  try {
    const day = await loadStressDay(userId);
    if (!day) return Response.json({ connected: false });
    after(async () => {
      await saveStressDay(userId, day);
      // Skip the check when nothing today has been a spike: it re-reads the
      // last hours from Google.
      if (day.spikes.length > 0) {
        await checkStressAlert(userId).catch(() => {});
      }
    });
    return Response.json({ connected: true, ...day });
  } catch (e) {
    if (e instanceof HealthReauthRequiredError) {
      return Response.json({ connected: true, needsReconnect: true });
    }
    return Response.json({ error: healthErrorMessage(e) }, { status: 502 });
  }
}
