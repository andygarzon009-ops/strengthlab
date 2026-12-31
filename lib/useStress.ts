"use client";

import { useEffect, useState } from "react";
import type { StressDayData } from "@/lib/stressServer";

export type StressState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "disconnected" }
  | { status: "reconnect" }
  | { status: "ready"; day: StressDayData };

type Response =
  | { error: string }
  | { connected: false }
  | { connected: true; needsReconnect: true }
  | ({ connected: true; needsReconnect?: undefined } & StressDayData);

/// The watch uploads in batches minutes apart, so asking more often than this
/// only repeats the last answer.
const POLL_MS = 5 * 60_000;

/// Today's stress, refreshed while the page is on screen. A failed refresh
/// keeps the last good reading.
export function useStress(): StressState {
  const [state, setState] = useState<StressState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    let last = 0;
    const load = async () => {
      last = Date.now();
      let next: StressState = { status: "error" };
      try {
        const res = await fetch("/api/health/stress", { cache: "no-store" });
        const body = (await res.json()) as Response;
        if ("error" in body) next = { status: "error" };
        else if (!body.connected) next = { status: "disconnected" };
        else if (body.needsReconnect) next = { status: "reconnect" };
        else next = { status: "ready", day: body };
      } catch {
        // offline: handled as an error below
      }
      if (!active) return;
      setState((prev) => (next.status === "error" && prev.status === "ready" ? prev : next));
    };
    const refresh = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= POLL_MS - 1000) void load();
    };
    void load();
    const id = setInterval(refresh, POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return state;
}
