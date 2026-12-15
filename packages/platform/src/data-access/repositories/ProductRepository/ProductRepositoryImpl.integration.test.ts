import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CategoryModel } from "../../models/Category.ts";
import { ProductModel } from "../../models/Product.ts";
import { CategoryRepositoryImpl } from "../CategoryRepository/CategoryRepositoryImpl.ts";
import { ProductRepositoryImpl } from "./ProductRepositoryImpl.ts";
import type { ProductInput } from "./ProductRepository.ts";

/**
 * The claims about products that only real MongoDB can settle: that
 * `findByIdsIncludingDeleted` really does ignore the soft-delete filter its
 * neighbours apply, and that the `tracksExpiration` schema default really
 * lands on a document the caller did not set it on.
 *
 * Skipped by default so a cold `bun run test` never pays for a mongod
 * download. Run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";

describe.skipIf(!ENABLED)("ProductRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let repo: ProductRepositoryImpl;

  const productInput = (over: Partial<ProductInput> = {}): ProductInput => ({
    name: "Doritos",
    barcodes: [],
    categoryId: "6b0000000000000000000001",
    taxClass: null,
    imageUrl: null,
    defaultPriceCents: 175,
    active: true,
    tracksExpiration: true,
    ...over,
  });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    repo = new ProductRepositoryImpl();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await Promise.all([ProductModel.deleteMany({}), CategoryModel.deleteMany({})]);
  });

  it("reads the category's name", async () => {
    const chips = await new CategoryRepositoryImpl().findOrCreate(ORG, {
      name: "Chips",
      group: "snacks",
    });
    const created = await repo.create(ORG, productInput({ categoryId: chips.id }));
    expect(created.category).toBe("Chips");
    expect((await repo.findByOrg(ORG))[0]?.category).toBe("Chips");
  });

  it("never reads another org's category name", async () => {
    const theirs = await new CategoryRepositoryImpl().findOrCreate("org_2", {
      name: "Theirs",
      group: "other",
    });
    const created = await repo.create(ORG, productInput({ categoryId: theirs.id }));
    expect(created.category).toBe("");
  });

  it("reads the free-text category of a row the migration has not reached", async () => {
    const { insertedId } = await ProductModel.collection.insertOne({
      orgId: ORG,
      name: "Legacy",
      barcodes: [],
      category: "chips",
      defaultPriceCents: 175,
      active: true,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect((await repo.findById(ORG, insertedId.toHexString()))?.category).toBe("chips");
  });

  // A product pulled from the catalog but still sitting in a machine is
  // exactly the stock most likely to go bad, so the expiry report cannot use
  // a lookup that filters it out.
  it("findByIdsIncludingDeleted returns soft-deleted products", async () => {
    const live = await repo.create(ORG, productInput({ name: "Doritos" }));
    const retired = await repo.create(ORG, productInput({ name: "Zbar" }));
    await repo.softDelete(ORG, retired.id);

    const found = await repo.findByIdsIncludingDeleted(ORG, [
      live.id,
      retired.id,
    ]);
    expect(found.map((product) => product.name).sort()).toEqual([
      "Doritos",
      "Zbar",
    ]);
  });

  it("findByIdsIncludingDeleted stays inside the org", async () => {
    const mine = await repo.create(ORG, productInput({ name: "Doritos" }));
    const theirs = await repo.create("org_2", productInput({ name: "Zbar" }));

    const found = await repo.findByIdsIncludingDeleted(ORG, [
      mine.id,
      theirs.id,
    ]);
    expect(found.map((product) => product.name)).toEqual(["Doritos"]);
  });

  it("findByIdsIncludingDeleted returns nothing for an empty id list", async () => {
    expect(await repo.findByIdsIncludingDeleted(ORG, [])).toEqual([]);
  });

  it("findByBarcode matches any of a product's barcodes", async () => {
    const created = await repo.create(
      ORG,
      productInput({ barcodes: ["00049000042559", "00049000006346"] }),
    );
    expect((await repo.findByBarcode(ORG, "00049000006346"))?.id).toBe(created.id);
    expect(await repo.findByBarcode("org_2", "00049000006346")).toBeNull();
  });

  it("findByBarcode skips soft-deleted products", async () => {
    const created = await repo.create(ORG, productInput({ barcodes: ["00049000042559"] }));
    await repo.softDelete(ORG, created.id);
    expect(await repo.findByBarcode(ORG, "00049000042559")).toBeNull();
  });

  it("attachBarcode appends once and keeps the existing codes", async () => {
    const created = await repo.create(ORG, productInput({ barcodes: ["00049000042559"] }));
    await repo.attachBarcode(ORG, created.id, "00049000006346");
    const again = await repo.attachBarcode(ORG, created.id, "00049000006346");
    expect(again?.barcodes).toEqual(["00049000042559", "00049000006346"]);
  });

  it("reads a document written without barcodes as an empty list", async () => {
    const { insertedId } = await ProductModel.collection.insertOne({
      orgId: ORG,
      name: "Legacy",
      upc: "00049000042559",
      category: "snack",
      defaultPriceCents: 175,
      active: true,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect((await repo.findById(ORG, String(insertedId)))?.barcodes).toEqual([]);
  });

  it("defaults tracksExpiration to true", async () => {
    // Written WITHOUT the field, the way every pre-existing document is.
    const { tracksExpiration, ...withoutFlag } = productInput();
    const created = await repo.create(
      ORG,
      withoutFlag as unknown as ProductInput,
    );
    expect(created.tracksExpiration).toBe(true);
  });

  it("stores tracksExpiration false when asked", async () => {
    const created = await repo.create(
      ORG,
      productInput({ name: "Trident", tracksExpiration: false }),
    );
    expect(created.tracksExpiration).toBe(false);
  });
});
