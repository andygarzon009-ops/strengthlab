import { requireAuth } from "@/lib/session";
import BackButton from "@/components/BackButton";
import HealthReconnectBanner from "@/components/HealthReconnectBanner";
import StressAlertToggle from "@/components/StressAlertToggle";
import StressView from "@/components/StressView";
import { stressAlertsEnabled } from "@/lib/stressServer";

export const dynamic = "force-dynamic";

export default async function StressPage() {
  const userId = await requireAuth();
  const alerts = await stressAlertsEnabled(userId);

  return (
    <div className="max-w-lg mx-auto px-4 pt-8">
      <div className="flex items-center gap-3 mb-5">
        <BackButton href="/" alsoFrom={["/heart-rate", "/recovery", "/profile", "/notifications"]} ariaLabel="Back" />
        <h1 className="text-[22px] font-bold tracking-tight">Stress</h1>
      </div>

      <HealthReconnectBanner />
      <StressView />
      {alerts != null && (
        <div className="mb-8">
          <StressAlertToggle initialEnabled={alerts} />
        </div>
      )}
    </div>
  );
}
