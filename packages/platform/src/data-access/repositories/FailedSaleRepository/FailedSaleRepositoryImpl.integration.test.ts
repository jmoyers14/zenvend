import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { FailedSaleModel } from "../../models/FailedSale.ts";
import { FailedSaleRepositoryImpl } from "./FailedSaleRepositoryImpl.ts";
import type { FailedSaleInput } from "./FailedSaleRepository.ts";

/** Skipped by default; run it with `bun run test:integration`. */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";

const input = (over: Partial<FailedSaleInput> = {}): FailedSaleInput => ({
  source: "cantaloupe",
  reason: "unreadable-total",
  cells: ["VJ000000001", "23466047620", "C", "", "5 characters"],
  ...over,
});

describe.skipIf(!ENABLED)("FailedSaleRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  const repo = new FailedSaleRepositoryImpl();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await FailedSaleModel.syncIndexes();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await FailedSaleModel.deleteMany({});
  });

  it("stores the row unresolved, with when it arrived", async () => {
    await repo.record(ORG, input());

    const stored = await FailedSaleModel.collection.findOne({});
    expect(stored).toMatchObject({ orgId: ORG, ...input(), resolvedAt: null });
    expect(stored?.receivedAt).toBeInstanceOf(Date);
  });

  it("keeps one record when the same row fails again, even at once or for another reason", async () => {
    await repo.record(ORG, input());
    const first = await FailedSaleModel.collection.findOne({});

    await Promise.all(Array.from({ length: 20 }, () => repo.record(ORG, input())));
    await repo.record(ORG, input({ reason: "unreadable-date" }));

    expect(await FailedSaleModel.collection.find({}).toArray()).toEqual([first!]);
  });

  it("saves one record when a new bad row arrives many times at once", async () => {
    await Promise.all(Array.from({ length: 20 }, () => repo.record(ORG, input())));

    expect(await FailedSaleModel.countDocuments({})).toBe(1);
  });

  it("keeps different rows, and other orgs' rows, apart", async () => {
    await repo.record(ORG, input());
    await repo.record(ORG, input({ cells: ["VJ000000001"] }));
    await repo.record("org_2", input());

    expect(await FailedSaleModel.countDocuments({})).toBe(3);
  });

  it("counts one org's rows that are still waiting", async () => {
    await repo.record(ORG, input());
    await repo.record(ORG, input({ cells: ["VJ000000001"] }));
    await repo.record("org_2", input());
    await FailedSaleModel.updateOne({ orgId: ORG }, { resolvedAt: new Date() });

    expect(await repo.countUnresolved(ORG)).toBe(1);
  });

  it("finds one org's waiting rows from one source, oldest first", async () => {
    const second = input({ cells: ["VJ000000002"] });
    await repo.record(ORG, input());
    await repo.record(ORG, second);
    await repo.record(ORG, input({ source: "nayax" }));
    await repo.record("org_2", input());

    const found = await repo.findUnresolved(ORG, "cantaloupe");

    expect(found).toEqual([
      { id: expect.any(String), ...input() },
      { id: expect.any(String), ...second },
    ]);
  });

  it("resolves only the given org's row, keeping the first time it was resolved", async () => {
    await repo.record(ORG, input());
    const [waiting] = await repo.findUnresolved(ORG, "cantaloupe");

    await repo.markResolved("org_2", waiting!.id);
    expect(await repo.findUnresolved(ORG, "cantaloupe")).toHaveLength(1);

    await repo.markResolved(ORG, waiting!.id);
    const resolved = await FailedSaleModel.collection.findOne({});
    await Bun.sleep(2);
    await repo.markResolved(ORG, waiting!.id);

    expect(resolved?.resolvedAt).toBeInstanceOf(Date);
    expect(await repo.findUnresolved(ORG, "cantaloupe")).toEqual([]);
    expect(await FailedSaleModel.collection.findOne({})).toEqual(resolved);
  });
});
