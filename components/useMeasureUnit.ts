"use client";

import { useSyncExternalStore } from "react";
import { MEASURE_UNIT_KEY, type LengthUnit } from "@/lib/measureDisplay";

const EVENT = "sl:measureUnit";

function read(): LengthUnit {
  try {
    return localStorage.getItem(MEASURE_UNIT_KEY) === "cm" ? "cm" : "in";
  } catch {
    // Private mode or blocked storage: inches it is.
    return "in";
  }
}

// Every switch on the page (and other tabs, via "storage") hears a flip, so
// the /body pages re-render in the new unit the moment it's tapped.
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

/// The athlete's in/cm choice (per device). Inches on the server, so the
/// first client render agrees with it before storage is read.
export function useMeasureUnit(): LengthUnit {
  return useSyncExternalStore(subscribe, read, () => "in");
}

export function setMeasureUnit(next: LengthUnit) {
  try {
    localStorage.setItem(MEASURE_UNIT_KEY, next);
  } catch {
    // Blocked site data: nothing to remember it in.
  }
  window.dispatchEvent(new Event(EVENT));
}
