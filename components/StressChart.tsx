"use client";

import {
  CARD,
  RangeHeader,
  ScrubDot,
  ScrubbableChart,
  StaleHint,
  StatStrip,
  Trace,
  TraceDefs,
  TraceMarks,
  byWeek,
  curvePath,
  rangeDayLabel,
  rangeTicks,
} from "@/components/DailyHRChart";
import { BUCKET_MS, levelOf, type StressLevel, type StressSummary } from "@/lib/stress";
import { LEVEL_COLOR, LEVEL_LABEL, stressColor } from "@/lib/stressColor";
import type { StressDayData, StressHistoryDay } from "@/lib/stressServer";
import { zonedFormat } from "@/lib/zone";

// The Stress page's charts: the heart-rate page's frame, tabs and scrubbing,
// with a 0 to 3 scale painted green → yellow → orange → red.

// The heart-rate charts' box, which ScrubbableChart's cursor is lined up with.
const W = 320;
const H = 190;
const PAD_L = 8;
const PAD_R = 32;
const PAD_T = 14;
const PAD_B = 22;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;
const BASE = PAD_T + PLOT_H;
const HOUR_MS = 60 * 60_000;

const xFor = (frac: number) => PAD_L + frac * PLOT_W;
const yFor = (score: number) => PAD_T + PLOT_H * (1 - Math.max(0, Math.min(3, score)) / 3);
const one = (v: number) => v.toFixed(1);

export const LEVELS: StressLevel[] = ["low", "medium", "high"];

export function clock(ms: number, tz: string): string {
  return zonedFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
  }).format(ms);
}

/// Top of the plot is 3, the bottom 0, so a line changes colour as it climbs.
function StressGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} y1={PAD_T} x2={0} y2={BASE}>
      {[3, 2, 1, 0].map((s) => (
        <stop key={s} offset={`${((3 - s) / 3) * 100}%`} stopColor={stressColor(s)} />
      ))}
    </linearGradient>
  );
}

/// The three levels as faint bands, named in the right gutter.
function LevelFrame() {
  return (
    <>
      {LEVELS.map((l, i) => (
        <g key={l}>
          <rect
            x={PAD_L}
            y={yFor(i + 1)}
            width={PLOT_W}
            height={PLOT_H / 3}
            fill={LEVEL_COLOR[l]}
            opacity={0.05}
          />
          <line
            x1={PAD_L}
            x2={W - PAD_R}
            y1={yFor(i)}
            y2={yFor(i)}
            stroke={LEVEL_COLOR[l]}
            strokeWidth={0.6}
            strokeOpacity={0.35}
          />
          <text x={W - PAD_R + 5} y={yFor(i + 0.5) + 3} fontSize="9" fontWeight="600" fill={LEVEL_COLOR[l]}>
            {l === "medium" ? "Med" : LEVEL_LABEL[l]}
          </text>
        </g>
      ))}
    </>
  );
}

function XLabel({ frac, children }: { frac: number; children: string }) {
  return (
    <text
      x={xFor(frac).toFixed(2)}
      y={H - PAD_B + 15}
      fontSize="9"
      fill="var(--fg-muted)"
      textAnchor={frac === 0 ? "start" : frac === 1 ? "end" : "middle"}
    >
      {children}
    </text>
  );
}

const WHY = {
  active: "Moving or training",
  sleep: "Asleep",
  none: "No reading",
} as const;

type TimePoint = {
  label: string;
  xFrac: number;
  score: number | null;
  state: StressDayData["buckets"][number]["state"];
};

