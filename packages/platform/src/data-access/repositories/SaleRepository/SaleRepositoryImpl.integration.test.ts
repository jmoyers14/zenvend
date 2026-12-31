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
  deviceId: "VJ300320551",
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

  it("has the indexes the machine and reader queries need", async () => {
    const keys = (await SaleModel.collection.indexes()).map((index) => index.key);

    expect(keys).toContainEqual({ orgId: 1, machineId: 1, soldAt: 1 });
    expect(keys).toContainEqual({ orgId: 1, deviceId: 1, machineId: 1 });
  });
});
