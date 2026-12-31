/// The one place that decides which clock an instant is read on. Anything shown
/// or grouped by local time goes through zonedFormat(), never a bare
/// Intl.DateTimeFormat (dates that are already plain UTC days are fine as is).
///
/// Zones whose rules changed more recently than the time zone data some
/// runtimes carry (Node ships 2025c at the time of writing). From `from` on,
/// `zone` keeps the same clock and every version of the data gets it right;
/// before `from`, the zone's own history is correct everywhere.
///
/// Alberta: UTC-7 in winter until 2026, then the clocks did not go back at
/// 2 AM on November 1, 2026 and it stays on UTC-6, like Saskatchewan. An entry
/// is harmless where the data is current, and can go once it is everywhere.
const CHANGED: Record<string, { from: number; zone: string }> = {
  "America/Edmonton": { from: Date.UTC(2026, 10, 1, 8), zone: "America/Regina" },
};

export type ZonedFormat = {
  format: (at: Date | number) => string;
  formatToParts: (at: Date | number) => Intl.DateTimeFormatPart[];
};

/// Intl.DateTimeFormat, with the rule picked for each instant it is given.
/// Without a `timeZone` it uses the device's own, as Intl does.
export function zonedFormat(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
): ZonedFormat {
  const own = new Intl.DateTimeFormat(locale, options);
  const change = CHANGED[options.timeZone ?? own.resolvedOptions().timeZone];
  if (!change) return own;
  const since = new Intl.DateTimeFormat(locale, { ...options, timeZone: change.zone });
  const pick = (at: Date | number) => (Number(at) >= change.from ? since : own);
  return {
    format: (at) => pick(at).format(at),
    formatToParts: (at) => pick(at).formatToParts(at),
  };
}
