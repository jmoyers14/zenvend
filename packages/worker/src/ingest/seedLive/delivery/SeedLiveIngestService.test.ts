import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import {
  FakeFailedSaleRepository,
  FakeJobRepository,
  FakeMachineRepository,
  FakeOrganizationMembershipRepository,
  FakeSaleRepository,
  FakeSalesConnectionRepository,
  FakeTaskQueue,
  RecordingLogger,
} from "../../../test-support/fakes.ts";
import { SaleEmailScheduler } from "../../../jobs/sendSaleEmail/SaleEmailScheduler.ts";
import { SaleRecorder } from "../SaleRecorder.ts";
import { SeedLiveIngestService } from "./SeedLiveIngestService.ts";
import { hashPassword } from "./login.ts";

const SAMPLE_ROW = `"VJ000000001",23466047620,"C","",1.50,"0140($1.50)",1.0,"12/30/2026","19:33:49",`;

// Invented card details.
const MASKED_CARD = "411111******9876";
const CARD_ID = "7730018842";
const CARD_ROW = `"VK000000001",23466047999,"R","${MASKED_CARD}",3.60,"0005($3.50), Two-Tier Pricing($0.10)",1.0,"12/30/2026","20:00:00",${CARD_ID}`;
const BAD_ROW = CARD_ROW.replace("3.60", "free");
const SHIFTED_ROW = CARD_ROW.replace(`"VK000000001",`, "");

const LOGIN_1 = { username: "seedlive-1", password: "password-one" };
const LOGIN_2 = { username: "seedlive-2", password: "password-two" };

const TEST_PATH = "/ingest/seed-live/testTransportFileName?reason=TEST";
/** 33 bytes in one column, like the body Seed Live's transport test sends. */
const TEST_BODY = "an invented transport test body..";

const MEBIBYTE = 1024 * 1024;

let sales: FakeSaleRepository;
let failedSales: FakeFailedSaleRepository;
let machines: FakeMachineRepository;
let connections: FakeSalesConnectionRepository;
let memberships: FakeOrganizationMembershipRepository;
let jobs: FakeJobRepository;
let queue: FakeTaskQueue;
let logger: RecordingLogger;

const post = async (
  body: string,
  {
    login = LOGIN_1,
    headers = {},
    path = "/ingest/seed-live",
  }: { login?: typeof LOGIN_1 | null; headers?: Record<string, string>; path?: string } = {},
) => {
  const authorization = login && `Basic ${btoa(`${login.username}:${login.password}`)}`;
  const service = new SeedLiveIngestService(
    connections,
    new SaleRecorder(sales, machines),
    failedSales,
    new SaleEmailScheduler(memberships, jobs, queue, logger),
    logger,
  );
  return service.receive(
    new Request(`https://worker.local${path}`, {
      method: "POST",
      body,
      headers: { "content-type": "text/csv", ...(authorization ? { authorization } : {}), ...headers },
    }),
  );
};

const expectNoCardDataStored = (): void => {
  const stored = JSON.stringify([sales.saved, failedSales.saved]);
  for (const text of ["9876", "411111", CARD_ID]) {
    expect(stored).not.toContain(text);
  }
};

beforeEach(async () => {
  sales = new FakeSaleRepository();
  failedSales = new FakeFailedSaleRepository();
  machines = new FakeMachineRepository();
  connections = new FakeSalesConnectionRepository();
  memberships = new FakeOrganizationMembershipRepository();
  jobs = new FakeJobRepository();
  queue = new FakeTaskQueue();
  logger = new RecordingLogger();
  for (const [orgId, login] of [["org_1", LOGIN_1], ["org_2", LOGIN_2]] as const) {
    const passwordHash = hashPassword(login.password);
    await connections.create(orgId, { provider: "cantaloupe", username: login.username, passwordHash });
  }
});

