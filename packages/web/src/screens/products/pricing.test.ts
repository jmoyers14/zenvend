import { describe, expect, it } from "bun:test";
import { buildInMachinesDisplay, buildPricingDisplay } from "./pricing.ts";
import type { ApiLastPurchase, ApiProductPricing } from "../../apiTypes.ts";

const CHEEZ_IT: ApiLastPurchase = {
  units: 30,
  totalCostCents: 1749,
  unitCostCents: 58,
  purchasedAt: "2026-10-24T00:00:00.000Z",
  vendor: "Costco",
};

const FREE_SAMPLE: ApiLastPurchase = {
  units: 12,
  totalCostCents: 0,
  unitCostCents: 0,
  purchasedAt: "2026-10-24T00:00:00.000Z",
  vendor: "Rep sample",
};

describe("buildPricingDisplay", () => {
  it("assembles every figure for the current price", () => {
    const display = buildPricingDisplay(CHEEZ_IT, 150);

    expect(display).toEqual({
      unitCostCents: 58,
      suggestedPriceCents: 150,
      marginFraction: display.marginFraction,
      grossPerUnitCents: 92,
      isUnderTarget: false,
    });
    expect(display.marginFraction).toBeCloseTo(0.6113, 4);
  });

  it("carries the domain's flag for a price below target", () => {
    expect(buildPricingDisplay(CHEEZ_IT, 125).isUnderTarget).toBe(true);
  });

  it("has no margin to report at an empty price field", () => {
    expect(buildPricingDisplay(CHEEZ_IT, 0).marginFraction).toBeNull();
  });

  it("passes through a free product's absent suggestion", () => {
    const display = buildPricingDisplay(FREE_SAMPLE, 100);

    expect(display.unitCostCents).toBe(0);
    expect(display.suggestedPriceCents).toBeNull();
    expect(display.isUnderTarget).toBe(false);
  });
});

const machinePrice = (
  machineName: string,
  priceCents: number,
  { marginFraction = 0.6, isUnderTargetMarkup = false } = {},
) => ({
  machineId: machineName,
  machineName,
  priceCents,
  slotCodes: ["A1"],
  marginFraction,
  isUnderTargetMarkup,
});

const pricingWith = (over: Partial<ApiProductPricing>): ApiProductPricing => ({
  productId: "cheez",
  lastPurchase: CHEEZ_IT,
  averageUnitCostCents: 55,
  suggestedPriceCents: 150,
  priceRange: null,
  machinePrices: [],
  ...over,
});

describe("buildInMachinesDisplay", () => {
  it("shows the margin at the lowest machine price", () => {
    const display = buildInMachinesDisplay(
      pricingWith({
        priceRange: { minPriceCents: 125, maxPriceCents: 175, machineCount: 2 },
        machinePrices: [
          machinePrice("Kisco", 175, { marginFraction: 0.67 }),
          machinePrice("Warehouse", 125, { marginFraction: 0.53, isUnderTargetMarkup: true }),
        ],
      }),
    );

    expect(display.marginFraction).toBe(0.53);
    expect(display.isUnderTarget).toBe(true);
    expect(display.suggestion).toEqual({ kind: "reprice", priceCents: 150 });
  });

  it("suggests nothing when every machine clears the target", () => {
    const display = buildInMachinesDisplay(
      pricingWith({
        priceRange: { minPriceCents: 175, maxPriceCents: 175, machineCount: 1 },
        machinePrices: [machinePrice("Kisco", 175)],
      }),
    );

    expect(display.suggestion).toBeNull();
  });

  it("flags a $0 slot, which the markup rule alone would let through", () => {
    const display = buildInMachinesDisplay(
      pricingWith({
        priceRange: { minPriceCents: 0, maxPriceCents: 0, machineCount: 1 },
        machinePrices: [machinePrice("Kisco", 0, { marginFraction: null })],
      }),
    );

    expect(display.suggestion).toEqual({ kind: "reprice", priceCents: 150 });
  });

  it("offers a starting price for a product in no machine", () => {
    const display = buildInMachinesDisplay(pricingWith({}));

    expect(display.range).toBeNull();
    expect(display.marginFraction).toBeNull();
    expect(display.suggestion).toEqual({ kind: "new-slot", priceCents: 150 });
  });

  it("has no margin or suggestion with no cost yet", () => {
    const display = buildInMachinesDisplay(
      pricingWith({
        lastPurchase: null,
        averageUnitCostCents: null,
        suggestedPriceCents: null,
        priceRange: { minPriceCents: 150, maxPriceCents: 150, machineCount: 1 },
        machinePrices: [machinePrice("Kisco", 150, { marginFraction: null })],
      }),
    );

    expect(display.marginFraction).toBeNull();
    expect(display.isUnderTarget).toBe(false);
    expect(display.suggestion).toBeNull();
  });
});
