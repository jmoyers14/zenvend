import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import {
  LOCATION_REPOSITORY_TOKEN,
  type LocationRepository,
  PRODUCT_REPOSITORY_TOKEN,
  type ProductRepository,
  PURCHASE_REPOSITORY_TOKEN,
  type PurchaseRepository,
  SALE_REPOSITORY_TOKEN,
  type SaleRepository,
  VISIT_REPOSITORY_TOKEN,
  type VisitRepository,
} from "@zenvend/platform";
import { oidHex } from "@zenvend/platform/test-support";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import {
  container,
  INVENTORY_SERVICE_TOKEN,
  MACHINE_SERVICE_TOKEN,
  PLANOGRAM_SERVICE_TOKEN,
  PNL_SERVICE_TOKEN,
  SALE_SERVICE_TOKEN,
} from "../index.ts";
import type { InventoryService } from "../InventoryService/InventoryService.ts";
import type { MachineService } from "../MachineService/MachineService.ts";
import type { PlanogramService } from "../PlanogramService/PlanogramService.ts";
import type { PnlService } from "../PnlService/PnlService.ts";
import { locationInput, machineInput, productInput, saleInput } from "../test-support/fakes.ts";
import type { SaleService } from "./SaleService.ts";

/**
 * Reported sales across the real services and a real MongoDB.
 *
 * Skipped by default; run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";
const READER = { provider: "cantaloupe", deviceId: "VK000000001" } as const;
const DEC_1 = "2026-12-01T18:00:00.000Z";
const DEC_15 = "2026-12-15T18:00:00.000Z";
const DEC_30 = "2026-12-30T18:00:00.000Z";
const DEC_31 = "2026-12-31T18:00:00.000Z";

describe.skipIf(!ENABLED)("reported sales against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let locationId: string;
  const machines = container.resolve<MachineService>(MACHINE_SERVICE_TOKEN);
  const saleService = container.resolve<SaleService>(SALE_SERVICE_TOKEN);
  const sales = container.resolve<SaleRepository>(SALE_REPOSITORY_TOKEN);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all(Object.values(mongoose.models).map((registered) => registered.init()));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.models).map((registered) => registered.deleteMany({})));
    const location = await container
      .resolve<LocationRepository>(LOCATION_REPOSITORY_TOKEN)
      .create(ORG, locationInput());
    locationId = location.id;
  });

  const createMachine = (name: string) =>
    machines.create(ORG, machineInput({ locationId, name, slots: [["5", "12"]] }));

  it("leaves one machine with the reader, and all its sales, when many link it at once", async () => {
    const candidates = await Promise.all(Array.from({ length: 8 }, (_, index) => createMachine(`Machine ${index}`)));
    await Promise.all(Array.from({ length: 20 }, () => sales.record(ORG, saleInput({ soldAt: DEC_30 }))));

    const results = await Promise.allSettled(
      candidates.map(({ id }) => machines.linkCardReader(ORG, id, { cardReader: READER, linkedAt: DEC_1 })),
    );

    const refusals = results.flatMap((result) => (result.status === "rejected" ? [result.reason.code] : []));
    expect(refusals.every((code) => code === "CONFLICT")).toBe(true);
    const holders = (await machines.list(ORG)).filter(({ cardReader }) => cardReader);
    expect(holders).toHaveLength(1);
    const saleMachineIds = await mongoose.connection.collection("sales").distinct("machineId");
    expect(saleMachineIds.map(String)).toEqual([holders[0]!.id]);
    expect(await machines.listUnfinishedCardReaderLinks(ORG)).toEqual([]);
  });

  it("ends finished, with only the sales since the date it kept, when one machine is linked from many dates at once", async () => {
    const { id } = await createMachine("Break Room");
    const dates = Array.from({ length: 8 }, (_, index) => `2026-12-${10 + index}T18:00:00.000Z`);
    await Promise.all(dates.map((soldAt) => sales.record(ORG, saleInput({ soldAt }))));

    await Promise.all(
      dates.map((linkedAt) => machines.linkCardReader(ORG, id, { cardReader: READER, linkedAt })),
    );

    const linkedAt = (await machines.get(ORG, id))?.cardReaderLinkedAt ?? "";
    const attached = await sales.findSoldItems(ORG, { cardReader: READER, machineId: id });
    expect(attached.map(({ soldAt }) => soldAt).sort()).toEqual(dates.filter((date) => date >= linkedAt));
    expect(await machines.listUnfinishedCardReaderLinks(ORG)).toEqual([]);
  });

  it("gives the same P&L and inventory value with and without sales", async () => {
    const { category: _, ...dasani } = productInput({ name: "Dasani" });
    const product = await container
      .resolve<ProductRepository>(PRODUCT_REPOSITORY_TOKEN)
      .create(ORG, { ...dasani, categoryId: oidHex("water") });
    await container.resolve<PurchaseRepository>(PURCHASE_REPOSITORY_TOKEN).create(ORG, {
      purchasedAt: DEC_1,
      vendor: "Costco",
      receiptTotalCents: 2400,
      notes: null,
      clientRequestId: "purchase-1",
      lines: [{ productId: product.id, packId: null, units: 48, totalCostCents: 2400 }],
    });
    const machine = await createMachine("Drink machine");
    await container.resolve<PlanogramService>(PLANOGRAM_SERVICE_TOKEN).create(ORG, {
      machineId: machine.id,
      effectiveFrom: DEC_1,
      slots: [{ slotCode: "5", productId: product.id, par: 10, priceCents: 200 }],
    });
    const visits = container.resolve<VisitRepository>(VISIT_REPOSITORY_TOKEN);
    for (const [countedAt, remaining] of [[DEC_1, 0], [DEC_30, 4]] as const) {
      await visits.create(ORG, {
        machineId: machine.id,
        locationId,
        planogramId: null,
        countedAt,
        recordedByUserId: "user_1",
        notes: null,
        clientRequestId: `visit-${countedAt}`,
        lines: [
          {
            slotCode: "5",
            productId: product.id,
            remaining,
            added: 10 - remaining,
            removed: 0,
            removedReason: null,
            priceCents: 200,
            par: 10,
            bestBy: null,
          },
        ],
      });
    }

    const pnl = container.resolve<PnlService>(PNL_SERVICE_TOKEN);
    const inventory = container.resolve<InventoryService>(INVENTORY_SERVICE_TOKEN);
    const range = { from: DEC_1, to: "2026-12-31T23:59:59.000Z" };
    const readBooks = async () => ({
      byMachine: await pnl.byMachine(ORG, machine.id, range),
      sheet: await pnl.sheet(ORG, range),
      inventory: await inventory.value(ORG, "2026-12-31"),
    });
    const withoutSales = await readBooks();

    await sales.record(ORG, saleInput({ soldAt: DEC_15 }));
    await sales.record(ORG, saleInput({ soldAt: DEC_31 }));
    await machines.linkCardReader(ORG, machine.id, { cardReader: READER, linkedAt: DEC_1 });

    expect(await saleService.listReportedSlotCodes(ORG, machine.id)).toHaveLength(1);
    const stock = await saleService.getExpectedStock(ORG, machine.id);
    expect(stock?.slots).toMatchObject([
      { slotCode: "5", lastCount: { countedAt: DEC_30, unitsLeft: 10 }, unitsSold: 1, expectedUnits: 9 },
      { slotCode: "12", lastCount: null, unitsSold: 0, expectedUnits: null },
    ]);
    expect(withoutSales.byMachine.totals.revenueCents).toBe(1200);
    expect(await readBooks()).toEqual(withoutSales);
  });
});
