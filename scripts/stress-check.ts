// Prints the stress score's workings for the last few days, from live data.
//
//   node --no-warnings --experimental-transform-types scripts/stress-check.ts \
//     [--days 3] [--formats] [--full] [--offsets]
//
// Runs the app's own code (lib/stressServer.ts, lib/googleHealth.ts), so what
// it prints is what the app would show. READ-ONLY, enforced rather than hoped:
// any SQL but SELECT is refused before it's sent, and the only request allowed
// out is a GET to Google Health. An expired token is therefore reported, never
// refreshed (a refresh would have to be saved); open the app to refresh it.
import * as nodeModule from "node:module";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { config } from "dotenv";
import pg from "pg";
import type { MovementPoint, StressBucket, TimeWindow } from "../lib/stress";

const ROOT = resolve(import.meta.dirname, "..");
config({ path: resolve(ROOT, ".env.local"), quiet: true });
config({ path: resolve(ROOT, ".env"), quiet: true });

// Refused here rather than with a server setting: connections go through a
// shared pooler, where a setting could outlive this script.
const runQuery = pg.Client.prototype.query as (...a: unknown[]) => unknown;
pg.Client.prototype.query = function (this: unknown, ...a: unknown[]) {
  const sql = typeof a[0] === "string" ? a[0] : ((a[0] as { text?: string })?.text ?? "");
  if (!/^\s*(SELECT|SHOW)\b/i.test(sql)) {
    const error = new Error(`Blocked by stress-check (read-only): ${sql.slice(0, 40)}`);
    const done = a.findLast((x) => typeof x === "function") as ((e: Error) => void) | undefined;
    if (!done) return Promise.reject(error);
    done(error);
    return undefined;
  }
  return runQuery.apply(this, a);
} as typeof pg.Client.prototype.query;

const stub = (code: string) => ({
  url: `data:text/javascript,${encodeURIComponent(code)}`,
  shortCircuit: true,
});
type Resolve = (spec: string, ctx: unknown) => unknown;
// In Node 24, but not yet in the installed @types/node.
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: { resolve: (spec: string, ctx: unknown, next: Resolve) => unknown }) => void;
};
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return stub("export {}");
    if (spec === "next/cache") return stub("export const unstable_cache = (fn) => fn;");
    if (spec === "@/app/generated/prisma") {
      return next(pathToFileURL(resolve(ROOT, "app/generated/prisma/index.js")).href, ctx);
    }
    if (spec.startsWith("@/")) {
      const base = resolve(ROOT, spec.slice(2));
      const file = [".ts", ".tsx", "/index.ts"].map((e) => base + e).find((f) => existsSync(f));
      if (file) return next(pathToFileURL(file).href, ctx);
    }
    return next(spec, ctx);
  },
});

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const days = Number(args[args.indexOf("--days") + 1]) || 3;

type Json = Record<string, unknown>;
const formats = new Map<string, { points: number; pages: number; first: Json }>();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = init?.method ?? "GET";
  if (url.hostname !== "health.googleapis.com" || method !== "GET") {
    throw new Error(`Blocked by stress-check (read-only): ${method} ${url.hostname}`);
  }
  const res = await realFetch(input, init);
  if (res.ok) {
    const type = url.pathname.split("/dataTypes/")[1]?.split("/")[0] ?? url.pathname;
    const points = ((await res.clone().json()) as { dataPoints?: Json[] }).dataPoints ?? [];
    const seen = formats.get(type);
    if (seen?.points) {
      seen.points += points.length;
      seen.pages++;
    } else {
      formats.set(type, { points: points.length, pages: 1, first: points[0] ?? {} });
    }
  }
  return res;
};

const MIN = 60_000;

