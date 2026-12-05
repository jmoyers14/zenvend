import { beforeEach, describe, expect, it } from "bun:test";
import type { VisitInput } from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import {
  FakeLocationRepository,
  FakeMachineRepository,
  FakePackRepository,
  FakePlanogramRepository,
  FakeProductRepository,
  FakePurchaseRepository,
  FakeVisitRepository,
  locationInput,
  machineInput,
  productInput,
  visitInput,
} from "../test-support/fakes.ts";
import { ProductDetailServiceImpl } from "./ProductDetailServiceImpl.ts";

const ORG = "org_1";

type VisitLineInput = VisitInput["lines"][number];

describe("ProductDetailService", () => {
  let products: FakeProductRepository;
  let purchases: FakePurchaseRepository;
  let planograms: FakePlanogramRepository;
  let machines: FakeMachineRepository;
  let locations: FakeLocationRepository;
  let visits: FakeVisitRepository;
  let packs: FakePackRepository;
  let service: ProductDetailServiceImpl;
  let redBullId: string;
  let monsterId: string;
  let kiscoId: string;

  beforeEach(() => {
    products = new FakeProductRepository();
    purchases = new FakePurchaseRepository();
    planograms = new FakePlanogramRepository();
    machines = new FakeMachineRepository();
    locations = new FakeLocationRepository();
    visits = new FakeVisitRepository();
    packs = new FakePackRepository();
    service = new ProductDetailServiceImpl(
      products,
      purchases,
      planograms,
      machines,
      locations,
      visits,
      packs,
    );
    redBullId = products.seed(ORG, productInput({ name: "Red Bull 12oz" })).id;
    monsterId = products.seed(ORG, productInput({ name: "Monster 16oz" })).id;
    kiscoId = locations.seed(ORG, locationInput({ name: "Kisco Senior Living" })).id;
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
      clientRequestId: `purchase_${(keySeq += 1)}`,
    });

  const seedMachine = (
    name: string,
    slots: { slotCode: string; productId: string; priceCents: number }[],
    { active = true, locationId = kiscoId }: { active?: boolean; locationId?: string } = {},
  ) => {
    const machine = machines.seed(ORG, machineInput({ name, active, locationId }));
    planograms.seed(ORG, {
      machineId: machine.id,
      effectiveFrom: "2026-11-01T00:00:00.000Z",
      slots: slots.map((slot) => ({ ...slot, par: 10 })),
    });
    return machine;
  };

  const line = (over: Partial<VisitLineInput>): VisitLineInput => ({
    slotCode: "146",
    productId: redBullId,
    remaining: 0,
    added: 0,
    removed: 0,
    removedReason: null,
    priceCents: 375,
    par: 10,
    bestBy: null,
    ...over,
  });

  const seedVisit = (machineId: string, countedAt: string, lines: VisitLineInput[]) =>
    visits.seed(
      ORG,
      visitInput({
        machineId,
        locationId: kiscoId,
        countedAt,
        lines,
        clientRequestId: `visit_${(keySeq += 1)}`,
      }),
    );

  it("rejects a product that does not exist", async () => {
    const missing = service.get(ORG, "0123456789abcdef01234567");

    await expect(missing).rejects.toBeInstanceOf(ServiceError);
    await expect(missing).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  describe("cost", () => {
    it("prices off the latest purchase and averages the whole history", async () => {
      seedPurchase("2026-10-29T17:00:00.000Z", "Rich2Snack", [
        { productId: redBullId, units: 16, totalCostCents: 2800 },
      ]);
      seedPurchase("2026-12-01T17:00:00.000Z", "Costco", [
        { productId: redBullId, units: 24, totalCostCents: 5088 },
      ]);

      const { cost } = await service.get(ORG, redBullId);

      expect(cost).toEqual({
        lastPurchase: {
          units: 24,
          totalCostCents: 5088,
          unitCostCents: 212,
          purchasedAt: "2026-12-01T17:00:00.000Z",
          vendor: "Costco",
        },
        // (2800 + 5088) / 40 units
        averageUnitCostCents: 197,
        suggestedPriceCents: expect.any(Number),
      });
    });

    it("has no cost, never a zero, for a product never bought", async () => {
      const detail = await service.get(ORG, redBullId);

      expect(detail.cost).toEqual({
        lastPurchase: null,
        averageUnitCostCents: null,
        suggestedPriceCents: null,
      });
      expect(detail.purchases).toEqual([]);
    });
  });

  describe("purchases", () => {
    it("lists one row per purchase, newest first, summing the product's lines and naming packs", async () => {
      const pack = packs.seed(ORG, {
        name: "Red Bull 24-pack",
        barcodes: [],
        contents: [{ productId: redBullId, units: 24 }],
        active: true,
      });
      const older = seedPurchase("2026-11-20T17:00:00.000Z", "Sam's Club", [
        { productId: redBullId, units: 12, totalCostCents: 2496 },
        { productId: monsterId, units: 12, totalCostCents: 3000 },
      ]);
      const newer = seedPurchase("2026-12-01T17:00:00.000Z", "Costco", [
        { productId: redBullId, units: 24, totalCostCents: 5088, packId: pack.id },
        { productId: redBullId, units: 2, totalCostCents: 500 },
      ]);
      seedPurchase("2026-11-25T17:00:00.000Z", "Costco", [
        { productId: monsterId, units: 12, totalCostCents: 3000 },
      ]);

      const { purchases: history } = await service.get(ORG, redBullId);

      expect(history).toEqual([
        {
          purchaseId: newer.id,
          purchasedAt: "2026-12-01T17:00:00.000Z",
          vendor: "Costco",
          units: 26,
          totalCostCents: 5588,
          unitCostCents: 215,
          packNames: ["Red Bull 24-pack"],
        },
        {
          purchaseId: older.id,
          purchasedAt: "2026-11-20T17:00:00.000Z",
          vendor: "Sam's Club",
          units: 12,
          totalCostCents: 2496,
          unitCostCents: 208,
          packNames: [],
        },
      ]);
    });

    it("has no unit cost for a purchase line with no units", async () => {
      seedPurchase("2026-12-01T17:00:00.000Z", "Costco", [
        { productId: redBullId, units: 0, totalCostCents: 0 },
      ]);

      const { purchases: history } = await service.get(ORG, redBullId);

      expect(history[0]?.unitCostCents).toBeNull();
    });
  });

  describe("machines", () => {
    it("lists every selling machine holding it, by name, with price and margin against the last price paid", async () => {
      seedPurchase("2026-12-01T17:00:00.000Z", "Costco", [
        { productId: redBullId, units: 24, totalCostCents: 4800 },
      ]);
      const residents = seedMachine("Kisco Residents", [
        { slotCode: "147", productId: redBullId, priceCents: 400 },
      ]);
      const breakRoom = seedMachine("Kisco Break Room", [
        { slotCode: "143", productId: redBullId, priceCents: 350 },
      ]);
      seedMachine("Retired", [{ slotCode: "A1", productId: redBullId, priceCents: 300 }], {
        active: false,
      });
      seedMachine("Monster only", [{ slotCode: "A1", productId: monsterId, priceCents: 300 }]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows.map((row) => row.machineId)).toEqual([breakRoom.id, residents.id]);
      expect(rows[1]).toMatchObject({
        machineName: "Kisco Residents",
        locationId: kiscoId,
        locationName: "Kisco Senior Living",
        slots: [
          {
            slotCode: "147",
            priceCents: 400,
            // (400 - 200) / 400
            marginFraction: 0.5,
            // 2x is under the 2.25x target markup.
            isUnderTargetMarkup: true,
            isShared: false,
          },
        ],
      });
    });

    it("has no margin when the product has never been bought", async () => {
      seedMachine("Kisco Residents", [{ slotCode: "147", productId: redBullId, priceCents: 400 }]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows[0]?.slots[0]).toMatchObject({ marginFraction: null, isUnderTargetMarkup: false });
    });

    it("reports no visit yet for a machine never visited", async () => {
      seedMachine("Kisco Break Room", [{ slotCode: "143", productId: redBullId, priceCents: 350 }]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows[0]).toMatchObject({
        lastVisitAt: null,
        unitsLeft: null,
        slots: [{ slotCode: "143", unitsLeft: null }],
      });
    });

    it("counts what was left after the latest visit: found, less removed, plus added", async () => {
      const machine = seedMachine("Kisco Residents", [
        { slotCode: "147", productId: redBullId, priceCents: 375 },
      ]);
      seedVisit(machine.id, "2026-11-20T15:00:00.000Z", [
        line({ slotCode: "147", remaining: 1, added: 9 }),
      ]);
      seedVisit(machine.id, "2026-12-03T15:00:00.000Z", [
        line({ slotCode: "147", remaining: 3, removed: 1, removedReason: "expired", added: 6 }),
      ]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows[0]).toMatchObject({
        lastVisitAt: "2026-12-03T15:00:00.000Z",
        unitsLeft: 8,
        slots: [{ slotCode: "147", unitsLeft: 8 }],
      });
    });

    it("reads only this product's units in a mixed slot, and marks the slot shared", async () => {
      const machine = seedMachine("Kisco Residents", [
        { slotCode: "146", productId: redBullId, priceCents: 375 },
        { slotCode: "146", productId: monsterId, priceCents: 375 },
        { slotCode: "147", productId: redBullId, priceCents: 375 },
      ]);
      seedVisit(machine.id, "2026-12-03T15:00:00.000Z", [
        line({ slotCode: "146", productId: redBullId, remaining: 1, added: 3 }),
        line({ slotCode: "146", productId: monsterId, remaining: 0, added: 5 }),
        line({ slotCode: "147", productId: redBullId, remaining: 2, added: 4 }),
      ]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows[0]).toMatchObject({
        unitsLeft: 10,
        slots: [
          { slotCode: "146", isShared: true, unitsLeft: 4 },
          { slotCode: "147", isShared: false, unitsLeft: 6 },
        ],
      });
    });

    it("leaves a slot the latest visit did not count unknown, and totals only the counted ones", async () => {
      const machine = seedMachine("Kisco Residents", [
        { slotCode: "146", productId: redBullId, priceCents: 375 },
        { slotCode: "150", productId: redBullId, priceCents: 375 },
      ]);
      seedVisit(machine.id, "2026-12-03T15:00:00.000Z", [
        line({ slotCode: "146", remaining: 2, added: 3 }),
        // A different product in 150 at the time: not this product's count.
        line({ slotCode: "150", productId: monsterId, remaining: 4, added: 0 }),
      ]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows[0]).toMatchObject({
        unitsLeft: 5,
        slots: [
          { slotCode: "146", unitsLeft: 5 },
          { slotCode: "150", unitsLeft: null },
        ],
      });
    });

    it("has no units left, but keeps the visit date, when no slot of the product was counted", async () => {
      const machine = seedMachine("Kisco Residents", [
        { slotCode: "150", productId: redBullId, priceCents: 375 },
      ]);
      seedVisit(machine.id, "2026-12-03T15:00:00.000Z", [
        line({ slotCode: "146", productId: monsterId, remaining: 4, added: 0 }),
      ]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows[0]).toMatchObject({
        lastVisitAt: "2026-12-03T15:00:00.000Z",
        unitsLeft: null,
        slots: [{ slotCode: "150", unitsLeft: null }],
      });
    });

    it("drops a machine whose current planogram no longer holds the product", async () => {
      const machine = seedMachine("Kisco Residents", [
        { slotCode: "146", productId: monsterId, priceCents: 375 },
      ]);
      // Taken out at the last visit: counted out with removed = remaining.
      seedVisit(machine.id, "2026-12-03T15:00:00.000Z", [
        line({ slotCode: "146", remaining: 3, removed: 3, removedReason: "transferred" }),
        line({ slotCode: "146", productId: monsterId, remaining: 0, added: 8 }),
      ]);

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows).toEqual([]);
    });

    it("has no location name when the machine's location is gone", async () => {
      seedMachine("Kisco Residents", [{ slotCode: "147", productId: redBullId, priceCents: 375 }], {
        locationId: "0123456789abcdef01234567",
      });

      const { machines: rows } = await service.get(ORG, redBullId);

      expect(rows[0]?.locationName).toBeNull();
    });
  });
});
