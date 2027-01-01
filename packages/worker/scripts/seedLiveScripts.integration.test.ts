import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import "@zenvend/platform/server";
import { CARD_ID, cardSaleRows, EXPORT_HEADER, exportFile, exportRow } from "../src/test-support/lineItemExport.ts";

/**
 * The scripts as they are run, against a real MongoDB.
 *
 * Skipped by default; run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const LINKED_AT = new Date("2026-12-30T00:00:00.000Z");
const FIXED_CELLS = ["VJ000000001", "23466047700", "C", "", "1.50", "0140($1.50)", "1", "12/30/2026", "19:33:49"];

describe.skipIf(!ENABLED)("the Seed Live scripts against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let directory: string;

  const collection = (name: string) => mongoose.connection.db!.collection(name);

  const everything = async () => {
    const names = (await mongoose.connection.db!.listCollections().toArray()).map(({ name }) => name).sort();
    return Promise.all(names.map(async (name) => [name, await collection(name).find().sort({ _id: 1 }).toArray()]));
  };

  const run = (script: string, args: string[], { database = "zenvend-test" } = {}) => {
    const result = Bun.spawnSync(["bun", join(import.meta.dir, script), ...args], {
      env: { ...process.env, MONGODB_URI: mongo.getUri(database) },
    });
    return { exitCode: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
  };

  const importFile = async (csv: string, { org = "org_1", flags = [] as string[] } = {}) => {
    const path = join(directory, "export.csv");
    await Bun.write(path, csv);
    return run("importSeedLiveSales.ts", [org, path, ...flags]);
  };

  /** Rows for a sale made a minute ago, which a live delivery would email about. */
  const recentRows = (): string[] => {
    const options = { timeZone: "America/Los_Angeles" } as const;
    const soldAt = new Date(Date.now() - 60_000);
    const date = soldAt.toLocaleDateString("en-US", { ...options, year: "numeric", month: "2-digit", day: "2-digit" });
    const time = soldAt.toLocaleTimeString("en-US", { ...options, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return cardSaleRows({ date, time });
  };

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "seed-live-"));
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri("zenvend-test"));
    await Promise.all(Object.values(mongoose.models).map((registered) => registered.init()));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
    await rm(directory, { recursive: true });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((found) => found.deleteMany({})));
    const timestamps = { createdAt: new Date(), updatedAt: new Date() };
    await collection("organizations").insertOne({ orgId: "org_1", name: "First Vending", ...timestamps });
    await collection("organizationmemberships").insertOne({
      orgId: "org_1",
      authUserId: "user_1",
      role: "org:member",
      wantsSaleEmails: true,
      deletedAt: null,
      ...timestamps,
    });
    await collection("users").insertOne({ authUserId: "user_1", email: "user_1@example.com", ...timestamps });
    await collection("machines").insertOne({
      orgId: "org_1",
      name: "Residents",
      cardReader: { provider: "cantaloupe", deviceId: "VJ000000001" },
      cardReaderLinkedAt: LINKED_AT,
      deletedAt: null,
      ...timestamps,
    });
  });

  it("previews an import by reader, naming the database and writing nothing", async () => {
    const before = await everything();

    const { exitCode, output } = await importFile(
      exportFile(
        exportRow(),
        exportRow({ transaction: "23466047621", date: "12/29/2026" }),
        exportRow({ transaction: "23466047622", total: "free" }),
        ...cardSaleRows(),
      ),
    );

    expect(exitCode).toBe(0);
    expect(output).toMatch(/^database +127\.0\.0\.1:\d+\/zenvend-test +\(local\)$/m);
    expect(output).toContain("org_1  (First Vending)");
    expect(output).toMatch(/^ +line 4: unreadable-total$/m);
    expect(output).toContain("23466047621  sold 2026-12-29T19:33:40.000Z: sold before the reader's link date");
    expect(output).toContain("23466047999  sold 2026-12-30T19:33:40.000Z: no machine is linked to this reader");
    expect(output).toContain("Dry run: nothing written");
    expect(await everything()).toEqual(before);
  });

  it("creates no collections or indexes when previewing against an empty database", async () => {
    const path = join(directory, "export.csv");
    await Bun.write(path, exportFile(exportRow()));

    const previews = [
      run("importSeedLiveSales.ts", ["org_1", path], { database: "untouched" }),
      run("retryFailedSales.ts", ["org_1"], { database: "untouched" }),
    ];

    expect(previews.map(({ exitCode }) => exitCode)).toEqual([0, 0]);
    const untouched = mongoose.connection.useDb("untouched").db!;
    expect(await untouched.listCollections().toArray()).toEqual([]);
  });

  it("imports with --apply, and changes nothing the second time", async () => {
    const csv = exportFile(exportRow(), exportRow({ transaction: "23466047623", total: "-1.5" }), ...cardSaleRows());

    const first = await importFile(csv, { flags: ["--apply"] });
    expect(first.output).toContain("line 3: unreadable-total (will be kept as a failed sale)");
    expect(first.output).toContain("Added 2 sales.\nKept 1 unreadable transaction as a failed sale.");
    const afterFirst = await everything();
    expect((await importFile(csv, { flags: ["--apply"] })).output).toContain("Added 0 sales.\nKept 0 ");

    const machine = await collection("machines").findOne();
    expect(await collection("sales").findOne({ transactionId: "23466047620" })).toMatchObject({ machineId: machine!._id });
    expect(await collection("sales").countDocuments()).toBe(2);
    expect(await collection("failedsales").countDocuments()).toBe(1);
    expect(await everything()).toEqual(afterFirst);
  }, 15_000);

  it("attaches a saved sale that has no machine, after saying so in the preview", async () => {
    const csv = exportFile(exportRow());
    await importFile(csv, { flags: ["--apply"] });
    await collection("sales").updateOne({}, { $set: { machineId: null } });

    expect((await importFile(csv)).output).toMatch(/^ +without a machine, to attach +1$/m);
    expect(await collection("sales").countDocuments({ machineId: null })).toBe(1);
    expect((await importFile(csv, { flags: ["--apply"] })).output).toContain("Attached 1 already saved sale to a machine.");

    const machine = await collection("machines").findOne();
    expect(await collection("sales").findOne()).toMatchObject({ machineId: machine!._id });
  }, 15_000);

  it("neither stores nor prints card details", async () => {
    const [itemRow = ""] = cardSaleRows();
    const csv = exportFile(
      ...cardSaleRows(),
      ...cardSaleRows({ transaction: "23466047998", total: "-3.6" }),
      `new,${itemRow}`,
      itemRow.replace("VK000000001,", ""),
      itemRow.replace("3.6", "free"),
    );

    const outputs = [
      (await importFile(csv)).output,
      (await importFile(csv, { flags: ["--apply"] })).output,
      run("retryFailedSales.ts", ["org_1", "--apply"]).output,
      (await importFile(itemRow, { flags: ["--apply"] })).output,
      JSON.stringify(await everything()),
    ];

    expect(outputs.at(-1)).toContain("23466047998");
    for (const output of outputs) {
      for (const secret of ["9876", "411111", CARD_ID]) {
        expect(output).not.toContain(secret);
      }
    }
  }, 15_000);

  it("refuses moved columns before writing anything", async () => {
    const before = await everything();
    const header = EXPORT_HEADER.replace("Item,Line Item Price", "Line Item Price,Item");

    const { exitCode, output } = await importFile(`${header}\n${exportRow()}`, { flags: ["--apply"] });

    expect(exitCode).toBe(1);
    expect(output).toContain(`column 6 should be "Item" but is "Line Item Price"`);
    expect(await everything()).toEqual(before);
  });

  it("refuses to import for an org the database doesn't have, or for none", async () => {
    expect(await importFile(exportFile(exportRow()), { org: "org_typo", flags: ["--apply"] })).toMatchObject({ exitCode: 1 });
    expect(await importFile(exportFile(exportRow()), { org: "VJ000000001", flags: ["--apply"] })).toMatchObject({ exitCode: 1 });
    expect(await collection("sales").countDocuments()).toBe(0);
  });

  it("queues no emails for a recent sale, imported or retried, though a member wants them", async () => {
    await importFile(exportFile(...recentRows()), { flags: ["--apply"] });
    const [date = "", time = ""] = new Date(Date.now() - 60_000).toISOString().slice(0, 19).split("T");
    const [year, month, day] = date.split("-");
    const cells = [...FIXED_CELLS.slice(0, 7), `${month}/${day}/${year}`, time];
    await collection("failedsales").insertOne({ orgId: "org_1", source: "cantaloupe", reason: "x", cells, cellsHash: "1", resolvedAt: null });
    run("retryFailedSales.ts", ["org_1", "--apply"]);

    const sales = await collection("sales").find().toArray();
    expect(sales).toHaveLength(2);
    for (const { soldAt } of sales) {
      expect(Date.now() - soldAt.getTime()).toBeLessThan(5 * 60_000);
    }
    expect(await collection("jobs").countDocuments()).toBe(0);
  }, 15_000);

  it("retries failed sales only with --apply, and changes nothing the second time", async () => {
    const failed = { orgId: "org_1", source: "cantaloupe", reason: "unreadable-items", resolvedAt: null };
    await collection("failedsales").insertMany([
      { ...failed, cells: FIXED_CELLS, cellsHash: "1" },
      { ...failed, cells: FIXED_CELLS.map((cell) => (cell === "1.50" ? "-1.50" : cell)), cellsHash: "2" },
      { ...failed, orgId: "org_2", cells: FIXED_CELLS, cellsHash: "1" },
    ]);
    const before = await everything();

    const preview = run("retryFailedSales.ts", ["org_1"]);
    expect(preview.output).toMatch(/^database +127\.0\.0\.1:\d+\/zenvend-test +\(local\)$/m);
    expect(preview.output).toMatch(/^readable now +1$/m);
    expect(await everything()).toEqual(before);

    expect(run("retryFailedSales.ts", ["org_1", "--apply"]).output).toContain("Resolved 1, adding 1 new sale.");
    const afterFirst = await everything();
    run("retryFailedSales.ts", ["org_1", "--apply"]);

    const resolved = await collection("failedsales").find({ resolvedAt: { $ne: null } }).toArray();
    expect(resolved).toMatchObject([{ orgId: "org_1", cellsHash: "1" }]);
    expect(await collection("sales").countDocuments({ orgId: "org_1" })).toBe(1);
    expect(await everything()).toEqual(afterFirst);
  }, 15_000);
});
