import { describe, expect, it } from "bun:test";
import type { ApiExpectedSlot } from "../../apiTypes.ts";
import { describeMissingSales, slotsInReadingOrder } from "./expectedStock.ts";

const slot = (slotCode: string, over: Partial<ApiExpectedSlot> = {}): ApiExpectedSlot => ({
  slotCode,
  productIds: ["product-1"],
  uncountedProductIds: [],
  lastCount: { countedAt: "2026-12-28T18:00:00.000Z", unitsLeft: 4 },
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

    expect(slotsInReadingOrder(slots).map(({ slotCode }) => slotCode)).toEqual(["112", "139", "141", "140", "110", "113"]);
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
