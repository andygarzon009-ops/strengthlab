"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
export function useStress(): { state: StressState; refresh: () => Promise<void> } {
  const [state, setState] = useState<StressState>({ status: "loading" });
  const last = useRef(0);

  const refresh = useCallback(async () => {
    last.current = Date.now();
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
    setState((prev) => (next.status === "error" && prev.status === "ready" ? prev : next));
  }, []);

  useEffect(() => {
    const load = async () => {
      await refresh();
    };
    const poll = () => {
      if (document.visibilityState === "visible" && Date.now() - last.current >= POLL_MS - 1000) {
        void load();
      }
    };
    void load();
    const id = setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh]);

  return { state, refresh };
}
