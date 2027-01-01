import { beforeEach, describe, expect, it } from "bun:test";
import { EmailRejectedError, JOB_TYPES, type Sale } from "@zenvend/platform";
import { makeJob } from "@zenvend/platform/test-support";
import {
  buildMachine,
  FakeEmailSender,
  FakeMachineRepository,
  FakeOrganizationMembershipRepository,
  FakePlanogramRepository,
  FakeProductRepository,
  FakeSaleRepository,
  FakeUserRepository,
} from "../../../test-support/fakes.ts";
import { PoisonJobError } from "../../PoisonJobError.ts";
import { SendSaleEmailHandler } from "./sendSaleEmail.ts";

const ORG = "org_1";
const USER = "user_1";
const SAVED_AT = "2026-12-01T00:00:00.000Z";

const SALE: Sale = {
  source: "cantaloupe",
  transactionId: "23466047620",
  deviceId: "VJ000000001",
  machineId: "machine_1",
  soldAt: "2026-12-30T19:33:49.000Z",
  kind: "sale",
  sourceTypeCode: "C",
  paymentMethod: "cash",
  items: [{ reportedSlotCode: "0012", priceCents: 350 }],
  surchargeCents: 0,
  totalCents: 350,
  issues: [],
};

const job = (over: { orgId?: string } = {}) =>
  makeJob({
    jobType: JOB_TYPES.SEND_SALE_EMAIL,
    dedupKey: "org_1:cantaloupe:23466047620:user_1",
    orgId: ORG,
    payload: { orgId: ORG, source: "cantaloupe", transactionId: "23466047620", authUserId: USER, ...over },
  });

let sales: FakeSaleRepository;
let memberships: FakeOrganizationMembershipRepository;
let users: FakeUserRepository;
let emails: FakeEmailSender;
let handler: SendSaleEmailHandler;

const expectPoison = async (handling: Promise<unknown>): Promise<void> => {
  await expect(handling).rejects.toBeInstanceOf(PoisonJobError);
  expect(emails.sent).toHaveLength(0);
};

beforeEach(async () => {
  sales = new FakeSaleRepository();
  memberships = new FakeOrganizationMembershipRepository();
  users = new FakeUserRepository();
  emails = new FakeEmailSender();
  const machines = new FakeMachineRepository();
  const planograms = new FakePlanogramRepository();
  const products = new FakeProductRepository();
  handler = new SendSaleEmailHandler(sales, memberships, users, machines, planograms, products, emails);

  await sales.record(ORG, SALE);
  users.emails[USER] = "member@example.com";
  machines.seed(ORG, buildMachine({ slots: [["12"]] }));
  planograms.rows.push({
    orgId: ORG,
    id: "planogram_1",
    machineId: "machine_1",
    effectiveFrom: SAVED_AT,
    slots: [{ slotCode: "12", productId: "alani", par: 10, priceCents: 350 }],
    createdAt: SAVED_AT,
    updatedAt: SAVED_AT,
  });
  products.rows.push({
    orgId: ORG,
    id: "alani",
    name: "Alani Nu Pink Slush",
    barcodes: [],
    category: "Energy",
    taxClass: null,
    imageUrl: null,
    defaultPriceCents: 350,
    active: true,
    tracksExpiration: true,
    createdAt: SAVED_AT,
    updatedAt: SAVED_AT,
  });
});

describe("SendSaleEmailHandler", () => {
  it("emails the member about the sale, under the job's own idempotency key", async () => {
    memberships.seed(ORG, USER, { wantsSaleEmails: true });

    expect(await handler.handle(job())).toEqual({ status: "sent" });

    expect(emails.sent).toEqual([
      {
        from: "Zenvend <sales@zenvend.app>",
        to: "member@example.com",
        subject: "$3.50 · Alani Nu Pink Slush",
        text: expect.stringContaining("Machine: Break Room"),
        idempotencyKey: "sendSaleEmail:org_1:cantaloupe:23466047620:user_1",
      },
    ]);
  });

  it("sends the same message under the same key on a retry", async () => {
    memberships.seed(ORG, USER, { wantsSaleEmails: true });

    await handler.handle(job());
    await handler.handle(job());

    expect(emails.sent[1]).toEqual(emails.sent[0]!);
  });

  it("sends nothing to a member who has since turned emails off", async () => {
    memberships.seed(ORG, USER, { wantsSaleEmails: false });

    expect(await handler.handle(job())).toEqual({ status: "no-longer-wanted" });
    expect(emails.sent).toHaveLength(0);
  });

  it("sends nothing to someone who has since left, even if another org still emails them", async () => {
    memberships.seed("org_2", USER, { wantsSaleEmails: true });

    expect(await handler.handle(job())).toEqual({ status: "no-longer-wanted" });
    expect(emails.sent).toHaveLength(0);
  });

  it("is poison when the member has no address", async () => {
    memberships.seed(ORG, USER, { wantsSaleEmails: true });
    users.emails[USER] = null;
    await expectPoison(handler.handle(job()));

    users.emails = {};
    await expectPoison(handler.handle(job()));
  });

  it("is poison when the email is rejected", async () => {
    memberships.seed(ORG, USER, { wantsSaleEmails: true });
    emails.send = async () => {
      throw new EmailRejectedError("invalid address");
    };

    await expectPoison(handler.handle(job()));
  });

  it("fails so the queue retries when the email service is down", async () => {
    memberships.seed(ORG, USER, { wantsSaleEmails: true });
    emails.send = async () => {
      throw new Error("service unavailable");
    };

    const handling = handler.handle(job());

    await expect(handling).rejects.toThrow("service unavailable");
    await expect(handling).rejects.not.toBeInstanceOf(PoisonJobError);
  });

  it("is poison for a payload it can't read, and for a sale its org doesn't have", async () => {
    memberships.seed("org_2", USER, { wantsSaleEmails: true });

    await expectPoison(handler.handle(makeJob({ payload: { orgId: ORG } })));
    await expectPoison(handler.handle(job({ orgId: "org_2" })));
  });
});
