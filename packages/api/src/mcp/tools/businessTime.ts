/**
 * The one business is in San Diego, and nothing stores a zone yet. When a
 * business in another zone exists, this becomes a field on the org.
 */
export const BUSINESS_TIME_ZONE = "America/Los_Angeles";

const zoneClock = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** The zone's wall clock at an instant, as numeric-string parts. */
const zonePartsAt = (instantMs: number): Record<string, string> =>
  Object.fromEntries(
    zoneClock.formatToParts(instantMs).map((part) => [part.type, part.value]),
  );

/** How far the zone's wall clock is ahead of UTC at an instant (negative here). */
export const zoneOffsetMsAt = (instantMs: number): number => {
  const parts = zonePartsAt(instantMs);
  const wallClockAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return wallClockAsUtc - Math.floor(instantMs / 1000) * 1000;
};

/** The business's calendar day of an ISO instant: a 4:20pm visit on Nov 30 is Nov 30, not UTC's Dec 1. */
export const formatDay = (iso: string): string => {
  const parts = zonePartsAt(Date.parse(iso));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
