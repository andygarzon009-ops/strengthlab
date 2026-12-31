"use client";

import { useState } from "react";
import Link from "next/link";

export default function HistoryCalendar({
  workoutDates,
  deloadDates = [],
  workoutIdByDate,
  earliestYear,
  todayKey,
}: {
  /// One date key per session, so a two-session day appears twice.
  workoutDates: string[];
  /// Days trained as a deload — shown in deload blue.
  deloadDates?: string[];
  workoutIdByDate?: Record<string, string>;
  earliestYear: number;
  /// Today in the athlete's timezone ("2026-12-31").
  todayKey: string;
}) {
  const dateSet = new Set(workoutDates);
  const deloadSet = new Set(deloadDates);
  const [thisYear, monthNumber] = todayKey.split("-").map(Number);
  const thisMonth = monthNumber - 1;
  const [viewYear, setViewYear] = useState(thisYear);
  const [viewMonth, setViewMonth] = useState(thisMonth);

  const fmtYMD = (y: number, m: number, d: number) =>
    `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const startOffset = firstOfMonth.getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const monthLabel = firstOfMonth.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const maxYear = thisYear;
  const minYear = Math.min(earliestYear, maxYear - 5);
  const years: number[] = [];
  for (let y = maxYear; y >= minYear; y--) years.push(y);

  const atMax =
    viewYear > maxYear ||
    (viewYear === maxYear && viewMonth >= thisMonth);

  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  // Sessions and the days they fell on are different numbers: 22 sessions can
  // sit on 17 days. This used to count the days and call them sessions.
  const viewPrefix = fmtYMD(viewYear, viewMonth, 1).slice(0, 8);
  const inView = workoutDates.filter((k) => k.startsWith(viewPrefix));
  const sessionsInView = inView.length;
  const daysInView = new Set(inView).size;

  return (
    <div className="card p-5 mb-4">
      <div className="mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="px-2 py-1 rounded-md text-[14px] shrink-0"
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
            }}
          >
            ‹
          </button>
          <p className="font-semibold text-[14px] tracking-tight truncate">
            {monthLabel}
          </p>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            disabled={atMax}
            className="px-2 py-1 rounded-md text-[14px] disabled:opacity-30 shrink-0"
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
            }}
          >
            ›
          </button>
          <select
            value={viewYear}
            onChange={(e) => setViewYear(parseInt(e.target.value))}
            className="text-[11px] rounded-md px-1.5 py-1 nums ml-1"
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
              color: "var(--fg)",
              fontFamily: "var(--font-geist-mono)",
            }}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <p
          className="text-[13px] nums mt-2"
          style={{
            color: "var(--fg-muted)",
            fontFamily: "var(--font-geist-mono)",
          }}
        >
          {sessionsInView} {sessionsInView === 1 ? "session" : "sessions"}
          {daysInView !== sessionsInView
            ? ` on ${daysInView} ${daysInView === 1 ? "day" : "days"}`
            : ""}
        </p>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <div
            key={i}
            className="text-[10px] pb-2"
            style={{ color: "var(--fg-dim)" }}
          >
            {d}
          </div>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <div key={`e-${i}`} />;
          const key = fmtYMD(viewYear, viewMonth, d);
          const hasWorkout = dateSet.has(key);
          const isDeload = hasWorkout && deloadSet.has(key);
          const isToday = key === todayKey;
          const workoutId = workoutIdByDate?.[key];
          const cellClass =
            "aspect-square flex items-center justify-center rounded-md text-[12px] nums transition-transform active:scale-95";
          const cellStyle = {
            fontFamily: "var(--font-geist-mono)",
            background: isDeload
              ? "#60a5fa"
              : hasWorkout
              ? "var(--accent)"
              : isToday
                ? "var(--bg-elevated)"
                : "transparent",
            color: hasWorkout
              ? "#0a0a0a"
              : isToday
                ? "var(--fg)"
                : "var(--fg-dim)",
            fontWeight: hasWorkout || isToday ? 600 : 400,
            border:
              isToday && !hasWorkout
                ? "1px solid var(--border-strong)"
                : "none",
          } as const;
          if (hasWorkout && workoutId) {
            return (
              <Link
                key={key}
                href={`/workout/${workoutId}`}
                className={cellClass}
                style={cellStyle}
                aria-label={`Open workout on ${key}`}
              >
                {d}
              </Link>
            );
          }
          return (
            <div key={key} className={cellClass} style={cellStyle}>
              {d}
            </div>
          );
        })}
      </div>
    </div>
  );
}
