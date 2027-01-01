import { beforeEach, describe, expect, it } from "bun:test";
import type { SlotCodeMapping } from "@zenvend/platform";
import {
  FakeFailedSaleRepository,
  FakeMachineRepository,
  FakePlanogramRepository,
  FakeSaleRepository,
  FakeVisitRepository,
  machineInput,
  saleInput,
  visitInput,
} from "../test-support/fakes.ts";
import { SaleServiceImpl } from "./SaleServiceImpl.ts";

const ORG = "org_1";
const READER = { provider: "cantaloupe", deviceId: "VK000000001" } as const;
const SOLD_AT = "2026-12-30T19:33:49.000Z";

describe("SaleService", () => {
  let sales: FakeSaleRepository;
  let failedSales: FakeFailedSaleRepository;
  let machines: FakeMachineRepository;
  let planograms: FakePlanogramRepository;
  let visits: FakeVisitRepository;
  let service: SaleServiceImpl;

  beforeEach(() => {
    sales = new FakeSaleRepository();
    failedSales = new FakeFailedSaleRepository();
    machines = new FakeMachineRepository();
    planograms = new FakePlanogramRepository();
    visits = new FakeVisitRepository();
    service = new SaleServiceImpl(sales, failedSales, machines, planograms, visits);
  });

  /** A drink machine: slot 5 is Dasani at $2.00, slot 12 sells at $3.50. */
  const seedFbm = (slotCodeMappings: { reportedSlotCode: string; slotCode: string }[] = []) => {
    const machine = machines.seed(ORG, {
      ...machineInput({
        name: "Drink machine",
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
    it("flags a 0005, sold for $3.50 while slot 5 is $2.00", async () => {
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

  describe("expected stock", () => {
    const DEC_10 = "2026-12-10T18:00:00.000Z";
    const DEC_28 = "2026-12-28T18:00:00.000Z";
    const DEC_29 = "2026-12-29T18:00:00.000Z";
    const DEC_30 = "2026-12-30T18:00:00.000Z";
    const OLD_READER = "VK000000009";

    interface Counted {
      slotCode: string;
      productId?: string;
      left: number;
    }

    const seedMachine = (slotCodes: string[], over: { slotCodeMappings?: SlotCodeMapping[] } = {}) =>
      machines.seed(ORG, {
        ...machineInput({ slots: [slotCodes], cardReader: READER }),
        cardReaderLinkedAt: DEC_10,
        slotCodeMappings: [],
        ...over,
      });

    /** Each slot was found with 1, lost that 1, and was filled to `left`. */
    const visit = (machineId: string, countedAt: string, counted: Counted[], orgId = ORG) =>
      visits.seed(
        orgId,
        visitInput({
          machineId,
          countedAt,
          clientRequestId: crypto.randomUUID(),
          lines: counted.map(({ slotCode, productId = `product in ${slotCode}`, left }) => ({
            slotCode,
            productId,
            remaining: 1,
            removed: 1,
            removedReason: "expired",
            added: left,
            priceCents: 200,
            par: 10,
            bestBy: null,
          })),
        }),
      );

    const expectedStock = async (machineId: string) => {
      const stock = await service.getExpectedStock(ORG, machineId);
      if (!stock) {
        throw new Error("Expected a machine with a linked reader");
      }
      return stock;
    };

    const slotOf = async (machineId: string, slotCode: string) => {
      const { slots } = await expectedStock(machineId);
      return slots.find((slot) => slot.slotCode === slotCode);
    };

    it("takes the Break Room's reported sales off what its last visit left", async () => {
      const { id } = seedMachine(["110", "112", "113", "139", "140"]);
      visit(id, DEC_28, [
        { slotCode: "110", productId: "cheetos crunchy", left: 3 },
        { slotCode: "110", productId: "cheetos puffs", left: 1 },
        { slotCode: "112", left: 5 },
        { slotCode: "113", left: 3 },
        { slotCode: "139", left: 3 },
        { slotCode: "140", left: 6 },
      ]);
      for (const code of ["0110", "0112", "0112", "0113", "0113", "0139"]) {
        await sell(id, code, 200, DEC_29);
      }

      const { slots } = await expectedStock(id);

      expect(
        slots.map(({ slotCode, lastCount, unitsSold, expectedUnits }) => [
          slotCode,
          lastCount?.unitsLeft,
          unitsSold,
          expectedUnits,
        ]),
      ).toEqual([
        ["110", 4, 1, 3],
        ["112", 5, 2, 3],
        ["113", 3, 2, 1],
        ["139", 3, 1, 2],
        ["140", 6, 0, 6],
      ]);
      expect(slots[0]?.productIds).toEqual(["cheetos crunchy", "cheetos puffs"]);
    });

    it("counts only sales after the count: one at exactly countedAt was already gone", async () => {
      const { id } = seedMachine(["5"]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      await sell(id, "0005", 200, "2026-12-28T17:59:59.999Z");
      await sell(id, "0005", 200, DEC_28);
      await sell(id, "0005", 200, "2026-12-28T18:00:00.001Z");

      expect(await slotOf(id, "5")).toMatchObject({ unitsSold: 1, expectedUnits: 3 });
    });

    it("starts a slot the latest visit skipped from the visit that did count it", async () => {
      const { id } = seedMachine(["3", "5"]);
      visit(id, DEC_10, [{ slotCode: "3", left: 8 }, { slotCode: "5", left: 9 }]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      for (const soldAt of ["2026-12-09T18:00:00.000Z", "2026-12-20T18:00:00.000Z", DEC_29]) {
        await sell(id, "0003", 200, soldAt);
        await sell(id, "0005", 200, soldAt);
      }

      const { latestVisitAt, slots } = await expectedStock(id);

      expect(latestVisitAt).toBe(DEC_28);
      expect(slots).toMatchObject([
        { slotCode: "3", lastCount: { countedAt: DEC_10, unitsLeft: 8 }, unitsSold: 2, expectedUnits: 6 },
        { slotCode: "5", lastCount: { countedAt: DEC_28, unitsLeft: 4 }, unitsSold: 1, expectedUnits: 3 },
      ]);
    });

    it("expects nothing of a slot never counted, but still shows its sales", async () => {
      const { id } = seedMachine(["3", "5"]);
      seedPlanogram(id, { effectiveFrom: DEC_10, prices: { "3": 200 } });
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      await sell(id, "0003", 200, DEC_29);

      expect(await slotOf(id, "3")).toMatchObject({
        productIds: ["product in 3"],
        lastCount: null,
        unitsSold: 1,
        expectedUnits: null,
      });
    });

    it("names the planogram's product in a slot the count left empty", async () => {
      const { id } = seedMachine(["5"]);
      seedPlanogram(id, { effectiveFrom: DEC_29, prices: { "5": 200 } });
      visit(id, DEC_28, [{ slotCode: "5", productId: "discontinued", left: 0 }]);
      await sell(id, "0005", 200, DEC_10);

      expect(await slotOf(id, "5")).toMatchObject({ productIds: ["product in 5"], expectedUnits: 0 });
    });

    it("goes below zero when more sold than was left", async () => {
      const { id } = seedMachine(["5"]);
      visit(id, DEC_28, [{ slotCode: "5", left: 1 }]);
      await sell(id, "0005", 200, DEC_29);
      await sell(id, "0005", 200, DEC_29);
      await sell(id, "0005", 200, DEC_29);

      expect(await slotOf(id, "5")).toMatchObject({ unitsSold: 3, expectedUnits: -2 });
    });

    describe("a mixed slot counted only in part", () => {
      const seedMixedSlot = (machineId: string, effectiveFrom: string, productIds: string[]) =>
        planograms.seed(ORG, {
          machineId,
          effectiveFrom,
          slots: productIds.map((productId) => ({ slotCode: "5", productId, par: 10, priceCents: 200 })),
        });

      it("shows left and sold, names the product without a count, and expects no number", async () => {
        const { id } = seedMachine(["5"]);
        seedMixedSlot(id, DEC_10, ["cola", "lemonade"]);
        visit(id, DEC_10, [{ slotCode: "5", productId: "cola", left: 5 }, { slotCode: "5", productId: "lemonade", left: 5 }]);
        visit(id, DEC_28, [{ slotCode: "5", productId: "cola", left: 2 }]);
        for (let unit = 0; unit < 3; unit += 1) {
          await sell(id, "0005", 200, DEC_29);
        }

        expect(await slotOf(id, "5")).toMatchObject({
          productIds: ["cola", "lemonade"],
          uncountedProductIds: ["lemonade"],
          lastCount: { countedAt: DEC_28, unitsLeft: 2 },
          unitsSold: 3,
          expectedUnits: null,
        });
      });

      it("goes by the planogram at the count, not one that came later", async () => {
        const { id } = seedMachine(["5"]);
        seedMixedSlot(id, DEC_10, ["cola"]);
        seedMixedSlot(id, DEC_29, ["cola", "lemonade"]);
        visit(id, DEC_28, [{ slotCode: "5", productId: "cola", left: 2 }]);
        await sell(id, "0005", 200, DEC_30);

        expect(await slotOf(id, "5")).toMatchObject({ uncountedProductIds: [], expectedUnits: 1 });
      });

      it("uses the layout the visit itself saved, which can start moments after its minute-precise time", async () => {
        const { id } = seedMachine(["5"]);
        seedMixedSlot(id, DEC_10, ["cola", "lemonade"]);
        seedMixedSlot(id, "2026-12-28T18:00:30.001Z", ["cola"]);
        visit(id, DEC_28, [{ slotCode: "5", productId: "cola", left: 2 }]);
        await sell(id, "0005", 200, DEC_29);

        expect(await slotOf(id, "5")).toMatchObject({ uncountedProductIds: [], expectedUnits: 1 });
      });

      it("has nothing uncounted in a slot with no count at all", async () => {
        const { id } = seedMachine(["5"]);
        seedMixedSlot(id, DEC_10, ["cola", "lemonade"]);
        await sell(id, "0005", 200, DEC_29);

        expect(await slotOf(id, "5")).toMatchObject({ lastCount: null, uncountedProductIds: [] });
      });
    });

    it("lists the units whose code has no slot, including one mapped to a slot that's gone", async () => {
      const { id } = seedMachine(["5"], { slotCodeMappings: [{ reportedSlotCode: "0007", slotCode: "99" }] });
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      await sell(id, "0007", 200, DEC_29);
      await sell(id, "0042", 200, DEC_29);
      await sell(id, "0042", 200, DEC_30);
      await sell(id, "0042", 200, DEC_28);

      const { unmatchedCodes, slots } = await expectedStock(id);

      expect(unmatchedCodes).toEqual([
        { reportedSlotCode: "0007", unitsSold: 1 },
        { reportedSlotCode: "0042", unitsSold: 2 },
      ]);
      expect(slots).toMatchObject([{ unitsSold: 0, expectedUnits: 4 }]);
    });

    it("keeps unmatched and unrecognized sales from since the oldest count, which a skipped slot may be missing", async () => {
      const { id } = seedMachine(["3", "5"]);
      const dec20 = "2026-12-20T18:00:00.000Z";
      visit(id, DEC_10, [{ slotCode: "3", left: 8 }, { slotCode: "5", left: 9 }]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      await sell(id, "0005", 200, DEC_29);
      await sell(id, "0042", 200, DEC_10);
      await sell(id, "0042", 200, dec20);
      await sales.record(ORG, saleInput({ machineId: id, soldAt: dec20, kind: "other", paymentMethod: null }));

      expect(await expectedStock(id)).toMatchObject({
        unmatchedCodes: [{ reportedSlotCode: "0042", unitsSold: 1 }],
        unrecognizedCount: 1,
        cardCents: 360,
      });
    });

    it("follows a mapping over the number", async () => {
      const { id } = seedFbm([{ reportedSlotCode: "0005", slotCode: "12" }]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }, { slotCode: "12", left: 4 }]);
      await sell(id, "0005", 350, DEC_29);

      expect(await slotOf(id, "5")).toMatchObject({ expectedUnits: 4, differentPrices: [] });
      expect(await slotOf(id, "12")).toMatchObject({ expectedUnits: 3, differentPrices: [] });
    });

    it("counts a sale at another price than the slot's, and says so", async () => {
      const { id } = seedFbm();
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      await sell(id, "0005", 350, DEC_29);
      await sell(id, "0005", 200, DEC_30);

      expect(await slotOf(id, "5")).toMatchObject({
        unitsSold: 2,
        differentPrices: [{ priceCents: 350, slotPriceCents: 200, unitsSold: 1, lastSoldAt: DEC_29 }],
      });
    });

    it("checks a price against the planogram in effect when it sold, not today's", async () => {
      const { id } = seedFbm();
      seedPlanogram(id, { effectiveFrom: DEC_30, prices: { "5": 250 } });
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      await sell(id, "0005", 200, DEC_29);

      expect(await slotOf(id, "5")).toMatchObject({ unitsSold: 1, differentPrices: [] });
    });

    it("counts each unit of a sale, and lists an unrecognized transaction apart", async () => {
      const { id } = seedMachine(["5"]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      const item = { reportedSlotCode: "0005", priceCents: 200 };
      await sales.record(ORG, saleInput({ machineId: id, soldAt: DEC_29, items: [item, item], totalCents: 400 }));
      await sales.record(
        ORG,
        saleInput({ machineId: id, soldAt: DEC_30, items: [item], totalCents: 200, kind: "other", paymentMethod: null }),
      );

      expect(await expectedStock(id)).toMatchObject({
        lastSoldAt: DEC_29,
        cardCents: 400,
        unrecognizedCount: 1,
        slots: [{ unitsSold: 2, expectedUnits: 2 }],
      });
    });

    it("totals cash and card since the last visit, surcharges included, as Seed Live does", async () => {
      const { id } = seedMachine(["5"]);
      visit(id, DEC_28, [{ slotCode: "5", left: 9 }]);
      const sale = { machineId: id, soldAt: DEC_29 };
      await sales.record(ORG, saleInput({ ...sale, paymentMethod: "card", surchargeCents: 10, totalCents: 360 }));
      await sales.record(ORG, saleInput({ ...sale, paymentMethod: "card", totalCents: 200, soldAt: DEC_30 }));
      await sales.record(ORG, saleInput({ ...sale, paymentMethod: "cash", totalCents: 150 }));
      await sales.record(ORG, saleInput({ ...sale, paymentMethod: "cash", totalCents: 999, soldAt: DEC_28 }));

      expect(await expectedStock(id)).toMatchObject({
        cardReader: READER,
        lastSoldAt: DEC_30,
        cashCents: 150,
        cardCents: 560,
      });
    });

    describe("sales missing from before the reader's first one", () => {
      it("says so when the last visit is older than the first saved sale", async () => {
        const { id } = seedMachine(["5"]);
        visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
        await sell(id, "0005", 200, DEC_30);
        await sell(id, "0005", 200, DEC_29);

        expect((await expectedStock(id)).missingSales).toEqual({ before: DEC_29, isCertain: true });
      });

      it("stops saying so once earlier sales are imported", async () => {
        const { id } = seedMachine(["5"]);
        visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
        await sell(id, "0005", 200, DEC_29);
        await sell(id, "0005", 200, DEC_28);

        expect(await expectedStock(id)).toMatchObject({
          missingSales: null,
          slots: [{ missingSales: null }],
        });
      });

      it("says so for a skipped slot alone when only its own count is older", async () => {
        const { id } = seedMachine(["3", "5"]);
        visit(id, DEC_10, [{ slotCode: "3", left: 8 }]);
        visit(id, DEC_29, [{ slotCode: "5", left: 4 }]);
        await sell(id, "0005", 200, DEC_28);

        expect(await expectedStock(id)).toMatchObject({
          missingSales: null,
          slots: [
            { slotCode: "3", missingSales: { before: DEC_28, isCertain: true } },
            { slotCode: "5", missingSales: null },
          ],
        });
      });
    });

    it("still counts what an earlier reader sold since the last visit", async () => {
      const { id } = seedMachine(["5"]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      const item = { reportedSlotCode: "0005", priceCents: 200 };
      await sales.record(ORG, saleInput({ machineId: id, soldAt: DEC_29, items: [item], deviceId: OLD_READER }));
      await sell(id, "0005", 200, DEC_30);

      expect(await expectedStock(id)).toMatchObject({
        missingSales: { before: DEC_30, isCertain: false },
        slots: [{ unitsSold: 2, expectedUnits: 2 }],
      });
    });

    it("is certain sales are missing when the earlier reader sold nothing since the count", async () => {
      const { id } = seedMachine(["3", "5"]);
      visit(id, DEC_10, [{ slotCode: "3", left: 8 }]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      const betweenCounts = { machineId: id, soldAt: "2026-12-20T18:00:00.000Z", deviceId: OLD_READER };
      await sales.record(ORG, saleInput(betweenCounts));
      await sell(id, "0005", 200, DEC_29);

      expect(await expectedStock(id)).toMatchObject({
        missingSales: { before: DEC_29, isCertain: true },
        slots: [
          { slotCode: "3", missingSales: { before: DEC_29, isCertain: false } },
          { slotCode: "5", missingSales: { before: DEC_29, isCertain: true } },
        ],
      });
    });

    it("gives no numbers until the machine's current reader reports a sale", async () => {
      const { id } = seedMachine(["5"]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      await sales.record(ORG, saleInput({ machineId: id, soldAt: DEC_29, deviceId: OLD_READER }));

      expect(await expectedStock(id)).toMatchObject({ cardReader: READER, lastSoldAt: null, slots: [] });
    });

    it("is null without a linked reader", async () => {
      const bare = machines.seed(ORG, machineInput());
      const undated = machines.seed(ORG, machineInput({ cardReader: READER }));

      expect(await service.getExpectedStock(ORG, bare.id)).toBeNull();
      expect(await service.getExpectedStock(ORG, undated.id)).toBeNull();
    });

    it("has no count to start from on a machine never visited", async () => {
      const { id } = seedMachine(["5"]);
      await sell(id, "0005", 200, DEC_29);

      expect(await expectedStock(id)).toMatchObject({
        latestVisitAt: null,
        missingSales: null,
        slots: [{ lastCount: null, unitsSold: 1, expectedUnits: null }],
      });
    });

    it("never reads another org's machine, visits or sales", async () => {
      const { id } = seedMachine(["5"]);
      visit(id, DEC_28, [{ slotCode: "5", left: 4 }]);
      visit(id, DEC_30, [{ slotCode: "5", left: 9 }], "org_2");
      await sell(id, "0005", 200, DEC_29);
      await sales.record("org_2", saleInput({ machineId: id, soldAt: DEC_30 }));

      expect(await expectedStock(id)).toMatchObject({
        latestVisitAt: DEC_28,
        lastSoldAt: DEC_29,
        slots: [{ unitsSold: 1, expectedUnits: 3 }],
      });
      await expect(service.getExpectedStock("org_2", id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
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
