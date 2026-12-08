import { beforeEach, describe, expect, it } from "bun:test";
import type { RemovalReason } from "@zenvend/domain";
import type { VisitLine } from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import {
  FakeLocationRepository,
  FakeMachineRepository,
  FakeProductRepository,
  FakePurchaseRepository,
  FakeStorageCountRepository,
  FakeVisitRepository,
  locationInput,
  machineInput,
  productInput,
  visitInput,
} from "../test-support/fakes.ts";
import { InventoryServiceImpl } from "./InventoryServiceImpl.ts";

const ORG = "org_1";
const NOV_30 = "2026-11-30";

const line = (
  over: Partial<VisitLine> & Pick<VisitLine, "slotCode" | "productId">,
): VisitLine => ({
  remaining: 0,
  added: 0,
  removed: 0,
  removedReason: null,
  priceCents: 150,
  par: 10,
  bestBy: null,
  ...over,
});

const pulled = (units: number, reason: RemovalReason) => ({
  removed: units,
  removedReason: reason,
});

describe("InventoryService.value", () => {
  let visits: FakeVisitRepository;
  let machines: FakeMachineRepository;
  let locations: FakeLocationRepository;
  let products: FakeProductRepository;
  let purchases: FakePurchaseRepository;
  let storageCounts: FakeStorageCountRepository;
  let service: InventoryServiceImpl;
  let oneStopId: string;
  let snackId: string;
  let cheetosId: string;
  let pistachioId: string;
  let requestCount: number;

  const buy = (productId: string, units: number, totalCostCents: number) => {
    requestCount += 1;
    purchases.seed(ORG, {
      purchasedAt: "2026-11-01T18:00:00.000Z",
      vendor: "Costco",
      lines: [{ productId, units, totalCostCents, packId: null }],
      receiptTotalCents: totalCostCents,
      notes: null,
      clientRequestId: `buy_${requestCount}`,
    });
  };

  const visit = (machineId: string, countedAt: string, lines: VisitLine[], locationId = oneStopId) => {
    requestCount += 1;
    return visits.seed(
      ORG,
      visitInput({ machineId, locationId, countedAt, lines, clientRequestId: `visit_${requestCount}` }),
    );
  };

  const count = (
    countedOn: string,
    lines: { productId: string; units: number }[],
    status: "draft" | "complete" = "complete",
  ) => {
    requestCount += 1;
    return storageCounts.seed(ORG, {
      countedOn,
      status,
      lines,
      notes: null,
      clientRequestId: `count_${requestCount}`,
    });
  };

  beforeEach(() => {
    visits = new FakeVisitRepository();
    machines = new FakeMachineRepository();
    locations = new FakeLocationRepository();
    products = new FakeProductRepository();
    purchases = new FakePurchaseRepository();
    storageCounts = new FakeStorageCountRepository();
    service = new InventoryServiceImpl(visits, machines, locations, products, purchases, storageCounts);
    requestCount = 0;

    oneStopId = locations.seed(ORG, locationInput({ name: "One Stop" })).id;
    snackId = machines.seed(ORG, machineInput({ name: "Snack Machine", locationId: oneStopId })).id;
    cheetosId = products.seed(ORG, productInput({ name: "Cheetos" })).id;
    pistachioId = products.seed(ORG, productInput({ name: "Pistachios Sweet Chili" })).id;
    // 30 units for $14.10: 47¢ each, exactly.
    buy(cheetosId, 30, 1410);
  });

  it("values a machine at what its last visit left, not what it found", async () => {
    const counted = visit(snackId, "2026-11-28T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, remaining: 1, added: 9 }),
    ]);

    const value = await service.value(ORG, NOV_30);

    const [snack] = value.places;
    expect(snack).toMatchObject({
      kind: "machine",
      machineId: snackId,
      name: "Snack Machine",
      locationName: "One Stop",
      isActive: true,
      source: { kind: "visit", visitId: counted.id, countedAt: "2026-11-28T19:00:00.000Z" },
      units: 10,
      valueCents: 470,
      noCostUnits: 0,
    });
    expect(snack.lines).toEqual([
      { productId: cheetosId, productName: "Cheetos", units: 10, unitCostCents: 47, valueCents: 470 },
    ]);
    expect(value.totals).toEqual({ valueCents: 470, units: 10, noCostUnits: 0 });
  });

  it("uses the last visit on or before the end of the as-of day in San Diego", async () => {
    visit(snackId, "2026-11-20T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 4 })]);
    // 7pm Nov 30 in San Diego is already Dec 1 in UTC; it still belongs to Nov 30.
    const evening = visit(snackId, "2026-12-01T03:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, remaining: 2, added: 6 }),
    ]);
    visit(snackId, "2026-12-01T09:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 99 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.asOfEnd).toBe("2026-12-01T07:59:59.999Z");
    expect(value.places[0].source).toMatchObject({ visitId: evening.id });
    expect(value.places[0].units).toBe(8);
  });

  it("adds a product's slots, mixed slots included, into one line", async () => {
    visit(snackId, "2026-11-28T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, remaining: 2, added: 2 }),
      line({ slotCode: "A2", productId: cheetosId, added: 3 }),
      line({ slotCode: "A2", productId: pistachioId, added: 1 }),
    ]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0].lines.map(({ productName, units }) => [productName, units])).toEqual([
      ["Cheetos", 7],
      ["Pistachios Sweet Chili", 1],
    ]);
  });

  it("rounds each line once from the summed cost, not from a rounded unit cost", async () => {
    const chipsId = products.seed(ORG, productInput({ name: "Chips" })).id;
    // 52.7¢ each: 7 units are 368.9¢ → $3.69, where a rounded 53¢ × 7 would say $3.71.
    buy(chipsId, 30, 1581);
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: chipsId, added: 7 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0].valueCents).toBe(369);
  });

  it("gives each line its exact average unit cost, unrounded, so a frozen line can be explained", async () => {
    const chipsId = products.seed(ORG, productInput({ name: "Chips" })).id;
    buy(chipsId, 30, 1581);
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: chipsId, added: 7 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0].lines[0]).toMatchObject({ unitCostCents: 52.7, valueCents: 369 });
  });

  it("lists a product with no cost as null and leaves it out of the total, never as $0", async () => {
    visit(snackId, "2026-11-28T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, added: 10 }),
      line({ slotCode: "A2", productId: pistachioId, added: 6 }),
    ]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0].lines).toContainEqual({
      productId: pistachioId,
      productName: "Pistachios Sweet Chili",
      units: 6,
      unitCostCents: null,
      valueCents: null,
    });
    expect(value.places[0]).toMatchObject({ units: 16, valueCents: 470, noCostUnits: 6 });
    expect(value.totals).toEqual({ valueCents: 470, units: 16, noCostUnits: 6 });
  });

  it("leaves out units pulled at the last visit", async () => {
    visit(snackId, "2026-11-28T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, remaining: 3, ...pulled(3, "destocked") }),
      line({ slotCode: "A2", productId: cheetosId, remaining: 4, ...pulled(1, "expired"), added: 3 }),
    ]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0].lines).toEqual([
      { productId: cheetosId, productName: "Cheetos", units: 6, unitCostCents: 47, valueCents: 282 },
    ]);
  });

  it("drops a line pulled below zero and warns about it", async () => {
    const counted = visit(snackId, "2026-11-28T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, remaining: 1, ...pulled(3, "expired") }),
      line({ slotCode: "A2", productId: cheetosId, added: 5 }),
    ]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0].units).toBe(5);
    expect(value.warnings).toEqual([
      {
        kind: "negative-level",
        machineId: snackId,
        slotCode: "A1",
        productId: cheetosId,
        productName: "Cheetos",
        units: -2,
        visitId: counted.id,
      },
    ]);
  });

  it("warns about units the previous visit left that the last visit didn't count", async () => {
    const previous = visit(snackId, "2026-11-14T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, added: 10 }),
      line({ slotCode: "A2", productId: pistachioId, added: 4 }),
      line({ slotCode: "B1", productId: cheetosId, added: 0 }),
    ]);
    visit(snackId, "2026-11-28T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, remaining: 5, added: 5 }),
    ]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0].units).toBe(10);
    // B1 was left empty, so a missing line there is a closed slot, not a gap.
    expect(value.warnings).toEqual([
      {
        kind: "uncounted-slot",
        machineId: snackId,
        slotCode: "A2",
        productId: pistachioId,
        productName: "Pistachios Sweet Chili",
        units: 4,
        countedVisitId: previous.id,
        countedAt: "2026-11-14T19:00:00.000Z",
      },
    ]);
  });

  it("warns when a slot's product changed without a line for the outgoing one", async () => {
    visit(snackId, "2026-11-14T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 10 })]);
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: pistachioId, added: 8 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.warnings).toMatchObject([
      { kind: "uncounted-slot", slotCode: "A1", productId: cheetosId, units: 10 },
    ]);
  });

  it("warns about a slot skipped two visits running, naming the visit that last counted it", async () => {
    const counted = visit(snackId, "2026-11-10T19:00:00.000Z", [
      line({ slotCode: "A1", productId: cheetosId, added: 10 }),
      line({ slotCode: "A2", productId: pistachioId, added: 4 }),
    ]);
    visit(snackId, "2026-11-20T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, remaining: 8 })]);
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, remaining: 6 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.warnings).toEqual([
      {
        kind: "uncounted-slot",
        machineId: snackId,
        slotCode: "A2",
        productId: pistachioId,
        productName: "Pistachios Sweet Chili",
        units: 4,
        countedVisitId: counted.id,
        countedAt: "2026-11-10T19:00:00.000Z",
      },
    ]);
  });

  it("takes an uncounted slot's units from the newest visit that counted it", async () => {
    visit(snackId, "2026-11-10T19:00:00.000Z", [line({ slotCode: "A2", productId: pistachioId, added: 4 })]);
    const newer = visit(snackId, "2026-11-20T19:00:00.000Z", [line({ slotCode: "A2", productId: pistachioId, remaining: 2 })]);
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 10 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.warnings).toMatchObject([
      { kind: "uncounted-slot", slotCode: "A2", units: 2, countedVisitId: newer.id },
    ]);
  });

  it("never warns about a slot closed at 0, however long ago", async () => {
    visit(snackId, "2026-11-10T19:00:00.000Z", [line({ slotCode: "A2", productId: pistachioId, added: 4 })]);
    visit(snackId, "2026-11-14T19:00:00.000Z", [
      line({ slotCode: "A2", productId: pistachioId, remaining: 4, ...pulled(4, "destocked") }),
    ]);
    visit(snackId, "2026-11-20T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 10 })]);
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, remaining: 8 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.warnings).toEqual([]);
  });

  it("lists a machine with no visit by then as counting nothing", async () => {
    visit(snackId, "2026-12-02T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 10 })]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places[0]).toMatchObject({
      machineId: snackId,
      locationName: "One Stop",
      source: null,
      units: 0,
      valueCents: 0,
      lines: [],
    });
  });

  it("counts an inactive machine's stock, and skips an inactive machine never visited", async () => {
    const retiredId = machines.seed(
      ORG,
      machineInput({ name: "Break Room Combo", locationId: oneStopId, active: false }),
    ).id;
    machines.seed(ORG, machineInput({ name: "Never Used", locationId: oneStopId, active: false }));
    visit(retiredId, "2026-11-24T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 4 })]);

    const value = await service.value(ORG, NOV_30);

    const names = value.places.map((place) => place.name);
    expect(names).toEqual(["Break Room Combo", "Snack Machine", "Storage"]);
    expect(value.places[0]).toMatchObject({ isActive: false, units: 4 });
  });

  it("leaves out a deleted machine", async () => {
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 10 })]);
    await machines.softDelete(ORG, snackId);

    const value = await service.value(ORG, NOV_30);

    expect(value.places.map((place) => place.kind)).toEqual(["storage"]);
    expect(value.totals.units).toBe(0);
  });

  it("names a machine by where it stood at the visit, and orders same-named machines by location", async () => {
    const greenId = locations.seed(ORG, locationInput({ name: "Green Horizons" })).id;
    const movedId = machines.seed(ORG, machineInput({ name: "Snack Machine", locationId: oneStopId })).id;
    visit(snackId, "2026-11-28T19:00:00.000Z", []);
    visit(movedId, "2026-11-28T19:00:00.000Z", [], greenId);

    const value = await service.value(ORG, NOV_30);

    expect(value.places.map((place) => place.locationName)).toEqual(["Green Horizons", "One Stop", null]);
  });

  it("ends with storage, uncounted when there's no complete count by then", async () => {
    const value = await service.value(ORG, NOV_30);

    expect(value.places.at(-1)).toEqual({
      kind: "storage",
      machineId: null,
      name: "Storage",
      locationName: null,
      isActive: null,
      source: null,
      units: 0,
      valueCents: 0,
      noCostUnits: 0,
      lines: [],
    });
    expect(value.unusedStorageDraft).toBeNull();
  });

  it("values storage from the latest complete count on or before the day", async () => {
    count("2026-10-31", [{ productId: cheetosId, units: 99 }]);
    const used = count("2026-11-28", [
      { productId: cheetosId, units: 30 },
      { productId: pistachioId, units: 12 },
    ]);
    count("2026-12-01", [{ productId: cheetosId, units: 5 }]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places.at(-1)).toEqual({
      kind: "storage",
      machineId: null,
      name: "Storage",
      locationName: null,
      isActive: null,
      source: { kind: "storageCount", storageCountId: used.id, countedOn: "2026-11-28" },
      units: 42,
      valueCents: 1410,
      noCostUnits: 12,
      lines: [
        { productId: cheetosId, productName: "Cheetos", units: 30, unitCostCents: 47, valueCents: 1410 },
        {
          productId: pistachioId,
          productName: "Pistachios Sweet Chili",
          units: 12,
          unitCostCents: null,
          valueCents: null,
        },
      ],
    });
  });

  it("adds storage into the totals", async () => {
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 10 })]);
    count("2026-11-30", [{ productId: cheetosId, units: 30 }]);

    const value = await service.value(ORG, NOV_30);

    expect(value.totals).toEqual({ valueCents: 470 + 1410, units: 40, noCostUnits: 0 });
  });

  it("leaves out a product counted as 0", async () => {
    count("2026-11-30", [{ productId: cheetosId, units: 0 }]);

    const value = await service.value(ORG, NOV_30);

    expect(value.places.at(-1)?.lines).toEqual([]);
    expect(value.places.at(-1)?.source).not.toBeNull();
  });

  it("never values a draft, and names one newer than the count used", async () => {
    count("2026-11-28", [{ productId: cheetosId, units: 30 }]);
    const draft = count("2026-11-30", [{ productId: cheetosId, units: 3 }], "draft");

    const value = await service.value(ORG, NOV_30);

    expect(value.places.at(-1)?.units).toBe(30);
    expect(value.unusedStorageDraft).toEqual({ storageCountId: draft.id, countedOn: "2026-11-30" });
  });

  it("names a draft even when there's no complete count to use", async () => {
    const draft = count("2026-11-30", [{ productId: cheetosId, units: 3 }], "draft");

    const value = await service.value(ORG, NOV_30);

    expect(value.places.at(-1)?.source).toBeNull();
    expect(value.unusedStorageDraft).toEqual({ storageCountId: draft.id, countedOn: "2026-11-30" });
  });

  it("values storage from a chosen count instead of the latest one", async () => {
    const chosen = count("2026-11-15", [{ productId: cheetosId, units: 10 }]);
    count("2026-11-28", [{ productId: cheetosId, units: 30 }]);

    const value = await service.value(ORG, NOV_30, { storageCountId: chosen.id });

    expect(value.places.at(-1)).toMatchObject({
      source: { kind: "storageCount", storageCountId: chosen.id, countedOn: "2026-11-15" },
      units: 10,
    });
  });

  it("counts nothing for a chosen count that's a draft or was deleted", async () => {
    const draft = count("2026-11-30", [{ productId: cheetosId, units: 3 }], "draft");
    const deleted = count("2026-11-28", [{ productId: cheetosId, units: 30 }]);
    await storageCounts.softDelete(ORG, deleted.id);

    const fromDraft = await service.value(ORG, NOV_30, { storageCountId: draft.id });
    const fromDeleted = await service.value(ORG, NOV_30, { storageCountId: deleted.id });

    expect(fromDraft.places.at(-1)?.source).toBeNull();
    expect(fromDraft.unusedStorageDraft).toEqual({ storageCountId: draft.id, countedOn: "2026-11-30" });
    expect(fromDeleted.places.at(-1)?.source).toBeNull();
  });

  it("counts no storage when told there's no count, even with a complete one on the day", async () => {
    count("2026-11-28", [{ productId: cheetosId, units: 30 }]);

    const value = await service.value(ORG, NOV_30, { storageCountId: null });

    expect(value.places.at(-1)).toMatchObject({ source: null, units: 0, valueCents: 0 });
  });

  it("refuses a day that hasn't happened yet", async () => {
    const error = await service.value(ORG, "2999-01-01").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe("BAD_REQUEST");
  });

  it("reads only the org's own data", async () => {
    visit(snackId, "2026-11-28T19:00:00.000Z", [line({ slotCode: "A1", productId: cheetosId, added: 10 })]);

    const value = await service.value("org_2", NOV_30);

    expect(value.places.map((place) => place.kind)).toEqual(["storage"]);
  });
});