describe("SeedLiveIngestService: the reader's machine", () => {
  // SAMPLE_ROW's reader, and when it sold.
  const cardReader = { provider: "cantaloupe", deviceId: "VJ000000001" } as const;
  const SOLD_AT = "2026-12-30T19:33:49.000Z";

  it.each([
    ["at the moment the reader was linked", SOLD_AT, "residents"],
    ["after the reader was linked", "2026-12-29T00:00:00.000Z", "residents"],
    ["before the reader was linked, like an old imported one", "2026-12-30T19:33:50.000Z", null],
    ["by a reader with no link date", null, null],
  ])("handles a sale made %s", async (_when, linkedAt, machineId) => {
    machines.link("org_1", { machineId: "residents", cardReader, linkedAt });

    expect((await post(SAMPLE_ROW)).status).toBe(200);

    expect(sales.saved).toMatchObject([{ machineId }]);
  });

  it("ignores another org's link to the same reader", async () => {
    machines.link("org_2", { machineId: "theirs", cardReader, linkedAt: SOLD_AT });

    await post(SAMPLE_ROW);

    expect(sales.saved).toMatchObject([{ orgId: "org_1", machineId: null }]);
  });

  it("finds a link made while the sale was being saved", async () => {
    const record = sales.record.bind(sales);
    sales.record = async (...args) => {
      const result = await record(...args);
      // Its own sweep for this reader's sales ran just before this one was saved.
      machines.link("org_1", { machineId: "residents", cardReader, linkedAt: SOLD_AT });
      return result;
    };

    await post(SAMPLE_ROW);

    expect(sales.saved).toMatchObject([{ machineId: "residents" }]);
  });

  it("leaves a sale where a newer link put it", async () => {
    machines.link("org_1", { machineId: "old", cardReader, linkedAt: SOLD_AT });
    const find = machines.findByCardReader.bind(machines);
    machines.findByCardReader = async (...args) => {
      const stale = await find(...args);
      sales.saved[0]!.machineId = "new";
      return stale;
    };

    await post(SAMPLE_ROW);

    expect(sales.saved).toMatchObject([{ machineId: "new" }]);
  });

  it("attaches on redelivery a sale whose first delivery stopped before its machine was found", async () => {
    machines.link("org_1", { machineId: "residents", cardReader, linkedAt: SOLD_AT });
    const find = machines.findByCardReader.bind(machines);
    machines.findByCardReader = async () => {
      throw new Error("database down");
    };
    expect((await post(SAMPLE_ROW)).status).toBe(500);
    machines.findByCardReader = find;

    expect((await post(SAMPLE_ROW)).status).toBe(200);

    expect(sales.saved).toMatchObject([{ machineId: "residents" }]);
  });
});

