import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { SalesConnectionModel } from "../../models/SalesConnection.ts";
import { SalesConnectionRepositoryImpl } from "./SalesConnectionRepositoryImpl.ts";

/** Skipped by default; run it with `bun run test:integration`. */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const LOGIN = { provider: "cantaloupe", username: "seedlive-a", passwordHash: "ab".repeat(32) } as const;

describe.skipIf(!ENABLED)("SalesConnectionRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  const repo = new SalesConnectionRepositoryImpl();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await SalesConnectionModel.syncIndexes();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await SalesConnectionModel.deleteMany({});
  });

  it("finds a login by username, with the org it belongs to", async () => {
    const created = await repo.create("org_1", LOGIN);

    expect(created).toMatchObject({ orgId: "org_1", ...LOGIN, disabledAt: null });
    expect(await repo.findByUsername("seedlive-a")).toEqual(created);
    expect(await repo.findByUsername("seedlive-b")).toBeNull();
  });

  it("reports when a login was disabled", async () => {
    await repo.create("org_1", LOGIN);
    await SalesConnectionModel.updateOne({}, { disabledAt: new Date("2026-12-31T00:00:00.000Z") });

    expect((await repo.findByUsername("seedlive-a"))?.disabledAt).toBe("2026-12-31T00:00:00.000Z");
  });

  it("allows an org a second login, but never shares a username between orgs", async () => {
    await repo.create("org_1", LOGIN);
    await repo.create("org_1", { ...LOGIN, username: "seedlive-b" });

    expect(repo.create("org_2", LOGIN)).rejects.toMatchObject({ code: 11000 });
  });
});
