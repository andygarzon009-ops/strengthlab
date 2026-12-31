-- Daytime stress (lib/stress.ts). One row per athlete per local day for the
-- 7/30-day history and the learned calm level, plus the alert settings and
-- counters that keep spike notifications from piling up.
-- Additive + idempotent: two new tables, nothing existing is touched.
CREATE TABLE IF NOT EXISTS "StressDay" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "dateKey" TEXT NOT NULL,
  "avgScore" DOUBLE PRECISION,
  "peakScore" DOUBLE PRECISION,
  "peakAt" TIMESTAMP(3),
  "lowMin" INTEGER NOT NULL DEFAULT 0,
  "mediumMin" INTEGER NOT NULL DEFAULT 0,
  "highMin" INTEGER NOT NULL DEFAULT 0,
  "calmHr" INTEGER,
  "spikes" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "StressDay_userId_dateKey_key" ON "StressDay"("userId", "dateKey");

CREATE TABLE IF NOT EXISTS "StressAlertState" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "alertsEnabled" BOOLEAN NOT NULL DEFAULT TRUE,
  "lastAlertAt" TIMESTAMP(3),
  "alertDayKey" TEXT,
  "alertsToday" INTEGER NOT NULL DEFAULT 0
);
