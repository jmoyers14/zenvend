import { beforeEach, describe, expect, it } from "bun:test";
import { PricingServiceImpl } from "./PricingServiceImpl.ts";
import {
  FakeMachineRepository,
  FakePlanogramRepository,
  FakeProductRepository,
  FakePurchaseRepository,
  machineInput,
  productInput,
} from "../test-support/fakes.ts";

const ORG = "org_1";

describe("PricingService", () => {
  let purchases: FakePurchaseRepository;
  let products: FakeProductRepository;
  let planograms: FakePlanogramRepository;
  let machines: FakeMachineRepository;
  let service: PricingServiceImpl;
  let cokeId: string;
  let gumId: string;

  beforeEach(() => {
    purchases = new FakePurchaseRepository();
    products = new FakeProductRepository();
    planograms = new FakePlanogramRepository();
    machines = new FakeMachineRepository();
    service = new PricingServiceImpl(products, purchases, planograms, machines);
    cokeId = products.seed(ORG, productInput({ name: "Coke 12oz" })).id;
    gumId = products.seed(ORG, productInput({ name: "Gum 15ct" })).id;
  });

  let keySeq = 0;
  const seedPurchase = (
    purchasedAt: string,
    vendor: string,
    lines: { productId: string; units: number; totalCostCents: number; packId?: string }[],
  ) =>
    purchases.seed(ORG, {
      purchasedAt,
      vendor,
      lines: lines.map((line) => ({ packId: null, ...line })),
      receiptTotalCents: null,
      notes: null,
      clientRequestId: `req_${(keySeq += 1)}`,
    });

  const seedMachine = (
    name: string,
    slots: { slotCode: string; productId: string; priceCents: number }[],
    { active = true }: { active?: boolean } = {},
  ) => {
    const machine = machines.seed(ORG, machineInput({ name, active }));
    planograms.seed(ORG, {
      machineId: machine.id,
      effectiveFrom: "2026-11-01T00:00:00.000Z",
      slots: slots.map((slot) => ({ ...slot, par: 10 })),
    });
    return machine;
  };

  const pricingFor = async (productId: string) => {
    const rows = await service.list(ORG);
    return rows.find((row) => row.productId === productId);
  };

  it("prices off the latest purchase and averages the whole history", async () => {
    seedPurchase("2026-08-01T00:00:00.000Z", "Sam's", [
      { productId: cokeId, units: 36, totalCostCents: 1199 },
    ]);
    seedPurchase("2026-10-24T00:00:00.000Z", "Costco", [
      { productId: cokeId, units: 36, totalCostCents: 1439 },
    ]);

    const coke = await pricingFor(cokeId);

    expect(coke?.lastPurchase).toEqual({
      units: 36,
      totalCostCents: 1439,
      unitCostCents: 40,
      purchasedAt: "2026-10-24T00:00:00.000Z",
      vendor: "Costco",
    });
    expect(coke?.averageUnitCostCents).toBe(37);
    // 1439/36 = 39.97c; x2.25 = 90c, up to the next quarter.
    expect(coke?.suggestedPriceCents).toBe(100);
  });

  it("keeps a product never bought, with no cost rather than a zero", async () => {
    const gum = await pricingFor(gumId);

    expect(gum).toEqual({
      productId: gumId,
      lastPurchase: null,
      averageUnitCostCents: null,
      suggestedPriceCents: null,
      priceRange: null,
      machinePrices: [],
    });
  });

  it("costs a product bought only inside a pack", async () => {
    seedPurchase("2026-11-02T00:00:00.000Z", "Sam's", [
      { productId: gumId, units: 8, totalCostCents: 600, packId: "pack_variety" },
    ]);

    const gum = await pricingFor(gumId);

    expect(gum?.lastPurchase?.unitCostCents).toBe(75);
    expect(gum?.averageUnitCostCents).toBe(75);
  });

  it("prices each machine's current planogram, with margin against the last purchase", async () => {
    seedPurchase("2026-10-24T00:00:00.000Z", "Costco", [
      { productId: cokeId, units: 36, totalCostCents: 1439 },
    ]);
    const kisco = seedMachine("Kisco Break Room", [
      { slotCode: "A1", productId: cokeId, priceCents: 175 },
      { slotCode: "A1", productId: gumId, priceCents: 175 },
    ]);
    seedMachine("Warehouse", [{ slotCode: "B2", productId: cokeId, priceCents: 75 }]);
    // A newer version supersedes the first, as on the machine page.
    planograms.seed(ORG, {
      machineId: kisco.id,
      effectiveFrom: "2026-11-20T00:00:00.000Z",
      slots: [{ slotCode: "A1", productId: cokeId, priceCents: 200, par: 10 }],
    });

    const coke = await pricingFor(cokeId);

    expect(coke?.priceRange).toEqual({ minPriceCents: 75, maxPriceCents: 200, machineCount: 2 });
    expect(
      coke?.machinePrices.map(({ machineName, priceCents, isUnderTargetMarkup }) => ({
        machineName,
        priceCents,
        isUnderTargetMarkup,
      })),
    ).toEqual([
      { machineName: "Kisco Break Room", priceCents: 200, isUnderTargetMarkup: false },
      { machineName: "Warehouse", priceCents: 75, isUnderTargetMarkup: true },
    ]);
    expect((await pricingFor(gumId))?.priceRange).toBeNull();
  });

  it("leaves out retired and deleted machines", async () => {
    seedMachine("Retired", [{ slotCode: "A1", productId: cokeId, priceCents: 150 }], {
      active: false,
    });
    const deleted = seedMachine("Deleted", [{ slotCode: "A1", productId: cokeId, priceCents: 125 }]);
    await machines.softDelete(ORG, deleted.id);

    const coke = await pricingFor(cokeId);

    expect(coke?.priceRange).toBeNull();
    expect(coke?.machinePrices).toEqual([]);
  });

  it("never reaches across the org boundary", async () => {
    seedPurchase("2026-10-24T00:00:00.000Z", "Costco", [
      { productId: cokeId, units: 36, totalCostCents: 1439 },
    ]);
    seedMachine("Kisco Break Room", [{ slotCode: "A1", productId: cokeId, priceCents: 175 }]);

    expect(await service.list("org_2")).toEqual([]);
  });
});
