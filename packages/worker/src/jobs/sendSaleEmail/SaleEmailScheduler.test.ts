import { afterEach, beforeEach, describe, expect, it, jest, setSystemTime } from "bun:test";
import { JOB_TYPES, QUEUES } from "@zenvend/platform";
import type { ReportedSale } from "../../ingest/seedLive/cantaloupeTranslator.ts";
import {
  FakeJobRepository,
  FakeOrganizationMembershipRepository,
  FakeTaskQueue,
  RecordingLogger,
} from "../../test-support/fakes.ts";
import { SaleEmailScheduler } from "./SaleEmailScheduler.ts";

const SOLD_AT = "2026-12-30T19:33:49.000Z";

const sale = (over: Partial<ReportedSale> = {}): ReportedSale => ({
  source: "cantaloupe",
  transactionId: "23466047620",
  deviceId: "VJ000000001",
  soldAt: SOLD_AT,
  kind: "sale",
  sourceTypeCode: "C",
  paymentMethod: "cash",
  items: [{ reportedSlotCode: "0140", priceCents: 150 }],
  surchargeCents: 0,
  totalCents: 150,
  issues: [],
  ...over,
});

let jobs: FakeJobRepository;
let queue: FakeTaskQueue;
let memberships: FakeOrganizationMembershipRepository;
let logger: RecordingLogger;
let scheduler: SaleEmailScheduler;

beforeEach(() => {
  setSystemTime(new Date("2026-12-30T19:34:00.000Z"));
  jobs = new FakeJobRepository();
  queue = new FakeTaskQueue();
  memberships = new FakeOrganizationMembershipRepository();
  logger = new RecordingLogger();
  scheduler = new SaleEmailScheduler(memberships, jobs, queue, logger);
  memberships.seed("org_1", "user_1", { wantsSaleEmails: true });
  memberships.seed("org_1", "user_2", { wantsSaleEmails: true });
  memberships.seed("org_1", "user_3", { wantsSaleEmails: false });
  memberships.seed("org_2", "user_4", { wantsSaleEmails: true });
});
afterEach(() => {
  setSystemTime();
});

const queuedKeys = () => queue.enqueued.map(({ payload }) => (payload as { dedupKey: string }).dedupKey);

describe("SaleEmailScheduler", () => {
  it("saves and queues one job per member of the org who wants sale emails", async () => {
    await scheduler.scheduleAll("org_1", [sale()]);

    expect(queuedKeys()).toEqual(["org_1:cantaloupe:23466047620:user_1", "org_1:cantaloupe:23466047620:user_2"]);
    expect(queue.enqueued[0]).toEqual({
      queue: QUEUES.SALE_EMAIL,
      jobType: JOB_TYPES.SEND_SALE_EMAIL,
      name: "sendSaleEmail_org_1_cantaloupe_23466047620_user_1_0",
      payload: { dedupKey: "org_1:cantaloupe:23466047620:user_1" },
    });
    expect(await jobs.findByKey(JOB_TYPES.SEND_SALE_EMAIL, queuedKeys()[0]!)).toMatchObject({
      status: "pending",
      orgId: "org_1",
      payload: { orgId: "org_1", source: "cantaloupe", transactionId: "23466047620", authUserId: "user_1" },
    });
  });

  it("schedules nothing for a transaction that isn't a sale", async () => {
    await scheduler.scheduleAll("org_1", [sale({ kind: "other" })]);

    expect(jobs.calls).toEqual([]);
  });

  it("schedules nothing for a sale more than 24 hours old, and still does at exactly 24", async () => {
    setSystemTime(new Date("2026-12-31T19:33:49.001Z"));
    await scheduler.scheduleAll("org_1", [sale()]);
    expect(jobs.calls).toEqual([]);

    setSystemTime(new Date("2026-12-31T19:33:49.000Z"));
    await scheduler.scheduleAll("org_1", [sale()]);
    expect(queue.enqueued).toHaveLength(2);
  });

  it("logs a failed queue, leaves the job pending, and still tries the other member", async () => {
    const enqueue = queue.enqueue.bind(queue);
    queue.enqueue = async (request) => {
      if (request.name.includes("user_1")) {
        throw new Error("queue down");
      }
      return enqueue(request);
    };

    await scheduler.scheduleAll("org_1", [sale()]);

    expect(queuedKeys()).toEqual(["org_1:cantaloupe:23466047620:user_2"]);
    expect(await jobs.findByStatus("pending", 10)).toHaveLength(2);
    expect(logger.text).toContain("queue down");
  });

  it("logs a failure to save the job or read the members, and doesn't throw", async () => {
    jobs.enqueuePending = async () => {
      throw new Error("jobs down");
    };
    await scheduler.scheduleAll("org_1", [sale()]);
    memberships.findWantingSaleEmails = async () => {
      throw new Error("memberships down");
    };
    await scheduler.scheduleAll("org_1", [sale()]);

    expect(queue.enqueued).toHaveLength(0);
    expect(logger.text).toContain("jobs down");
    expect(logger.text).toContain("memberships down");
  });

  it("stops waiting for a queue that never answers", async () => {
    jest.useFakeTimers();
    try {
      queue.enqueue = () => new Promise(() => {});
      const scheduling = scheduler.scheduleAll("org_1", [sale()]);
      jest.advanceTimersByTime(5_000);

      await scheduling;
      expect(logger.text).toContain("took too long");
    } finally {
      jest.useRealTimers();
    }
  });
});
