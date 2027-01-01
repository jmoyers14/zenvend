import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { container as rootContainer, type DependencyContainer } from "tsyringe";
import {
  EMAIL_SENDER_TOKEN,
  LOGGER_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  type MachineRepository,
  type MachineWrite,
  SALE_REPOSITORY_TOKEN,
  type SaleRepository,
  TASK_QUEUE_TOKEN,
  type TaskAuthenticator,
} from "@zenvend/platform";
import { registerServerCore } from "@zenvend/platform/server";
import { oidHex } from "@zenvend/platform/test-support";
import { JobRunner } from "../../jobs/runJob.ts";
import { createRequestHandler } from "../../routes.ts";
import { FakeEmailSender, FakeTaskQueue, RecordingLogger } from "../../test-support/fakes.ts";
import type { ClerkIngestService } from "../clerk/ClerkIngestService.ts";
import { SeedLiveIngestService } from "./SeedLiveIngestService.ts";
import type { Login } from "./login.ts";

/**
 * The route against a real MongoDB, with logins made by the real script.
 *
 * Skipped by default; run it with `bun run test:integration`.
 */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const SCRIPT = new URL("../../../scripts/createSeedLiveLogin.ts", import.meta.url).pathname;
const SAMPLE_ROW = `"VJ000000001",23466047620,"C","",1.50,"0140($1.50)",1.0,"12/30/2026","19:33:49",`;

// Invented card details.
const MASKED_CARD = "411111******9876";
const CARD_ID = "7730018842";
const CARD_ROW = `"VK000000001",23466047999,"R","${MASKED_CARD}",3.60,"0005($3.50), Two-Tier Pricing($0.10)",1.0,"12/30/2026","20:00:00",${CARD_ID}`;
const SHIFTED_ROW = CARD_ROW.replace(`"VK000000001",`, "");

const RESIDENTS = {
  locationId: oidHex("location"),
  name: "Residents",
  kind: "combo",
  make: null,
  model: null,
  serial: null,
  tagCode: null,
  templateId: null,
  slots: [["140"]],
  cardReader: null,
  active: true,
} satisfies MachineWrite;

