"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { applyPicks, extractPlan, type WorkoutPlan } from "@/lib/workoutPlan";
import { shrinkImage } from "@/lib/shrinkImage";
import { formatDurationLabel, planSize } from "@/lib/sessionPace";
import { useSessionPace } from "@/lib/useSessionPace";
import {
  COACH_ADJUST_EVENT,
  COACH_LOG_EVENT,
  extractAdjust,
  type DraftExercise,
  type ReportedExercise,
  type WorkoutAdjust,
} from "@/lib/workoutAdjust";
import {
  applyCoachAdjustToDraft,
  appendLoggedSetsToDraft,
} from "@/lib/actions/workoutDrafts";
import {
  extractStretchRoutine,
  routineDurationSec,
  type StretchRoutine,
} from "@/lib/stretchRoutine";
import { clearStretchProgress, saveStretchRoutineRaw } from "@/lib/stretchSession";
import { HR_ZONE_COLORS } from "@/lib/hrZones";
import CoachPlanCard from "@/components/CoachPlanCard";

type LoggedSummary = {
  workoutId: string;
  created: boolean;
  // Set when the sets went into the session the athlete is currently
  // logging, rather than into a standalone workout of their own.
  intoLive?: boolean;
  summary: {
    exerciseName: string;
    sets: { weight: string; reps: string; type: "WARMUP" | "WORKING" }[];
  }[];
};

type PendingParsedSet = {
  type: "WARMUP" | "WORKING";
  weight: string;
  reps: string;
  rir: string;
};

type PendingParsedExercise = {
  exerciseId: string;
  exerciseName: string;
  sets: PendingParsedSet[];
};

type PendingLog = {
  parsed: PendingParsedExercise[];
};

type Message = {
  id: string;
  role: string;
  content: string;
  imageUrl?: string | null;
  createdAt: string;
  logged?: LoggedSummary;
  pendingLog?: PendingLog;
  pendingDismissed?: boolean;
  plan?: WorkoutPlan;
  adjust?: WorkoutAdjust;
  routine?: StretchRoutine;
};

// Pull the workout plan, the mid-session adjustment and the stretch routine
// out of a raw coach reply. Order matters: the adjustment fence comes off
// FIRST, because extractPlan's fallback pass claims any fenced block whose
// JSON carries an `exercises` array — leave the adjustment in and it renders
// as "Do this workout", starting the second workout this feature exists to
// prevent. One helper keeps the streaming preview, final parse, and history
// hydration in lockstep.
function extractCoachBlocks(raw: string): {
  text: string;
  plan: WorkoutPlan | null;
  adjust: WorkoutAdjust | null;
  routine: StretchRoutine | null;
} {
  const { text: afterAdjust, adjust } = extractAdjust(raw);
  const { text: afterPlan, plan } = extractPlan(afterAdjust);
  const { text, routine } = extractStretchRoutine(afterPlan);
  // A reply carrying both is the model hedging. The adjustment wins — it's
  // the one that keeps the athlete in the session they're standing in.
  return { text, plan: adjust ? null : plan, adjust, routine };
}

function splitLoggedMarker(raw: string): {
  logged: LoggedSummary | null;
  pendingLog: PendingLog | null;
  text: string;
} {
  let logged: LoggedSummary | null = null;
  let pendingLog: PendingLog | null = null;
  let text = raw;

  // Strip whichever leading marker is present. Only one is emitted per
  // reply (the trainer stream sends [PENDING_LOG]; [LOGGED] is kept for
  // backward-compat with anything still emitting it).
  const consumeMarker = (tag: "[LOGGED]" | "[PENDING_LOG]") => {
    if (!text.startsWith(tag)) return null;
    const endIdx = text.indexOf("\x1e");
    if (endIdx === -1) return null;
    const jsonPart = text.slice(tag.length, endIdx);
    try {
      const parsed = JSON.parse(jsonPart);
      text = text.slice(endIdx + 1);
      return parsed;
    } catch {
      return null;
    }
  };

  const loggedParsed = consumeMarker("[LOGGED]");
  if (loggedParsed) logged = loggedParsed as LoggedSummary;
  const pendingParsed = consumeMarker("[PENDING_LOG]");
  if (pendingParsed) pendingLog = pendingParsed as PendingLog;

  // If the server reset the stream mid-reply (Gemini dropped mid-sentence
  // and we restarted with the fallback model), keep only the text after
  // the LAST reset marker so the user sees only the successful retry.
  const resetMarker = "[RESET]\x1e";
  const lastReset = text.lastIndexOf(resetMarker);
  if (lastReset !== -1) {
    text = text.slice(lastReset + resetMarker.length);
  }

  return { logged, pendingLog, text };
}

/// The zone a table cell names, when it opens with one ("Z4 Hard"). Only the
/// leading cell of an HR breakdown matches; everything else renders neutral.
function zoneOfCell(children: React.ReactNode): 1 | 2 | 3 | 4 | 5 | null {
  const text = Array.isArray(children)
    ? children.filter((c) => typeof c === "string").join("")
    : typeof children === "string"
      ? children
      : "";
  const m = /^\s*Z([1-5])\b/.exec(text);
  return m ? (Number(m[1]) as 1 | 2 | 3 | 4 | 5) : null;
}

