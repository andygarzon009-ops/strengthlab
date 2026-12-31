/// Stands in for the sleep card on a night with nothing recorded.
export default function NoSleepCard({ title, text }: { title: string; text: string }) {
  return (
    <div className="mb-5">
      <p className="label mb-2">{title}</p>
      <div
        className="rounded-2xl px-5 py-8 text-center"
        style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
      >
        <p className="text-[13px]" style={{ color: "var(--fg-muted)" }}>
          {text}
        </p>
      </div>
    </div>
  );
}
