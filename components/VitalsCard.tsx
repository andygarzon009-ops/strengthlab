"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import StressBars, { LEVEL_COLOR, LEVEL_LABEL, stressColumns } from "@/components/StressBars";
import { levelOf } from "@/lib/stress";
import { useStress, type StressState } from "@/lib/useStress";

export type HeartFacts = {
  resting: number | null;
  /// Against last week; negative is fitter.
  restingDelta: number | null;
  last: { avg: number | null; max: number | null; when: string } | null;
};

const MONO = { fontFamily: "var(--font-geist-mono)" };
const HEART =
  "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";

/// Stress right now with the day so far, then heart rate in one line. The only
/// place on the feed that talks about either.
export default function VitalsCard({ heart }: { heart: HeartFacts }) {
  const stress = useStress();
  return (
    <section aria-label="Stress and heart rate" className="card mb-3">
      <Link
        href={stress.status === "reconnect" ? "/health" : "/stress"}
        className="block px-4 pt-3.5 pb-3.5 active:opacity-70"
      >
        <span className="flex items-center justify-between">
          <span className="text-[15px] font-bold">Stress</span>
          <ChevronRight size={16} strokeWidth={2.4} style={{ color: "var(--fg-dim)" }} aria-hidden />
        </span>
        <StressRow state={stress} />
      </Link>
      <Link
        href="/heart-rate"
        className="flex items-center gap-2.5 px-4 py-3 text-[13px] active:opacity-70"
        style={{ borderTop: "1px solid var(--border)", color: "var(--fg-muted)" }}
      >
        <svg className="heartbeat shrink-0" width="15" height="15" viewBox="0 0 24 24" fill="#ef4444" aria-hidden>
          <path d={HEART} />
        </svg>
        <span className="min-w-0 flex-1 flex flex-wrap gap-x-4 gap-y-0.5">
          {heart.resting != null && (
            <span className="whitespace-nowrap">
              Resting <Num>{heart.resting}</Num>
              {heart.restingDelta ? (
                <span className="nums" style={MONO}>
                  {" "}
                  {heart.restingDelta < 0 ? "↓" : "↑"}
                  {Math.abs(heart.restingDelta)}
                </span>
              ) : null}
            </span>
          )}
          {heart.last && (
            <span className="whitespace-nowrap">
              Last session{" "}
              {heart.last.avg != null && (
                <>
                  <Num>{heart.last.avg}</Num> avg{" "}
                </>
              )}
              {heart.last.max != null && (
                <>
                  <Num>{heart.last.max}</Num> max
                </>
              )}
              , {heart.last.when}
            </span>
          )}
          {heart.resting == null && !heart.last && <span>Heart rate</span>}
        </span>
        <ChevronRight size={16} strokeWidth={2.4} className="shrink-0" style={{ color: "var(--fg-dim)" }} aria-hidden />
      </Link>
    </section>
  );
}

function Num({ children }: { children: React.ReactNode }) {
  return (
    <b className="nums" style={{ ...MONO, color: "var(--fg)" }}>
      {children}
    </b>
  );
}

/// Same height whatever it's showing, so the feed below doesn't jump when the
/// reading arrives.
function StressRow({ state }: { state: StressState }) {
  if (state.status !== "ready") {
    const text = {
      loading: "Reading your day…",
      error: "Couldn't reach Google Health. It'll be back shortly.",
      disconnected: "Connect your watch to see stress.",
      reconnect: "Your Fitbit connection expired. Tap to reconnect.",
    }[state.status];
    return (
      <span className="flex items-center min-h-[60px] mt-1 text-[13px]" style={{ color: "var(--fg-muted)" }}>
        {text}
      </span>
    );
  }

  const { day } = state;
  const now = day.summary?.now ?? null;
  const level = now ? levelOf(now.score) : null;
  const at = now
    ? new Date(now.t).toLocaleTimeString("en-US", {
        timeZone: day.tz,
        hour: "numeric",
        minute: "2-digit",
      })
    : null;
  return (
    <span className="flex items-end gap-4 min-h-[60px] mt-1">
      <span className="shrink-0 w-[92px]">
        <span
          className="block text-[34px] font-semibold leading-none nums"
          style={{ ...MONO, letterSpacing: "-0.05em" }}
        >
          {now ? now.score.toFixed(1) : "–"}
          <span className="text-[16px]" style={{ color: "var(--fg-dim)" }}>/3</span>
        </span>
        <span className="flex items-center gap-1.5 mt-1.5 text-[13px]" style={{ color: "var(--fg-muted)" }}>
          {level ? (
            <>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: LEVEL_COLOR[level] }} aria-hidden />
              <span className="whitespace-nowrap">
                <span style={{ color: "var(--fg)" }}>{LEVEL_LABEL[level]}</span> {at}
              </span>
            </>
          ) : (
            <span>No reading</span>
          )}
        </span>
      </span>
      <span className="block flex-1 min-w-0 h-[52px]" style={{ borderBottom: "1px solid var(--border-strong)" }}>
        <StressBars
          columns={stressColumns(day.buckets, day.range, 48)}
          label={
            day.summary?.avg != null
              ? `Stress today: average ${day.summary.avg.toFixed(1)} of 3`
              : "No stress readings yet today"
          }
        />
      </span>
    </span>
  );
}
