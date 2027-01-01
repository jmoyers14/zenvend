import { describe, expect, it } from "bun:test";
import type { ApiExpectedSlot } from "../../apiTypes.ts";
import { describeMissingSales, slotsInReadingOrder } from "./expectedStock.ts";

const DEC_28 = "2026-12-28T18:00:00.000Z";

const slot = (slotCode: string, over: Partial<ApiExpectedSlot> = {}): ApiExpectedSlot => ({
  slotCode,
  productIds: ["product-1"],
  uncountedProductIds: [],
  lastCount: { countedAt: DEC_28, unitsLeft: 4 },
  unitsSold: 0,
  expectedUnits: 4,
  missingSales: null,
  differentPrices: [],
  ...over,
});

describe("slotsInReadingOrder", () => {
  it("puts slots with sales or a warning first, each group in the machine's order", () => {
    const differentPrice = {
      priceCents: 350,
      slotPriceCents: 200,
      isDifferent: true,
      unitsSold: 1,
      lastSoldAt: "2026-12-29T18:00:00.000Z",
    };
    const slots = [
      slot("110"),
      slot("112", { expectedUnits: -1 }),
      slot("113", { lastCount: null, expectedUnits: null }),
      slot("139", { unitsSold: 1, expectedUnits: 3 }),
      slot("141", { expectedUnits: null, uncountedProductIds: ["product-2"] }),
      slot("140", { differentPrices: [differentPrice] }),
    ];

    const ordered = slotsInReadingOrder(slots, { latestVisitAt: DEC_28 });

    expect(ordered.map(({ slotCode }) => slotCode)).toEqual(["112", "139", "141", "140", "110", "113"]);
  });

  it("puts a skipped slot first when its own sales are missing, but not every slot when they all are", () => {
    const missingSales = { before: "2026-12-29T18:00:00.000Z", isCertain: true };
    const skippedCount = { countedAt: "2026-12-10T18:00:00.000Z", unitsLeft: 4 };
    const slots = [
      slot("110", { missingSales }),
      slot("112", { lastCount: skippedCount }),
      slot("113", { lastCount: skippedCount, missingSales }),
    ];

    const ordered = slotsInReadingOrder(slots, { latestVisitAt: DEC_28 });

    expect(ordered.map(({ slotCode }) => slotCode)).toEqual(["113", "110", "112"]);
  });
});

describe("describeMissingSales", () => {
  const now = new Date(2026, 11, 31);
  const missingSales = { before: new Date(2026, 11, 29, 18, 4).toISOString(), isCertain: true };

  it("names the day of the first sale", () => {
    const countedAt = new Date(2026, 11, 28, 10).toISOString();

    expect(describeMissingSales({ missingSales, countedAt, now })).toBe("Sales before Dec 29 are missing");
  });

  it("adds the time when the count was that same day", () => {
    const countedAt = new Date(2026, 11, 29, 10).toISOString();

    expect(describeMissingSales({ missingSales, countedAt, now })).toBe("Sales before Dec 29, 6:04 PM are missing");
  });
});
