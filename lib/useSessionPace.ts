import { useEffect, useState } from "react";
import { DEFAULT_PACE, type SessionPace } from "@/lib/sessionPace";

// One fetch per page load, shared by every caller (the coach can render
// several plan cards in one thread).
let cached: SessionPace | null = null;
let inflight: Promise<SessionPace> | null = null;

function fetchPace(): Promise<SessionPace> {
  if (cached) return Promise.resolve(cached);
  inflight ??= fetch("/api/session-pace")
    .then((r) => (r.ok ? r.json() : DEFAULT_PACE))
    .then((p: SessionPace) => {
      if (typeof p?.gapSec !== "number" || typeof p?.leadSec !== "number") {
        p = DEFAULT_PACE;
      }
      cached = p;
      return p;
    })
    .catch(() => {
      inflight = null;
      return DEFAULT_PACE;
    });
  return inflight;
}

/// The athlete's pace for session-length estimates; DEFAULT_PACE until the
/// fetch lands (or if it fails).
export function useSessionPace(): SessionPace {
  const [pace, setPace] = useState<SessionPace>(cached ?? DEFAULT_PACE);
  useEffect(() => {
    let alive = true;
    fetchPace().then((p) => {
      if (alive) setPace(p);
    });
    return () => {
      alive = false;
    };
  }, []);
  return pace;
}
