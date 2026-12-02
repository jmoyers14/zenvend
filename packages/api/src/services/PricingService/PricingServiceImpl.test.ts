import { beforeEach, describe, expect, it } from "bun:test";
import { PricingServiceImpl } from "./PricingServiceImpl.ts";
import { PurchaseServiceImpl } from "../PurchaseService/PurchaseServiceImpl.ts";
import {
  FakeMachineRepository,
  FakePackRepository,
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

  it("costs a product bought only inside a pack, from its share of the pack", async () => {
    const packs = new FakePackRepository();
    const pack = packs.seed(ORG, {
      name: "Variety 24ct",
      barcodes: [],
      contents: [
        { productId: cokeId, units: 16 },
        { productId: gumId, units: 8 },
      ],
      active: true,
    });
    // Through PurchaseService, so the pack is split into per-product lines as in production.
    await new PurchaseServiceImpl(purchases, products, packs).create(ORG, {
      purchasedAt: "2026-11-02T00:00:00.000Z",
      vendor: "Sam's",
      lines: [],
      packLines: [{ packId: pack.id, qty: 2, totalCostCents: 3600 }],
      notes: null,
      clientRequestId: "req_pack",
    });

    const gum = await pricingFor(gumId);

    // 2 packs × 8 = 16 gum, carrying 16/48 of $36.00.
    expect(gum?.lastPurchase).toMatchObject({ units: 16, totalCostCents: 1200, unitCostCents: 75 });
    expect(gum?.averageUnitCostCents).toBe(75);
    expect(gum?.suggestedPriceCents).toBe(175);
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
    expect(coke?.machinePrices).toMatchObject([
      { machineName: "Kisco Break Room", priceCents: 200, isUnderTargetMarkup: false },
      { machineName: "Warehouse", priceCents: 75, isUnderTargetMarkup: true },
    ]);
    expect((await pricingFor(gumId))?.priceRange).toBeNull();
  });

  it("prices every product in a mixed slot at the slot's price", async () => {
    seedMachine("Kisco Break Room", [
      { slotCode: "A1", productId: cokeId, priceCents: 175 },
      { slotCode: "A1", productId: gumId, priceCents: 175 },
    ]);

    const [coke, gum] = await Promise.all([pricingFor(cokeId), pricingFor(gumId)]);

    for (const row of [coke, gum]) {
      expect(row?.machinePrices).toMatchObject([
        { machineName: "Kisco Break Room", priceCents: 175, slotCodes: ["A1"] },
      ]);
    }
  });

  it("groups slots at one price and splits a second price within one machine", async () => {
    seedMachine("Kisco Break Room", [
      { slotCode: "A1", productId: cokeId, priceCents: 175 },
      { slotCode: "C4", productId: cokeId, priceCents: 225 },
      { slotCode: "B3", productId: cokeId, priceCents: 175 },
    ]);
    seedMachine("Warehouse", [{ slotCode: "B2", productId: cokeId, priceCents: 200 }]);

    const coke = await pricingFor(cokeId);

    expect(coke?.machinePrices).toMatchObject([
      { machineName: "Kisco Break Room", priceCents: 175, slotCodes: ["A1", "B3"] },
      { machineName: "Kisco Break Room", priceCents: 225, slotCodes: ["C4"] },
      { machineName: "Warehouse", priceCents: 200, slotCodes: ["B2"] },
    ]);
    // Machines, not entries.
    expect(coke?.priceRange).toEqual({ minPriceCents: 175, maxPriceCents: 225, machineCount: 2 });
  });

  it("works out each machine's margin against the last price paid", async () => {
    seedPurchase("2026-10-24T00:00:00.000Z", "Costco", [
      { productId: cokeId, units: 36, totalCostCents: 1439 },
    ]);
    seedMachine("Kisco Break Room", [{ slotCode: "A3", productId: cokeId, priceCents: 175 }]);
    seedMachine("Warehouse", [{ slotCode: "B2", productId: cokeId, priceCents: 75 }]);

    const coke = await pricingFor(cokeId);

    // 1 - 1439 / (36 × 175) = 77.2%; at 75c it's 46.7%, under 2.25x.
    expect(coke?.machinePrices[0]?.marginFraction).toBeCloseTo(0.7716, 4);
    expect(coke?.machinePrices[1]?.marginFraction).toBeCloseTo(0.467, 4);
  });

  it("states no margin for a product in a machine but never bought", async () => {
    seedMachine("Kisco Break Room", [{ slotCode: "A1", productId: gumId, priceCents: 150 }]);

    const gum = await pricingFor(gumId);

    expect(gum?.lastPurchase).toBeNull();
    expect(gum?.priceRange).toEqual({ minPriceCents: 150, maxPriceCents: 150, machineCount: 1 });
    expect(gum?.machinePrices[0]).toMatchObject({ marginFraction: null, isUnderTargetMarkup: false });
  });

  it("returns one row per product in list order, ignoring lines for products not listed", async () => {
    const removed = products.seed(ORG, productInput({ name: "Removed" }));
    await products.softDelete(ORG, removed.id);
    seedPurchase("2026-11-02T00:00:00.000Z", "Sam's", [
      { productId: removed.id, units: 12, totalCostCents: 600 },
    ]);

    const rows = await service.list(ORG);

    expect(rows.map((row) => row.productId)).toEqual([cokeId, gumId]);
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
