import {
  businessDayToday,
  type CalendarDate,
  endOfBusinessDay,
  startOfBusinessDay,
} from "@zenvend/domain";
import { AgentToolError } from "./AgentTool.ts";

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
  return startOfBusinessDay(from);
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
  return endOfBusinessDay(to);
};

/**
 * A tool's `from`/`to` as the inclusive instants the repositories filter on.
 * A YYYY-MM-DD is a whole business day (San Diego); anything else, such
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

/** The `asOf`/`date` description for tools that take one day. */
export const DAY_DESCRIPTION =
  "One local calendar day in the business's time zone, as YYYY-MM-DD.";

/** A day a tool can read: YYYY-MM-DD, real, and not after today in the business's zone. */
export const pastBusinessDayFrom = (value: string): CalendarDate => {
  if (!isCalendarDate(value)) {
    throw new AgentToolError(`"${value}" is not a day. Use YYYY-MM-DD, such as 2026-11-30.`);
  }
  assertRealDate(value);
  if (value > businessDayToday()) {
    throw new AgentToolError(`${value} hasn't happened yet. Pick today or an earlier day.`);
  }
  return value;
};
