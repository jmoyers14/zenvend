import { describe, expect, it } from "bun:test";
import {
  buildMachinePrices,
  buildProductPricing,
  type PricedMachine,
  priceRangeFor,
} from "./productPricing.ts";
import type { ReplacementCostLine } from "./suggestedPrice.ts";

const machine = (
  machineId: string,
  machineName: string,
  slots: [slotCode: string, productId: string, priceCents: number][],
): PricedMachine => ({
  machineId,
  machineName,
  slots: slots.map(([slotCode, productId, priceCents]) => ({ slotCode, productId, priceCents })),
});

const line = (
  productId: string,
  units: number,
  totalCostCents: number,
  purchasedAt: string,
  vendor = "Costco",
): ReplacementCostLine => ({
  productId,
  purchaseId: `p-${purchasedAt}`,
  units,
  totalCostCents,
  purchasedAt,
  vendor,
});

describe("buildMachinePrices", () => {
  it("prices every product in a mixed slot at the slot's price", () => {
    const prices = buildMachinePrices([
      machine("m1", "Kisco Break Room", [
        ["A1", "doritos", 175],
        ["A1", "cheetos", 175],
      ]),
    ]);

    expect(prices.get("doritos")).toEqual([
      { machineId: "m1", machineName: "Kisco Break Room", priceCents: 175, slotCodes: ["A1"] },
    ]);
    expect(prices.get("cheetos")).toEqual([
      { machineId: "m1", machineName: "Kisco Break Room", priceCents: 175, slotCodes: ["A1"] },
    ]);
  });

  it("lists a product in two machines at different prices, by machine name", () => {
    const prices = buildMachinePrices([
      machine("m2", "Warehouse", [["B2", "coke", 200]]),
      machine("m1", "Kisco Break Room", [["A3", "coke", 175]]),
    ]);

    expect(prices.get("coke")).toEqual([
      { machineId: "m1", machineName: "Kisco Break Room", priceCents: 175, slotCodes: ["A3"] },
      { machineId: "m2", machineName: "Warehouse", priceCents: 200, slotCodes: ["B2"] },
    ]);
  });

  it("groups slots at one price and splits a second price within one machine", () => {
    const prices = buildMachinePrices([
      machine("m1", "Kisco Break Room", [
        ["A1", "coke", 175],
        ["C4", "coke", 200],
        ["B3", "coke", 175],
      ]),
    ]);

    expect(prices.get("coke")?.map(({ priceCents, slotCodes }) => ({ priceCents, slotCodes }))).toEqual([
      { priceCents: 175, slotCodes: ["A1", "B3"] },
      { priceCents: 200, slotCodes: ["C4"] },
    ]);
  });

  it("leaves a product in no machine absent", () => {
    expect(buildMachinePrices([]).has("coke")).toBe(false);
  });
});

describe("priceRangeFor", () => {
  it("is null for a product in no machine", () => {
    expect(priceRangeFor([])).toBeNull();
  });

  it("counts machines, not entries", () => {
    const prices = buildMachinePrices([
      machine("m1", "Kisco Break Room", [
        ["A1", "coke", 175],
        ["C4", "coke", 225],
      ]),
      machine("m2", "Warehouse", [["B2", "coke", 200]]),
    ]).get("coke");

    expect(priceRangeFor(prices ?? [])).toEqual({
      minPriceCents: 175,
      maxPriceCents: 225,
      machineCount: 2,
    });
  });
});

describe("buildProductPricing", () => {
  it("prices against the last purchase and averages the whole history", () => {
    const [coke] = buildProductPricing({
      productIds: ["coke"],
      purchaseLines: [
        line("coke", 36, 1199, "2026-08-01T00:00:00.000Z", "Sam's"),
        line("coke", 36, 1439, "2026-10-24T00:00:00.000Z"),
      ],
      machines: [
        machine("m1", "Kisco Break Room", [["A3", "coke", 175]]),
        machine("m2", "Warehouse", [["B2", "coke", 75]]),
      ],
    });

    expect(coke?.lastPurchase).toEqual({
      units: 36,
      totalCostCents: 1439,
      unitCostCents: 40,
      purchasedAt: "2026-10-24T00:00:00.000Z",
      vendor: "Costco",
    });
    // (1199 + 1439) / 72 = 36.6c
    expect(coke?.averageUnitCostCents).toBe(37);
    expect(coke?.suggestedPriceCents).toBe(100);
    expect(coke?.priceRange).toEqual({ minPriceCents: 75, maxPriceCents: 175, machineCount: 2 });
    // 1 - 1439 / (36 × 175) = 77.2%; at 75c it's 46.7%, under 2.25x.
    expect(coke?.machinePrices.map((price) => price.isUnderTargetMarkup)).toEqual([false, true]);
    expect(coke?.machinePrices[0]?.marginFraction).toBeCloseTo(0.7716, 4);
    expect(coke?.machinePrices[1]?.marginFraction).toBeCloseTo(0.4670, 4);
  });

  it("states no cost for a product never bought, never a $0 cost or margin", () => {
    const [takeover] = buildProductPricing({
      productIds: ["takeover"],
      purchaseLines: [],
      machines: [machine("m1", "Kisco Break Room", [["A1", "takeover", 150]])],
    });

    expect(takeover).toEqual({
      productId: "takeover",
      lastPurchase: null,
      averageUnitCostCents: null,
      suggestedPriceCents: null,
      priceRange: { minPriceCents: 150, maxPriceCents: 150, machineCount: 1 },
      machinePrices: [
        {
          machineId: "m1",
          machineName: "Kisco Break Room",
          priceCents: 150,
          slotCodes: ["A1"],
          marginFraction: null,
          isUnderTargetMarkup: false,
        },
      ],
    });
  });

  it("costs a pack-only purchase from its expanded line", () => {
    // A 24-count variety pack at $17.99, already split into per-product lines.
    const [chips] = buildProductPricing({
      productIds: ["chips"],
      purchaseLines: [line("chips", 8, 600, "2026-11-02T00:00:00.000Z", "Sam's")],
      machines: [],
    });

    expect(chips?.lastPurchase?.unitCostCents).toBe(75);
    expect(chips?.averageUnitCostCents).toBe(75);
    expect(chips?.suggestedPriceCents).toBe(175);
    expect(chips?.priceRange).toBeNull();
    expect(chips?.machinePrices).toEqual([]);
  });

  it("returns one row per product in the given order, ignoring lines for others", () => {
    const rows = buildProductPricing({
      productIds: ["gum", "coke"],
      purchaseLines: [line("deleted", 12, 600, "2026-11-02T00:00:00.000Z")],
      machines: [],
    });

    expect(rows.map((row) => row.productId)).toEqual(["gum", "coke"]);
  });
});
