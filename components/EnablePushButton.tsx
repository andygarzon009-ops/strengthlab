"use client";

import { useCallback, useEffect, useState } from "react";
import { pushSupported, subscribeToPush } from "@/lib/pushClient";

type Perm = "granted" | "denied" | "default";

/// Turning on notifications, and — when they're already on but nothing is
/// arriving — saying why.
///
/// This used to hide itself the moment permission was granted, which made the
/// actual failure invisible: permission can be granted while the device has no
/// push subscription at all, and that combination is silent in every direction.
/// It's how every user in the database ended up unreachable. Now the card stays
/// until permission, a subscription on this device and a row on the server are
/// all there. What it says is for the athlete; which of the three is missing,
/// and any fault in the server's keys, goes to the console.
export default function EnablePushButton() {
  const [perm, setPerm] = useState<Perm | "unsupported" | "loading">("loading");
  const [deviceSub, setDeviceSub] = useState<boolean | null>(null);
  const [devices, setDevices] = useState<number | null>(null);
  /// The server's push keys are missing or don't match: nothing the athlete
  /// taps here can fix that, so the button goes away.
  const [serverFault, setServerFault] = useState(false);
  /// Nothing renders until all three facts are in. Permission is readable
  /// synchronously while the subscription and the server count are two awaits
  /// behind it, so rendering on what's known so far meant the card appeared on
  /// every single load and then vanished — a flash of "something is wrong" on
  /// a device where nothing is.
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!pushSupported()) {
      setPerm("unsupported");
      setReady(true);
      return;
    }
    setPerm(Notification.permission as Perm);
    try {
      const reg = await navigator.serviceWorker?.getRegistration?.();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      setDeviceSub(!!sub);
    } catch {
      setDeviceSub(false);
    }
    try {
      const res = await fetch("/api/push/status", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as {
          devices?: number;
          keys?: {
            serverPublic: { problem: string | null };
            browserPublic: { problem: string | null };
            privateKey: { problem: string | null };
            publicKeysMatch: boolean;
            pairValid: boolean;
          };
        };
        setDevices(data.devices ?? 0);
        const k = data.keys;
        const faults: string[] = [];
        if (k) {
          if (k.browserPublic.problem) faults.push(`browser key ${k.browserPublic.problem}`);
          if (k.serverPublic.problem) faults.push(`server key ${k.serverPublic.problem}`);
          if (k.privateKey.problem) faults.push(`private key ${k.privateKey.problem}`);
          if (!k.publicKeysMatch) faults.push("public keys differ");
          else if (!k.pairValid) faults.push("key pair mismatched");
        }
        setServerFault(faults.length > 0);
        if (faults.length > 0) console.warn("[push] server config:", faults.join(", "));
      }
    } catch {
      // leave unknown
    }
    setReady(true);
  }, []);

  // Deferred a tick: the refresh sets state, and doing that synchronously in an
  // effect body cascades a render. Nothing here is time-critical.
  useEffect(() => {
    const id = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(id);
  }, [refresh]);

  const enable = async () => {
    setBusy(true);
    setFailed(false);
    try {
      if (pushSupported() && Notification.permission === "default") {
        setPerm((await Notification.requestPermission()) as Perm);
      }
      const res = await subscribeToPush();
      if (!res.ok) {
        console.warn("[push] couldn't subscribe:", res.reason);
        setFailed(true);
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!ready || perm === "loading") return null;

  const working = perm === "granted" && deviceSub === true && (devices ?? 0) > 0;

  // Working is the normal state, and the normal state says nothing. This card
  // exists to report a problem and offer the fix for it; "Notifications are on"
  // is a sentence nobody needs to read twice, on two different screens.
  if (working) return null;

  const headline =
    perm === "unsupported"
      ? "Notifications aren't supported here"
      : perm === "denied"
        ? "Notifications are blocked"
        : serverFault
          ? "Notifications are down right now"
          : perm === "granted"
            ? "Finish turning on notifications"
            : "Turn on notifications";

  const detail =
    perm === "unsupported"
      ? "On an iPhone, push only works once the app is added to your Home Screen."
      : perm === "denied"
        ? "Enable notifications for this site in your browser settings, then come back."
        : serverFault
          ? "It's a problem on our side, not your phone. You'll still see everything here in the app."
          : failed
            ? "That didn't work. Check your connection and try again."
            : perm !== "granted"
              ? "Get pinged when someone invites you to train."
              : "One more tap and this device can get them with the app closed.";

  return (
    <div
      className="rounded-2xl px-4 py-3.5 mb-4"
      style={{
        background: "var(--bg-card)",
        border: "1px solid var(--border-strong)",
      }}
    >
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-semibold">{headline}</p>
          <p
            className="text-[13px] mt-0.5 leading-snug"
            style={{ color: "var(--fg-muted)" }}
          >
            {detail}
          </p>
        </div>
        {perm !== "denied" && perm !== "unsupported" && !serverFault && (
          <button
            type="button"
            onClick={enable}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg text-[12px] font-semibold shrink-0 disabled:opacity-60"
            style={{ background: "var(--accent)", color: "#0a0a0a" }}
          >
            {busy ? "…" : "Turn on"}
          </button>
        )}
      </div>
    </div>
  );
}