async function main() {
  const { prisma } = await import("@/lib/db");
  // Prove the guard holds before relying on it. (Matches no row either way.)
  const blocked = await prisma.user
    .updateMany({ where: { id: "stress-check-no-such-user" }, data: { name: "x" } })
    .then(() => false, () => true);
  if (!blocked) throw new Error("The write guard isn't working; stopping.");

  // The owner's account; STRESS_USER_ID checks another.
  const user = await prisma.user.findFirst({
    where: process.env.STRESS_USER_ID
      ? { id: process.env.STRESS_USER_ID }
      : { name: "Andrés", healthAccount: { isNot: null } },
    select: { id: true, name: true, timezone: true, healthAccount: { select: { expiresAt: true } } },
  });
  if (!user?.healthAccount) throw new Error("No such account with Google Health connected.");
  const leftMin = Math.round((user.healthAccount.expiresAt.getTime() - Date.now()) / MIN);
  console.log(`${user.name}, ${user.timezone}. Read-only. Access token: ${leftMin} min left.`);
  if (leftMin < 2) {
    throw new Error("The stored access token has expired. Open the live app to refresh it, then run this again.");
  }

  const { formatDateKey } = await import("@/lib/dateFormat");
  const { shiftDateKey } = await import("@/lib/localDay");
  const { inspectStressDay } = await import("@/lib/stressServer");
  const { listDailyHrv, listRestingHeartRate, listSleep } = await import("@/lib/googleHealth");
  const tz = user.timezone || "UTC";
  const { zonedFormat } = await import("@/lib/zone");
  const clock = zonedFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format;
  const span = (w: TimeWindow) =>
    `${formatDateKey(new Date(w.start), tz).slice(5)} ${clock(w.start)}-${clock(w.end)}`;
  const list = (xs: string[]) => xs.join(", ") || "none";

  const today = formatDateKey(new Date(), tz);
  const from = new Date(Date.now() - 8 * 86_400_000).toISOString();
  const to = new Date(Date.now() + 86_400_000).toISOString();
  const [rhr, hrv, nights] = await Promise.all([
    listRestingHeartRate(user.id, from, to),
    listDailyHrv(user.id, from, to),
    listSleep(user.id, from, to),
  ]);
  const day5 = (d: Date) => d.toISOString().slice(5, 10);
  console.log("Resting HR:", list(rhr.map((r) => `${day5(r.date)} ${r.bpm}`)));
  console.log("Overnight HRV:", list(hrv.map((r) => `${day5(r.date)} ${r.rmssd.toFixed(1)}ms`)));
  console.log("Nights:", list(nights.map((n) => span({ start: n.start.getTime(), end: n.end.getTime() }))));

  if (flag("offsets")) await printOffsets(user.id, tz);

  // All the days at once, then printed in order.
  const keys = Array.from({ length: days }, (_, i) => shiftDateKey(today, i - days + 1));
  const results = await Promise.all(keys.map((key) => inspectStressDay(user.id, key)));
  for (const [i, key] of keys.entries()) {
    const r = results[i];
    if (!r?.basis || !r.day.summary) {
      console.log(`\n=== ${key}: nothing to score`);
      continue;
    }
    const { day, basis: b } = r;
    const s = r.day.summary;
    const inDay = (w: TimeWindow) => w.start < day.range.end && w.end > day.range.start;
    const mins = (state: StressBucket["state"]) =>
      day.buckets.filter((x) => x.state === state).length * 5;
    console.log(`\n=== ${key} ===`);
    console.log(
      `resting ${b.restHr}, max ${b.maxHr}, calm ${b.calm} (${b.learnedCalm == null ? "default" : "learned"}), ` +
        `HRV ratio ${b.hrvRatio?.toFixed(2) ?? "n/a"}, this day's own calm ${s.calmHr ?? "n/a"}`,
    );
    console.log("workouts:", list(b.exercise.filter(inDay).map(span)));
    console.log("sleep:", list(b.sleep.filter(inDay).map(span)));
    console.log(`movement: ${describeMovement(b.movement)}`);
    console.log(
      `minutes: scored ${mins("rest")}, active ${mins("active")}, asleep ${mins("sleep")}, no readings ${mins("none")}`,
    );
    console.log(
      `avg ${s.avg}, peak ${s.peak ? `${s.peak.score} at ${clock(s.peak.t)}` : "n/a"}, ` +
        `low/med/high ${s.lowMin}/${s.mediumMin}/${s.highMin} min`,
    );
    console.log("spikes:", list(day.spikes.map((x) => `${span(x)} peak ${x.peak} near ${x.bpm} bpm`)));
    timeline(day.buckets, clock, flag("full"));
  }

  if (flag("formats")) {
    console.log("\n=== Google Health response formats (first point of each) ===");
    for (const [type, f] of formats) {
      // Resource names carry the account's id.
      const text = JSON.stringify(f.first, (k, v) => (k === "name" ? undefined : v));
      console.log(`${type}: ${f.points} points over ${f.pages} page(s)\n  ${text.slice(0, 900)}`);
    }
  }
}

/// The UTC offset the phone was on for each night since October, next to the
/// one this app works out for the same moment. They should always agree.
async function printOffsets(userId: string, tz: string) {
  const { listSleep } = await import("@/lib/googleHealth");
  const { tzOffsetMinutes } = await import("@/lib/localDay");
  const nights = await listSleep(userId, "2026-10-01T00:00:00Z", new Date().toISOString());
  const rows = nights
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((n) => ({
      day: n.start.toISOString().slice(5, 10),
      phone: n.offsetSec / 3600,
      app: tzOffsetMinutes(tz, n.start) / 60,
    }));
  console.log(`\nUTC offset per night (phone / app), runtime tzdata ${process.versions.tz}:`);
  console.log(rows.map((r) => `${r.day} ${r.phone}/${r.app}`).join(", "));
  console.log(`Nights where they differ: ${rows.filter((r) => r.phone !== r.app).length} of ${rows.length}`);
}

function describeMovement(m: MovementPoint[] | null): string {
  if (!m) return "unknown";
  return [...new Set(m.map((p) => p.source ?? "?"))]
    .map((source) => {
      const of = m.filter((p) => (p.source ?? "?") === source);
      const sum = (k: "steps" | "kcal") => Math.round(of.reduce((a, p) => a + (p[k] ?? 0), 0));
      return `${source} ${of.length} intervals, ${sum("steps")} steps, ${sum("kcal")} kcal`;
    })
    .join("; ") || "none";
}

/// One line an hour, a cell per 5 minutes: "bpm:score", or why it's blank.
function timeline(buckets: StressBucket[], clock: (ms: number) => string, full: boolean) {
  const mark = { active: "move", sleep: "zz", none: "--", rest: "" };
  for (let i = 0; i < buckets.length; i += 12) {
    const hour = buckets.slice(i, i + 12);
    if (!full && hour.every((b) => b.state === "sleep" || b.state === "none")) continue;
    const cells = hour.map((b) =>
      (b.score != null ? `${b.bpm}:${b.score.toFixed(1)}` : `${mark[b.state]}${b.bpm ?? ""}`).padEnd(8),
    );
    console.log(`  ${clock(hour[0].t)}  ${cells.join("")}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
