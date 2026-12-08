import { requireAuth } from "@/lib/session";
import { loadSessionPace } from "@/lib/sessionPaceServer";

/// The athlete's set-to-set pace and lead-in, for the coach's plan-length
/// estimate and the live header's time left (lib/sessionPace.ts).
export async function GET() {
  const userId = await requireAuth();
  return Response.json(await loadSessionPace(userId));
}
