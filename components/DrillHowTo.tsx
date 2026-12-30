import type { DrillSteps } from "@/lib/drillSteps";

// Numbered how-to for one drill: the overview's expanded row and the live player.
export default function DrillHowTo({ how }: { how: DrillSteps }) {
  // Coach-written steps may leave some of these out.
  const notes = [
    ["Feel it", how.feel],
    ["Easier", how.easier],
    ["Avoid", how.avoid],
  ].filter(([, text]) => text);
  return (
    <div className="text-left text-[13px] leading-relaxed" style={{ color: "var(--fg)" }}>
      <p>
        <span className="font-semibold">Set up: </span>
        {how.setup}
      </p>
      <ol className="mt-2.5 space-y-1.5">
        {how.steps.map((s, i) => (
          <li key={i} className="flex gap-2.5">
            <span
              className="font-semibold tabular-nums shrink-0"
              style={{ color: "var(--accent)" }}
            >
              {i + 1}
            </span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      <div className="mt-2.5 space-y-1" style={{ color: "var(--fg-muted)" }}>
        {notes.map(([label, text]) => (
          <p key={label}>
            <span className="font-semibold" style={{ color: "var(--fg)" }}>
              {label}:{" "}
            </span>
            {text}
          </p>
        ))}
      </div>
    </div>
  );
}
