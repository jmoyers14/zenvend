import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { oidHex } from "../../../test-support/ids.ts";
import { StorageCountModel } from "../../models/StorageCount.ts";
import { StorageCountRepositoryImpl } from "./StorageCountRepositoryImpl.ts";
import type { StorageCountInput } from "./StorageCountRepository.ts";

/**
 * What only real MongoDB can settle: that the partial unique index allows one
 * live count per day while letting a deleted one be recounted, and that the
 * "latest on or before" read sorts on the day string as a date.
 *
 * Skipped by default; run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";

describe.skipIf(!ENABLED)("StorageCountRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let repo: StorageCountRepositoryImpl;
  let requestCount = 0;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    // The one-count-per-day rule IS the index, so build it rather than race the background build.
    await StorageCountModel.syncIndexes();
    repo = new StorageCountRepositoryImpl();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await StorageCountModel.deleteMany({});
  });

  const input = (over: Partial<StorageCountInput> = {}): StorageCountInput => {
    requestCount += 1;
    return {
      countedOn: "2026-11-30",
      status: "complete",
      lines: [{ productId: oidHex("p_1"), units: 24 }],
      notes: null,
      clientRequestId: `req_${requestCount}`,
      ...over,
    };
  };

  it("round-trips a count with string ids", async () => {
    const created = await repo.create(ORG, input({ notes: "Top shelf done" }));

    expect(await repo.findById(ORG, created.id)).toEqual(created);
    expect(created).toMatchObject({
      countedOn: "2026-11-30",
      status: "complete",
      lines: [{ productId: oidHex("p_1"), units: 24 }],
      notes: "Top shelf done",
    });
  });

  it("rejects a second live count on the same day", async () => {
    await repo.create(ORG, input());

    await expect(repo.create(ORG, input())).rejects.toThrow();
  });

  it("lets a day be counted again once its count is deleted", async () => {
    const first = await repo.create(ORG, input());
    await repo.softDelete(ORG, first.id);

    const again = await repo.create(ORG, input());

    expect(await repo.findByDay(ORG, "2026-11-30")).toEqual(again);
  });

  it("rejects a reused clientRequestId", async () => {
    await repo.create(ORG, input({ clientRequestId: "same" }));

    await expect(repo.create(ORG, input({ countedOn: "2026-12-01", clientRequestId: "same" }))).rejects.toThrow();
  });

  it("finds the latest count on or before a day, of a status when asked", async () => {
    await repo.create(ORG, input({ countedOn: "2026-10-31" }));
    const complete = await repo.create(ORG, input({ countedOn: "2026-11-28" }));
    const draft = await repo.create(ORG, input({ countedOn: "2026-11-30", status: "draft" }));
    await repo.create(ORG, input({ countedOn: "2026-12-01" }));

    expect(await repo.findLatestOnOrBefore(ORG, "2026-11-30")).toEqual(draft);
    expect(await repo.findLatestOnOrBefore(ORG, "2026-11-30", { status: "complete" })).toEqual(complete);
    expect(await repo.findLatestOnOrBefore(ORG, "2026-10-30")).toBeNull();
  });

  it("lists live counts newest day first", async () => {
    await repo.create(ORG, input({ countedOn: "2026-10-31" }));
    await repo.create(ORG, input({ countedOn: "2026-11-30" }));
    const gone = await repo.create(ORG, input({ countedOn: "2026-11-15" }));
    await repo.softDelete(ORG, gone.id);

    const counts = await repo.findByOrg(ORG);

    expect(counts.map((count) => count.countedOn)).toEqual(["2026-11-30", "2026-10-31"]);
  });

  it("updates lines, but never the status or the idempotency key", async () => {
    const created = await repo.create(ORG, input({ status: "complete", clientRequestId: "kept" }));

    const updated = await repo.update(ORG, created.id, {
      countedOn: "2026-11-30",
      lines: [{ productId: oidHex("p_2"), units: 6 }],
      notes: null,
    });

    expect(updated).toMatchObject({ status: "complete", lines: [{ productId: oidHex("p_2"), units: 6 }], clientRequestId: "kept" });
  });

  it("marks a count complete without touching its lines", async () => {
    const created = await repo.create(ORG, input({ status: "draft" }));

    const completed = await repo.markComplete(ORG, created.id);

    expect(completed).toMatchObject({ status: "complete", lines: created.lines });
  });

  it("keeps other orgs and deleted counts out of every read", async () => {
    const mine = await repo.create(ORG, input());
    await repo.softDelete(ORG, mine.id);
    const theirs = await repo.create("org_2", input());

    expect(await repo.findById(ORG, theirs.id)).toBeNull();
    expect(await repo.findById(ORG, mine.id)).toBeNull();
    expect(await repo.findByDay(ORG, "2026-11-30")).toBeNull();
    expect(await repo.findLatestOnOrBefore(ORG, "2026-11-30")).toBeNull();
    expect(
      await repo.update(ORG, theirs.id, { countedOn: "2026-11-30", lines: [], notes: null }),
    ).toBeNull();
    expect(await repo.markComplete(ORG, mine.id)).toBeNull();
  });
});
