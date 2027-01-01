import { describe, expect, it } from "bun:test";
import { automaticSlotCodeFor, slotCodeFor, slotWhenSold } from "./reportedSlots.ts";

const machine = {
  slots: [["3", "5"], ["12", "112"]],
  slotCodeMappings: [{ reportedSlotCode: "0005", slotCode: "12" }],
};

describe("slotCodeFor", () => {
  it("is the mapped slot, over the one with the same number", () => {
    expect(slotCodeFor("0005", machine)).toBe("12");
    expect(automaticSlotCodeFor("0005", machine)).toBe("5");
  });

  it("is the slot with the same number once leading zeros are gone", () => {
    expect(slotCodeFor("0003", machine)).toBe("3");
    expect(slotCodeFor("0112", machine)).toBe("112");
  });

  it("is null when nothing matches", () => {
    expect(slotCodeFor("0099", machine)).toBeNull();
    expect(slotCodeFor("0000", machine)).toBeNull();
  });
});

describe("slotWhenSold", () => {
  const planograms = [
    { effectiveFrom: "2026-12-31T00:00:00.000Z", slots: [{ slotCode: "5", productId: "oreo", priceCents: 250 }] },
    {
      effectiveFrom: "2026-11-01T00:00:00.000Z",
      slots: [
        { slotCode: "3", productId: "dasani", priceCents: 200 },
        { slotCode: "5", productId: "amos", priceCents: 150 },
        { slotCode: "5", productId: "chips-ahoy", priceCents: 150 },
      ],
    },
  ];

  it("has every product in a mixed slot, front to back, and the slot's one price", () => {
    expect(slotWhenSold({ slotCode: "5", soldAt: "2026-12-30T23:59:59.999Z", planograms })).toEqual({
      productIds: ["amos", "chips-ahoy"],
      priceCents: 150,
    });
  });

  it("uses a planogram from the instant it takes effect", () => {
    expect(slotWhenSold({ slotCode: "5", soldAt: "2026-12-31T00:00:00.000Z", planograms })).toEqual({
      productIds: ["oreo"],
      priceCents: 250,
    });
  });

  it("is null for a slot that planogram didn't fill, or before the first one", () => {
    expect(slotWhenSold({ slotCode: "3", soldAt: "2027-01-01T00:00:00.000Z", planograms })).toBeNull();
    expect(slotWhenSold({ slotCode: "5", soldAt: "2026-10-01T00:00:00.000Z", planograms })).toBeNull();
  });
});
