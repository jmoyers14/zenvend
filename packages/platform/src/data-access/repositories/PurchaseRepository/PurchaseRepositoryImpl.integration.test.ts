import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { oidHex } from "../../../test-support/ids.ts";
import { PurchaseModel } from "../../models/Purchase.ts";
import { PurchaseRepositoryImpl } from "./PurchaseRepositoryImpl.ts";

/**
 * The one test that exercises real MongoDB. Everything else about the keyset
 * is covered by pure unit tests, but those can only prove OUR arithmetic —
 * they can't prove that Mongo's $or + sort({purchasedAt:-1,_id:-1}) + limit
 * actually produces the order the cursor assumes, or that Mongoose casts the
 * cursor's _id string to an ObjectId rather than throwing.
 *
 * Skipped by default so a cold `bun run test` never pays for a mongod
 * download. Run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";
const SHARED = new Date("2026-09-20T12:00:00.000Z");
const OLDER = new Date("2026-09-19T12:00:00.000Z");

describe.skipIf(!ENABLED)("PurchaseRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let repo: PurchaseRepositoryImpl;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    // The keyset depends on {orgId, purchasedAt, _id}; autoIndex is on, but
    // build it explicitly so the test can't race the background build.
    await PurchaseModel.syncIndexes();
    repo = new PurchaseRepositoryImpl();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await PurchaseModel.deleteMany({});
  });

  let keySeq = 0;
  const seed = async (purchasedAt: Date): Promise<string> => {
    const doc = await PurchaseModel.create({
      orgId: ORG,
      purchasedAt,
      vendor: "Costco",
      lines: [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }],
      clientRequestId: `seed_${(keySeq += 1)}`,
    });
    return String(doc._id);
  };

  /** Follows the cursor to exhaustion and returns every id handed out. */
  const pageThrough = async (limit: number): Promise<string[]> => {
    const seen: string[] = [];
    let cursor: { purchasedAt: string; id: string } | null = null;
    for (let request = 0; request < 50; request += 1) {
      const page = await repo.findPageByOrg(ORG, { limit, cursor });
      seen.push(...page.items.map((item) => item.id));
      if (!page.hasMore) {
        return seen;
      }
      const last = page.items.at(-1);
      if (!last) {
        return seen;
      }
      cursor = { purchasedAt: last.purchasedAt, id: last.id };
    }
    throw new Error("paging did not terminate");
  };

  it("pages through rows sharing a purchasedAt without skips or duplicates", async () => {
    const ids = [
      await seed(SHARED),
      await seed(SHARED),
      await seed(SHARED),
      await seed(OLDER),
      await seed(OLDER),
    ];
    const seen = await pageThrough(2);
    expect(new Set(seen).size).toBe(5);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  it("agrees with the sort order it claims", async () => {
    await seed(SHARED);
    await seed(SHARED);
    await seed(OLDER);
    const all = await repo.findPageByOrg(ORG, { limit: 10 });
    const sorted = [...all.items].sort(
      (a, b) => b.purchasedAt.localeCompare(a.purchasedAt) || b.id.localeCompare(a.id),
    );
    expect(all.items.map((item) => item.id)).toEqual(
      sorted.map((item) => item.id),
    );
  });

  // Proves the cursor's 24-hex id survives the trip into $lt as an ObjectId.
  it("casts the cursor id without raising a CastError", async () => {
    const first = await seed(SHARED);
    await seed(OLDER);
    const page = await repo.findPageByOrg(ORG, {
      limit: 10,
      cursor: { purchasedAt: SHARED.toISOString(), id: first },
    });
    expect(page.items.map((item) => item.id)).not.toContain(first);
    expect(page.items).toHaveLength(1);
  });

  it("excludes soft-deleted rows and other orgs", async () => {
    const deleted = await seed(SHARED);
    await PurchaseModel.updateOne({ _id: deleted }, { deletedAt: new Date() });
    await PurchaseModel.create({
      orgId: "org_2",
      purchasedAt: SHARED,
      vendor: "Sam's",
      lines: [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }],
      clientRequestId: "other_org",
    });
    const kept = await seed(OLDER);
    const page = await repo.findPageByOrg(ORG, { limit: 10 });
    expect(page.items.map((item) => item.id)).toEqual([kept]);
  });

  it("honours the date window inclusively", async () => {
    await seed(new Date("2026-09-18T12:00:00.000Z"));
    const inside = await seed(OLDER);
    await seed(new Date("2026-09-25T12:00:00.000Z"));
    const page = await repo.findPageByOrg(ORG, {
      limit: 10,
      from: OLDER.toISOString(),
      to: OLDER.toISOString(),
    });
    expect(page.items.map((item) => item.id)).toEqual([inside]);
  });

  /**
   * The unique {orgId, clientRequestId} index. A plain unique index is only
   * safe because the field is required — see the model.
   */
  describe("the clientRequestId unique index", () => {
    const withKey = (clientRequestId: string) =>
      PurchaseModel.create({
        orgId: ORG,
        purchasedAt: SHARED,
        vendor: "Costco",
        lines: [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }],
        clientRequestId,
      });

    it("rejects a second purchase with the same key in the org", async () => {
      await withKey("req_1");
      let code: number | undefined;
      try {
        await withKey("req_1");
      } catch (error) {
        code = (error as { code?: number }).code;
      }
      expect(code).toBe(11000);
      expect(await PurchaseModel.countDocuments({ orgId: ORG })).toBe(1);
    });

    // The index is org-scoped, so two tenants minting the same uuid don't collide.
    it("allows the same key in a different org", async () => {
      await withKey("req_1");
      await PurchaseModel.create({
        orgId: "org_2",
        purchasedAt: SHARED,
        vendor: "Sam's",
        lines: [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }],
        clientRequestId: "req_1",
      });
      expect(await PurchaseModel.countDocuments({ clientRequestId: "req_1" })).toBe(2);
    });

    // Required means required — the schema is the backstop if a caller skips
    // validation, because a keyless row would make every retry a duplicate.
    it("refuses a purchase with no key at all", async () => {
      await expect(
        PurchaseModel.create({
          orgId: ORG,
          purchasedAt: SHARED,
          vendor: "Costco",
          lines: [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }],
        }),
      ).rejects.toThrow(/clientRequestId/);
    });

    it("finds a purchase by its key", async () => {
      await withKey("req_1");
      await seed(OLDER);
      expect((await repo.findByClientRequestId(ORG, "req_1"))?.vendor).toBe("Costco");
      expect(await repo.findByClientRequestId(ORG, "nope")).toBeNull();
    });

    it("returns a soft-deleted purchase by key, so a retry cannot re-create it", async () => {
      const created = await withKey("req_1");
      await repo.softDelete(ORG, String(created._id));
      expect(await repo.findById(ORG, String(created._id))).toBeNull();
      expect((await repo.findByClientRequestId(ORG, "req_1"))?.id).toBe(
        String(created._id),
      );
    });

    // An edit must not be able to strand the key its submitter still retries
    // under — the PurchaseUpdate type says so, and this proves the impl agrees.
    it("leaves the key untouched across an update", async () => {
      const created = await repo.create(ORG, {
        purchasedAt: SHARED.toISOString(),
        vendor: "Costco",
        lines: [{ productId: oidHex("p1"), units: 1, totalCostCents: 100, packId: null }],
        receiptTotalCents: null,
        notes: null,
        clientRequestId: "req_1",
      });
      const updated = await repo.update(ORG, created.id, {
        purchasedAt: SHARED.toISOString(),
        vendor: "Sam's",
        lines: [{ productId: oidHex("p1"), units: 2, totalCostCents: 200, packId: null }],
        receiptTotalCents: null,
        notes: null,
      });
      expect(updated?.vendor).toBe("Sam's");
      expect(updated?.clientRequestId).toBe("req_1");
    });
  });

  // The cost basis is the one read whose correctness is entirely in the
  // projection: `{lines: 1, _id: 0}` plus a flatMap. Unit tests can't tell a
  // working projection from one that silently returns empty subdocuments.
  describe("findCostBasisLines", () => {
    it("flattens every live purchase's lines and drops the rest of the document", async () => {
      await PurchaseModel.create({
        orgId: ORG,
        purchasedAt: SHARED,
        vendor: "Costco",
        lines: [
          { productId: oidHex("p1"), units: 30, totalCostCents: 1499 },
          { productId: oidHex("p2"), units: 12, totalCostCents: 699 },
        ],
        clientRequestId: "basis_1",
      });
      await PurchaseModel.create({
        orgId: ORG,
        purchasedAt: OLDER,
        vendor: "Sam's",
        lines: [{ productId: oidHex("p1"), units: 10, totalCostCents: 550 }],
        clientRequestId: "basis_2",
      });

      const lines = await repo.findCostBasisLines(ORG);

      expect(lines).toHaveLength(3);
      expect(lines).toContainEqual({
        productId: oidHex("p1"),
        units: 30,
        totalCostCents: 1499,
      });
      // Exactly the three fields the engine reads — a stray `packId` or `_id`
      // riding along would mean the projection isn't doing anything.
      expect(Object.keys(lines[0] as object).sort()).toEqual([
        "productId",
        "totalCostCents",
        "units",
      ]);
    });

    // A deleted receipt was entered in error, so its units never existed. Leave
    // them in and the weighted average is wrong for that product forever.
    it("excludes a soft-deleted purchase's lines", async () => {
      const id = await seed(SHARED);
      await repo.softDelete(ORG, id);
      expect(await repo.findCostBasisLines(ORG)).toEqual([]);
    });

    it("never reaches across the org boundary", async () => {
      await seed(SHARED);
      expect(await repo.findCostBasisLines("org_2")).toEqual([]);
    });
  });

  // A $match stage is not cast by Mongoose, so only a real Mongo can show the
  // filter's values are the stored types — a wrong type matches nothing.
  describe("findSummaryByOrg", () => {
    const seedSpend = async (
      purchasedAt: Date,
      lineCents: number[],
      over: { orgId?: string } = {},
    ): Promise<string> => {
      const doc = await PurchaseModel.create({
        orgId: over.orgId ?? ORG,
        purchasedAt,
        vendor: "Costco",
        lines: lineCents.map((totalCostCents) => ({
          productId: oidHex("p1"),
          units: 1,
          totalCostCents,
        })),
        clientRequestId: `spend_${(keySeq += 1)}`,
      });
      return String(doc._id);
    };

    it("sums every line of every purchase and counts the purchases", async () => {
      await seedSpend(SHARED, [1499, 699]);
      await seedSpend(OLDER, [550]);

      expect(await repo.findSummaryByOrg(ORG, {})).toEqual({
        spentCents: 2748,
        count: 2,
      });
    });

    it("reports zero for a range with no purchases", async () => {
      await seedSpend(SHARED, [1499]);

      const summary = await repo.findSummaryByOrg(ORG, {
        from: "2026-10-01T00:00:00.000Z",
        to: "2026-10-31T23:59:59.999Z",
      });

      expect(summary).toEqual({ spentCents: 0, count: 0 });
    });

    it("includes purchases exactly on the edges and nothing past them", async () => {
      await seedSpend(new Date("2026-09-18T23:59:59.999Z"), [1]);
      await seedSpend(OLDER, [10]);
      await seedSpend(SHARED, [100]);
      await seedSpend(new Date("2026-09-20T12:00:00.001Z"), [1000]);

      const summary = await repo.findSummaryByOrg(ORG, {
        from: OLDER.toISOString(),
        to: SHARED.toISOString(),
      });

      expect(summary).toEqual({ spentCents: 110, count: 2 });
    });

    it("agrees with the list for the same range", async () => {
      await seedSpend(new Date("2026-09-18T12:00:00.000Z"), [5]);
      await seedSpend(OLDER, [10, 20]);
      await seedSpend(SHARED, [40]);
      const range = { from: OLDER.toISOString() };

      const page = await repo.findPageByOrg(ORG, { ...range, limit: 10 });
      const summary = await repo.findSummaryByOrg(ORG, range);

      const listedCents = page.items
        .flatMap((purchase) => purchase.lines)
        .reduce((sum, line) => sum + line.totalCostCents, 0);
      expect(summary).toEqual({ spentCents: listedCents, count: page.items.length });
    });

    it("excludes soft-deleted purchases and other orgs", async () => {
      const deleted = await seedSpend(SHARED, [1000]);
      await repo.softDelete(ORG, deleted);
      await seedSpend(SHARED, [2000], { orgId: "org_2" });
      await seedSpend(OLDER, [300]);

      expect(await repo.findSummaryByOrg(ORG, {})).toEqual({
        spentCents: 300,
        count: 1,
      });
    });
  });

  // The pricing read's correctness is also entirely in its projection, and it
  // reaches for three fields the cost basis deliberately leaves behind: the
  // parent purchase's id, date and vendor.
  describe("findReplacementCostLines", () => {
    it("carries each line's purchase id, date and vendor", async () => {
      const doc = await PurchaseModel.create({
        orgId: ORG,
        purchasedAt: SHARED,
        vendor: "Costco",
        lines: [
          { productId: oidHex("p1"), units: 30, totalCostCents: 1749 },
          { productId: oidHex("p2"), units: 12, totalCostCents: 699 },
        ],
        clientRequestId: "repl_1",
      });

      const lines = await repo.findReplacementCostLines(ORG);

      expect(lines).toHaveLength(2);
      expect(lines).toContainEqual({
        productId: oidHex("p1"),
        purchaseId: String(doc._id),
        units: 30,
        totalCostCents: 1749,
        purchasedAt: SHARED.toISOString(),
        vendor: "Costco",
      });
      // Exactly six — a stray `packId` or `notes` would mean the projection
      // isn't doing anything.
      expect(Object.keys(lines[0] as object).sort()).toEqual([
        "productId",
        "purchaseId",
        "purchasedAt",
        "totalCostCents",
        "units",
        "vendor",
      ]);
    });

    // A receipt entered in error never happened, so it must not set the price
    // of anything.
    it("excludes a soft-deleted purchase's lines", async () => {
      const id = await seed(SHARED);
      await repo.softDelete(ORG, id);
      expect(await repo.findReplacementCostLines(ORG)).toEqual([]);
    });

    it("never reaches across the org boundary", async () => {
      await seed(SHARED);
      expect(await repo.findReplacementCostLines("org_2")).toEqual([]);
    });
  });

  describe("findLinesByProduct", () => {
    const seedLines = async (
      purchasedAt: Date,
      vendor: string,
      lines: { productId: string; units: number; totalCostCents: number; packId?: string }[],
      { orgId = ORG, deletedAt = null }: { orgId?: string; deletedAt?: Date | null } = {},
    ): Promise<string> => {
      const doc = await PurchaseModel.create({
        orgId,
        purchasedAt,
        vendor,
        lines,
        deletedAt,
        clientRequestId: `lines_${(keySeq += 1)}`,
      });
      return String(doc._id);
    };

    it("returns only that product's lines, newest purchase first, with pack and purchase", async () => {
      const older = await seedLines(OLDER, "Sam's", [
        { productId: oidHex("p1"), units: 12, totalCostCents: 2496 },
        { productId: oidHex("p2"), units: 6, totalCostCents: 600 },
      ]);
      const newer = await seedLines(SHARED, "Costco", [
        { productId: oidHex("p1"), units: 24, totalCostCents: 5088, packId: oidHex("k1") },
        { productId: oidHex("p1"), units: 2, totalCostCents: 500 },
      ]);

      const lines = await repo.findLinesByProduct(ORG, oidHex("p1"));

      expect(lines).toEqual([
        {
          productId: oidHex("p1"),
          purchaseId: newer,
          purchasedAt: SHARED.toISOString(),
          vendor: "Costco",
          units: 24,
          totalCostCents: 5088,
          packId: oidHex("k1"),
        },
        {
          productId: oidHex("p1"),
          purchaseId: newer,
          purchasedAt: SHARED.toISOString(),
          vendor: "Costco",
          units: 2,
          totalCostCents: 500,
          packId: null,
        },
        {
          productId: oidHex("p1"),
          purchaseId: older,
          purchasedAt: OLDER.toISOString(),
          vendor: "Sam's",
          units: 12,
          totalCostCents: 2496,
          packId: null,
        },
      ]);
    });

    it("skips deleted purchases and other orgs", async () => {
      await seedLines(SHARED, "Costco", [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }], {
        deletedAt: new Date(),
      });
      await seedLines(SHARED, "Costco", [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }], {
        orgId: "org_2",
      });

      expect(await repo.findLinesByProduct(ORG, oidHex("p1"))).toEqual([]);
    });

    it("is served by the multikey lines.productId index", async () => {
      await seedLines(SHARED, "Costco", [{ productId: oidHex("p1"), units: 1, totalCostCents: 100 }]);
      const explained = (await PurchaseModel.find({
        orgId: ORG,
        deletedAt: null,
        "lines.productId": new mongoose.Types.ObjectId(oidHex("p1")),
      }).explain("queryPlanner")) as unknown as { queryPlanner: { winningPlan: unknown } };

      expect(JSON.stringify(explained.queryPlanner.winningPlan)).toContain(
        '"indexName":"orgId_1_lines.productId_1"',
      );
    });
  });

  // The only way to catch a future index regression: without {orgId,
  // purchasedAt, _id} the planner has to insert a blocking SORT over the whole
  // org's purchases on every page.
  //
  // Asserted on the WINNING plan only. rejectedPlans legitimately contains
  // SORT stages — those are the candidates built on the older two-key index,
  // which is precisely why the third key had to be added.
  it("serves the paged read from an index with no blocking SORT", async () => {
    await seed(SHARED);
    await seed(OLDER);
    const explained = (await PurchaseModel.find({ orgId: ORG, deletedAt: null })
      .sort({ purchasedAt: -1, _id: -1 })
      .limit(3)
      .explain("queryPlanner")) as unknown as {
      queryPlanner: { winningPlan: unknown };
    };
    const winning = JSON.stringify(explained.queryPlanner.winningPlan);
    expect(winning).not.toContain('"stage":"SORT"');
    expect(winning).toContain('"indexName":"orgId_1_purchasedAt_-1__id_-1"');
  });
});
