import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CategoryModel } from "../../models/Category.ts";
import { CategoryRepositoryImpl } from "./CategoryRepositoryImpl.ts";

/**
 * The upsert and its unique index only behave against real MongoDB.
 *
 * Skipped by default so a cold `bun run test` never pays for a mongod
 * download. Run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";

describe.skipIf(!ENABLED)("CategoryRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let repo: CategoryRepositoryImpl;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await CategoryModel.syncIndexes();
    repo = new CategoryRepositoryImpl();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await CategoryModel.deleteMany({});
  });

  it("finds an existing category ignoring case and surrounding whitespace", async () => {
    const cookies = await repo.findOrCreate(ORG, { name: "Cookies", group: "snacks" });
    const again = await repo.findOrCreate(ORG, { name: "  cookies ", group: "other" });
    expect(again).toEqual(cookies);
    expect(await repo.findByOrg(ORG)).toHaveLength(1);
  });

  it("stores a new category's name trimmed", async () => {
    const created = await repo.findOrCreate(ORG, { name: " Energy drinks ", group: "drinks" });
    expect(created).toMatchObject({ name: "Energy drinks", group: "drinks" });
  });

  it("keeps each org's categories apart", async () => {
    const mine = await repo.findOrCreate(ORG, { name: "Soda", group: "drinks" });
    const theirs = await repo.findOrCreate("org_2", { name: "Soda", group: "other" });
    expect(theirs.id).not.toBe(mine.id);
    expect((await repo.findByOrg(ORG)).map((category) => category.id)).toEqual([mine.id]);
  });

  it("creates one category when two saves add the same new name at once", async () => {
    const [first, second] = await Promise.all([
      repo.findOrCreate(ORG, { name: "Gum", group: "other" }),
      repo.findOrCreate(ORG, { name: "gum", group: "other" }),
    ]);
    expect(second.id).toBe(first.id);
    expect(await repo.findByOrg(ORG)).toHaveLength(1);
  });
});
