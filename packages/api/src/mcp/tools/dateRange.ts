import { calendarDateAfter } from "@zenvend/domain";
import { AgentToolError } from "./AgentTool.ts";

/**
 * The one business is in San Diego, and nothing stores a zone yet. When a
 * business in another zone exists, this becomes a field on the org.
 */
export const BUSINESS_TIME_ZONE = "America/Los_Angeles";

/** The `from`/`to` description every dated tool shares. */
export const FROM_DESCRIPTION =
  "First day to include, as YYYY-MM-DD: a local calendar day in the business's time zone, inclusive.";
export const TO_DESCRIPTION =
  "Last day to include, as YYYY-MM-DD: a local calendar day in the business's time zone, inclusive of that whole day.";

export interface InstantRange {
  from: string | null;
  to: string | null;
}

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
// The zone is required: without one, the server reads the time in UTC.
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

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

/** The calendar day an instant falls on in BUSINESS_TIME_ZONE, as YYYY-MM-DD. */
export const localDateOf = (instant: string): string => {
  const parts = Object.fromEntries(
    zoneClock.formatToParts(Date.parse(instant)).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
};

/** How far the zone's wall clock is ahead of UTC at an instant (negative here). */
const zoneOffsetMsAt = (instantMs: number): number => {
  const parts = Object.fromEntries(
    zoneClock.formatToParts(instantMs).map((part) => [part.type, part.value]),
  );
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
const startOfLocalDayMs = (date: string): number => {
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  const guess = midnightUtc - zoneOffsetMsAt(midnightUtc);
  return midnightUtc - zoneOffsetMsAt(guess);
};

const isCalendarDate = (value: string): boolean => CALENDAR_DATE.test(value);

const assertIsoInstant = (value: string): void => {
  if (!ISO_INSTANT.test(value) || Number.isNaN(Date.parse(value))) {
    throw new AgentToolError(
      `"${value}" is not a date. Use YYYY-MM-DD, or a full ISO instant with a time zone such as 2026-11-01T07:00:00Z.`,
    );
  }
};

/** 2026-02-30 either fails to parse or rolls over to March; a real date survives the trip. */
const assertRealDate = (date: string): void => {
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(midnightUtc) || new Date(midnightUtc).toISOString().slice(0, 10) !== date) {
    throw new AgentToolError(`${date} is not a real date. Use YYYY-MM-DD.`);
  }
};

const instantFrom = (from: string | undefined): string | null => {
  if (from === undefined) {
    return null;
  }
  if (!isCalendarDate(from)) {
    assertIsoInstant(from);
    return from;
  }
  assertRealDate(from);
  return new Date(startOfLocalDayMs(from)).toISOString();
};

const instantTo = (to: string | undefined): string | null => {
  if (to === undefined) {
    return null;
  }
  if (!isCalendarDate(to)) {
    assertIsoInstant(to);
    return to;
  }
  assertRealDate(to);
  const nextDayStart = startOfLocalDayMs(calendarDateAfter(to, 1));
  return new Date(nextDayStart - 1).toISOString();
};

/**
 * A tool's `from`/`to` as the inclusive instants the repositories filter on.
 * A YYYY-MM-DD is a whole local day in BUSINESS_TIME_ZONE; anything else, such
 * as a full ISO instant, passes through as given.
 */
export const instantRangeFor = (input: {
  from?: string;
  to?: string;
}): InstantRange => {
  const range = { from: instantFrom(input.from), to: instantTo(input.to) };
  if (
    range.from !== null &&
    range.to !== null &&
    Date.parse(range.from) > Date.parse(range.to)
  ) {
    throw new AgentToolError(
      `The window starts on ${input.from} but ends earlier, on ${input.to}. Swap them or pick a later end.`,
      { from: input.from, to: input.to },
    );
  }
  return range;
};