describe("SeedLiveIngestService: saving", () => {
  it("saves a sale to the login's org, attached to no machine when its reader isn't linked", async () => {
    expect((await post(SAMPLE_ROW)).status).toBe(200);

    expect(sales.saved).toEqual([
      {
        orgId: "org_1",
        source: "cantaloupe",
        transactionId: "23466047620",
        deviceId: "VJ000000001",
        machineId: null,
        soldAt: "2026-12-30T19:33:49.000Z",
        kind: "sale",
        sourceTypeCode: "C",
        paymentMethod: "cash",
        items: [{ reportedSlotCode: "0140", priceCents: 150 }],
        surchargeCents: 0,
        totalCents: 150,
        issues: [],
      },
    ]);
  });

  it("answers 200 to a repeat delivery and keeps one sale", async () => {
    await post(SAMPLE_ROW);

    expect((await post(SAMPLE_ROW)).status).toBe(200);
    expect(sales.saved).toHaveLength(1);
  });

  it("saves the good rows, keeps the bad one, and answers 200", async () => {
    expect((await post([SAMPLE_ROW, BAD_ROW, CARD_ROW].join("\r\n"))).status).toBe(200);

    expect(sales.saved.map((sale) => sale.transactionId)).toEqual(["23466047620", "23466047999"]);
    expect(failedSales.saved).toMatchObject([{ orgId: "org_1", reason: "unreadable-total" }]);
  });

  it("answers 200 to a lone refund, keeping it as a failed sale", async () => {
    expect((await post(CARD_ROW.replace("3.60", "-3.60"))).status).toBe(200);

    expect(sales.saved).toHaveLength(0);
    expect(failedSales.saved).toMatchObject([{ orgId: "org_1", reason: "unreadable-total" }]);
    expect(failedSales.saved[0]?.cells[1]).toBe("23466047999");
    expectNoCardDataStored();
  });

  it("saves a VOID as other, not as a sale", async () => {
    expect((await post(CARD_ROW.replace(`"R"`, `"VOID"`))).status).toBe(200);

    expect(sales.saved).toMatchObject([{ kind: "other", sourceTypeCode: "VOID", paymentMethod: null }]);
    expect(failedSales.saved).toHaveLength(0);
    expectNoCardDataStored();
  });

  it.each([`"Break Room"`, `""`])("answers 422 to different sales with a %s column added", async (column) => {
    const transactionIds = ["23466047991", "23466047992", "23466047993"];
    const rows = transactionIds.map((id) => CARD_ROW.replace("23466047999", `${id},${column}`));

    for (const row of rows) {
      expect((await post(row)).status).toBe(422);
    }
    expect((await post(rows.join("\n"))).status).toBe(422);
    expect(sales.saved).toHaveLength(0);
    expect(failedSales.saved.length).toBeGreaterThan(0);
    expectNoCardDataStored();
  });

  it("answers 422 to a row cut down to its device and card id", async () => {
    expect((await post(`"VJ000000001",${CARD_ID}`)).status).toBe(422);

    expect(failedSales.saved).toHaveLength(1);
    expectNoCardDataStored();
  });

  it("answers 200 when one failed row among unidentifiable ones still says which sale it is", async () => {
    expect((await post(`${SHIFTED_ROW}\n${BAD_ROW}`)).status).toBe(200);
  });

  it("answers 422 to a lone row with shifted columns, after keeping it", async () => {
    expect((await post(SHIFTED_ROW)).status).toBe(422);
    expect((await post(`"new column",${CARD_ROW}`)).status).toBe(422);

    expect(sales.saved).toHaveLength(0);
    expect(failedSales.saved).toHaveLength(2);
  });

  it("answers 422 to several rows when none says which sale it is, after keeping them", async () => {
    const noTransaction = CARD_ROW.replace("23466047999", "n/a");
    const noDevice = CARD_ROW.replace("VK000000001", "kiosk");

    expect((await post([noTransaction, noDevice, SHIFTED_ROW].join("\n"))).status).toBe(422);

    expect(sales.saved).toHaveLength(0);
    expect(failedSales.saved).toHaveLength(3);
  });

  it("answers 200 to an empty body", async () => {
    expect((await post("")).status).toBe(200);
    expect((await post("\r\n")).status).toBe(200);
    expect(failedSales.saved).toHaveLength(0);
  });

  it("accepts a body of exactly 1 MB and answers 413 to one byte more, saving nothing", async () => {
    expect((await post(SAMPLE_ROW.padEnd(MEBIBYTE, "\n"))).status).toBe(200);
    sales.saved = [];

    expect((await post(SAMPLE_ROW.padEnd(MEBIBYTE + 1, "\n"))).status).toBe(413);
    expect(sales.saved).toHaveLength(0);
    expect(failedSales.saved).toHaveLength(0);
  });
});

describe("SeedLiveIngestService: sale emails", () => {
  const queuedKeys = () => queue.enqueued.map(({ payload }) => (payload as { dedupKey: string }).dedupKey);

  beforeEach(() => {
    setSystemTime(new Date("2026-12-30T20:01:00.000Z"));
    memberships.seed("org_1", "user_1", { wantsSaleEmails: true });
    memberships.seed("org_2", "user_2", { wantsSaleEmails: true });
  });
  afterEach(() => {
    setSystemTime();
  });

  it("queues one email per new sale for the org's own members", async () => {
    await post([SAMPLE_ROW, CARD_ROW].join("\n"));

    expect(queuedKeys()).toEqual([
      "org_1:cantaloupe:23466047620:user_1",
      "org_1:cantaloupe:23466047999:user_1",
    ]);
  });

  it("queues nothing more when a sale is delivered again", async () => {
    await post(SAMPLE_ROW);
    await post([SAMPLE_ROW, CARD_ROW].join("\n"));

    expect(queuedKeys()).toEqual([
      "org_1:cantaloupe:23466047620:user_1",
      "org_1:cantaloupe:23466047999:user_1",
    ]);
  });

  it("queues nothing for an unreadable row, a VOID or a transport test", async () => {
    await post([BAD_ROW, CARD_ROW.replace(`"R"`, `"VOID"`)].join("\n"));
    await post(SAMPLE_ROW, { path: TEST_PATH });

    expect(queue.enqueued).toHaveLength(0);
  });

  it("still queues the sales it saved when a later row can't be saved", async () => {
    const record = sales.record.bind(sales);
    sales.record = async (orgId, sale) => {
      if (sale.transactionId === "23466047999") {
        throw new Error("database down");
      }
      return record(orgId, sale);
    };

    expect((await post([SAMPLE_ROW, CARD_ROW].join("\n"))).status).toBe(500);

    expect(queuedKeys()).toEqual(["org_1:cantaloupe:23466047620:user_1"]);
  });

  it("queues a new sale's email once when finding its machine fails and it's delivered again", async () => {
    const find = machines.findByCardReader.bind(machines);
    machines.findByCardReader = fail;
    expect((await post(SAMPLE_ROW)).status).toBe(500);
    machines.findByCardReader = find;
    expect((await post(SAMPLE_ROW)).status).toBe(200);

    expect(queuedKeys()).toEqual(["org_1:cantaloupe:23466047620:user_1"]);
  });

  it.each([
    ["finding members", () => (memberships.findWantingSaleEmails = fail)],
    ["saving the job", () => (jobs.enqueuePending = fail)],
    ["the queue", () => (queue.enqueue = fail)],
  ])("saves the sale and answers as usual when %s fails", async (_what, breakIt) => {
    breakIt();

    expect(await post(SAMPLE_ROW)).toEqual({ status: 200, body: { status: "saved" } });

    expect(sales.saved).toHaveLength(1);
    expect(logger.text).toContain("emails are down");
  });
});

