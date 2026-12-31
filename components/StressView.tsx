"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RangeTabs, type Range } from "@/components/DailyHRChart";
import { LEVELS, StressRangeCard, StressTimeCard, clock } from "@/components/StressChart";
import { levelOf, type StressLevel, type StressSummary } from "@/lib/stress";
import { LEVEL_COLOR, LEVEL_LABEL, stressColor } from "@/lib/stressColor";
import type { StressDayData, StressHistoryDay } from "@/lib/stressServer";
import { useStress, type StressState } from "@/lib/useStress";

const MONO = { fontFamily: "var(--font-geist-mono)" };
const SPAN_DAYS = { W: 7, M: 30, Y: 365 };

function fmtMin(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export default function StressView() {
  const { state, refresh } = useStress();
  const [range, setRange] = useState<Range>("D");
  const [refreshing, setRefreshing] = useState(false);
  const past = range === "W" || range === "M" || range === "Y";
  const history = useHistory(past);

  const today = state.status === "ready" ? state.day : null;
  const summary = today?.summary?.avg != null ? today.summary : null;

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refresh(), past ? history.reload() : null]);
    setRefreshing(false);
  };

  if (state.status === "disconnected") {
    return (
      <>
        <Message title="Connect your watch" href="/health" action="Connect Fitbit">
          Stress is worked out from the heart rate your Fitbit sends to Google Health.
        </Message>
        <HowItWorks />
      </>
    );
  }

  let days: StressHistoryDay[] = [];
  if (past) days = withToday(history.days ?? [], today).slice(-SPAN_DAYS[range]);

  return (
    <div>
      {today && summary && <Hero day={today} summary={summary} />}

      <RangeTabs
        range={range}
        onRangeChange={setRange}
        loading={refreshing || (past ? history.days === null : state.status === "loading")}
        onRefresh={onRefresh}
      />

      {/* Keyed by range so a held reading doesn't carry over to another chart. */}
      {past ? (
        <>
          <StressRangeCard
            key={range}
            days={days}
            range={range}
            loading={history.days === null}
            filling={history.filling}
          />
          <Levels
            title="Time at each level"
            minutes={{
              low: sum(days, "lowMin"),
              medium: sum(days, "mediumMin"),
              high: sum(days, "highMin"),
            }}
          />
          <PastSpikes days={days} />
        </>
      ) : today && summary ? (
        <>
          <StressTimeCard key={range} day={today} summary={summary} range={range} loading={refreshing} />
          <Levels
            title="Time at each level today"
            minutes={{ low: summary.lowMin, medium: summary.mediumMin, high: summary.highMin }}
          />
          <Spikes day={today} />
        </>
      ) : (
        <NoToday status={state.status} />
      )}

      <HowItWorks />
    </div>
  );
}

const sum = (days: StressHistoryDay[], key: "lowMin" | "mediumMin" | "highMin" | "spikes") =>
  days.reduce((n, d) => n + d[key], 0);

/// Today is read live, so it's on the chart even before it has been saved.
function withToday(days: StressHistoryDay[], today: StressDayData | null): StressHistoryDay[] {
  const s = today?.summary;
  if (!today || s?.avg == null) return days;
  const live: StressHistoryDay = {
    dateKey: today.dateKey,
    avg: s.avg,
    peak: s.peak?.score ?? null,
    lowMin: s.lowMin,
    mediumMin: s.mediumMin,
    highMin: s.highMin,
    spikes: today.spikes.length,
  };
  return [...days.filter((d) => d.dateKey !== today.dateKey), live];
}

/// The last year of days, fetched the first time a past range is opened.
function useHistory(wanted: boolean) {
  const [days, setDays] = useState<StressHistoryDay[] | null>(null);
  const [filling, setFilling] = useState(false);

  /// Resolves to whether earlier days are still being worked out.
  const reload = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/health/stress/history", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { days: StressHistoryDay[]; filling: boolean };
      setDays(body.days);
      return body.filling;
    } catch {
      setDays((prev) => prev ?? []);
      return false;
    }
  }, []);

  // Past days are worked out a few at a time after each request, so keep
  // looking while there are more, up to the two weeks that can be filled.
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async (triesLeft: number) => {
      const more = (await reload()) && triesLeft > 0;
      if (!active) return;
      setFilling(more);
      if (more) timer = setTimeout(() => void load(triesLeft - 1), 15_000);
    };
    void load(4);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [wanted, reload]);

  return { days, filling, reload };
}

