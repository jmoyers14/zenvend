import { describe, expect, it } from "bun:test";
import { countsTowardRate, knownDaysIn, perDayAcross } from "./salesRate.ts";

describe("countsTowardRate", () => {
  it("counts a machine that carries the product with 7 known days", () => {
    expect(countsTowardRate({ isCarrying: true, knownDays: 7 })).toBe(true);
  });

  it("doesn't count a machine with only 6 known days", () => {
    expect(countsTowardRate({ isCarrying: true, knownDays: 6 })).toBe(false);
  });

  it("doesn't count a machine that no longer carries the product, however long its history", () => {
    expect(countsTowardRate({ isCarrying: false, knownDays: 30 })).toBe(false);
  });
});

describe("perDayAcross", () => {
  it("adds up each counting machine's own pace", () => {
    expect(
      perDayAcross([
        { units: 14, knownDays: 14, isCarrying: true },
        { units: 7, knownDays: 7, isCarrying: true },
      ]),
    ).toBe(2);
  });

  it("leaves out machines that don't count", () => {
    expect(
      perDayAcross([
        { units: 16, knownDays: 21, isCarrying: true },
        { units: 5, knownDays: 28, isCarrying: false },
        { units: 5, knownDays: 2, isCarrying: true },
      ]),
    ).toBeCloseTo(16 / 21);
  });

  it("is null, too new to tell, when no machine counts", () => {
    expect(perDayAcross([{ units: 5, knownDays: 2, isCarrying: true }])).toBeNull();
    expect(perDayAcross([])).toBeNull();
  });
});

describe("knownDaysIn", () => {
  const day = (date: string) => `2026-11-${date}T17:00:00.000Z`;

  it("counts overlapping spans once", () => {
    expect(
      knownDaysIn([
        { from: day("13"), to: day("20") },
        { from: day("13"), to: day("20") },
        { from: day("20"), to: day("27") },
      ]),
    ).toBe(14);
  });

  it("leaves a gap between spans out", () => {
    expect(
      knownDaysIn([
        { from: day("01"), to: day("08") },
        { from: day("15"), to: day("22") },
      ]),
    ).toBe(14);
  });

  it("counts exact elapsed time, not calendar days", () => {
    expect(
      knownDaysIn([{ from: "2026-11-01T06:00:00.000Z", to: "2026-11-02T18:00:00.000Z" }]),
    ).toBe(1.5);
  });
});