describe.skipIf(!ENABLED)("/ingest/seed-live against MongoDB", () => {
  let mongo: MongoMemoryServer;
  let handleRequest: (request: Request) => Promise<Response>;
  let logger: RecordingLogger;
  let container: DependencyContainer;
  let queue: FakeTaskQueue;
  let emails: FakeEmailSender;

  const collection = (name: string) => mongoose.connection.db!.collection(name);

  const runScript = (args: string[], { database = "zenvend-test" } = {}) => {
    const result = Bun.spawnSync(["bun", SCRIPT, ...args], {
      env: { ...process.env, MONGODB_URI: mongo.getUri(database) },
    });
    return { exitCode: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
  };

  const createLogin = (orgId: string): Login => {
    const { output } = runScript([orgId, "--apply"]);
    const username = /^username +(\S+)$/m.exec(output)?.[1];
    const password = /^password +(\S+)$/m.exec(output)?.[1];
    if (!username || !password) {
      throw new Error(`no login in: ${output}`);
    }
    return { username, password };
  };

  const post = (
    body: string,
    { username, password }: Login,
    { path = "/ingest/seed-live" }: { path?: string } = {},
  ): Promise<Response> =>
    handleRequest(
      new Request(`https://worker.local${path}`, {
        method: "POST",
        body,
        headers: { authorization: `Basic ${btoa(`${username}:${password}`)}` },
      }),
    );

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri("zenvend-test"), { serverSelectionTimeoutMS: 500 });

    container = rootContainer.createChildContainer();
    registerServerCore(container);
    logger = new RecordingLogger();
    container.register(LOGGER_TOKEN, { useValue: logger });
    queue = new FakeTaskQueue();
    emails = new FakeEmailSender();
    container.register(TASK_QUEUE_TOKEN, { useValue: queue });
    container.register(EMAIL_SENDER_TOKEN, { useValue: emails });
    handleRequest = createRequestHandler({
      seedLive: container.resolve(SeedLiveIngestService),
      clerk: {} as ClerkIngestService,
      runner: container.resolve(JobRunner),
      taskAuth: { authenticate: async () => true } as TaskAuthenticator,
    });
    await Promise.all(Object.values(mongoose.models).map((registered) => registered.init()));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    const names = ["sales", "failedsales", "salesconnections", "organizations", "machines", "organizationmemberships", "users", "jobs"];
    await Promise.all(names.map((name) => collection(name).deleteMany({})));
    queue.enqueued = [];
    emails.sent = [];
    const now = new Date();
    await collection("organizations").insertMany([
      { orgId: "org_1", name: "First Vending", createdAt: now, updatedAt: now },
      { orgId: "org_2", name: "Second Vending", createdAt: now, updatedAt: now },
    ]);
  });

  it("makes a login that works, storing no trace of its password", async () => {
    const login = createLogin("org_1");

    expect((await post(SAMPLE_ROW, login)).status).toBe(200);
    const stored = await collection("salesconnections").findOne({ username: login.username });
    expect(stored).toMatchObject({ orgId: "org_1", provider: "cantaloupe", disabledAt: null });
    expect(JSON.stringify(stored)).not.toContain(login.password);
    expect(logger.text).not.toContain(login.password);
  });

  it("names the database and writes nothing without --apply", async () => {
    const { exitCode, output } = runScript(["org_1"], { database: "untouched" });

    expect(exitCode).toBe(0);
    expect(output).toMatch(/^database +127\.0\.0\.1:\d+\/untouched +\(local\)$/m);
    expect(output).not.toMatch(/^password/m);
    const untouched = mongoose.connection.useDb("untouched").db!;
    expect(await untouched.listCollections().toArray()).toEqual([]);
  });

  it("refuses to create a login for an org the database doesn't have", async () => {
    const { exitCode, output } = runScript(["org_typo", "--apply"]);

    expect(exitCode).toBe(1);
    expect(output).toContain("org_typo");
    expect(output).not.toMatch(/^password/m);
    expect(await collection("salesconnections").countDocuments()).toBe(0);
  });

  it("names the database Mongo will use when the URI doesn't", () => {
    const { output } = runScript(["org_1"], { database: "" });

    expect(output).toMatch(/^database +127\.0\.0\.1:\d+\/test +\(local\)$/m);
  });

  it("saves one sale and one failed sale when the same rows arrive many times at once", async () => {
    const login = createLogin("org_1");
    const body = `${CARD_ROW}\n${SHIFTED_ROW}`;

    const responses = await Promise.all(Array.from({ length: 20 }, () => post(body, login)));
    const [first] = await collection("sales").find().toArray();
    await post(body, login);

    expect(responses.map((response) => response.status)).toEqual(Array(20).fill(200));
    expect(await collection("sales").find().toArray()).toEqual([first!]);
    expect(await collection("failedsales").countDocuments()).toBe(1);
  });

  it("attaches every sale, whether it arrives before, during or after its reader is linked", async () => {
    const login = createLogin("org_1");
    const machines = container.resolve<MachineRepository>(MACHINE_REPOSITORY_TOKEN);
    const sales = container.resolve<SaleRepository>(SALE_REPOSITORY_TOKEN);
    const cardReader = { provider: "cantaloupe", deviceId: "VJ000000001" } as const;
    const linkedAt = "2026-12-30T00:00:00.000Z";
    const machine = await machines.create("org_1", RESIDENTS);
    const link = async () => {
      await machines.linkCardReader("org_1", {
        machineId: machine.id,
        cardReader,
        linkedAt,
        attemptId: "attempt_1",
        previouslyLinkedAt: null,
      });
      await sales.attachAllFromReader("org_1", { cardReader, machineId: machine.id, soldFrom: linkedAt });
    };

    const deliveries = Array.from({ length: 40 }, async (_, index) => {
      await Bun.sleep(index);
      return post(SAMPLE_ROW.replace("23466047620", String(23466047620 + index)), login);
    });
    await Promise.all([...deliveries, Bun.sleep(20).then(link)]);

    expect(await collection("sales").countDocuments()).toBe(40);
    expect(await collection("sales").countDocuments({ machineId: null })).toBe(0);
  });

  it("attaches a sale that arrives while its reader's link is unfinished", async () => {
    const machines = container.resolve<MachineRepository>(MACHINE_REPOSITORY_TOKEN);
    const machine = await machines.create("org_1", RESIDENTS);
    await machines.linkCardReader("org_1", {
      machineId: machine.id,
      cardReader: { provider: "cantaloupe", deviceId: "VJ000000001" },
      linkedAt: "2026-12-30T00:00:00.000Z",
      attemptId: "attempt_1",
      previouslyLinkedAt: null,
    });

    await post(SAMPLE_ROW, createLogin("org_1"));

    const sale = await collection("sales").findOne();
    expect(String(sale?.machineId)).toBe(machine.id);
    expect(await machines.findUnfinishedCardReaderLinks("org_1")).toHaveLength(1);
  });

  it("emails a new sale once to each member who wants it, however often it's delivered", async () => {
    const now = new Date();
    const timestamps = { createdAt: now, updatedAt: now };
    const member = { role: "org:member", deletedAt: null, ...timestamps };
    await collection("organizationmemberships").insertMany([
      { orgId: "org_1", authUserId: "user_1", wantsSaleEmails: true, ...member },
      { orgId: "org_1", authUserId: "user_2", wantsSaleEmails: false, ...member },
      { orgId: "org_2", authUserId: "user_3", wantsSaleEmails: true, ...member },
    ]);
    await collection("users").insertMany(
      ["user_1", "user_2", "user_3"].map((authUserId) => ({
        authUserId,
        email: `${authUserId}@example.com`,
        ...timestamps,
      })),
    );
    const [date = "", time = ""] = now.toISOString().slice(0, 19).split("T");
    const [year, month, day] = date.split("-");
    const row = SAMPLE_ROW.replace("12/30/2026", `${month}/${day}/${year}`).replace("19:33:49", time);
    const login = createLogin("org_1");

    await Promise.all(Array.from({ length: 5 }, () => post(row, login)));
    const [task] = queue.enqueued;
    const runTask = () =>
      handleRequest(
        new Request(`https://worker.local/tasks/${task?.jobType}`, {
          method: "POST",
          body: JSON.stringify(task?.payload),
        }),
      );
    const statuses = [(await runTask()).status, (await runTask()).status];

    expect(queue.enqueued).toHaveLength(1);
    expect(statuses).toEqual([200, 200]);
    expect(emails.sent.map(({ to, subject }) => [to, subject])).toEqual([
      ["user_1@example.com", "$1.50 · Unlinked reader VJ000000001"],
    ]);
    const jobs = await collection("jobs").find().toArray();
    expect(jobs).toMatchObject([{ jobType: "sendSaleEmail", status: "succeeded" }]);
    expect(JSON.stringify(jobs)).not.toContain("@example.com");
  });

  it("keeps two orgs' sales apart", async () => {
    const logins = [createLogin("org_1"), createLogin("org_2")];

    await Promise.all(logins.map((login) => post(SAMPLE_ROW, login)));

    const orgIds = (await collection("sales").find().toArray()).map((sale) => sale.orgId);
    expect(orgIds.sort()).toEqual(["org_1", "org_2"]);
  });

  it("refuses a disabled login", async () => {
    const login = createLogin("org_1");
    await collection("salesconnections").updateOne({}, { $set: { disabledAt: new Date() } });

    expect((await post(SAMPLE_ROW, login)).status).toBe(401);
    expect(await collection("sales").countDocuments()).toBe(0);
  });

  it("answers Seed Live's transport test, saving nothing", async () => {
    const login = createLogin("org_1");
    const path = "/ingest/seed-live/testTransportFileName?reason=TEST";
    const body = "an invented transport test body..";

    expect((await post(body, login, { path })).status).toBe(200);
    expect((await post(body, { ...login, password: "wrong" }, { path })).status).toBe(401);
    expect(await collection("sales").countDocuments()).toBe(0);
    expect(await collection("failedsales").countDocuments()).toBe(0);
  });

  it("saves a sale posted to a file name", async () => {
    const path = "/ingest/seed-live/sales.csv?reason=SALE";

    expect((await post(SAMPLE_ROW, createLogin("org_1"), { path })).status).toBe(200);
    expect(await collection("sales").countDocuments()).toBe(1);
  });

  it("leaves no card details anywhere in the database", async () => {
    await post(`${CARD_ROW}\n${SHIFTED_ROW}`, createLogin("org_1"));

    const names = (await mongoose.connection.db!.listCollections().toArray()).map(({ name }) => name);
    const documents = await Promise.all(names.map((name) => collection(name).find().toArray()));
    const everything = JSON.stringify(documents);
    expect(everything).toContain("23466047999");
    for (const secret of ["9876", "411111", CARD_ID]) {
      expect(everything).not.toContain(secret);
      expect(logger.text).not.toContain(secret);
    }
  });

  // Last, because it stops the database.
  it("answers 500 once the database is gone", async () => {
    const login = createLogin("org_1");
    await mongo.stop();

    const testPath = "/ingest/seed-live/testTransportFileName?reason=TEST";
    expect((await post(SAMPLE_ROW, login)).status).toBe(500);
    expect((await post("test", login, { path: testPath })).status).toBe(500);
  }, 15_000);
});
