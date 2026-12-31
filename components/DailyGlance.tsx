"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { type NutritionResponse, RATING_COLOR } from "@/components/FuelDetail";
import { MACRO, MACRO_TO } from "@/lib/macroColor";

export type RecoveryGlance = {
  score: number;
  color: string;
  label: string; // e.g. "Moderate"
  sub: string; // e.g. "Train as planned"
  sleepLabel: string | null; // last night's only
  /// Set when last night has no sleep: which night the score used instead.
  sleepNote: string | null;
  drivers: string[];
};
export type ActivityGlance = {
  pct: number; // composite goal completion 0–100
  color: string;
  moveCal: number;
  rows: { label: string; value: number; goal: number; unit: string; color: string; done: boolean }[];
};

const ACTIVITY_RING = "#38bdf8";

/// One reading: a small ring with its number, and beside it what it is and
/// what it means. Opens its page.
function Gauge({
  href,
  ariaLabel,
  pct,
  color,
  center,
  label,
  note,
  noteColor,
  caveat,
}: {
  href: string;
  ariaLabel: string;
  pct: number;
  color: string;
  center: string;
  label: string;
  note?: string;
  noteColor?: string;
  caveat?: string | null;
}) {
  const r = 20;
  const circ = 2 * Math.PI * r;
  const lit = (Math.max(0, Math.min(100, pct)) / 100) * circ;
  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      className="flex items-center gap-2 min-w-0 active:opacity-70"
    >
      <span className="relative block shrink-0" style={{ width: 46, height: 46 }}>
        <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden>
          <circle cx="23" cy="23" r={r} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="4" />
          {lit > 0 && (
            <circle
              cx="23"
              cy="23"
              r={r}
              fill="none"
              stroke={color}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={`${lit} ${circ - lit}`}
              transform="rotate(-90 23 23)"
            />
          )}
        </svg>
        <span
          className="absolute inset-0 flex items-center justify-center text-[13px] font-bold tabular-nums"
          style={{ fontFamily: "var(--font-geist-mono)", letterSpacing: "-0.04em" }}
        >
          {center}
        </span>
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold leading-tight">{label}</span>
        {note && (
          <span className="block text-[12px] leading-tight mt-0.5" style={{ color: noteColor ?? "var(--fg-muted)" }}>
            {note}
          </span>
        )}
        {caveat && (
          <span className="block text-[11px] leading-tight mt-0.5" style={{ color: "var(--fg-muted)" }}>
            {caveat}
          </span>
        )}
      </span>
    </Link>
  );
}

/// The day's readings under today's workout: recovery, then activity and
/// macros once there's something in them. A ring sitting at 0% says nothing,
/// so it isn't drawn. Recovery and activity come server-side as props; fuel is
/// fetched client-side from the shared endpoint.
export default function DailyGlance({
  recovery,
  activity,
}: {
  recovery: RecoveryGlance | null;
  activity: ActivityGlance | null;
}) {
  const [fuel, setFuel] = useState<NutritionResponse | null>(null);

  // Stale-while-revalidate: paint the last cached Fuel value instantly (the
  // live call is slow, so re-fetching on every page open made this ring
  // lag/pop-in), then refresh in the background. The cache read is deferred
  // to a microtask so it isn't a synchronous in-effect setState (and so
  // SSR/first paint stays consistent — no hydration flash).
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        // Only today's snapshot: yesterday's "logged" would flash a ring
        // in this morning and then pull it out when the fetch lands.
        const raw = localStorage.getItem("fuelGlanceCache");
        const cached = raw
          ? (JSON.parse(raw) as { day?: string; data?: NutritionResponse })
          : null;
        if (cached?.day === new Date().toDateString() && cached.data) {
          setFuel(cached.data);
        }
      } catch {}
    });
    fetch("/api/health/nutrition", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: NutritionResponse | null) => {
        if (!active) return;
        if (d) {
          setFuel(d);
          try {
            localStorage.setItem(
              "fuelGlanceCache",
              JSON.stringify({ day: new Date().toDateString(), data: d }),
            );
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const fuelLogged =
    !!fuel &&
    fuel.connected &&
    !fuel.needsReconnect &&
    !fuel.needsNutritionScope &&
    !fuel.needsProfile &&
    fuel.loggedToday;
  // Mid-day the ring is how much of the targets are in, with the calories
  // still to eat beside it; once the day closes it's the grade.
  const left =
    fuel?.targets && fuel.intake
      ? Math.max(0, Math.round(fuel.targets.calorieTargetKcal - fuel.intake.kcal))
      : null;
  const macros = !fuelLogged
    ? null
    : fuel.partial && fuel.progress
      ? {
          pct: fuel.progress.pct,
          center: `${fuel.progress.pct}%`,
          note: left != null ? `${left.toLocaleString()} cal left` : "so far",
          noteColor: MACRO_TO,
        }
      : fuel.score
        ? {
            pct: fuel.score.score,
            center: String(fuel.score.score),
            note: fuel.score.rating.charAt(0).toUpperCase() + fuel.score.rating.slice(1),
            noteColor: RATING_COLOR[fuel.score.rating],
          }
        : null;
  const moved = activity && activity.pct > 0 ? activity : null;

  if (!recovery && !moved && !macros) return null;
  return (
    <div
      className="mt-4 pt-3.5 flex flex-wrap gap-x-5 gap-y-3"
      style={{ borderTop: "1px solid var(--border-strong)" }}
    >
      {recovery && (
        <Gauge
          href="/recovery"
          ariaLabel={`Recovery ${recovery.score}, ${recovery.label}.${recovery.sleepNote ? ` ${recovery.sleepNote}.` : ""} Open recovery`}
          pct={recovery.score}
          color={recovery.color}
          center={String(recovery.score)}
          label="Recovery"
          note={recovery.label}
          noteColor={recovery.color}
          caveat={recovery.sleepNote}
        />
      )}
      {moved && (
        <Gauge
          href="/activity"
          ariaLabel={`Activity ${moved.pct}%. Open activity`}
          pct={moved.pct}
          color={ACTIVITY_RING}
          center={`${moved.pct}%`}
          label="Activity"
          note={`${moved.moveCal.toLocaleString()} cal`}
        />
      )}
      {macros && (
        <Gauge
          href="/fuel"
          ariaLabel={`Macros ${macros.center}. Open Fuel`}
          pct={macros.pct}
          color={MACRO}
          center={macros.center}
          label="Macros"
          note={macros.note}
          noteColor={macros.noteColor}
        />
      )}
    </div>
  );
}
