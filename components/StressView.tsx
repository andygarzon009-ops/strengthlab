"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ChartScrubTrack from "@/components/ChartScrubTrack";
import StressBars, {
  LEVEL_COLOR,
  LEVEL_LABEL,
  stressColumns,
  type StressColumn,
} from "@/components/StressBars";
import { levelOf, type StressLevel, type StressSummary } from "@/lib/stress";
import type { StressDayData, StressHistoryDay } from "@/lib/stressServer";
import { useStress } from "@/lib/useStress";

const MONO = { fontFamily: "var(--font-geist-mono)" };
const LEVELS: StressLevel[] = ["low", "medium", "high"];
const WHY: Record<NonNullable<StressColumn["why"]>, string> = {
  active: "Moving or training, not scored",
  sleep: "Asleep, not scored",
  none: "No readings",
  ahead: "Still to come",
};

function fmtMin(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function clock(ms: number, tz: string): string {
  return new Date(ms).toLocaleTimeString("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function StressView() {
  const state = useStress();

  return (
    <div>
      {state.status === "ready" ? (
        state.day.summary?.avg != null ? (
          <Today day={state.day} summary={state.day.summary} />
        ) : (
          <Message title="No readings yet today">
            Stress shows up once your watch has synced some time awake and still.
          </Message>
        )
      ) : state.status === "loading" ? (
        <div className="card animate-pulse mb-4" style={{ height: 420 }} />
      ) : state.status === "disconnected" ? (
        <Message title="Connect your watch" href="/health" action="Connect Fitbit">
          Stress is worked out from the heart rate your Fitbit sends to Google Health.
        </Message>
      ) : state.status === "reconnect" ? (
        <Message title="Reconnect to see today">
          Your Google Health connection expired, so there&apos;s no new heart rate to read.
        </Message>
      ) : (
        <Message title="Couldn't reach Google Health">
          This page tries again every few minutes.
        </Message>
      )}

      {state.status !== "disconnected" && <History />}

      <section className="text-[13px] leading-relaxed mb-8" style={{ color: "var(--fg-muted)" }}>
        <h2 className="text-[15px] font-bold mb-1" style={{ color: "var(--fg)" }}>
          How this is worked out
        </h2>
        <p>
          Daytime stress is estimated from heart rate: how far it sits above your
          calm level while you aren&apos;t moving. Google Health provides HRV only
          overnight, so last night&apos;s HRV nudges the day&apos;s score but
          can&apos;t track it live. Workouts, walking and sleep are left out.
        </p>
        <p className="mt-2">
          Caffeine, heat, illness and a big meal raise heart rate too. This is a
          guide to your day, not a medical reading.
        </p>
      </section>
    </div>
  );
}

function Message({
  title,
  href,
  action,
  children,
}: {
  title: string;
  href?: string;
  action?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card px-5 py-8 text-center mb-4">
      <h2 className="text-[16px] font-bold">{title}</h2>
      <p className="text-[14px] mt-1.5 leading-snug" style={{ color: "var(--fg-muted)" }}>
        {children}
      </p>
      {href && (
        <Link href={href} className="btn-accent inline-block mt-4 px-5 py-2.5 rounded-xl text-[14px]">
          {action}
        </Link>
      )}
    </section>
  );
}

const COLUMNS = 96; // 15 minutes each
/// Room for the level names on the left of the plot, as a share of its width.
const GUTTER = 0.13;

function Today({ day, summary }: { day: StressDayData; summary: StressSummary }) {
  const columns = stressColumns(day.buckets, day.range, COLUMNS);
  const now = summary.now;
  const level = now ? levelOf(now.score) : null;
  const total = summary.lowMin + summary.mediumMin + summary.highMin;
  const minutes: Record<StressLevel, number> = {
    low: summary.lowMin,
    medium: summary.mediumMin,
    high: summary.highMin,
  };

  return (
    <section className="card p-4 mb-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[13px]" style={{ color: "var(--fg-muted)" }}>
            {now ? `Latest, ${clock(now.t, day.tz)}` : "Average today"}
          </p>
          <p className="text-[52px] font-semibold leading-none nums mt-1" style={{ ...MONO, letterSpacing: "-0.05em" }}>
            {(now?.score ?? summary.avg ?? 0).toFixed(1)}
            <span className="text-[20px]" style={{ color: "var(--fg-dim)" }}>/3</span>
          </p>
          {level && (
            <p className="flex items-center gap-1.5 text-[15px] font-semibold mt-2">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: LEVEL_COLOR[level] }} aria-hidden />
              {LEVEL_LABEL[level]}
            </p>
          )}
        </div>
        {summary.peak && (
          <div className="text-right">
            <p className="text-[13px]" style={{ color: "var(--fg-muted)" }}>Today&apos;s peak</p>
            <p className="text-[24px] font-semibold leading-none nums mt-1.5" style={MONO}>
              {summary.peak.score.toFixed(1)}
            </p>
            <p className="text-[13px] mt-1.5" style={{ color: "var(--fg-muted)" }}>
              {clock(summary.peak.t, day.tz)}
            </p>
          </div>
        )}
      </div>

      <div className="mt-5">
        <ChartScrubTrack
          xFracs={columns.map((_, i) => (i + 0.5) / COLUMNS)}
          padLeft={GUTTER}
          padRight={0}
          hint={
            <p className="text-[13px]" style={{ color: "var(--fg-muted)" }}>
              Through the day. Hold and drag to read a time.
            </p>
          }
          readout={(i) => {
            const c = columns[i];
            return (
              <p className="text-[13px]">
                <b className="nums" style={MONO}>{clock(c.start, day.tz)}</b>{" "}
                <span style={{ color: "var(--fg-muted)" }}>
                  {c.score != null
                    ? `${c.score.toFixed(1)}, ${LEVEL_LABEL[levelOf(c.score)].toLowerCase()}`
                    : WHY[c.why ?? "none"]}
                </span>
              </p>
            );
          }}
        >
          {(active) => (
            <div className="relative h-[150px]">
              {LEVELS.map((l, i) => (
                <span
                  key={l}
                  className="absolute left-0 text-[12px] leading-none"
                  // Centred on its band: low is the bottom third.
                  style={{ bottom: `calc(${((i + 0.5) / 3) * 100}% - 6px)`, color: "var(--fg-muted)" }}
                >
                  {l === "medium" ? "Med" : LEVEL_LABEL[l]}
                </span>
              ))}
              <div
                className="absolute top-0 bottom-0 right-0"
                style={{ left: `${GUTTER * 100}%`, borderBottom: "1px solid var(--border-strong)" }}
              >
                <StressBars
                  columns={columns}
                  grid
                  active={active}
                  label={`Stress through the day. Peak ${summary.peak?.score.toFixed(1)} of 3${
                    summary.peak ? ` at ${clock(summary.peak.t, day.tz)}` : ""
                  }.`}
                />
              </div>
            </div>
          )}
        </ChartScrubTrack>
        <div
          className="flex justify-between text-[12px] mt-1.5"
          style={{ paddingLeft: `${GUTTER * 100}%`, color: "var(--fg-muted)" }}
          aria-hidden
        >
          {["12 AM", "6 AM", "12 PM", "6 PM", "12 AM"].map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
        <p className="flex items-center gap-1.5 text-[12px] mt-2" style={{ color: "var(--fg-muted)" }}>
          <span className="w-2.5 h-1.5" style={{ background: "#3f3f46" }} aria-hidden />
          Asleep, moving or training: not scored
        </p>
      </div>

      <h2 className="text-[15px] font-bold mt-5">Time at each level</h2>
      <div className="flex h-2.5 gap-[2px] mt-3 rounded-full overflow-hidden" aria-hidden>
        {LEVELS.map((l) =>
          minutes[l] > 0 ? (
            <span key={l} style={{ flexGrow: minutes[l], background: LEVEL_COLOR[l] }} />
          ) : null,
        )}
      </div>
      <dl className="grid grid-cols-3 gap-3 mt-3">
        {LEVELS.map((l) => (
          <div key={l}>
            <dt className="flex items-center gap-1.5 text-[13px]" style={{ color: "var(--fg-muted)" }}>
              <span className="w-2 h-2 rounded-full" style={{ background: LEVEL_COLOR[l] }} aria-hidden />
              {LEVEL_LABEL[l]}
            </dt>
            <dd className="text-[18px] font-semibold nums mt-0.5" style={MONO}>
              {fmtMin(minutes[l])}
              <span className="text-[12px] font-normal ml-1.5" style={{ color: "var(--fg-muted)" }}>
                {total ? Math.round((minutes[l] / total) * 100) : 0}%
              </span>
            </dd>
          </div>
        ))}
      </dl>

      {day.spikes.length > 0 && (
        <>
          <h2 className="text-[15px] font-bold mt-5">Spikes</h2>
          <ul className="mt-1">
            {day.spikes.map((s) => (
              <li key={s.start} className="flex items-baseline justify-between gap-3 py-1.5 text-[14px]">
                <span className="nums" style={MONO}>{clock(s.start, day.tz)}</span>
                <span style={{ color: "var(--fg-muted)" }}>
                  {fmtMin((s.end - s.start) / 60_000)} near {s.bpm} bpm
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function dayLabel(key: string, opts: Intl.DateTimeFormatOptions): string {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
}

function History() {
  const [span, setSpan] = useState<7 | 30>(7);
  const [loaded, setLoaded] = useState<{ span: 7 | 30; days: StressHistoryDay[] } | null>(null);
  const [filling, setFilling] = useState(false);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Past days are worked out a few at a time after each request, so keep
    // looking while there are more, up to the two weeks that can be filled.
    const load = async (triesLeft: number) => {
      try {
        const res = await fetch(`/api/health/stress/history?days=${span}`, { cache: "no-store" });
        if (!active) return;
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { days: StressHistoryDay[]; filling: boolean };
        if (!active) return;
        setLoaded({ span, days: body.days });
        const more = body.filling && triesLeft > 0;
        setFilling(more);
        if (more) timer = setTimeout(() => void load(triesLeft - 1), 15_000);
      } catch {
        if (active) {
          setFilling(false);
          setLoaded((prev) => prev ?? { span, days: [] });
        }
      }
    };
    void load(4);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [span]);

  const days = loaded?.days ?? [];
  const known = days.filter((d): d is StressHistoryDay & { avg: number } => d.avg != null);
  const avg = known.length ? known.reduce((s, d) => s + d.avg, 0) / known.length : null;
  const n = Math.max(1, days.length);

  return (
    <section className="card p-4 mb-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-bold">History</h2>
        <div className="flex gap-1 p-0.5 rounded-lg" style={{ background: "var(--bg-elevated)" }}>
          {([7, 30] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpan(s)}
              aria-pressed={span === s}
              className="px-3 min-h-8 rounded-md text-[13px] font-semibold"
              style={{
                background: span === s ? "var(--border-strong)" : "transparent",
                color: span === s ? "var(--fg)" : "var(--fg-muted)",
              }}
            >
              {s} days
            </button>
          ))}
        </div>
      </div>

      {loaded === null ? (
        <div className="h-[170px] mt-3 rounded-xl animate-pulse" style={{ background: "var(--bg-elevated)" }} />
      ) : known.length === 0 ? (
        <p className="text-[14px] py-8 text-center" style={{ color: "var(--fg-muted)" }}>
          {filling ? "Working out your last few days…" : "Your daily averages will build up here."}
        </p>
      ) : (
        <div className="mt-3">
          <ChartScrubTrack
            xFracs={days.map((_, i) => (i + 0.5) / n)}
            padLeft={0}
            padRight={0}
            hint={
              <p className="text-[13px]" style={{ color: "var(--fg-muted)" }}>
                Daily average{" "}
                <b className="nums" style={{ ...MONO, color: "var(--fg)" }}>{avg!.toFixed(1)}</b>
                {filling ? ". Filling in earlier days…" : ""}
              </p>
            }
            readout={(i) => {
              const d = days[i];
              return (
                <p className="text-[13px]">
                  <b>{dayLabel(d.dateKey, { weekday: "short", month: "short", day: "numeric" })}</b>{" "}
                  <span className="nums" style={{ color: "var(--fg-muted)" }}>
                    {d.avg == null
                      ? "no readings"
                      : `average ${d.avg.toFixed(1)}, peak ${d.peak?.toFixed(1)}, ${fmtMin(d.highMin)} high`}
                  </span>
                </p>
              );
            }}
          >
            {(active) => (
              <div className="h-[110px]" style={{ borderBottom: "1px solid var(--border-strong)" }}>
                <StressBars
                  columns={days.map((d) => ({
                    start: 0,
                    end: 0,
                    score: d.avg,
                    why: d.avg == null ? "none" : null,
                  }))}
                  grid
                  active={active}
                  label={`Average stress per day: ${known
                    .map((d) => `${dayLabel(d.dateKey, { month: "short", day: "numeric" })} ${d.avg.toFixed(1)}`)
                    .join(", ")}`}
                />
              </div>
            )}
          </ChartScrubTrack>
          <div className="flex text-[12px] mt-1.5" style={{ color: "var(--fg-muted)" }} aria-hidden>
            {days.length <= 7 ? (
              days.map((d) => (
                <span key={d.dateKey} className="flex-1 text-center">
                  {dayLabel(d.dateKey, { weekday: "short" })}
                </span>
              ))
            ) : (
              <>
                <span className="flex-1">{dayLabel(days[0].dateKey, { month: "short", day: "numeric" })}</span>
                <span>Today</span>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
