"use client";

import { useState, useTransition } from "react";
import { Activity } from "lucide-react";
import { setStressAlerts } from "@/lib/actions/stress";

/// Opt-out for stress-spike alerts, on the profile and the stress page.
/// Optimistic, and reverts if the write fails so the switch never lies.
export default function StressAlertToggle({ initialEnabled }: { initialEnabled: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [, startTransition] = useTransition();

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    startTransition(async () => {
      try {
        await setStressAlerts(next);
      } catch {
        setEnabled(!next);
      }
    });
  };

  return (
    <div className="card flex items-center justify-between gap-3 px-4 py-4">
      <div className="flex items-center gap-3 min-w-0">
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
          style={{ background: "var(--bg-elevated)" }}
        >
          <Activity size={16} strokeWidth={1.8} style={{ color: "var(--fg-muted)" }} aria-hidden />
        </div>
        <div className="min-w-0">
          <p className="font-medium text-[14px] leading-tight">Stress alerts</p>
          <p className="text-[12px] mt-0.5 leading-snug" style={{ color: "var(--fg-muted)" }}>
            When stress stays high for 10 minutes. Three a day at most, none at night.
          </p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="Stress alerts"
        onClick={toggle}
        className="relative shrink-0 rounded-full transition-colors"
        style={{
          width: 44,
          height: 26,
          background: enabled ? "var(--accent)" : "var(--bg-elevated)",
          border: "1px solid var(--border)",
        }}
      >
        <span
          className="absolute rounded-full transition-transform"
          style={{
            top: 2,
            left: 2,
            width: 20,
            height: 20,
            background: enabled ? "#0a0a0a" : "var(--fg-muted)",
            transform: enabled ? "translateX(18px)" : "translateX(0)",
          }}
        />
      </button>
    </div>
  );
}
