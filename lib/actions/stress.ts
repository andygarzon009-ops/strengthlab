"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/session";

/// Opt in/out of stress-spike alerts.
export async function setStressAlerts(enabled: boolean) {
  const userId = await requireAuth();
  await prisma.stressAlertState.upsert({
    where: { userId },
    create: { userId, alertsEnabled: enabled },
    update: { alertsEnabled: enabled },
  });
  revalidatePath("/profile");
  revalidatePath("/stress");
}