const MD_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="text-[20px] font-bold tracking-tight leading-tight mt-3 mb-2">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-[17px] font-bold tracking-tight leading-tight mt-4 mb-2">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-[15px] font-semibold tracking-tight leading-tight mt-3 mb-1.5">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="text-[15px] leading-[1.6] mb-3 last:mb-0">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="space-y-1 mb-3 pl-1 list-none">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="space-y-1 mb-3 pl-5 list-decimal">{children}</ol>
  ),
  li: ({ children }) => (
    <li className="text-[15px] leading-[1.6] flex gap-2 items-start">
      <span
        className="mt-[0.55rem] w-[4px] h-[4px] rounded-full shrink-0"
        style={{ background: "var(--accent)" }}
      />
      <span className="flex-1">{children}</span>
    </li>
  ),
  strong: ({ children }) => (
    <strong
      className="font-bold"
      style={{ color: "var(--fg)" }}
    >
      {children}
    </strong>
  ),
  em: ({ children }) => <em className="italic opacity-90">{children}</em>,
  code: ({ children }) => (
    <code
      className="px-1.5 py-0.5 rounded text-[13px] nums"
      style={{
        background: "var(--bg-elevated)",
        fontFamily: "var(--font-geist-mono)",
        color: "var(--accent)",
      }}
    >
      {children}
    </code>
  ),
  hr: () => (
    <hr
      className="my-4 border-0 h-px"
      style={{ background: "var(--border)" }}
    />
  ),
  blockquote: ({ children }) => (
    <blockquote
      className="pl-3 my-3 italic"
      style={{
        borderLeft: "2px solid var(--accent)",
        color: "var(--fg-muted)",
      }}
    >
      {children}
    </blockquote>
  ),
  // Tables arrive from the coach for time-in-zone breakdowns and the like.
  // The bubble is ~90% of a phone screen, so the table gets its own scroll
  // container rather than forcing the whole message wide.
  table: ({ children }) => (
    <div className="-mx-1 my-3 overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody>{children}</tbody>,
  tr: ({ children }) => (
    <tr style={{ borderBottom: "1px solid var(--border)" }}>{children}</tr>
  ),
  th: ({ children }) => (
    <th
      className="label text-[10px] font-semibold text-left py-1.5 px-2 whitespace-nowrap"
      style={{ color: "var(--fg-dim)" }}
    >
      {children}
    </th>
  ),
  td: ({ children }) => {
    // A heart-rate breakdown leads each row with "Z3 Moderate". Tint that cell
    // in the zone's own colour — the same scale the HR charts use — so the
    // table is readable at a glance instead of four columns of grey.
    const zone = zoneOfCell(children);
    return (
      <td
        className="nums py-1.5 px-2 align-top whitespace-nowrap"
        style={{
          fontFamily: "var(--font-geist-mono)",
          ...(zone ? { color: HR_ZONE_COLORS[zone - 1] } : null),
        }}
      >
        {children}
      </td>
    );
  },
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      style={{ color: "var(--accent)" }}
      className="underline underline-offset-2"
    >
      {children}
    </a>
  ),
};

const QUICK_PROMPTS = [
  "What should I train today?",
  "How am I progressing?",
  "Suggest my next workout with weights",
  "Am I training enough this week?",
  "What are my weakest areas?",
];

