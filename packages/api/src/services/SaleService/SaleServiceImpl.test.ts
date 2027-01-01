import { beforeEach, describe, expect, it } from "bun:test";
import {
  FakeFailedSaleRepository,
  FakeMachineRepository,
  FakePlanogramRepository,
  FakeSaleRepository,
  machineInput,
  saleInput,
} from "../test-support/fakes.ts";
import { SaleServiceImpl } from "./SaleServiceImpl.ts";

const ORG = "org_1";
const READER = { provider: "cantaloupe", deviceId: "VK100226336" } as const;
const SOLD_AT = "2026-12-30T19:33:49.000Z";

describe("SaleService", () => {
  let sales: FakeSaleRepository;
  let failedSales: FakeFailedSaleRepository;
  let machines: FakeMachineRepository;
  let planograms: FakePlanogramRepository;
  let service: SaleServiceImpl;

  beforeEach(() => {
    sales = new FakeSaleRepository();
    failedSales = new FakeFailedSaleRepository();
    machines = new FakeMachineRepository();
    planograms = new FakePlanogramRepository();
    service = new SaleServiceImpl(sales, failedSales, machines, planograms);
  });

  /** FBM's drink machine: slot 5 is Dasani at $2.00, slot 12 sells at $3.50. */
  const seedFbm = (slotCodeMappings: { reportedSlotCode: string; slotCode: string }[] = []) => {
    const machine = machines.seed(ORG, {
      ...machineInput({
        name: "Foundation Building Materials",
        slots: [["3", "5", "12"]],
        cardReader: READER,
      }),
      cardReaderLinkedAt: "2026-12-29T00:00:00.000Z",
      slotCodeMappings,
    });
    seedPlanogram(machine.id, { effectiveFrom: "2026-11-01T00:00:00.000Z", prices: { "5": 200, "12": 350 } });
    return machine;
  };

  const seedPlanogram = (
    machineId: string,
    { effectiveFrom, prices }: { effectiveFrom: string; prices: Record<string, number> },
  ) =>
    planograms.seed(ORG, {
      machineId,
      effectiveFrom,
      slots: Object.entries(prices).map(([slotCode, priceCents]) => ({
        slotCode,
        productId: `product in ${slotCode}`,
        par: 10,
        priceCents,
      })),
    });

  const sell = (machineId: string, reportedSlotCode: string, priceCents: number, soldAt = SOLD_AT) =>
    sales.record(ORG, saleInput({ machineId, soldAt, items: [{ reportedSlotCode, priceCents }] }));

  describe("matching codes to slots", () => {
    it("flags FBM's 0005, sold for $3.50 while slot 5 is $2.00", async () => {
      const { id } = seedFbm();
      await sell(id, "0005", 350);

      expect(await service.listReportedSlotCodes(ORG, id)).toEqual([
        {
          reportedSlotCode: "0005",
          slotCode: "5",
          automaticSlotCode: "5",
          prices: [{ priceCents: 350, slotPriceCents: 200, isDifferent: true, unitsSold: 1, lastSoldAt: SOLD_AT }],
        },
      ]);
    });

    it("uses the mapping over the number, which also clears the flag on past sales", async () => {
      const { id } = seedFbm([{ reportedSlotCode: "0005", slotCode: "12" }]);
      await sell(id, "0005", 350);

      const [code] = await service.listReportedSlotCodes(ORG, id);

      expect(code).toMatchObject({ slotCode: "12", automaticSlotCode: "5" });
      expect(code?.prices).toMatchObject([{ slotPriceCents: 350, isDifferent: false }]);
    });

    it("strips leading zeros only: 0112 is slot 112", async () => {
      const { id } = machines.seed(ORG, machineInput({ slots: [["112", "120"]], cardReader: READER }));
      await sell(id, "0112", 200);
      await sell(id, "0120", 200);

      const codes = await service.listReportedSlotCodes(ORG, id);

      expect(codes.map(({ slotCode }) => slotCode)).toEqual(["112", "120"]);
    });

    it("keeps a code that matches nothing, with no slot and no flag", async () => {
      const { id } = seedFbm();
      await sell(id, "0099", 175);
      await sell(id, "0000", 175);

      const codes = await service.listReportedSlotCodes(ORG, id);

      expect(codes.map(({ reportedSlotCode, slotCode }) => [reportedSlotCode, slotCode])).toEqual([
        ["0000", null],
        ["0099", null],
      ]);
      expect(codes[1]?.prices).toMatchObject([{ slotPriceCents: null, isDifferent: false, unitsSold: 1 }]);
    });

    it("checks each sale against the planogram in effect when it sold", async () => {
      const { id } = seedFbm();
      const repricedAt = "2026-12-31T00:00:00.000Z";
      seedPlanogram(id, { effectiveFrom: repricedAt, prices: { "5": 250 } });
      await sell(id, "0005", 200, SOLD_AT);
      await sell(id, "0005", 250, repricedAt);
      await sell(id, "0005", 200, "2027-01-01T00:00:00.000Z");

      const [code] = await service.listReportedSlotCodes(ORG, id);

      expect(code?.prices.map(({ priceCents, slotPriceCents, isDifferent }) => [priceCents, slotPriceCents, isDifferent])).toEqual([
        [200, 250, true],
        [250, 250, false],
        [200, 200, false],
      ]);
    });

    it("has no slot price to check before the first planogram", async () => {
      const { id } = seedFbm();
      await sell(id, "0005", 350, "2026-10-01T00:00:00.000Z");

      const [code] = await service.listReportedSlotCodes(ORG, id);

      expect(code?.prices).toMatchObject([{ slotPriceCents: null, isDifferent: false }]);
    });
  });

  it("counts each unit of a sale, and no unrecognized transaction", async () => {
    const { id } = seedFbm();
    const item = { reportedSlotCode: "0005", priceCents: 200 };
    await sales.record(ORG, saleInput({ machineId: id, items: [item, item] }));
    await sales.record(ORG, saleInput({ machineId: id, items: [item], kind: "other" }));

    const [code] = await service.listReportedSlotCodes(ORG, id);

    expect(code?.prices).toMatchObject([{ unitsSold: 2 }]);
  });

  it("lists nothing for a machine with no reader, or one whose sales aren't attached yet", async () => {
    const bare = machines.seed(ORG, machineInput());
    const unlinked = machines.seed(ORG, machineInput({ cardReader: READER }));
    await sales.record(ORG, saleInput());

    expect(await service.listReportedSlotCodes(ORG, bare.id)).toEqual([]);
    expect(await service.listReportedSlotCodes(ORG, unlinked.id)).toEqual([]);
  });

  it("names each reader with unattached sales, and counts the failed ones", async () => {
    await sales.record(ORG, saleInput());
    await sales.record(ORG, saleInput());
    await sales.record(ORG, saleInput({ kind: "other" }));
    await sales.record(ORG, saleInput({ machineId: "a machine" }));
    await failedSales.record(ORG, { source: "cantaloupe", reason: "unreadable-total", cells: [] });

    expect(await service.getNeedingAttention(ORG)).toEqual({
      unattached: [{ cardReader: READER, saleCount: 2 }],
      failedSaleCount: 1,
    });
  });

  it("never shows another org's sales", async () => {
    const { id } = seedFbm();
    await sales.record("org_2", saleInput({ machineId: id }));
    await sales.record("org_2", saleInput());
    await failedSales.record("org_2", { source: "cantaloupe", reason: "unreadable-total", cells: [] });

    expect(await service.listReportedSlotCodes(ORG, id)).toEqual([]);
    expect(await service.getNeedingAttention(ORG)).toEqual({ unattached: [], failedSaleCount: 0 });
    await expect(service.listReportedSlotCodes("org_2", id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
