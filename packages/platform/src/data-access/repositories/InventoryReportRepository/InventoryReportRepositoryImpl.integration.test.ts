import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { oidHex } from "../../../test-support/ids.ts";
import { InventoryReportModel } from "../../models/InventoryReport.ts";
import { InventoryReportRepositoryImpl } from "./InventoryReportRepositoryImpl.ts";
import type { InventoryReportInput, InventoryReportSnapshot } from "./InventoryReportRepository.ts";

/**
 * What only real MongoDB can settle: one live report per day under the partial
 * index, a snapshot that reads back exactly as written (ObjectIds included),
 * and status changes that only apply from the status they expect.
 *
 * Skipped by default; run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";

const snapshot: InventoryReportSnapshot = {
  asOf: "2026-11-30",
  finishedAt: "2026-12-06T18:42:10.000Z",
  totals: { valueCents: 2586, units: 47, noCostUnits: 6 },
  places: [
    {
      kind: "machine",
      machineId: oidHex("m_1"),
      name: "Snack Machine",
      locationName: "One Stop",
      isActive: true,
      source: { kind: "visit", visitId: oidHex("v_1"), countedAt: "2026-11-28T19:05:00.000Z" },
      units: 6,
      valueCents: 0,
      noCostUnits: 6,
      lines: [
        { productId: oidHex("p_2"), productName: "Pistachios", units: 6, unitCostCents: null, valueCents: null },
      ],
    },
    {
      kind: "storage",
      machineId: null,
      name: "Storage",
      locationName: null,
      isActive: null,
      source: { kind: "storageCount", storageCountId: oidHex("c_1"), countedOn: "2026-11-30" },
      units: 41,
      valueCents: 2586,
      noCostUnits: 0,
      lines: [
        { productId: oidHex("p_1"), productName: "Coca-Cola", units: 41, unitCostCents: 51.72 / 82, valueCents: 2586 },
      ],
    },
  ],
  warnings: [
    {
      kind: "uncounted-slot",
      machineId: oidHex("m_1"),
      slotCode: "A1",
      productId: oidHex("p_1"),
      productName: "Coca-Cola",
      units: 3,
      countedVisitId: oidHex("v_0"),
      countedAt: "2026-11-20T19:05:00.000Z",
    },
    {
      kind: "negative-level",
      machineId: oidHex("m_1"),
      slotCode: "A2",
      productId: oidHex("p_2"),
      productName: "Pistachios",
      units: -2,
      visitId: oidHex("v_1"),
    },
  ],
};

describe.skipIf(!ENABLED)("InventoryReportRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let repo: InventoryReportRepositoryImpl;
  let requestCount = 0;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    // The one-report-per-day rule IS the index, so build it rather than race the background build.
    await InventoryReportModel.syncIndexes();
    repo = new InventoryReportRepositoryImpl();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await InventoryReportModel.deleteMany({});
  });

  const input = (over: Partial<InventoryReportInput> = {}): InventoryReportInput => {
    requestCount += 1;
    return { asOf: "2026-11-30", storageCountId: null, clientRequestId: `req_${requestCount}`, ...over };
  };

  it("starts a report as a draft with no snapshot", async () => {
    const created = await repo.create(ORG, input({ storageCountId: oidHex("c_1") }));

    expect(created).toMatchObject({ asOf: "2026-11-30", status: "draft", storageCountId: oidHex("c_1"), snapshot: null });
    expect(await repo.findById(ORG, created.id)).toEqual(created);
  });

  it("rejects a second live report on the same day, and frees the day once a draft is deleted", async () => {
    const first = await repo.create(ORG, input());
    expect(repo.create(ORG, input())).rejects.toMatchObject({ code: 11000 });

    expect(await repo.softDelete(ORG, first.id)).toBe(true);

    expect((await repo.create(ORG, input())).asOf).toBe("2026-11-30");
  });

  it("rejects a reused clientRequestId, and still finds a deleted report by it", async () => {
    const created = await repo.create(ORG, input({ clientRequestId: "same" }));
    expect(repo.create(ORG, input({ asOf: "2026-10-31", clientRequestId: "same" }))).rejects.toMatchObject({ code: 11000 });
    await repo.softDelete(ORG, created.id);

    expect((await repo.findByClientRequestId(ORG, "same"))?.id).toBe(created.id);
  });

  it("stores a snapshot that reads back exactly as written", async () => {
    const created = await repo.create(ORG, input());

    const finished = await repo.markFinished(ORG, created.id, snapshot);

    expect(finished).toMatchObject({ status: "finished", snapshot });
    expect((await repo.findById(ORG, created.id))?.snapshot).toEqual(snapshot);
  });

  it("finishes only a draft, and reopens only a finished report, clearing its snapshot", async () => {
    const created = await repo.create(ORG, input({ storageCountId: oidHex("c_1") }));
    await repo.markFinished(ORG, created.id, snapshot);

    expect(await repo.markFinished(ORG, created.id, snapshot)).toBeNull();
    const reopened = await repo.markDraft(ORG, created.id);

    expect(reopened).toMatchObject({ status: "draft", snapshot: null, storageCountId: oidHex("c_1") });
    expect(await repo.markDraft(ORG, created.id)).toBeNull();
  });

  it("changes the storage count and deletes only while a draft", async () => {
    const created = await repo.create(ORG, input());

    expect((await repo.setStorageCount(ORG, created.id, oidHex("c_2")))?.storageCountId).toBe(oidHex("c_2"));
    await repo.markFinished(ORG, created.id, snapshot);

    expect(await repo.setStorageCount(ORG, created.id, oidHex("c_3"))).toBeNull();
    expect(await repo.softDelete(ORG, created.id)).toBe(false);
    expect(await repo.findById(ORG, created.id)).not.toBeNull();
  });

  it("lists live reports newest day first", async () => {
    await repo.create(ORG, input({ asOf: "2026-10-31" }));
    await repo.create(ORG, input({ asOf: "2026-11-30" }));
    const deleted = await repo.create(ORG, input({ asOf: "2026-09-30" }));
    await repo.softDelete(ORG, deleted.id);

    const reports = await repo.findByOrg(ORG);

    expect(reports.map((report) => report.asOf)).toEqual(["2026-11-30", "2026-10-31"]);
  });

  it("keeps other orgs and deleted reports out of every read and write", async () => {
    const mine = await repo.create(ORG, input());
    await repo.softDelete(ORG, mine.id);
    const theirs = await repo.create("org_2", input());

    expect(await repo.findById(ORG, theirs.id)).toBeNull();
    expect(await repo.findById(ORG, mine.id)).toBeNull();
    expect(await repo.findByAsOf(ORG, "2026-11-30")).toBeNull();
    expect(await repo.markFinished(ORG, theirs.id, snapshot)).toBeNull();
    expect(await repo.setStorageCount(ORG, mine.id, oidHex("c_1"))).toBeNull();
    expect(await repo.softDelete(ORG, theirs.id)).toBe(false);
  });
});
