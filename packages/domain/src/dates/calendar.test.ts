import { describe, expect, it } from "bun:test";
import { calendarDateAfter, calendarDaysUntil, isCalendarDate } from "./calendar.ts";

describe("calendarDateAfter", () => {
  it("crosses a month end", () => {
    expect(calendarDateAfter("2026-01-31", 1)).toBe("2026-02-01");
  });

  it("crosses a year end", () => {
    expect(calendarDateAfter("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("produces a leap day", () => {
    expect(calendarDateAfter("2028-02-28", 1)).toBe("2028-02-29");
  });

  // Fixed to UTC, so the US spring-forward boundary is a plain 24 hours and
  // cannot shift the result by a day.
  it("crosses a DST boundary without shifting", () => {
    expect(calendarDateAfter("2026-03-07", 1)).toBe("2026-03-08");
    expect(calendarDateAfter("2026-03-08", 1)).toBe("2026-03-09");
  });

  it("adds zero days", () => {
    expect(calendarDateAfter("2026-10-17", 0)).toBe("2026-10-17");
  });
});

describe("calendarDaysUntil", () => {
  it("counts forward", () => {
    expect(calendarDaysUntil("2026-10-27", "2026-10-17")).toBe(10);
  });

  it("is zero on the day", () => {
    expect(calendarDaysUntil("2026-10-17", "2026-10-17")).toBe(0);
  });

  it("goes negative once expired", () => {
    expect(calendarDaysUntil("2026-10-15", "2026-10-17")).toBe(-2);
  });
});

describe("isCalendarDate", () => {
  it("accepts a real YYYY-MM-DD day", () => {
    expect(isCalendarDate("2026-11-30")).toBe(true);
    expect(isCalendarDate("2028-02-29")).toBe(true);
  });

  it("refuses a day that doesn't exist, rather than rolling it over", () => {
    expect(isCalendarDate("2026-02-30")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
  });

  it("refuses anything that isn't exactly YYYY-MM-DD", () => {
    for (const value of ["Nov 30", "2026-11-30T12:00:00Z", "2026-1-3", ""]) {
      expect(isCalendarDate(value)).toBe(false);
    }
  });
});