/// Stress through today, or through its last hour, in 5-minute steps.
export function StressTimeCard({
  day,
  summary,
  range,
  loading,
}: {
  day: StressDayData;
  summary: StressSummary;
  range: "H" | "D";
  loading: boolean;
}) {
  const lastBucket = day.buckets[day.buckets.length - 1];
  const end = range === "D" ? day.range.end : (lastBucket?.t ?? day.range.start) + BUCKET_MS;
  const start = range === "D" ? day.range.start : end - HOUR_MS;
  const span = end - start;
  const buckets = day.buckets.filter((b) => b.t >= start);
  const points: TimePoint[] = buckets.map((b) => ({
    label: clock(b.t, day.tz),
    xFrac: (b.t + BUCKET_MS / 2 - start) / span,
    score: b.score,
    state: b.state,
  }));
  const scored = points.filter((p): p is TimePoint & { score: number } => p.score != null);
  const avg = scored.length ? scored.reduce((a, p) => a + p.score, 0) / scored.length : null;
  const peak = scored.length ? Math.max(...scored.map((p) => p.score)) : null;
  const pts = scored.map((p) => ({ x: xFor(p.xFrac), y: yFor(p.score), bpm: p.score }));
  const step = (BUCKET_MS / span) * PLOT_W;
  const prefix = `stress-${range}`;
  const lastRead = day.buckets.findLast((b) => b.bpm != null);
  const ticks =
    range === "D"
      ? ["12am", "6am", "12pm", "6pm"].map((label, i) => ({ frac: i / 4, label }))
      : [0, 0.25, 0.5, 0.75, 1].map((frac) => ({ frac, label: clock(start + frac * span, day.tz) }));

  return (
    <div className="rounded-2xl p-4" style={CARD}>
      <RangeHeader
        label={range === "D" ? "Today" : "Last hour"}
        primary={avg != null ? one(avg) : null}
        unit="of 3 on average"
        empty="Nothing scored in this time"
        subtitle="Heart rate above your calm level, while still"
        loading={loading}
      />
      <ScrubbableChart
        points={points}
        describe={(p) =>
          p.score != null
            ? { value: one(p.score), unit: LEVEL_LABEL[levelOf(p.score)], color: stressColor(p.score) }
            : {
                value: p.state === "rest" ? WHY.none : WHY[p.state],
                unit: p.state === "active" || p.state === "sleep" ? "not scored" : "",
                color: "var(--fg-muted)",
              }
        }
      >
        {(marker) => (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width="100%"
            style={{ display: "block", overflow: "visible" }}
            role="img"
            aria-label={
              avg != null
                ? `Stress ${range === "D" ? "today" : "in the last hour"}: average ${one(avg)} of 3, peak ${one(peak!)}`
                : "No stress readings in this time"
            }
          >
            <TraceDefs
              prefix={prefix}
              gradient={<StressGradient id={`${prefix}Zone`} />}
              padT={PAD_T}
              plotH={PLOT_H}
              W={W}
            />
            <LevelFrame />
            {ticks.map((t) => (
              <XLabel key={t.frac} frac={t.frac}>
                {t.label}
              </XLabel>
            ))}
            {/* Time left out of the score sits as a grey bar on the floor, so
                a workout reads as left out rather than as calm. */}
            {points.map((p, i) =>
              p.state === "active" || p.state === "sleep" ? (
                <rect
                  key={i}
                  x={(xFor(p.xFrac) - step / 2).toFixed(2)}
                  y={BASE - 3}
                  width={(step + 0.1).toFixed(2)}
                  height={3}
                  fill="#52525b"
                />
              ) : null,
            )}
            {/* One missed reading is bridged; anything longer is a gap. */}
            <Trace pts={pts} prefix={prefix} hasZones fixedStroke={false} bottomY={BASE} gap={step * 2.5} />
            <TraceMarks
              pts={pts}
              color={stressColor}
              format={one}
              live={summary.now != null}
              x1={PAD_L}
              x2={W - PAD_R}
            />
            {marker?.score != null && <ScrubDot x={xFor(marker.xFrac)} y={yFor(marker.score)} />}
          </svg>
        )}
      </ScrubbableChart>
      <p className="flex items-center gap-1.5 text-[11px] mt-2 px-1" style={{ color: "var(--fg-muted)" }}>
        <span className="w-2.5 h-1 shrink-0" style={{ background: "#52525b" }} aria-hidden />
        Asleep, moving or training: not scored
      </p>
      {avg != null && peak != null && (
        <StatStrip
          items={[
            { label: "Average", text: one(avg), color: stressColor(avg) },
            { label: "Peak", text: one(peak), color: stressColor(peak) },
            {
              label: "Latest",
              text: summary.now ? one(summary.now.score) : "—",
              color: summary.now ? stressColor(summary.now.score) : undefined,
            },
          ]}
        />
      )}
      {lastRead && <StaleHint latestAt={new Date(lastRead.t + BUCKET_MS)} />}
    </div>
  );
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/// One point per week for the year view, one per day otherwise.
function rangePoints(days: StressHistoryDay[], range: "W" | "M" | "Y") {
  const groups: [string, StressHistoryDay[]][] =
    range === "Y" ? byWeek(days) : days.map((d) => [d.dateKey, [d]]);
  return groups.map(([dateKey, g], i) => {
    const avgs = g.flatMap((d) => (d.avg == null ? [] : [d.avg]));
    const peaks = g.flatMap((d) => (d.peak == null ? [] : [d.peak]));
    return {
      dateKey,
      label: rangeDayLabel(dateKey, range),
      xFrac: groups.length <= 1 ? 0.5 : i / (groups.length - 1),
      avg: avgs.length ? mean(avgs) : null,
      peak: peaks.length ? mean(peaks) : null,
    };
  });
}

/// Unbroken runs, so days off the wrist are a gap in the line.
function runs(values: ({ x: number; y: number } | null)[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [[]];
  for (const v of values) {
    if (v) out[out.length - 1].push(v);
    else if (out[out.length - 1].length) out.push([]);
  }
  return out.filter((r) => r.length > 0);
}

const PEAK_COLOR = "#71717a";
const SPAN_LABEL = { W: "Last 7 days", M: "Last 30 days", Y: "Last 12 months" };

/// Average and peak stress per day (per week on the year view).
export function StressRangeCard({
  days,
  range,
  loading,
  filling,
}: {
  days: StressHistoryDay[];
  range: "W" | "M" | "Y";
  loading: boolean;
  /// Earlier days are still being worked out.
  filling: boolean;
}) {
  const known = days.flatMap((d) => (d.avg == null ? [] : [d.avg]));
  const avg = known.length ? mean(known) : null;
  const peak = Math.max(0, ...days.map((d) => d.peak ?? 0));
  const points = rangePoints(days, range);
  const at = (key: "avg" | "peak") =>
    points.map((p) => (p[key] == null ? null : { x: xFor(p.xFrac), y: yFor(p[key]) }));
  const id = `stress-${range}Zone`;
  const every = range === "Y" ? "week" : "day";

  return (
    <div className="rounded-2xl p-4" style={CARD}>
      <RangeHeader
        label={SPAN_LABEL[range]}
        primary={avg != null ? one(avg) : null}
        unit="of 3 on average"
        empty={loading || filling ? "Working out your days…" : "No days recorded yet"}
        subtitle={
          known.length > 1
            ? `Average and peak stress each ${every}${filling ? ". Filling in earlier days…" : ""}`
            : "Each day you wear your watch adds a point here"
        }
        loading={loading}
      />
      <ScrubbableChart
        points={known.length ? points : []}
        hint={`Hold and drag to read a ${every}`}
        describe={(p) =>
          p.avg != null
            ? {
                value: one(p.avg),
                unit: p.peak != null ? `average, peak ${one(p.peak)}` : "average",
                color: stressColor(p.avg),
              }
            : { value: "No readings", unit: "", color: "var(--fg-muted)" }
        }
      >
        {(marker) => (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width="100%"
            style={{ display: "block", overflow: "visible" }}
            role="img"
            aria-label={
              avg != null
                ? `Stress, ${SPAN_LABEL[range].toLowerCase()}: average ${one(avg)} of 3, highest peak ${one(peak)}`
                : "No stress history yet"
            }
          >
            <TraceDefs
              prefix={`stress-${range}`}
              gradient={<StressGradient id={id} />}
              padT={PAD_T}
              plotH={PLOT_H}
              W={W}
            />
            <LevelFrame />
            {rangeTicks(points.map((p) => p.dateKey), range).map((t) => (
              <XLabel key={t.index} frac={points[t.index].xFrac}>
                {t.label}
              </XLabel>
            ))}
            {runs(at("peak")).map((r, i) => (
              <path
                key={`p${i}`}
                d={curvePath(r)}
                fill="none"
                stroke={PEAK_COLOR}
                strokeWidth={1.4}
                strokeLinecap="round"
              />
            ))}
            {runs(at("avg")).map((r, i) => (
              <g key={`a${i}`}>
                {r.length > 1 && (
                  <path
                    d={`${curvePath(r)} L${r[r.length - 1].x.toFixed(2)},${BASE} L${r[0].x.toFixed(2)},${BASE} Z`}
                    fill={`url(#${id})`}
                    mask={`url(#stress-${range}Mask)`}
                  />
                )}
                <path
                  d={curvePath(r)}
                  fill="none"
                  stroke={`url(#${id})`}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
              </g>
            ))}
            {points.map((p) => (
              <g key={p.dateKey}>
                {p.peak != null && (
                  <circle cx={xFor(p.xFrac).toFixed(2)} cy={yFor(p.peak).toFixed(2)} r={range === "W" ? 2.4 : 1.3} fill={PEAK_COLOR} />
                )}
                {p.avg != null && (
                  <circle
                    cx={xFor(p.xFrac).toFixed(2)}
                    cy={yFor(p.avg).toFixed(2)}
                    r={range === "W" ? 3.2 : 1.8}
                    fill={stressColor(p.avg)}
                    stroke="var(--bg-card)"
                    strokeWidth={0.8}
                  />
                )}
              </g>
            ))}
            {marker?.avg != null && <ScrubDot x={xFor(marker.xFrac)} y={yFor(marker.avg)} />}
          </svg>
        )}
      </ScrubbableChart>
      {avg != null && (
        <>
          <div className="flex items-center gap-3 text-[11px] mt-2 px-1" style={{ color: "var(--fg-muted)" }}>
            <span className="flex items-center gap-1.5">
              <span
                className="w-3 h-0.5 rounded"
                style={{ background: `linear-gradient(90deg, ${[0, 1, 2, 3].map(stressColor).join(", ")})` }}
              />
              Average
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 rounded" style={{ background: PEAK_COLOR }} />
              Peak
            </span>
          </div>
          <StatStrip
            items={[
              { label: "Average", text: one(avg), color: stressColor(avg) },
              { label: "Top peak", text: one(peak), color: stressColor(peak) },
              { label: "Days recorded", text: String(known.length) },
            ]}
          />
        </>
      )}
    </div>
  );
}
