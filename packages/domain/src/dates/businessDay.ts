import { type CalendarDate, calendarDateAfter } from "./calendar.ts";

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
const zoneOffsetMsAt = (instantMs: number): number => {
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

/**
 * Midnight is never inside a DST jump in this zone (they happen at 2am), so
 * one correction after the first guess lands exactly.
 */
const startOfBusinessDayMs = (date: CalendarDate): number => {
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  const guess = midnightUtc - zoneOffsetMsAt(midnightUtc);
  return midnightUtc - zoneOffsetMsAt(guess);
};

/** Local midnight of a business day, as an ISO instant. */
export const startOfBusinessDay = (date: CalendarDate): string =>
  new Date(startOfBusinessDayMs(date)).toISOString();

/** The last millisecond of a business day, so "on or before Nov 30" includes all of it. */
export const endOfBusinessDay = (date: CalendarDate): string =>
  new Date(startOfBusinessDayMs(calendarDateAfter(date, 1)) - 1).toISOString();

/** The business's calendar day of an ISO instant: a 4:20pm visit on Nov 30 is Nov 30, not UTC's Dec 1. */
export const businessDayOf = (iso: string): CalendarDate => {
  const parts = zonePartsAt(Date.parse(iso));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

/** Reads the wall clock unless given an instant. */
export const businessDayToday = (now: Date = new Date()): CalendarDate =>
  businessDayOf(now.toISOString());
