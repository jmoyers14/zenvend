import { monthAfter, monthOf, monthRange } from "../dashboard/month.ts";
import { endOfLocalDayIso, startOfLocalDayIso } from "../purchases/dateRange.ts";
import { dateInputFor } from "../../utils/dates.ts";

export type PeriodId = "all" | "last30" | "thisMonth" | "lastMonth" | "custom";

/** What `productPerformance.byProduct` takes. No `from` is all time. */
export interface PerformanceRange {
  from?: string;
  to: string;
}

/** Custom days as "YYYY-MM-DD", straight off the date inputs. */
export interface CustomDays {
  from: string;
  to: string;
}

const MS_PER_DAY = 86_400_000;

/**
 * The window for a period, in the browser's time zone. Null while a custom
 * period is missing a day. "Last 30 days" is today and the 29 before it.
 */
export const performanceRangeFor = (
  period: PeriodId,
  { now, custom }: { now: Date; custom: CustomDays },
): PerformanceRange | null => {
  const endOfToday = endOfLocalDayIso(dateInputFor(now));
  switch (period) {
    case "all":
      return { to: endOfToday };
    case "last30": {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
      return { from: startOfLocalDayIso(dateInputFor(start)), to: endOfToday };
    }
    case "thisMonth":
      return monthRange(monthOf(now));
    case "lastMonth":
      return monthRange(monthAfter(monthOf(now), -1));
    case "custom":
      if (!custom.from || !custom.to || custom.from > custom.to) {
        return null;
      }
      return { from: startOfLocalDayIso(custom.from), to: endOfLocalDayIso(custom.to) };
  }
};

/** Whole days from `from` to the earlier of `to` and now, counting today. */
export const daysIn = (range: { from: string; to: string }, { now }: { now: Date }): number => {
  const endMs = Math.min(Date.parse(range.to), now.getTime());
  return Math.max(1, Math.ceil((endMs - Date.parse(range.from)) / MS_PER_DAY));
};
