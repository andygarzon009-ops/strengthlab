"use client";

import { setMeasureUnit, useMeasureUnit } from "@/components/useMeasureUnit";
import type { LengthUnit } from "@/lib/measureDisplay";

/// The in / cm pill for tape measurements. Storage stays in inches; this only
/// changes what every /body screen shows.
export default function UnitSwitch({ onSwitch }: { onSwitch?: (u: LengthUnit) => void }) {
  const unit = useMeasureUnit();
  return (
    <div
      className="flex gap-0.5 p-0.5 rounded-full shrink-0"
      style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
      role="group"
      aria-label="Measurement unit"
    >
      {(["in", "cm"] as LengthUnit[]).map((u) => {
        const active = u === unit;
        return (
          <button
            key={u}
            type="button"
            onClick={() => {
              if (active) return;
              setMeasureUnit(u);
              onSwitch?.(u);
            }}
            aria-pressed={active}
            className="px-3 py-1.5 rounded-full text-[11px] font-semibold uppercase tracking-wider transition-colors"
            style={{
              background: active ? "var(--accent-dim)" : "transparent",
              color: active ? "var(--accent)" : "var(--fg-dim)",
            }}
          >
            {u}
          </button>
        );
      })}
    </div>
  );
}
