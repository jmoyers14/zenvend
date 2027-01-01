import { describe, expect, it } from "bun:test";
import type { ApiExpectedSlot } from "../../apiTypes.ts";
import { formatMissingSince, slotsInReadingOrder } from "./expectedStock.ts";

const slot = (slotCode: string, over: Partial<ApiExpectedSlot> = {}): ApiExpectedSlot => ({
  slotCode,
  productIds: ["product-1"],
  uncountedProductIds: [],
  lastCount: { countedAt: "2026-12-28T18:00:00.000Z", unitsLeft: 4 },
  unitsSold: 0,
  expectedUnits: 4,
  salesMissingBefore: null,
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

    expect(slotsInReadingOrder(slots).map(({ slotCode }) => slotCode)).toEqual(["112", "139", "141", "140", "110", "113"]);
  });
});

describe("formatMissingSince", () => {
  const now = new Date(2026, 11, 31);
  const firstSoldAt = new Date(2026, 11, 29, 18, 4).toISOString();

  it("names the day of the first sale", () => {
    const countedAt = new Date(2026, 11, 28, 10).toISOString();

    expect(formatMissingSince({ firstSoldAt, countedAt, now })).toBe("Dec 29");
  });

  it("adds the time when the count was that same day", () => {
    const countedAt = new Date(2026, 11, 29, 10).toISOString();

    expect(formatMissingSince({ firstSoldAt, countedAt, now })).toBe("Dec 29, 6:04 PM");
  });
});