const fail = async (): Promise<never> => {
  throw new Error("emails are down");
};

describe("SeedLiveIngestService: transport test", () => {
  it.each([TEST_BODY, SAMPLE_ROW, SHIFTED_ROW, ""])("answers 200 to the body %p and saves nothing", async (body) => {
    expect((await post(body, { path: TEST_PATH })).status).toBe(200);

    expect(sales.saved).toHaveLength(0);
    expect(failedSales.saved).toHaveLength(0);
  });

  it("logs that a test arrived and its size, never its body or file name", async () => {
    await post(TEST_BODY, { path: TEST_PATH });

    expect(logger.lines.map((text) => JSON.parse(text).first)).toEqual([
      { orgId: "org_1", contentType: "text/csv", bodyBytes: 33 },
    ]);
    expect(logger.text).toContain("transport test");
    expect(logger.text).not.toContain(TEST_BODY);
    expect(logger.text).not.toContain("testTransportFileName");
  });

  it("answers 401 to a wrong, missing or disabled login", async () => {
    connections.connections[1]!.disabledAt = "2026-12-31T00:00:00.000Z";

    for (const login of [{ ...LOGIN_1, password: "wrong" }, null, LOGIN_2]) {
      expect((await post(TEST_BODY, { login, path: TEST_PATH })).status).toBe(401);
    }
  });

  it("answers 500 when the database is down", async () => {
    connections.findByUsername = async () => {
      throw new Error("connection timed out");
    };

    expect((await post(TEST_BODY, { path: TEST_PATH })).status).toBe(500);
  });

  it("answers 413 to a body over 1 MB", async () => {
    expect((await post("x".repeat(MEBIBYTE + 1), { path: TEST_PATH })).status).toBe(413);
  });
});

describe("SeedLiveIngestService: file name in the path", () => {
  it.each(["", "?reason=SALE", "?reason=test", "?reason=", "?other=TEST"])(
    "saves a sale, and keeps an unreadable row with a 422, when the query is '%s'",
    async (query) => {
      const path = `/ingest/seed-live/sales.csv${query}`;

      expect((await post(SAMPLE_ROW, { path })).status).toBe(200);
      expect(sales.saved).toMatchObject([{ orgId: "org_1", transactionId: "23466047620" }]);

      expect((await post(SHIFTED_ROW, { path })).status).toBe(422);
      expect(failedSales.saved).toHaveLength(1);
    },
  );
});

