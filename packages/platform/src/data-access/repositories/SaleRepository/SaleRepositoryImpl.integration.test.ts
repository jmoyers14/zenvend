import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { oidHex } from "../../../test-support/ids.ts";
import { SaleModel } from "../../models/Sale.ts";
import { SaleRepositoryImpl } from "./SaleRepositoryImpl.ts";
import type { SaleInput } from "./SaleRepository.ts";

/** Skipped by default; run it with `bun run test:integration`. */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";

const input = (over: Partial<SaleInput> = {}): SaleInput => ({
  source: "cantaloupe",
  transactionId: "23466047620",
  deviceId: "VJ000000001",
  machineId: null,
  soldAt: "2026-12-30T19:33:49.000Z",
  kind: "sale",
  sourceTypeCode: "R",
  paymentMethod: "card",
  items: [{ reportedSlotCode: "0005", priceCents: 350 }],
  surchargeCents: 10,
  totalCents: 360,
  issues: ["quantity-mismatch"],
  ...over,
});

describe.skipIf(!ENABLED)("SaleRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  const repo = new SaleRepositoryImpl();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await SaleModel.syncIndexes();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await SaleModel.deleteMany({});
  });

  it("stores every field, with soldAt as a date and machineId as an ObjectId", async () => {
    expect(await repo.record(ORG, input({ machineId: oidHex("m_1") }))).toEqual({ alreadySaved: false });

    const stored = await SaleModel.collection.findOne({});
    expect(stored).toMatchObject({
      ...input(),
      orgId: ORG,
      machineId: new mongoose.Types.ObjectId(oidHex("m_1")),
      soldAt: new Date("2026-12-30T19:33:49.000Z"),
    });
    expect(stored?.createdAt).toBeInstanceOf(Date);
  });

  it("stores an unattached sale with a null machineId", async () => {
    await repo.record(ORG, input());

    expect(await SaleModel.collection.countDocuments({ machineId: { $type: "null" } })).toBe(1);
  });

  it("leaves the first copy unchanged when the transaction repeats", async () => {
    await repo.record(ORG, input());
    const first = await SaleModel.collection.findOne({});

    expect(await repo.record(ORG, input({ totalCents: 999, kind: "other" }))).toEqual({ alreadySaved: true });

    expect(await SaleModel.collection.find({}).toArray()).toEqual([first!]);
  });

  it("saves one sale when the same transaction arrives many times at once", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => repo.record(ORG, input())));

    expect(results.filter((result) => !result.alreadySaved)).toHaveLength(1);
    expect(await SaleModel.countDocuments({})).toBe(1);
  });

  it("keeps the same transaction id separate per org", async () => {
    await repo.record(ORG, input());

    expect(await repo.record("org_2", input())).toEqual({ alreadySaved: false });
  });

  it("finds a sale by its transaction, in its own org only", async () => {
    await repo.record(ORG, input({ machineId: oidHex("m_1") }));
    const transaction = { source: "cantaloupe", transactionId: "23466047620" } as const;

    expect(await repo.findByTransaction(ORG, transaction)).toEqual(input({ machineId: oidHex("m_1") }));
    expect(await repo.findByTransaction("org_2", transaction)).toBeNull();
    expect(await repo.findByTransaction(ORG, { ...transaction, source: "nayax" })).toBeNull();
  });

  describe("machines", () => {
    const READER = { provider: "cantaloupe", deviceId: "VJ000000001" } as const;
    const MACHINE_1 = oidHex("m_1");
    const MACHINE_2 = oidHex("m_2");
    const JAN_1 = "2027-01-01T00:00:00.000Z";
    const JAN_2 = "2027-01-02T00:00:00.000Z";
    const JAN_3 = "2027-01-03T00:00:00.000Z";

    const machineOf = async (transactionId: string, orgId = ORG): Promise<string | null> => {
      const sale = await SaleModel.findOne({ orgId, transactionId }).lean();
      return sale?.machineId?.toHexString() ?? null;
    };

    beforeEach(async () => {
      for (const [transactionId, soldAt] of [["1", JAN_1], ["2", JAN_2], ["3", JAN_3]] as const) {
        await repo.record(ORG, input({ transactionId, soldAt }));
        await repo.record("org_2", input({ transactionId, soldAt }));
      }
    });

    it("attaches a reader's sales from an instant on, that instant included", async () => {
      await repo.record(ORG, input({ transactionId: "4", soldAt: JAN_3, deviceId: "VJ000000002" }));
      await repo.record(ORG, input({ transactionId: "5", soldAt: JAN_3, source: "nayax" }));
      await repo.attachAllFromReader(ORG, { cardReader: READER, machineId: MACHINE_1, soldFrom: JAN_2 });

      const machineIds = await Promise.all(["1", "2", "3", "4", "5"].map((id) => machineOf(id)));
      expect(machineIds).toEqual([null, MACHINE_1, MACHINE_1, null, null]);
      expect(await machineOf("3", "org_2")).toBeNull();
    });

    it("detaches the sales before the end instant, from that machine only", async () => {
      await repo.attachAllFromReader(ORG, { cardReader: READER, machineId: MACHINE_1, soldFrom: JAN_1 });
      await repo.attachAllFromReader("org_2", { cardReader: READER, machineId: MACHINE_1, soldFrom: JAN_1 });
      const range = { cardReader: READER, soldFrom: JAN_1, soldBefore: JAN_2 };

      await repo.detachAllFromReader(ORG, { ...range, machineId: MACHINE_2 });
      expect(await machineOf("1")).toBe(MACHINE_1);

      await repo.detachAllFromReader(ORG, { ...range, machineId: MACHINE_1 });
      expect([await machineOf("1"), await machineOf("2")]).toEqual([null, MACHINE_1]);
      expect(await machineOf("1", "org_2")).toBe(MACHINE_1);
    });

    it("detaches every sale from a machine, in that org only", async () => {
      for (const orgId of [ORG, "org_2"]) {
        await repo.attachAllFromReader(orgId, { cardReader: READER, machineId: MACHINE_1, soldFrom: JAN_1 });
      }

      await repo.detachAllFromMachine(ORG, MACHINE_2);
      expect(await machineOf("1")).toBe(MACHINE_1);

      await repo.detachAllFromMachine(ORG, MACHINE_1);
      expect([await machineOf("1"), await machineOf("2")]).toEqual([null, null]);
      expect(await machineOf("1", "org_2")).toBe(MACHINE_1);
    });

    it("attaches one unattached sale, and never moves one that has a machine", async () => {
      await repo.attachOne(ORG, { source: "cantaloupe", transactionId: "1", machineId: MACHINE_1 });
      await repo.attachOne(ORG, { source: "cantaloupe", transactionId: "1", machineId: MACHINE_2 });

      expect([await machineOf("1"), await machineOf("2")]).toEqual([MACHINE_1, null]);
      expect(await machineOf("1", "org_2")).toBeNull();
    });

    it("finds the units sold on a machine, newest first, leaving out unrecognized transactions", async () => {
      await repo.record(ORG, input({ transactionId: "4", soldAt: JAN_3, kind: "other" }));
      await repo.attachAllFromReader(ORG, { cardReader: READER, machineId: MACHINE_1, soldFrom: JAN_2 });

      const query = { cardReader: READER, machineId: MACHINE_1 };
      expect(await repo.findSoldItems(ORG, query)).toEqual([
        { reportedSlotCode: "0005", priceCents: 350, soldAt: JAN_3 },
        { reportedSlotCode: "0005", priceCents: 350, soldAt: JAN_2 },
      ]);
      expect(await repo.findSoldItems("org_2", query)).toEqual([]);
    });

    it("finds every transaction on a machine, whichever reader reported it, newest first", async () => {
      await repo.record(ORG, input({ transactionId: "4", machineId: MACHINE_1, soldAt: JAN_2, deviceId: "VJ000000002" }));
      await repo.record(ORG, input({ transactionId: "5", machineId: MACHINE_1, soldAt: JAN_1, kind: "other" }));
      await repo.attachAllFromReader(ORG, { cardReader: READER, machineId: MACHINE_1, soldFrom: JAN_3 });

      const found = await repo.findByMachine(ORG, MACHINE_1);

      expect(found.map(({ transactionId }) => transactionId)).toEqual(["3", "4", "5"]);
      expect(found[1]).toEqual(
        input({ transactionId: "4", machineId: MACHINE_1, soldAt: JAN_2, deviceId: "VJ000000002" }),
      );
      expect(await repo.findByMachine("org_2", MACHINE_1)).toEqual([]);
    });

    it("counts one org's unattached sales per reader, leaving out unrecognized transactions", async () => {
      await repo.record(ORG, input({ transactionId: "4", deviceId: "VJ000000002" }));
      await repo.record(ORG, input({ transactionId: "5", deviceId: "VJ000000002", kind: "other" }));
      await repo.attachAllFromReader(ORG, { cardReader: READER, machineId: MACHINE_1, soldFrom: JAN_3 });

      expect(await repo.countUnattached(ORG)).toEqual([
        { cardReader: READER, saleCount: 2 },
        { cardReader: { provider: "cantaloupe", deviceId: "VJ000000002" }, saleCount: 1 },
      ]);
    });
  });

  it("has the indexes the machine and reader queries need", async () => {
    const keys = (await SaleModel.collection.indexes()).map((index) => index.key);

    expect(keys).toContainEqual({ orgId: 1, machineId: 1, soldAt: 1 });
    expect(keys).toContainEqual({ orgId: 1, deviceId: 1, machineId: 1 });
  });
});
