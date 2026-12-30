import Link from "next/link";
import { subDays } from "date-fns";
import { prisma } from "@/lib/db";
import { HIP_ROUTINE_HREF, hipRoutineStatus, wantsHipRoutine } from "@/lib/hipRoutine";
import { TEMPLATES } from "@/lib/mobilityLibrary";
import { routineDurationSec } from "@/lib/stretchRoutine";

// One slim row, only on days the hip routine is due. Gone once it's logged.
export default async function HipRoutineCard({ userId }: { userId: string }) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { coachPrompt: true, timezone: true },
  });
  if (!wantsHipRoutine(user?.coachPrompt)) return null;

  const sessions = await prisma.workout.findMany({
    where: { userId, type: "MOBILITY", date: { gte: subDays(new Date(), 30) } },
    select: { type: true, notes: true, date: true },
  });
  const { daysSince, due } = hipRoutineStatus(sessions, user?.timezone || "UTC");
  const routine = TEMPLATES.find((t) => t.slug === "hip-flexor-strength")?.routine;
  if (!due || !routine) return null;

  return (
    <Link
      href={HIP_ROUTINE_HREF}
      className="card p-4 my-3 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
    >
      <div className="min-w-0">
        <div className="text-[14px] font-semibold">{routine.title}</div>
        <div className="text-[12px] mt-0.5" style={{ color: "var(--fg-muted)" }}>
          {daysSince === null ? "None logged lately" : `${daysSince} days since your last one`}
          {" · "}
          {Math.round(routineDurationSec(routine) / 60)} min
        </div>
      </div>
      <span
        className="text-[12px] font-semibold shrink-0 rounded-lg px-3 py-1.5"
        style={{ background: "var(--accent)", color: "#0a0a0a" }}
      >
        Start
      </span>
    </Link>
  );
}
