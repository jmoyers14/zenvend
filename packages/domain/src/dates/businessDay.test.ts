import { describe, expect, it } from "bun:test";
import {
  businessDayOf,
  businessDayToday,
  endOfBusinessDay,
  startOfBusinessDay,
} from "./businessDay.ts";

describe("startOfBusinessDay", () => {
  it("is local midnight in daylight time", () => {
    expect(startOfBusinessDay("2026-07-04")).toBe("2026-07-04T07:00:00.000Z");
  });

  it("is local midnight in standard time", () => {
    expect(startOfBusinessDay("2026-12-01")).toBe("2026-12-01T08:00:00.000Z");
  });

  it("is local midnight on the day daylight saving ends", () => {
    expect(startOfBusinessDay("2026-11-01")).toBe("2026-11-01T07:00:00.000Z");
  });
});

describe("endOfBusinessDay", () => {
  it("is the last millisecond before the next local midnight", () => {
    expect(endOfBusinessDay("2026-11-30")).toBe("2026-12-01T07:59:59.999Z");
  });

  it("gives the 25-hour day daylight saving ends all 25 hours", () => {
    expect(endOfBusinessDay("2026-11-01")).toBe("2026-11-02T07:59:59.999Z");
  });

  it("gives the 23-hour day daylight saving starts only 23 hours", () => {
    expect(endOfBusinessDay("2026-03-08")).toBe("2026-03-09T06:59:59.999Z");
  });
});

describe("businessDayOf", () => {
  it("reads a late-afternoon visit as that local day, not UTC's next day", () => {
    expect(businessDayOf("2026-12-01T00:20:00.000Z")).toBe("2026-11-30");
  });

  it("reads the first local minute as the new day", () => {
    expect(businessDayOf("2026-12-01T08:00:00.000Z")).toBe("2026-12-01");
  });

  // The web and iOS apps store a purchase at local midday.
  it("keeps a purchase stored at local midday on its own day", () => {
    expect(businessDayOf("2026-11-30T20:00:00.000Z")).toBe("2026-11-30");
  });
});

describe("businessDayToday", () => {
  it("is the local day of the given instant", () => {
    expect(businessDayToday(new Date("2026-12-06T05:00:00.000Z"))).toBe("2026-12-05");
  });
});
