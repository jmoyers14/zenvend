import {
  businessDayToday,
  type CalendarDate,
  endOfBusinessDay,
  isCalendarDate,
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

/** The shape alone: it decides date versus instant, then `assertRealDate` checks the day exists. */
const hasCalendarDateShape = (value: string): boolean => CALENDAR_DATE.test(value);

const assertIsoInstant = (value: string): void => {
  if (!ISO_INSTANT.test(value) || Number.isNaN(Date.parse(value))) {
    throw new AgentToolError(
      `"${value}" is not a date. Use YYYY-MM-DD, or a full ISO instant with a time zone such as 2026-11-01T07:00:00Z.`,
    );
  }
};

const assertRealDate = (date: string): void => {
  if (!isCalendarDate(date)) {
    throw new AgentToolError(`${date} is not a real date. Use YYYY-MM-DD.`);
  }
};

const startInstantOf = (from: string): string => {
  if (!hasCalendarDateShape(from)) {
    assertIsoInstant(from);
    return from;
  }
  assertRealDate(from);
  return startOfBusinessDay(from);
};

const endInstantOf = (to: string): string => {
  if (!hasCalendarDateShape(to)) {
    assertIsoInstant(to);
    return to;
  }
  assertRealDate(to);
  return endOfBusinessDay(to);
};

const assertInOrder = (
  range: { from: string; to: string },
  input: { from?: string; to?: string },
): void => {
  if (Date.parse(range.from) > Date.parse(range.to)) {
    throw new AgentToolError(
      `The window starts on ${input.from} but ends earlier, on ${input.to}. Swap them or pick a later end.`,
      { from: input.from, to: input.to },
    );
  }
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
  const from = input.from === undefined ? null : startInstantOf(input.from);
  const to = input.to === undefined ? null : endInstantOf(input.to);
  if (from !== null && to !== null) {
    assertInOrder({ from, to }, input);
  }
  return { from, to };
};

/** `instantRangeFor` with both ends required. */
export const closedInstantRangeFor = (input: {
  from: string;
  to: string;
}): { from: string; to: string } => {
  const range = { from: startInstantOf(input.from), to: endInstantOf(input.to) };
  assertInOrder(range, input);
  return range;
};

/** The `asOf`/`date` description for tools that take one day. */
export const DAY_DESCRIPTION =
  "One local calendar day in the business's time zone, as YYYY-MM-DD.";

/** A day a tool can read: YYYY-MM-DD, real, and not after today in the business's zone. */
export const pastBusinessDayFrom = (value: string): CalendarDate => {
  if (!hasCalendarDateShape(value)) {
    throw new AgentToolError(`"${value}" is not a day. Use YYYY-MM-DD, such as 2026-11-30.`);
  }
  assertRealDate(value);
  if (value > businessDayToday()) {
    throw new AgentToolError(`${value} hasn't happened yet. Pick today or an earlier day.`);
  }
  return value;
};