describe("SeedLiveIngestService: logins", () => {
  it("saves each org's sales to that org only, whatever the body says", async () => {
    await post(SAMPLE_ROW);
    await post(`${SAMPLE_ROW}"org_1"\norg_1,${BAD_ROW}`, { login: LOGIN_2 });

    expect(sales.saved.map((sale) => sale.orgId)).toEqual(["org_1", "org_2"]);
    expect(failedSales.saved.map((row) => row.orgId)).toEqual(["org_2"]);
  });

  it("answers wrong, missing, unknown and disabled logins alike, and saves nothing", async () => {
    connections.connections[1]!.disabledAt = "2026-12-31T00:00:00.000Z";

    const results = await Promise.all([
      post(SAMPLE_ROW, { login: { ...LOGIN_1, password: LOGIN_2.password } }),
      post(SAMPLE_ROW, { login: null }),
      post(SAMPLE_ROW, { login: null, headers: { authorization: "Bearer abc" } }),
      post(SAMPLE_ROW, { login: { username: "nobody", password: LOGIN_1.password } }),
      post(SAMPLE_ROW, { login: LOGIN_2 }),
    ]);

    for (const result of results) {
      expect(result).toEqual(results[0]!);
      expect(result.status).toBe(401);
      expect(result.headers).toEqual({ "www-authenticate": 'Basic realm="seed-live"' });
    }
    expect(sales.saved).toHaveLength(0);
    expect(failedSales.saved).toHaveLength(0);
  });

  it("checks the login before looking at the body", async () => {
    expect((await post("x".repeat(MEBIBYTE + 1), { login: null })).status).toBe(401);
  });
});

describe("SeedLiveIngestService: database outage", () => {
  const outage = async (): Promise<never> => {
    throw new Error("connection timed out");
  };

  it("answers 500, not 401, when the login can't be checked", async () => {
    connections.findByUsername = outage;

    expect((await post(SAMPLE_ROW)).status).toBe(500);
  });

  it("answers 500 when a sale or a failed sale can't be saved", async () => {
    sales.record = outage;
    failedSales.record = outage;

    expect((await post(SAMPLE_ROW)).status).toBe(500);
    expect((await post(BAD_ROW)).status).toBe(500);
    expect(logger.text).toContain("connection timed out");
  });
});

describe("SeedLiveIngestService: logs", () => {
  it("logs the content type, body size and column counts", async () => {
    await post(`${SAMPLE_ROW}\n${CARD_ROW},"extra"`);

    const line = logger.lines.map((text) => JSON.parse(text)).find((entry) => entry.first.columnCounts);
    expect(line.first).toEqual({
      orgId: "org_1",
      contentType: "text/csv",
      reason: null,
      bodyBytes: `${SAMPLE_ROW}\n${CARD_ROW},"extra"`.length,
      columnCounts: [10, 11],
    });
  });

  it.each([
    ["SINGLE_TRANSACTION", "SINGLE_TRANSACTION"],
    ["Batch sent-daily", "Batch sent-daily"],
    ["x".repeat(41), "x".repeat(40)],
    ["a\n\u001b[31m{\"é", "a?????m???"],
    ["4111111111119876", "?".repeat(16)],
  ])("logs the reason %p as %p", async (reason, logged) => {
    await post(SAMPLE_ROW, { path: `/ingest/seed-live/secret-name.csv?reason=${encodeURIComponent(reason)}` });

    const line = logger.lines.map((text) => JSON.parse(text)).find((entry) => entry.first.columnCounts);
    expect(line.first.reason).toBe(logged);
    expect(logger.text).not.toContain("secret-name");
  });

  it("logs how many sales were already saved, so a resend stands out", async () => {
    await post(SAMPLE_ROW);
    await post(`${SAMPLE_ROW}\n${CARD_ROW}`);

    const counts = logger.lines.map((text) => JSON.parse(text).first.alreadySavedCount);
    expect(counts.filter((count) => count !== undefined)).toEqual([0, 1]);
  });

  it("never logs a password, a login attempt, or anything from a row", async () => {
    await post([SAMPLE_ROW, CARD_ROW, BAD_ROW, SHIFTED_ROW].join("\n"));
    await post(SAMPLE_ROW, { login: { username: "typed-secret", password: "wrong-secret" } });
    sales.record = async () => {
      throw new Error("down");
    };
    await post(CARD_ROW);

    const secrets = [LOGIN_1.password, hashPassword(LOGIN_1.password), "typed-secret", "wrong-secret", btoa(`${LOGIN_1.username}:${LOGIN_1.password}`)];
    const rowContents = ["9876", "411111", CARD_ID, "23466047", "VK000000001", "0005", "free"];
    for (const text of [...secrets, ...rowContents]) {
      expect(logger.text).not.toContain(text);
    }
    expect(logger.lines.length).toBeGreaterThan(3);
  });

  it("never keeps card details in a sale or failed sale, shifted or not", async () => {
    await post([CARD_ROW, BAD_ROW, SHIFTED_ROW].join("\n"));

    expect(sales.saved).toHaveLength(1);
    expect(failedSales.saved).toHaveLength(2);
    expectNoCardDataStored();
  });
});
