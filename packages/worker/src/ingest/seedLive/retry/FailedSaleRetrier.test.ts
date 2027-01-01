import { beforeEach, describe, expect, it } from "bun:test";
import { FakeFailedSaleRepository, FakeMachineRepository, FakeSaleRepository } from "../../../test-support/fakes.ts";
import { FailedSaleRetrier } from "./FailedSaleRetrier.ts";
import { SaleRecorder } from "../SaleRecorder.ts";

// Kept under rules the translator no longer has: it reads these cells now.
const FIXED_CELLS = ["VJ000000001", "23466047620", "C", "", "1.50", "0140($1.50)", "1.0", "12/30/2026", "19:33:49"];
const REFUND_CELLS = ["VJ000000001", "23466047621", "C", "", "-1.50", ...FIXED_CELLS.slice(5)];

let sales: FakeSaleRepository;
let failedSales: FakeFailedSaleRepository;
let machines: FakeMachineRepository;
let retrier: FailedSaleRetrier;

const retry = async (orgId: string) => retrier.save(orgId, await retrier.preview(orgId));

beforeEach(async () => {
  sales = new FakeSaleRepository();
  failedSales = new FakeFailedSaleRepository();
  machines = new FakeMachineRepository();
  retrier = new FailedSaleRetrier(new SaleRecorder(sales, machines), failedSales);
  await failedSales.record("org_1", { source: "cantaloupe", reason: "unreadable-items", cells: FIXED_CELLS });
  await failedSales.record("org_1", { source: "cantaloupe", reason: "unreadable-total", cells: REFUND_CELLS });
  await failedSales.record("org_2", { source: "cantaloupe", reason: "unreadable-items", cells: FIXED_CELLS });
});

describe("FailedSaleRetrier", () => {
  it("previews what is readable now, writing nothing", async () => {
    expect(await retrier.preview("org_1")).toMatchObject({
      readable: [{ failedSaleId: "0", sale: { transactionId: "23466047620" } }],
      unreadableReasons: ["unreadable-total"],
    });

    expect(sales.saved).toEqual([]);
    expect(failedSales.resolvedIds.size).toBe(0);
  });

  it("saves and resolves the org's readable rows, and leaves the rest waiting", async () => {
    machines.link("org_1", {
      machineId: "residents",
      cardReader: { provider: "cantaloupe", deviceId: "VJ000000001" },
      linkedAt: "2026-12-30T00:00:00.000Z",
    });

    expect(await retry("org_1")).toEqual({ addedCount: 1 });

    expect(sales.saved).toMatchObject([{ orgId: "org_1", transactionId: "23466047620", machineId: "residents" }]);
    expect([...failedSales.resolvedIds]).toEqual(["0"]);
  });

  it("changes nothing the second time", async () => {
    await retry("org_1");
    const afterFirst = structuredClone(sales.saved);

    expect(await retry("org_1")).toEqual({ addedCount: 0 });

    expect(sales.saved).toEqual(afterFirst);
    expect([...failedSales.resolvedIds]).toEqual(["0"]);
  });

  it("finishes a retry that stopped before its machine was found", async () => {
    machines.link("org_1", {
      machineId: "residents",
      cardReader: { provider: "cantaloupe", deviceId: "VJ000000001" },
      linkedAt: "2026-12-30T00:00:00.000Z",
    });
    const find = machines.findByCardReader.bind(machines);
    machines.findByCardReader = async () => {
      throw new Error("database down");
    };
    await expect(retry("org_1")).rejects.toThrow("database down");
    machines.findByCardReader = find;

    await retry("org_1");

    expect(sales.saved).toMatchObject([{ machineId: "residents" }]);
    expect([...failedSales.resolvedIds]).toEqual(["0"]);
  });
});