function NoToday({ status }: { status: StressState["status"] }) {
  if (status === "loading") return <div className="card animate-pulse mb-4" style={{ height: 380 }} />;
  if (status === "reconnect") {
    return (
      <Message title="Reconnect to see today">
        Your Google Health connection expired, so there&apos;s no new heart rate to read.
      </Message>
    );
  }
  if (status === "error") {
    return (
      <Message title="Couldn't reach Google Health">This page tries again every few minutes.</Message>
    );
  }
  return (
    <Message title="No readings yet today">
      Stress shows up once your watch has synced some time awake and still.
    </Message>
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

function Hero({ day, summary }: { day: StressDayData; summary: StressSummary }) {
  const now = summary.now;
  const score = now?.score ?? summary.avg ?? 0;
  return (
    <section className="flex items-end justify-between gap-4 mb-5 px-1">
      <div>
        <p className="text-[13px]" style={{ color: "var(--fg-muted)" }}>
          {now ? `Latest, ${clock(now.t, day.tz)}` : "Average today"}
        </p>
        <p className="text-[52px] font-semibold leading-none nums mt-1" style={{ ...MONO, letterSpacing: "-0.05em" }}>
          {score.toFixed(1)}
          <span className="text-[20px]" style={{ color: "var(--fg-dim)" }}>/3</span>
        </p>
        <p className="flex items-center gap-1.5 text-[15px] font-semibold mt-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: stressColor(score) }} aria-hidden />
          {LEVEL_LABEL[levelOf(score)]}
        </p>
      </div>
      {summary.peak && (
        <div className="text-right">
          <p className="text-[13px]" style={{ color: "var(--fg-muted)" }}>Today&apos;s peak</p>
          <p
            className="text-[24px] font-semibold leading-none nums mt-1.5"
            style={{ ...MONO, color: stressColor(summary.peak.score) }}
          >
            {summary.peak.score.toFixed(1)}
          </p>
          <p className="text-[13px] mt-1.5" style={{ color: "var(--fg-muted)" }}>
            {clock(summary.peak.t, day.tz)}
          </p>
        </div>
      )}
    </section>
  );
}

function Levels({ title, minutes }: { title: string; minutes: Record<StressLevel, number> }) {
  const total = minutes.low + minutes.medium + minutes.high;
  if (total === 0) return <div className="mb-4" />;
  return (
    <section className="card p-4 my-4">
      <h2 className="text-[15px] font-bold">{title}</h2>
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
            <dd className="text-[17px] font-semibold nums mt-0.5" style={MONO}>
              {fmtMin(minutes[l])}
              <span className="block text-[12px] font-normal" style={{ color: "var(--fg-muted)" }}>
                {Math.round((minutes[l] / total) * 100)}%
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Spikes({ day }: { day: StressDayData }) {
  return (
    <section className="card p-4 mb-6">
      <h2 className="text-[15px] font-bold">Spikes</h2>
      {day.spikes.length === 0 ? (
        <p className="text-[13px] mt-1" style={{ color: "var(--fg-muted)" }}>
          None today. A spike is ten minutes or more of high stress while still.
        </p>
      ) : (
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
      )}
    </section>
  );
}

function PastSpikes({ days }: { days: StressHistoryDay[] }) {
  if (!days.some((d) => d.avg != null)) return null;
  const total = sum(days, "spikes");
  const on = days.filter((d) => d.spikes > 0).length;
  return (
    <section className="card p-4 mb-6">
      <h2 className="text-[15px] font-bold">Spikes</h2>
      <p className="text-[13px] mt-1" style={{ color: "var(--fg-muted)" }}>
        {total === 0
          ? "None in this time."
          : `${total} spike${total === 1 ? "" : "s"} on ${on} day${on === 1 ? "" : "s"}.`}
      </p>
    </section>
  );
}

function HowItWorks() {
  return (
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
  );
}