export default function AITrainer() {
  const pathname = usePathname();
  const router = useRouter();
  // Always-current pathname for cleanups that run after a navigation has
  // already changed `pathname` in a later render.
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const search = useSearchParams();
  const hideForChat =
    pathname === "/" &&
    search.get("view")?.startsWith("group-") &&
    search.get("mode") === "chat";

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  // Which options the athlete tapped, by plan content. Not by message id: a
  // reply gets a new id when the chat re-syncs from the server, and closing
  // the coach unmounts the card. Either would quietly undo the choice.
  const [planPicks, setPlanPicks] = useState<
    Record<string, Record<number, number>>
  >({});
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const pendingAskRef = useRef<string | null>(null);
  const sendRef = useRef<((text: string) => void) | null>(null);
  const [streaming, setStreaming] = useState("");
  const [clearedAt, setClearedAt] = useState<number>(0);
  // A photo picked for the next message. Upload starts the moment it's
  // picked so Send doesn't wait on it; `upload` resolves to the Blob URL.
  const [attachment, setAttachment] = useState<{
    preview: string;
    upload: Promise<string>;
  } | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastUserAnchorRef = useRef<HTMLDivElement>(null);
  const lastUserIdRef = useRef<string | null>(null);
  // Set when the coach opens: keep the scroller pinned to the bottom until
  // the history has rendered and stopped growing, or the user takes over.
  const pinBottomRef = useRef(false);
  // Recovery plumbing for "coach is slow → user backgrounds the app → comes
  // back". The streaming socket is killed while backgrounded, so we abort the
  // dead reader on return and re-sync from the server (which durably persists
  // both the user message and the coach reply). pollRef waits for a reply
  // that's still being generated server-side when we return.
  const abortRef = useRef<AbortController | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // True only between a real background→foreground cycle, with the in-flight
  // state captured at hide time. Gating on an actual hide (not a mere window
  // blur) keeps us from aborting a healthy foreground stream.
  const wasHiddenRef = useRef(false);
  const wasLoadingRef = useRef(false);

  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const ok =
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function" &&
      typeof window.MediaRecorder !== "undefined";
    setVoiceSupported(ok);
  }, []);

  const pickVoiceMime = () => {
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
    ];
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c)) return c;
    }
    return "";
  };

  const transcribeBlob = async (blob: Blob) => {
    setTranscribing(true);
    try {
      const form = new FormData();
      form.append("audio", blob, "voice.webm");
      const res = await fetch("/api/transcribe", {
        method: "POST",
        body: form,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Transcription failed");
      const next = (body.transcript ?? "").trim();
      if (next) {
        setInput((cur) => (cur.trim() ? `${cur.trimEnd()} ${next}` : next));
      }
    } catch {
      // Stay quiet — the input box is still usable for typing.
    } finally {
      setTranscribing(false);
    }
  };

  const stopVoice = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setListening(false);
  };

  const startVoice = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickVoiceMime();
      const rec = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        const type = rec.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        await transcribeBlob(blob);
      };
      rec.start();
      recorderRef.current = rec;
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = parseInt(
        localStorage.getItem("sl:coachClearedAt") || "0",
        10
      );
      setClearedAt(Number.isFinite(saved) ? saved : 0);
    }
  }, []);

  // Auto-close the coach when the user navigates to a different page
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Open the coach when launched via ?coach=1 (e.g. the Crew "Ask your coach"
  // tile, since there's no standalone /coach route). Strip the param afterward
  // so a refresh or back doesn't reopen it.
  // An `ask` param rides along to send a message on open — the feed's Today
  // card uses it so "Start" gets the coach's full prescription, warm-up and
  // all, instead of a copy of the last session.
  useEffect(() => {
    if (search.get("coach") !== "1") return;
    const ask = search.get("ask");
    if (ask) pendingAskRef.current = ask.slice(0, 500);
    // `plan` is when today's plan was written (the Today card's "Open plan").
    // A chat cleared since then would open empty, so the clear mark moves back
    // to just before it.
    const planAt = Number(search.get("plan"));
    if (planAt > 0) setClearedAt((cur) => Math.min(cur, planAt - 1));
    setOpen(true);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("coach");
      url.searchParams.delete("ask");
      url.searchParams.delete("plan");
      window.history.replaceState(null, "", url.toString());
    }
  }, [search]);

  // Lock background scroll while the modal is open so the underlying
  // page can't bleed in at the bottom when the mobile keyboard opens.
  useEffect(() => {
    if (!open) return;
    const openedPath = pathname;
    const body = document.body;
    const html = document.documentElement;
    const scrollY = window.scrollY;
    const prev = {
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyWidth: body.style.width,
      htmlOverflow: html.style.overflow,
    };
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    html.style.overflow = "hidden";
    return () => {
      body.style.overflow = prev.bodyOverflow;
      body.style.position = prev.bodyPosition;
      body.style.top = prev.bodyTop;
      body.style.width = prev.bodyWidth;
      html.style.overflow = prev.htmlOverflow;
      // Only restore the saved offset if we're still on the page where the
      // coach was opened. If the close was triggered by an in-modal navigation
      // (e.g. the plan's "Do this workout" → /log), restoring would drop the
      // new page at the old page's scroll position.
      if (pathnameRef.current === openedPath) {
        window.scrollTo(0, scrollY);
      }
    };
  }, [open, pathname]);

  // Broadcast open/close so other floating UI (e.g. the timer FAB) can hide.
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("strengthlab:coach-toggle", { detail: { open } })
    );
  }, [open]);

  const clearChat = () => {
    // Base the clear boundary on the newest server-persisted message's
    // createdAt, NOT the client clock. clearedAt is later compared against
    // server createdAt values (visibleMessages, and the server's own
    // `createdAt > sinceClear` context filter). On a clock-skewed phone,
    // Date.now() would hide freshly-arrived replies (client ahead of server)
    // or fail to hide the latest messages (client behind) — either reads as
    // the chat clearing itself. Server ids are cuids; in-flight optimistic
    // messages use numeric Date.now() ids, so skip those to stay server-basis.
    const newestServer = messages.reduce((max, m) => {
      if (/^\d+$/.test(m.id)) return max;
      const t = new Date(m.createdAt).getTime();
      return t > max ? t : max;
    }, 0);
    const boundary = newestServer > 0 ? newestServer : Date.now();
    setClearedAt(boundary);
    setStreaming("");
    if (typeof window !== "undefined") {
      localStorage.setItem("sl:coachClearedAt", String(boundary));
    }
  };

  const visibleMessages = messages.filter(
    (m) => new Date(m.createdAt).getTime() > clearedAt
  );

  // Pull the durable transcript from the server and adopt it as the source
  // of truth. Past assistant messages were persisted with the raw plan fence
  // baked into content — strip it and surface the parsed plan so the "Do this
  // workout" button still works on reload, not just for the live stream.
  const hydrateHistory = useCallback(
    async (scroll = false): Promise<Message[]> => {
      try {
        const r = await fetch("/api/trainer");
        const data = await r.json();
        if (!Array.isArray(data)) return [];
        const hydrated: Message[] = data.map((m: Message) => {
          if (m.role !== "assistant") return m;
          const { text, plan, adjust, routine } = extractCoachBlocks(
            m.content ?? "",
          );
          return {
            ...m,
            content: text,
            plan: plan ?? undefined,
            adjust: adjust ?? undefined,
            routine: routine ?? undefined,
          };
        });
        if (scroll) pinBottomRef.current = true;
        setMessages(hydrated);
        return hydrated;
      } catch {
        return [];
      }
    },
    []
  );

  // When we return mid-prescription and the coach reply hasn't been persisted
  // yet (generation still running server-side, up to ~60s), poll the
  // transcript until it lands instead of leaving the chat stuck "thinking".
  const pollForReply = useCallback(() => {
    if (pollRef.current) return;
    let tries = 0;
    pollRef.current = setInterval(async () => {
      tries += 1;
      const hydrated = await hydrateHistory(true);
      const last = hydrated[hydrated.length - 1];
      if ((last && last.role === "assistant") || tries >= 30) {
        if (pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
        setLoading(false);
        setStreaming("");
      }
    }, 2000);
  }, [hydrateHistory]);

  // Recover after the app returns to the foreground. The background socket is
  // dead, so abort the stale reader, then re-sync from the server. If a reply
  // was in flight but isn't persisted yet, keep waiting via the poll.
  const resyncFromServer = useCallback(
    async (wasInFlight: boolean) => {
      if (abortRef.current) {
        try {
          abortRef.current.abort();
        } catch {
          // already settled
        }
        abortRef.current = null;
      }
      const hydrated = await hydrateHistory(true);
      const last = hydrated[hydrated.length - 1];
      if (wasInFlight && last && last.role === "user") {
        setStreaming("");
        setLoading(true);
        pollForReply();
      } else {
        setLoading(false);
        setStreaming("");
      }
    },
    [hydrateHistory, pollForReply]
  );

  useEffect(() => {
    if (open) {
      // Send a queued `ask` once the transcript is in, so the hydrate can't
      // replace the optimistic message.
      const flush = () => {
        const ask = pendingAskRef.current;
        pendingAskRef.current = null;
        if (ask) sendRef.current?.(ask);
      };
      // hydrateHistory only sets state after an awaited fetch, not synchronously.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (messages.length === 0) hydrateHistory(true).then(flush);
      else flush();
    }
    if (open) setTimeout(() => inputRef.current?.focus(), 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Every open mounts a fresh scroller at the top. Pin it to the bottom
  // before paint, then hold it there for a moment: the history (fetched
  // async on first open) and its markdown/plan cards keep growing after the
  // first frame, so a single scrollTop write lands short of the bottom.
  useLayoutEffect(() => {
    if (open) pinBottomRef.current = true;
  }, [open]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!open || !pinBottomRef.current || !scroller) return;
    if (visibleMessages.length === 0) return;
    const pin = () => {
      scroller.scrollTop = scroller.scrollHeight;
    };
    pin();
    let raf = 0;
    const stopAt = performance.now() + 1200;
    const tick = () => {
      if (!pinBottomRef.current || performance.now() > stopAt) {
        pinBottomRef.current = false;
        return;
      }
      pin();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // A touch or wheel means the user is scrolling — let go immediately.
    const release = () => {
      pinBottomRef.current = false;
    };
    scroller.addEventListener("touchstart", release, { passive: true });
    scroller.addEventListener("wheel", release, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener("touchstart", release);
      scroller.removeEventListener("wheel", release);
    };
  }, [open, visibleMessages]);

  // Re-sync when the app comes back from the background (app switch, screen
  // unlock, returning to the PWA). We act ONLY on a real hide→show cycle —
  // not a desktop window blur — so a healthy foreground stream is never
  // disturbed. The in-flight state is captured at hide time so we know
  // whether to wait for a reply that's still generating.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        wasHiddenRef.current = true;
        wasLoadingRef.current = loading;
        return;
      }
      if (!wasHiddenRef.current) return;
      wasHiddenRef.current = false;
      if (open) resyncFromServer(wasLoadingRef.current);
      wasLoadingRef.current = false;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [open, loading, resyncFromServer]);

  // Stop any pending reply-poll on unmount, and release the mic if a
  // recording was still live (the stream is otherwise only stopped by an
  // explicit stopVoice()).
  useEffect(
    () => () => {
      if (pollRef.current) clearInterval(pollRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    },
    []
  );

  // Release the mic when the coach closes (close button, or navigation, which
  // flips open=false). Without this, closing mid-recording leaves the OS mic
  // indicator on and leaks the getUserMedia stream indefinitely.
  useEffect(() => {
    if (open) return;
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setListening(false);
  }, [open]);

  // Anchor-on-user-message scroll: when a new user message lands, pin it
  // to the top of the scroll area so the coach's reply reads from the top.
  // We do NOT auto-scroll while streaming — the user is reading.
  useEffect(() => {
    const lastUser = [...visibleMessages]
      .reverse()
      .find((m) => m.role === "user");
    if (!lastUser || lastUser.id === lastUserIdRef.current) return;
    lastUserIdRef.current = lastUser.id;
    // History loading on open isn't a new message — stay at the bottom.
    if (pinBottomRef.current) return;
    requestAnimationFrame(() => {
      const el = lastUserAnchorRef.current;
      const scroller = scrollerRef.current;
      if (!el || !scroller) return;
      // Align the user message to the top with a small offset.
      const offset =
        el.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        8;
      scroller.scrollBy({ top: offset, behavior: "smooth" });
    });
  }, [visibleMessages]);

  const confirmPendingLog = async (messageId: string, pending: PendingLog) => {
    // A set reported in chat while a workout is open belongs to THAT workout.
    // Before falling through to the standalone-log path, offer it to the
    // session in progress: the mounted logger first, then the stored draft if
    // the athlete is chatting from somewhere else in the app. Only when
    // there's no session at all does this become its own workout.
    const markLogged = (intoLive: boolean) => {
      const logged: LoggedSummary = {
        workoutId: "",
        created: false,
        intoLive,
        summary: pending.parsed.map((e) => ({
          exerciseName: e.exerciseName,
          sets: e.sets.map((s) => ({
            weight: s.weight,
            reps: s.reps,
            type: s.type,
          })),
        })),
      };
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, pendingLog: undefined, logged } : m,
        ),
      );
    };

    const reported: ReportedExercise[] = pending.parsed;
    const detail: { parsed: ReportedExercise[]; handled: boolean } = {
      parsed: reported,
      handled: false,
    };
    window.dispatchEvent(new CustomEvent(COACH_LOG_EVENT, { detail }));
    if (detail.handled) {
      markLogged(true);
      return;
    }
    try {
      const toDraft = await appendLoggedSetsToDraft(reported);
      if (toDraft.ok) {
        markLogged(true);
        return;
      }
    } catch (err) {
      // Draft write failed — fall through to the standalone log rather than
      // dropping the athlete's sets on the floor.
      console.error("append-to-draft failed:", err);
    }

    try {
      const res = await fetch("/api/trainer/confirm-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parsed: pending.parsed }),
      });
      const body = await res.json();
      if (!res.ok || !body || !Array.isArray(body.summary)) {
        throw new Error(body?.error || "Couldn't log");
      }
      const logged: LoggedSummary = {
        workoutId: body.workoutId,
        created: !!body.created,
        summary: body.summary,
      };
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, pendingLog: undefined, logged }
            : m
        )
      );
    } catch (err) {
      console.error("confirm-log failed:", err);
    }
  };

  const dismissPendingLog = (messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, pendingLog: undefined, pendingDismissed: true }
          : m
      )
    );
  };

  const pickPhoto = async (picked: File | undefined) => {
    if (!picked) return;
    setAttachError(null);
    const file = await shrinkImage(picked, 1600);
    const preview = URL.createObjectURL(file);
    const upload = (async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "coach");
      const r = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.url) throw new Error(data.error || "Upload failed");
      return data.url as string;
    })();
    // Surface a failed upload right away instead of only on Send.
    upload.catch((e: Error) => {
      setAttachError(e.message || "Upload failed");
      setAttachment((cur) => (cur?.upload === upload ? null : cur));
    });
    setAttachment({ preview, upload });
  };

  const send = async (text: string) => {
    if ((!text.trim() && !attachment) || loading) return;
    const sending = attachment;
    pinBottomRef.current = false;
    if (listening) stopVoice();
    // Cancel any background-recovery poll so its hydrate can't clobber the
    // optimistic message we're about to add with stale server state.
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setInput("");
    setAttachment(null);
    setAttachError(null);
    setLoading(true);
    setStreaming("");

    const userMsg: Message = {
      id: Date.now().toString(),
      role: "user",
      content: text,
      imageUrl: sending?.preview ?? null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    const controller = new AbortController();
    abortRef.current = controller;

    let imageUrl: string | null = null;
    if (sending) {
      try {
        imageUrl = await sending.upload;
      } catch (e) {
        // Upload died: take the optimistic bubble back out and hand the
        // text back so nothing typed is lost.
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        setInput(text);
        setAttachError((e as Error).message || "Photo upload failed");
        setLoading(false);
        return;
      }
    }

    try {
      const res = await fetch("/api/trainer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, clearedAt, imageUrl }),
        signal: controller.signal,
      });

      if (!res.body) throw new Error("No response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let full = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value);
        full += chunk;
        // Strip the [LOGGED] / [PENDING_LOG] markers AND the
        // ```workout-plan``` fence from the streaming preview so the
        // user never sees raw markers or JSON flash onscreen.
        const { text } = splitLoggedMarker(full);
        const { text: visible } = extractCoachBlocks(text);
        setStreaming(visible);
      }

      const { logged, pendingLog, text: postLogged } = splitLoggedMarker(full);
      const {
        text: finalText,
        plan,
        adjust,
        routine,
      } = extractCoachBlocks(postLogged);
      const assistantMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content: finalText,
        createdAt: new Date().toISOString(),
        logged: logged ?? undefined,
        pendingLog: pendingLog ?? undefined,
        plan: plan ?? undefined,
        adjust: adjust ?? undefined,
        routine: routine ?? undefined,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      setStreaming("");
      // The feed's Today card shows today's plan: refresh it underneath, so
      // closing the coach never reveals the numbers from before.
      if (plan && pathnameRef.current === "/") router.refresh();
    } catch (err) {
      // A resync (return-from-background) aborted this stale stream on
      // purpose — it owns the recovery + loading state, so bail quietly.
      if (controller.signal.aborted) return;
      console.error(err);
      // The stream broke for another reason (flaky network, dropped
      // connection). The coach reply is persisted server-side, so reconcile
      // from the durable transcript instead of stranding a half-rendered
      // preview — this is what previously looked like a "crash".
      await hydrateHistory(true);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      // Don't stomp loading if a resync took ownership (aborted this read).
      if (!controller.signal.aborted) {
        setLoading(false);
        setStreaming("");
      }
    }
  };
  useEffect(() => {
    sendRef.current = send;
  });

  const isEmpty = visibleMessages.length === 0 && !streaming;

  return (
    <>
      {!hideForChat && (
      <button
        onClick={() => setOpen(true)}
        className="fixed right-4 z-40 w-12 h-12 rounded-full flex items-center justify-center active:scale-95 transition-transform"
        style={{
          // Just above the nav, which grows by the home-indicator inset. A
          // fixed 96px sat on the nav on some phones and over cards on others.
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 5rem)",
          background:
            "linear-gradient(150deg, var(--bg-elevated), #0d0d0d)",
          border: "1px solid var(--accent-ring)",
          boxShadow:
            "0 8px 24px -8px rgba(0,0,0,0.7), 0 0 18px -6px var(--accent-ring), inset 0 1px 0 rgba(255,255,255,0.04)",
        }}
        aria-label="Open Personalized Coach"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 2a3 3 0 0 1 3 3v1h1a4 4 0 0 1 4 4v1a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3h-1v1a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-1H3a3 3 0 0 1-3-3v-2a3 3 0 0 1 3-3h1V10a4 4 0 0 1 4-4h1V5a3 3 0 0 1 3-3Z" />
          <circle cx="9" cy="13" r="1" fill="var(--accent)" />
          <circle cx="15" cy="13" r="1" fill="var(--accent)" />
        </svg>
      </button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 flex flex-col"
          style={{
            background: "var(--bg)",
            height: "100dvh",
            maxHeight: "100dvh",
          }}
        >
          <style>{`
            @keyframes coachBubbleIn {
              from { opacity: 0; transform: translateY(6px); }
              to { opacity: 1; transform: translateY(0); }
            }
            .coach-bubble-in { animation: coachBubbleIn 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
            @keyframes coachStatusPulse {
              0%, 100% { box-shadow: 0 0 0 0 var(--accent-ring); }
              50% { box-shadow: 0 0 0 4px rgba(34,197,94,0); }
            }
          `}</style>
          <div
            className="flex items-center gap-2 px-3 pb-3"
            style={{
              paddingTop: "calc(env(safe-area-inset-top, 0px) + 10px)",
              borderBottom: "1px solid var(--border)",
              background: "rgba(17,17,17,0.82)",
              backdropFilter: "blur(16px) saturate(1.4)",
              WebkitBackdropFilter: "blur(16px) saturate(1.4)",
            }}
          >
            <button
              onClick={() => setOpen(false)}
              className="w-11 h-11 flex items-center justify-center rounded-full active:scale-95 transition-transform"
              style={{
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
                color: "var(--fg)",
              }}
              aria-label="Close coach"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
            <div className="flex-1 min-w-0 flex items-center gap-2.5">
              <div className="relative shrink-0">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{
                    background:
                      "linear-gradient(145deg, var(--accent-dim), rgba(34,197,94,0.03))",
                    border: "1px solid var(--accent-ring)",
                    boxShadow: "0 0 18px -4px var(--accent-ring)",
                  }}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 4h2v16H6zM16 4h2v16h-2zM3 8h3v8H3zM18 8h3v8h-3zM8 11h8v2H8z" />
                  </svg>
                </div>
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full"
                  style={{
                    background: "var(--accent)",
                    border: "2px solid var(--bg-card)",
                    animation: "coachStatusPulse 2.4s ease-in-out infinite",
                  }}
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold tracking-tight leading-none">
                  Coach
                </h2>
                <p
                  className="text-[10px] label mt-1"
                  style={{ color: "var(--fg-dim)" }}
                >
                  {visibleMessages.length === 0
                    ? "Online · ready when you are"
                    : `${visibleMessages.length} message${visibleMessages.length === 1 ? "" : "s"}`}
                </p>
              </div>
            </div>
            {visibleMessages.length > 0 && (
              <button
                onClick={clearChat}
                className="h-9 px-3 rounded-full text-[12px] label"
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border)",
                  color: "var(--fg-muted)",
                }}
                aria-label="Start a fresh chat"
                title="Clears the on-screen chat. Coach still remembers your training history."
              >
                Clear
              </button>
            )}
          </div>

          <div
            ref={scrollerRef}
            className="flex-1 overflow-y-auto px-4 py-6 space-y-4"
          >
            {isEmpty && (
              <div className="text-center pt-8 max-w-sm mx-auto">
                <div
                  className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-5"
                  style={{
                    background: "var(--accent-dim)",
                    border: "1px solid rgba(34,197,94,0.25)",
                  }}
                >
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 4h2v16H6zM16 4h2v16h-2zM3 8h3v8H3zM18 8h3v8h-3zM8 11h8v2H8z" />
                  </svg>
                </div>
                <h3 className="text-lg font-semibold tracking-tight mb-1.5">
                  Your personalized coach
                </h3>
                <p
                  className="text-sm leading-relaxed mb-3"
                  style={{ color: "var(--fg-muted)" }}
                >
                  {messages.length > 0
                    ? "Fresh chat. Your training history, PRs, and targets are still in my memory — ask anything."
                    : "I know every session you've logged, your PRs, and your goals. Ask me anything."}
                </p>
                <div
                  className="rounded-xl px-3 py-2.5 text-[12px] leading-snug mb-5 text-left"
                  style={{
                    background: "var(--accent-dim)",
                    border: "1px solid rgba(34,197,94,0.3)",
                    color: "var(--fg)",
                  }}
                >
                  <p className="font-semibold" style={{ color: "var(--accent)" }}>
                    💡 Log as you go
                  </p>
                  <p
                    className="mt-0.5"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    Just tell me what you hit — e.g.{" "}
                    <em className="not-italic" style={{ color: "var(--fg)" }}>
                      &ldquo;bench 225 for 5, then 225 for 4&rdquo;
                    </em>{" "}
                    — and I&rsquo;ll save it to your workout automatically.
                  </p>
                </div>
                <div className="space-y-2">
                  {QUICK_PROMPTS.map((p) => (
                    <button
                      key={p}
                      onClick={() => send(p)}
                      className="w-full text-left text-sm px-4 py-3 rounded-xl transition-all"
                      style={{
                        background: "var(--bg-card)",
                        border: "1px solid var(--border)",
                        color: "var(--fg-muted)",
                      }}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(() => {
              const lastUserId = [...visibleMessages]
                .reverse()
                .find((m) => m.role === "user")?.id;
              return visibleMessages.map((m) => (
                <div
                  key={m.id}
                  ref={m.id === lastUserId ? lastUserAnchorRef : undefined}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                {m.role === "user" ? (
                  <div
                    className="coach-bubble-in max-w-[85%] rounded-[20px] px-4 py-3 text-[15px] leading-[1.5] whitespace-pre-wrap"
                    style={{
                      background:
                        "linear-gradient(160deg, var(--accent-hover), var(--accent))",
                      color: "#06140b",
                      borderBottomRightRadius: "7px",
                      fontWeight: 500,
                      boxShadow: "0 10px 22px -12px var(--accent-ring)",
                    }}
                  >
                    {m.imageUrl && (
                      <a href={m.imageUrl} target="_blank" rel="noreferrer" className="block -mx-2 -mt-1.5 mb-1.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={m.imageUrl}
                          alt="Photo sent to coach"
                          className="rounded-[14px] max-h-72 w-auto object-cover"
                        />
                      </a>
                    )}
                    {m.content}
                  </div>
                ) : (
                  <div className="max-w-[92%] space-y-2">
                    {m.logged && m.logged.summary.length > 0 && (
                      <LoggedChip logged={m.logged} />
                    )}
                    {m.pendingLog && m.pendingLog.parsed.length > 0 && (
                      <PendingLogChip
                        pending={m.pendingLog}
                        onConfirm={() =>
                          m.pendingLog && confirmPendingLog(m.id, m.pendingLog)
                        }
                        onDismiss={() => dismissPendingLog(m.id)}
                      />
                    )}
                    <div
                      className="coach-bubble-in rounded-[20px] px-4 py-3.5"
                      style={{
                        background:
                          "linear-gradient(180deg, var(--bg-elevated), var(--bg-card))",
                        border: "1px solid var(--border-strong)",
                        color: "var(--fg)",
                        borderBottomLeftRadius: "7px",
                        boxShadow:
                          "inset 0 1px 0 rgba(255,255,255,0.025), 0 10px 28px -18px rgba(0,0,0,0.95)",
                      }}
                    >
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={MD_COMPONENTS}
                      >
                        {m.content}
                      </ReactMarkdown>
                    </div>
                    {m.plan && (
                      <PlanReply
                        plan={m.plan}
                        picks={planPicks[JSON.stringify(m.plan)] ?? NO_PICKS}
                        onPick={(ex, option) => {
                          const k = JSON.stringify(m.plan);
                          setPlanPicks((all) => ({
                            ...all,
                            [k]: { ...all[k], [ex]: option },
                          }));
                        }}
                        busy={loading}
                        onNavigate={() => {
                          setOpen(false);
                          router.push("/log?voice=1");
                        }}
                        onCues={send}
                      />
                    )}
                    {m.adjust && (
                      <>
                        <CoachPlanCard
                          plan={{
                            title: m.adjust.note || "Updated session",
                            exercises: m.adjust.exercises,
                          }}
                        />
                        <ApplyAdjustButton
                          adjust={m.adjust}
                          onNavigate={() => {
                            setOpen(false);
                            router.push("/log");
                          }}
                        />
                      </>
                    )}
                    {m.routine && (
                      <StretchRoutineButton
                        routine={m.routine}
                        onNavigate={() => {
                          setOpen(false);
                          router.push("/stretch");
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
              ));
            })()}

            {streaming && (
              <div className="flex justify-start">
                <div
                  className="max-w-[92%] rounded-[20px] px-4 py-3.5"
                  style={{
                    background:
                      "linear-gradient(180deg, var(--bg-elevated), var(--bg-card))",
                    border: "1px solid var(--border-strong)",
                    borderBottomLeftRadius: "7px",
                    boxShadow:
                      "inset 0 1px 0 rgba(255,255,255,0.025), 0 10px 28px -18px rgba(0,0,0,0.95)",
                  }}
                >
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={MD_COMPONENTS}
                  >
                    {streaming}
                  </ReactMarkdown>
                  <span
                    className="inline-block w-[2px] h-4 ml-0.5 align-middle animate-pulse"
                    style={{ background: "var(--accent)" }}
                  />
                </div>
              </div>
            )}

            {loading && !streaming && (
              <div className="flex justify-start">
                <div
                  className="rounded-2xl px-4 py-3 flex gap-1.5 items-center"
                  style={{
                    background: "var(--bg-card)",
                    border: "1px solid var(--border)",
                    borderBottomLeftRadius: "6px",
                  }}
                >
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="w-1.5 h-1.5 rounded-full animate-bounce"
                      style={{
                        background: "var(--fg-dim)",
                        animationDelay: `${i * 0.15}s`,
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {!isEmpty && !loading && (
            <div className="px-4 pb-2 flex gap-2 overflow-x-auto scrollbar-hide">
              {QUICK_PROMPTS.slice(0, 3).map((p) => (
                <button
                  key={p}
                  onClick={() => send(p)}
                  className="flex-shrink-0 text-[11px] px-3 py-2 rounded-full transition-colors whitespace-nowrap"
                  style={{
                    background: "var(--bg-card)",
                    border: "1px solid var(--border)",
                    color: "var(--fg-muted)",
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          <div
            className="px-3 pt-2.5"
            style={{
              paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 10px)",
              borderTop: "1px solid var(--border)",
              background: "rgba(17,17,17,0.82)",
              backdropFilter: "blur(16px) saturate(1.4)",
              WebkitBackdropFilter: "blur(16px) saturate(1.4)",
            }}
          >
            {(attachment || attachError) && (
              <div className="flex items-center gap-2 mb-2 px-1">
                {attachment && (
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={attachment.preview}
                      alt="Photo to send"
                      className="h-16 w-16 rounded-xl object-cover"
                      style={{ border: "1px solid var(--border-strong)" }}
                    />
                    <button
                      onClick={() => setAttachment(null)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-[11px]"
                      style={{ background: "var(--fg)", color: "var(--bg)" }}
                      aria-label="Remove photo"
                    >
                      ✕
                    </button>
                  </div>
                )}
                {attachError && (
                  <p className="text-[12px]" style={{ color: "#ef4444" }}>
                    {attachError}
                  </p>
                )}
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                pickPhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div
              className="flex items-end gap-0 rounded-[18px] overflow-hidden pr-1.5"
              style={{
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-strong)",
                boxShadow:
                  "inset 0 1px 0 rgba(255,255,255,0.03), 0 6px 18px -12px rgba(0,0,0,0.9)",
              }}
            >
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && !e.shiftKey && send(input)
                }
                placeholder={attachment ? "Add a note (optional)" : "Message Coach"}
                disabled={loading}
                className="flex-1 min-w-0 text-[15px] px-4 py-3 focus:outline-none disabled:opacity-50 bg-transparent"
                style={{ color: "var(--fg)" }}
              />
              <button
                onClick={() => fileRef.current?.click()}
                disabled={loading}
                className="my-1 mr-1 w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-transform disabled:opacity-30"
                style={{
                  background: "var(--bg-card)",
                  color: "var(--fg)",
                  border: "1px solid var(--border-strong)",
                }}
                aria-label="Attach a photo"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
              {voiceSupported && (
                <button
                  onClick={listening ? stopVoice : startVoice}
                  disabled={loading || transcribing}
                  className="my-1 mr-1 w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-transform disabled:opacity-30"
                  style={{
                    background: listening ? "#ef4444" : "var(--bg-card)",
                    color: listening ? "#fff" : "var(--fg)",
                    border: "1px solid var(--border-strong)",
                    boxShadow: listening
                      ? "0 0 0 4px rgba(239,68,68,0.2)"
                      : "none",
                    opacity: transcribing ? 0.5 : 1,
                  }}
                  aria-label={
                    listening
                      ? "Stop voice input"
                      : transcribing
                      ? "Transcribing"
                      : "Start voice input"
                  }
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="9" y="2" width="6" height="12" rx="3" />
                    <path d="M5 10v2a7 7 0 0 0 14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                  </svg>
                </button>
              )}
              <button
                onClick={() => send(input)}
                disabled={(!input.trim() && !attachment) || loading}
                className="my-1 w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-30 transition-opacity"
                style={{
                  background: input.trim() || attachment ? "var(--accent)" : "var(--border)",
                  color: "#0a0a0a",
                }}
                aria-label="Send"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 19V5M5 12l7-7 7 7" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// The stretching-routine analog of "Do this workout": stash the routine for
// the /stretch player to hydrate, then navigate. No server round-trip — a
// stretch routine isn't logged as a workout, it's just performed live.
function StretchRoutineButton({
  routine,
  onNavigate,
}: {
  routine: StretchRoutine;
  onNavigate: () => void;
}) {
  const count = routine.stretches.length;
  const durationLabel = formatDurationLabel(routineDurationSec(routine));

  const onClick = () => {
    // Starting a freshly-prescribed routine — drop any saved resume point from
    // a previous one so the player begins at the top, not mid-way.
    clearStretchProgress();
    saveStretchRoutineRaw(JSON.stringify(routine));
    onNavigate();
  };

  return (
    <button
      onClick={onClick}
      className="w-full rounded-xl px-4 py-3 text-[14px] font-semibold flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
      style={{ background: "var(--accent)", color: "#0a0a0a", border: "1px solid var(--accent)" }}
    >
      <span className="flex items-center gap-2">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M8 5v14l11-7z" />
        </svg>
        Do this stretching routine
      </span>
      <span className="text-[11px] opacity-80 text-right leading-tight">
        {durationLabel}
        <br />
        {count} stretch{count === 1 ? "" : "es"}
      </span>
    </button>
  );
}

/// "Update my workout" — the mid-session counterpart to "Do this workout".
///
/// Same first step as the plan button: /api/coach-plan resolves the coach's
/// exercise names against the athlete's library and hands back rows in the
/// exact shape WorkoutForm holds. From there the two diverge. The plan button
/// stashes those rows as a brand-new draft; this one merges them into the
/// session already underway, so the sets the athlete has ticked off stay
/// exactly as they were logged and only the work still ahead changes.
function ApplyAdjustButton({
  adjust,
  onNavigate,
}: {
  adjust: WorkoutAdjust;
  onNavigate: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onClick = async () => {
    if (pending || applied) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/coach-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: { exercises: adjust.exercises } }),
      });
      const body = await res.json();
      if (!res.ok || !body?.initial?.exercises) {
        throw new Error(body?.error || "Couldn't apply the change");
      }
      const exercises = body.initial.exercises as DraftExercise[];

      // Rest prescriptions travel with the change — a lighter back-off set
      // usually wants a different timer than the one that just failed.
      const REST_KEY = "strengthlab.rest.byExercise.v1";
      const restPrefs = (body.restPrefs ?? {}) as Record<string, number>;
      if (Object.keys(restPrefs).length > 0) {
        try {
          const raw = localStorage.getItem(REST_KEY);
          const cur = raw ? (JSON.parse(raw) as Record<string, number>) : {};
          localStorage.setItem(
            REST_KEY,
            JSON.stringify({ ...cur, ...restPrefs }),
          );
        } catch {
          // ignore storage errors — the rest pill keeps its current value
        }
      }

      // The athlete is almost always standing on the log screen when this
      // happens, with the form mounted right behind the chat. Hand it the
      // change in memory so the sets update under them; its own autosave
      // persists it. `handled` comes back set because CustomEvent dispatch
      // runs listeners synchronously.
      const detail: { exercises: DraftExercise[]; handled: boolean } = {
        exercises,
        handled: false,
      };
      window.dispatchEvent(new CustomEvent(COACH_ADJUST_EVENT, { detail }));

      if (detail.handled) {
        setApplied(true);
        setPending(false);
        return;
      }

      // Chatting from elsewhere in the app — rewrite the stored draft and
      // take them to it.
      const result = await applyCoachAdjustToDraft(exercises);
      if (!result.ok) throw new Error(result.reason || "No workout in progress");
      setApplied(true);
      onNavigate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setPending(false);
    }
  };

  const changedCount = adjust.exercises.length;

  return (
    <div className="space-y-1">
      <button
        onClick={onClick}
        disabled={pending || applied}
        className="w-full rounded-xl px-4 py-3 text-[14px] font-semibold flex items-center justify-between gap-3 active:scale-[0.99] transition-transform disabled:opacity-60"
        style={{
          background: applied ? "var(--bg-elevated)" : "var(--accent)",
          color: applied ? "var(--fg-muted)" : "#0a0a0a",
          border: `1px solid ${applied ? "var(--border-strong)" : "var(--accent)"}`,
        }}
      >
        <span className="flex items-center gap-2">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {applied ? (
              <path d="M20 6 9 17l-5-5" />
            ) : (
              <path d="M3 12a9 9 0 0 1 15.3-6.4L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.3 6.4L3 16M3 21v-5h5" />
            )}
          </svg>
          {applied
            ? "Workout updated"
            : pending
              ? "Updating…"
              : "Update my workout"}
        </span>
        <span className="text-[11px] opacity-80 text-right leading-tight">
          {applied ? "sets already done kept" : "rest of today's session"}
          <br />
          {changedCount} ex
        </span>
      </button>
      {error && (
        <p className="text-[11px] px-1" style={{ color: "#ef4444" }}>
          {error}
        </p>
      )}
    </div>
  );
}

const NO_PICKS: Record<number, number> = {};

/// A prescribed session: the card, the button that starts it, and cues — all
/// three following whichever options the athlete has tapped.
function PlanReply({
  plan,
  picks,
  onPick,
  busy,
  onNavigate,
  onCues,
}: {
  plan: WorkoutPlan;
  picks: Record<number, number>;
  onPick: (exercise: number, option: number) => void;
  busy: boolean;
  onNavigate: () => void;
  onCues: (message: string) => void;
}) {
  const chosen = applyPicks(plan, picks);
  return (
    <>
      <CoachPlanCard plan={plan} picks={picks} onPick={onPick} />
      <LogPlanButton plan={chosen} onNavigate={onNavigate} />
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          onCues(
            `Give me in-depth form cues for each of today's lifts: ${chosen.exercises
              .map((e) => e.name)
              .join(", ")}.`,
          )
        }
        className="w-full rounded-xl px-4 py-2.5 text-[13px] font-medium flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform disabled:opacity-50"
        style={{
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-strong)",
          color: "var(--fg-muted)",
        }}
      >
        <span>💡</span>
        Cues for these lifts
      </button>
    </>
  );
}

function LogPlanButton({
  plan,
  onNavigate,
}: {
  plan: WorkoutPlan;
  onNavigate: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Same model, and the same personal pace, as the live header's time left
  // (lib/sessionPace.ts) — warm-up block and ramp-up sets included.
  const pace = useSessionPace();
  const {
    lifts: exerciseCount,
    sets: totalSets,
    duration: durationLabel,
  } = planSize(plan, pace);

  const onClick = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/coach-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const body = await res.json();
      if (!res.ok || !body?.initial) {
        throw new Error(body?.error || "Couldn't build the workout");
      }
      // Reuse the existing voice-draft handoff: the /log?voice=1 page
      // hydrates WorkoutForm from sessionStorage["sl:voiceDraft"]. One
      // hop, one storage key, no new wiring on the form side.
      sessionStorage.setItem("sl:voiceDraft", JSON.stringify(body.initial));

      // Merge the coach's per-exercise rest prescriptions into the same
      // localStorage key the rest pill reads from. Existing prefs for
      // other exercises are preserved; only the lifts in today's plan
      // get overwritten so the timer fires at the right interval the
      // moment the athlete checks off a set.
      const REST_KEY = "strengthlab.rest.byExercise.v1";
      const restPrefs = (body.restPrefs ?? {}) as Record<string, number>;
      if (Object.keys(restPrefs).length > 0) {
        try {
          const raw = localStorage.getItem(REST_KEY);
          const cur = raw ? (JSON.parse(raw) as Record<string, number>) : {};
          localStorage.setItem(
            REST_KEY,
            JSON.stringify({ ...cur, ...restPrefs })
          );
        } catch {
          // ignore storage errors — rest pill just stays at its current value
        }
      }

      onNavigate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setPending(false);
    }
  };

  return (
    <div className="space-y-1">
      <button
        onClick={onClick}
        disabled={pending}
        className="w-full rounded-xl px-4 py-3 text-[14px] font-semibold flex items-center justify-between gap-3 active:scale-[0.99] transition-transform disabled:opacity-60"
        style={{
          background: "var(--accent)",
          color: "#0a0a0a",
          border: "1px solid var(--accent)",
        }}
      >
        <span className="flex items-center gap-2">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          {pending ? "Loading…" : "Do this workout"}
        </span>
        <span className="text-[11px] opacity-80 text-right leading-tight">
          {durationLabel}
          <br />
          {exerciseCount} ex · {totalSets} set{totalSets === 1 ? "" : "s"}
        </span>
      </button>
      {error && (
        <p className="text-[11px] px-1" style={{ color: "#ef4444" }}>
          {error}
        </p>
      )}
    </div>
  );
}

function PendingLogChip({
  pending,
  onConfirm,
  onDismiss,
}: {
  pending: PendingLog;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totalSets = pending.parsed.reduce((n, e) => n + e.sets.length, 0);
  const preview = pending.parsed
    .map((e) => {
      const setsStr = e.sets
        .map((s) => `${s.weight || "BW"}×${s.reps || "?"}`)
        .join(", ");
      return `${e.exerciseName} (${setsStr})`;
    })
    .join(" · ");

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't log");
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded-xl px-3 py-2.5 text-[12px] leading-tight flex items-center gap-3"
      style={{
        background: "var(--bg-card)",
        color: "var(--fg)",
        border: "1px solid var(--border)",
      }}
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          Log {totalSets} set{totalSets === 1 ? "" : "s"}?
        </p>
        <p
          className="text-[11px] mt-0.5 truncate"
          style={{ color: "var(--fg-muted)" }}
        >
          {preview}
        </p>
        {error && (
          <p className="text-[11px] mt-1" style={{ color: "#ef4444" }}>
            {error}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleConfirm}
          disabled={busy}
          aria-label="Log these sets"
          className="rounded-lg px-3 h-8 text-[12px] font-semibold inline-flex items-center gap-1 active:scale-[0.97] transition-transform disabled:opacity-60"
          style={{
            background: "var(--accent)",
            color: "#0a0a0a",
            border: "1px solid var(--accent)",
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12l5 5 9-11" />
          </svg>
          {busy ? "Logging…" : "Log"}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          disabled={busy}
          aria-label="Dismiss"
          className="w-8 h-8 rounded-lg inline-flex items-center justify-center active:scale-[0.97] transition-transform disabled:opacity-60"
          style={{
            background: "transparent",
            color: "var(--fg-muted)",
            border: "1px solid var(--border)",
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function LoggedChip({ logged }: { logged: LoggedSummary }) {
  const totalSets = logged.summary.reduce((n, e) => n + e.sets.length, 0);
  const preview = logged.summary
    .map((e) => {
      const setsStr = e.sets
        .map((s) => `${s.weight || "BW"}×${s.reps || "?"}`)
        .join(", ");
      return `${e.exerciseName} (${setsStr})`;
    })
    .join(" · ");
  return (
    <div
      className="rounded-xl px-3 py-2 text-[12px] leading-tight flex items-start gap-2"
      style={{
        background: "var(--accent-dim)",
        color: "var(--accent)",
        border: "1px solid rgba(34,197,94,0.35)",
      }}
    >
      <span className="shrink-0">✓</span>
      <div className="min-w-0">
        <p className="font-semibold">
          {logged.intoLive
            ? "Added to your session"
            : logged.created
              ? "Started a live session"
              : "Logged"}{" "}
          · {totalSets} set{totalSets === 1 ? "" : "s"}
        </p>
        <p
          className="text-[11px] mt-0.5 truncate"
          style={{ color: "var(--fg-muted)" }}
        >
          {preview}
        </p>
      </div>
    </div>
  );
}
