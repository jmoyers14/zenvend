import { describe, expect, it } from "bun:test";
import { daysIn, performanceRangeFor } from "./performancePeriod.ts";

const NOW = new Date(2026, 11, 14, 15, 30);
const NO_CUSTOM = { from: "", to: "" };

describe("performanceRangeFor", () => {
  it("has no start for all time, and ends tonight", () => {
    const range = performanceRangeFor("all", { now: NOW, custom: NO_CUSTOM });

    expect(range?.from).toBeUndefined();
    expect(range?.to).toBe(new Date(2026, 11, 14, 23, 59, 59, 999).toISOString());
  });

  it("covers today and the 29 days before it for the last 30 days", () => {
    const range = performanceRangeFor("last30", { now: NOW, custom: NO_CUSTOM });

    expect(range?.from).toBe(new Date(2026, 10, 15).toISOString());
  });

  it("covers the whole of last month", () => {
    expect(performanceRangeFor("lastMonth", { now: NOW, custom: NO_CUSTOM })).toEqual({
      from: new Date(2026, 10, 1).toISOString(),
      to: new Date(2026, 10, 30, 23, 59, 59, 999).toISOString(),
    });
  });

  it("waits for both custom days, in order", () => {
    expect(performanceRangeFor("custom", { now: NOW, custom: { from: "2026-11-01", to: "" } })).toBeNull();
    expect(
      performanceRangeFor("custom", { now: NOW, custom: { from: "2026-11-10", to: "2026-11-01" } }),
    ).toBeNull();
    expect(
      performanceRangeFor("custom", { now: NOW, custom: { from: "2026-11-01", to: "2026-11-10" } }),
    ).toEqual({
      from: new Date(2026, 10, 1).toISOString(),
      to: new Date(2026, 10, 10, 23, 59, 59, 999).toISOString(),
    });
  });
});

describe("daysIn", () => {
  it("stops counting at now for a period that isn't over", () => {
    const thisMonth = performanceRangeFor("thisMonth", { now: NOW, custom: NO_CUSTOM });
    if (!thisMonth?.from) {
      throw new Error("this month has a start");
    }

    expect(daysIn({ from: thisMonth.from, to: thisMonth.to }, { now: NOW })).toBe(14);
  });
});
