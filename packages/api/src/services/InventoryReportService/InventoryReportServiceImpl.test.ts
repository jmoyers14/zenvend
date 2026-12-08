import { beforeEach, describe, expect, it } from "bun:test";
import { businessDayToday, calendarDateAfter } from "@zenvend/domain";
import { ServiceError } from "../errors.ts";
import { InventoryServiceImpl } from "../InventoryService/InventoryServiceImpl.ts";
import type { InventoryService } from "../InventoryService/InventoryService.ts";
import {
  FakeInventoryReportRepository,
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
import { InventoryReportServiceImpl } from "./InventoryReportServiceImpl.ts";

const ORG = "org_1";
const NOV_30 = "2026-11-30";

describe("InventoryReportService", () => {
  let reports: FakeInventoryReportRepository;
  let storageCounts: FakeStorageCountRepository;
  let purchases: FakePurchaseRepository;
  let visits: FakeVisitRepository;
  let inventory: InventoryService;
  let service: InventoryReportServiceImpl;
  let snackId: string;
  let oneStopId: string;
  let cheetosId: string;
  let pistachioId: string;
  let seq = 0;

  const key = (prefix: string) => `${prefix}_${(seq += 1)}`;

  const buy = (productId: string, units: number, totalCostCents: number, purchasedAt = "2026-11-01T18:00:00.000Z") =>
    purchases.seed(ORG, {
      purchasedAt,
      vendor: "Costco",
      lines: [{ productId, units, totalCostCents, packId: null }],
      receiptTotalCents: totalCostCents,
      notes: null,
      clientRequestId: key("buy"),
    });

  const count = (countedOn: string, units: number, status: "draft" | "complete" = "complete") =>
    storageCounts.seed(ORG, {
      countedOn,
      status,
      lines: [{ productId: cheetosId, units }],
      notes: null,
      clientRequestId: key("count"),
    });

  const start = (asOf = NOV_30, clientRequestId = key("report")) => service.start(ORG, { asOf, clientRequestId });

  const errorCodeOf = (promise: Promise<unknown>) =>
    promise.then(
      () => "resolved",
      (caught: unknown) => (caught instanceof ServiceError ? caught.code : String(caught)),
    );

  beforeEach(() => {
    reports = new FakeInventoryReportRepository();
    storageCounts = new FakeStorageCountRepository();
    purchases = new FakePurchaseRepository();
    visits = new FakeVisitRepository();
    const machines = new FakeMachineRepository();
    const locations = new FakeLocationRepository();
    const products = new FakeProductRepository();
    inventory = new InventoryServiceImpl(visits, machines, locations, products, purchases, storageCounts);
    service = new InventoryReportServiceImpl(reports, storageCounts, inventory);

    oneStopId = locations.seed(ORG, locationInput({ name: "One Stop" })).id;
    snackId = machines.seed(ORG, machineInput({ name: "Snack Machine", locationId: oneStopId })).id;
    cheetosId = products.seed(ORG, productInput({ name: "Cheetos" })).id;
    pistachioId = products.seed(ORG, productInput({ name: "Pistachios Sweet Chili" })).id;
    // 30 for $14.10: 47¢ each.
    buy(cheetosId, 30, 1410);
    visits.seed(
      ORG,
      visitInput({
        machineId: snackId,
        locationId: oneStopId,
        countedAt: "2026-11-28T19:00:00.000Z",
        clientRequestId: key("visit"),
        lines: [
          { slotCode: "A1", productId: cheetosId, remaining: 0, added: 10, removed: 0, removedReason: null, priceCents: 150, par: 10, bestBy: null },
          { slotCode: "A2", productId: pistachioId, remaining: 0, added: 6, removed: 0, removedReason: null, priceCents: 200, par: 10, bestBy: null },
        ],
      }),
    );
  });

  const finishedReport = async () => {
    const report = await start();
    const counted = count(NOV_30, 30);
    await service.setStorageCount(ORG, report.id, counted.id);
    return service.finish(ORG, report.id);
  };

  describe("start", () => {
    it("starts a draft with no storage count and no snapshot", async () => {
      const report = await start();

      expect(report).toMatchObject({ asOf: NOV_30, status: "draft", storageCountId: null, snapshot: null });
    });

    it("returns the original report when a start is retried, and opens the day's report on a second start", async () => {
      const first = await start(NOV_30, "same");

      expect((await start(NOV_30, "same")).id).toBe(first.id);
      expect((await start(NOV_30)).id).toBe(first.id);
    });

    it("says a retried start's report was deleted rather than returning it", async () => {
      const report = await start(NOV_30, "gone");
      await service.remove(ORG, report.id);

      expect(await errorCodeOf(start(NOV_30, "gone"))).toBe("NOT_FOUND");
    });

    it("refuses a day that hasn't happened yet", async () => {
      expect(await errorCodeOf(start(calendarDateAfter(businessDayToday(), 1)))).toBe("BAD_REQUEST");
    });
  });

  describe("setStorageCount", () => {
    it("points a draft at a count on or before its day, a draft count included", async () => {
      const report = await start();
      const draftCount = count(NOV_30, 3, "draft");

      const updated = await service.setStorageCount(ORG, report.id, draftCount.id);

      expect(updated.storageCountId).toBe(draftCount.id);
    });

    it("refuses a count after the report's day, or one that isn't there", async () => {
      const report = await start();
      const later = count("2026-12-01", 3);

      expect(await errorCodeOf(service.setStorageCount(ORG, report.id, later.id))).toBe("BAD_REQUEST");
      expect(await errorCodeOf(service.setStorageCount(ORG, report.id, "missing"))).toBe("NOT_FOUND");
    });

    it("refuses to change a finished report", async () => {
      const report = await finishedReport();
      const other = count("2026-11-29", 3);

      expect(await errorCodeOf(service.setStorageCount(ORG, report.id, other.id))).toBe("CONFLICT");
    });
  });

  describe("finish", () => {
    it("freezes each line's units, unit cost and value, the totals, the day and when it finished", async () => {
      const before = Date.now();

      const report = await finishedReport();

      const snapshot = report.snapshot;
      expect(report.status).toBe("finished");
      expect(snapshot?.asOf).toBe(NOV_30);
      expect(Date.parse(snapshot?.finishedAt ?? "")).toBeGreaterThanOrEqual(before - 1000);
      expect(snapshot?.totals).toEqual({ valueCents: 470 + 1410, units: 46, noCostUnits: 6 });
      expect(snapshot?.places.map((place) => [place.name, place.units, place.valueCents])).toEqual([
        ["Snack Machine", 16, 470],
        ["Storage", 30, 1410],
      ]);
      expect(snapshot?.places[0].lines).toEqual([
        { productId: cheetosId, productName: "Cheetos", units: 10, unitCostCents: 47, valueCents: 470 },
        { productId: pistachioId, productName: "Pistachios Sweet Chili", units: 6, unitCostCents: null, valueCents: null },
      ]);
    });

    it("values storage from the report's own count, not a newer one", async () => {
      const report = await start();
      const older = count("2026-11-15", 10);
      count(NOV_30, 30);
      await service.setStorageCount(ORG, report.id, older.id);

      const finished = await service.finish(ORG, report.id);

      expect(finished.snapshot?.places.at(-1)?.units).toBe(10);
    });

    it("needs a complete storage count", async () => {
      const report = await start();
      expect(await errorCodeOf(service.finish(ORG, report.id))).toBe("CONFLICT");

      const draftCount = count(NOV_30, 3, "draft");
      await service.setStorageCount(ORG, report.id, draftCount.id);
      expect(await errorCodeOf(service.finish(ORG, report.id))).toBe("CONFLICT");

      await storageCounts.markComplete(ORG, draftCount.id);
      expect((await service.finish(ORG, report.id)).status).toBe("finished");
    });

    it("treats a deleted count as no count", async () => {
      const report = await start();
      const counted = count(NOV_30, 30);
      await service.setStorageCount(ORG, report.id, counted.id);
      await storageCounts.softDelete(ORG, counted.id);

      expect(await errorCodeOf(service.finish(ORG, report.id))).toBe("CONFLICT");
      expect((await service.review(ORG, report.id)).storageCount).toBeNull();
    });

    it("refuses a report that's already finished", async () => {
      const report = await finishedReport();

      expect(await errorCodeOf(service.finish(ORG, report.id))).toBe("CONFLICT");
    });
  });

  describe("after finishing", () => {
    it("keeps the snapshot when a purchase moves the cost, and review reports the difference", async () => {
      const report = await finishedReport();
      const frozen = structuredClone(report.snapshot);
      // 30 more Cheetos at 67¢: the average becomes 57¢.
      buy(cheetosId, 30, 2010, "2026-12-03T18:00:00.000Z");

      const stored = await service.get(ORG, report.id);
      const review = await service.review(ORG, report.id);

      expect(stored.snapshot).toEqual(frozen);
      expect(stored.snapshot?.totals.valueCents).toBe(470 + 1410);
      expect(stored.snapshot?.places[0].lines[0].unitCostCents).toBe(47);
      expect(review.value.totals.valueCents).toBe(570 + 1710);
      expect(review.drift).toMatchObject({ valueCents: 400, units: 0 });
      expect(review.drift?.changedPlaces.map((place) => [place.name, place.change, place.frozen, place.live])).toEqual([
        ["Snack Machine", "cost", { units: 16, valueCents: 470 }, { units: 16, valueCents: 570 }],
        ["Storage", "cost", { units: 30, valueCents: 1410 }, { units: 30, valueCents: 1710 }],
      ]);
    });

    it("calls a newer visit a count change, even when it leaves the same figures", async () => {
      const report = await finishedReport();
      visits.seed(
        ORG,
        visitInput({
          machineId: snackId,
          locationId: oneStopId,
          countedAt: "2026-11-29T19:00:00.000Z",
          clientRequestId: key("visit"),
          lines: [
            { slotCode: "A1", productId: cheetosId, remaining: 10, added: 0, removed: 0, removedReason: null, priceCents: 150, par: 10, bestBy: null },
            { slotCode: "A2", productId: pistachioId, remaining: 6, added: 0, removed: 0, removedReason: null, priceCents: 200, par: 10, bestBy: null },
          ],
        }),
      );

      const review = await service.review(ORG, report.id);

      expect(review.drift).toMatchObject({ valueCents: 0, units: 0 });
      expect(review.drift?.changedPlaces.map((place) => [place.name, place.change])).toEqual([["Snack Machine", "count"]]);
    });

    it("counts no storage once a finished report's count is deleted, rather than another count", async () => {
      const report = await finishedReport();
      const counted = await service.review(ORG, report.id);
      await storageCounts.softDelete(ORG, counted.storageCount?.id ?? "");
      count("2026-11-29", 5);

      const review = await service.review(ORG, report.id);

      expect(review.drift?.changedPlaces.map((place) => [place.name, place.change, place.live])).toEqual([
        ["Storage", "count", { units: 0, valueCents: 0 }],
      ]);
    });

    it("reports no changed places when nothing moved", async () => {
      const report = await finishedReport();

      const review = await service.review(ORG, report.id);

      expect(review.drift).toEqual({ valueCents: 0, units: 0, changedPlaces: [] });
    });

    it("reads a finished report without working out a value", async () => {
      const report = await finishedReport();
      inventory.value = () => {
        throw new Error("get must read only the stored report");
      };

      expect((await service.get(ORG, report.id)).snapshot).toEqual(report.snapshot);
      expect((await service.list(ORG))[0].snapshot).toEqual(report.snapshot);
    });

    it("values no storage for a draft with no count chosen, even when a complete count exists", async () => {
      const report = await start();
      count(NOV_30, 30);

      const review = await service.review(ORG, report.id);
      const storage = review.value.places.find((place) => place.kind === "storage");

      expect(storage).toMatchObject({ source: null, units: 0, valueCents: 0 });
      expect(review.value.totals.valueCents).toBe(470);
    });

    it("gives a draft's review no drift", async () => {
      const report = await start();

      expect((await service.review(ORG, report.id)).drift).toBeNull();
    });
  });

  describe("reopen and finish again", () => {
    it("clears the snapshot and keeps the count, and Finish freezes the new cost", async () => {
      const report = await finishedReport();
      buy(cheetosId, 30, 2010, "2026-12-03T18:00:00.000Z");

      const reopened = await service.reopen(ORG, report.id);
      expect(reopened).toMatchObject({ status: "draft", snapshot: null, storageCountId: report.storageCountId });

      const refinished = await service.finish(ORG, report.id);

      expect(refinished.snapshot?.totals.valueCents).toBe(570 + 1710);
      expect(refinished.snapshot?.places[0].lines[0].unitCostCents).toBe(57);
    });

    it("refuses to reopen a draft", async () => {
      const report = await start();

      expect(await errorCodeOf(service.reopen(ORG, report.id))).toBe("CONFLICT");
    });
  });

  describe("remove", () => {
    it("deletes a draft, freeing its day, and leaves its count alone", async () => {
      const report = await start();
      const counted = count(NOV_30, 30);
      await service.setStorageCount(ORG, report.id, counted.id);

      await service.remove(ORG, report.id);

      expect(await errorCodeOf(service.get(ORG, report.id))).toBe("NOT_FOUND");
      expect((await start()).id).not.toBe(report.id);
      expect(await storageCounts.findById(ORG, counted.id)).not.toBeNull();
    });

    it("refuses a finished report, which must be reopened first", async () => {
      const report = await finishedReport();

      expect(await errorCodeOf(service.remove(ORG, report.id))).toBe("CONFLICT");
      expect((await service.get(ORG, report.id)).status).toBe("finished");
    });
  });

  it("says NOT_FOUND for a report that isn't there", async () => {
    for (const call of [
      service.get(ORG, "missing"),
      service.review(ORG, "missing"),
      service.finish(ORG, "missing"),
      service.reopen(ORG, "missing"),
      service.remove(ORG, "missing"),
    ]) {
      expect(await errorCodeOf(call)).toBe("NOT_FOUND");
    }
  });
});
