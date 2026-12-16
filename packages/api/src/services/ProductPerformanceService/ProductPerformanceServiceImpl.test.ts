import { beforeEach, describe, expect, it } from "bun:test";
import type { RemovalReason } from "@zenvend/domain";
import { PnlServiceImpl } from "../PnlService/PnlServiceImpl.ts";
import { ProductPerformanceServiceImpl } from "./ProductPerformanceServiceImpl.ts";
import type { ProductPerformance, ProductPerformanceReport } from "./ProductPerformanceService.ts";
import {
  FakeCategoryRepository,
  FakeLocationRepository,
  FakeMachineRepository,
  FakePackRepository,
  FakePlanogramRepository,
  FakeProductRepository,
  FakePurchaseRepository,
  FakeVisitRepository,
  locationInput,
  machineInput,
  productInput,
  visitInput,
} from "../test-support/fakes.ts";

const ORG = "org_1";
const OTHER_ORG = "org_2";
const AS_OF_DEC_14 = "2026-12-14T23:59:59.999Z";

/** Every visit is at 17:00 UTC, so spans are whole days. */
const day = (monthDay: string) => `2026-${monthDay}T17:00:00.000Z`;

interface Count {
  slot: string;
  product: string;
  found: number;
  added: number;
  pulled?: number;
  reason?: RemovalReason | null;
  priceCents?: number;
}

describe("ProductPerformanceService.report", () => {
  let visits: FakeVisitRepository;
  let machines: FakeMachineRepository;
  let locations: FakeLocationRepository;
  let products: FakeProductRepository;
  let purchases: FakePurchaseRepository;
  let planograms: FakePlanogramRepository;
  let categories: FakeCategoryRepository;
  let packs: FakePackRepository;
  let service: ProductPerformanceServiceImpl;
  let keySeq = 0;

  beforeEach(() => {
    visits = new FakeVisitRepository();
    machines = new FakeMachineRepository();
    locations = new FakeLocationRepository();
    categories = new FakeCategoryRepository();
    products = new FakeProductRepository();
    purchases = new FakePurchaseRepository();
    planograms = new FakePlanogramRepository();
    packs = new FakePackRepository();
    service = new ProductPerformanceServiceImpl(
      visits,
      machines,
      locations,
      products,
      purchases,
      planograms,
      categories,
      packs,
    );
  });

  const machine = (name: string, orgId = ORG) => {
    const locationId = locations.seed(orgId, locationInput({ name: `${name} site` })).id;
    return {
      id: machines.seed(orgId, machineInput({ name, locationId })).id,
      locationId,
      orgId,
    };
  };

  const product = (name: string, orgId = ORG) =>
    products.seed(orgId, productInput({ name })).id;

  const buy = (productId: string, units: number, totalCostCents: number, orgId = ORG) =>
    purchases.seed(orgId, {
      purchasedAt: "2026-09-01T00:00:00.000Z",
      vendor: "Costco",
      lines: [{ productId, units, totalCostCents, packId: null }],
      receiptTotalCents: totalCostCents,
      notes: null,
      clientRequestId: `buy_${(keySeq += 1)}`,
    });

  const visit = (
    at: { id: string; locationId: string; orgId: string },
    countedAt: string,
    counts: Count[],
  ) =>
    visits.seed(
      at.orgId,
      visitInput({
        machineId: at.id,
        locationId: at.locationId,
        countedAt,
        clientRequestId: `req_${(keySeq += 1)}`,
        lines: counts.map((count) => ({
          slotCode: count.slot,
          productId: count.product,
          remaining: count.found,
          added: count.added,
          removed: count.pulled ?? 0,
          removedReason: count.reason ?? null,
          priceCents: count.priceCents ?? 200,
          par: 10,
          bestBy: null,
        })),
      }),
    );

  const layout = (
    at: { id: string; orgId: string },
    effectiveFrom: string,
    slots: [string, string][],
  ) =>
    planograms.seed(at.orgId, {
      machineId: at.id,
      effectiveFrom,
      slots: slots.map(([slotCode, productId]) => ({
        slotCode,
        productId,
        par: 10,
        priceCents: 200,
      })),
    });

  const performanceOf = (report: ProductPerformanceReport, productId: string): ProductPerformance => {
    const performance = report.products.find((each) => each.productId === productId);
    if (!performance) {
      throw new Error(`no performance for ${productId}`);
    }
    return performance;
  };

  describe("worked example: Reese's, all time, as of Dec 14", () => {
    let reeses: string;
    let twix: string;
    let kiscoBreakRoom: ReturnType<typeof machine>;
    let oneStop: ReturnType<typeof machine>;
    let prographics: ReturnType<typeof machine>;

    beforeEach(() => {
      reeses = product("Reese's");
      twix = product("Twix");

      kiscoBreakRoom = machine("Kisco Break Room");
      layout(kiscoBreakRoom, day("11-13"), [["C3", reeses]]);
      visit(kiscoBreakRoom, day("11-13"), [{ slot: "C3", product: reeses, found: 0, added: 10 }]);
      visit(kiscoBreakRoom, day("11-20"), [{ slot: "C3", product: reeses, found: 6, added: 4 }]);
      visit(kiscoBreakRoom, day("11-27"), [
        { slot: "C3", product: reeses, found: 3, pulled: 1, reason: "expired", added: 8 },
      ]);
      visit(kiscoBreakRoom, day("12-04"), [{ slot: "C3", product: reeses, found: 5, added: 5 }]);

      oneStop = machine("One Stop");
      layout(oneStop, day("11-01"), [["A2", reeses]]);
      visit(oneStop, day("11-01"), [{ slot: "A2", product: reeses, found: 8, added: 2 }]);
      visit(oneStop, day("11-15"), [{ slot: "A2", product: reeses, found: 7, added: 3 }]);
      visit(oneStop, day("11-29"), [
        { slot: "A2", product: reeses, found: 8, pulled: 8, reason: "destocked", added: 0 },
        { slot: "A2", product: twix, found: 0, added: 10 },
      ]);
      layout(oneStop, day("11-29"), [["A2", twix]]);

      prographics = machine("Prographics Snack");
      layout(prographics, day("12-10"), [["D1", reeses]]);
      visit(prographics, day("12-10"), [{ slot: "D1", product: reeses, found: 0, added: 8 }]);
      visit(prographics, day("12-12"), [{ slot: "D1", product: reeses, found: 3, added: 5 }]);
    });

    it("sells 26 at 0.76 a day: only Kisco Break Room counts toward the rate", async () => {
      const report = await service.report(ORG, { to: AS_OF_DEC_14 });
      const performance = performanceOf(report, reeses);

      expect(performance.units).toBe(16 + 5 + 5);
      expect(performance.perDay).toBeCloseTo(16 / 21);
      expect(Math.round((performance.perDay ?? 0) * 30)).toBe(23);
      expect(performance.machineCount).toBe(3);
    });

    it("gives each machine its own units and rate under the machine filter", async () => {
      const kisco = await service.report(ORG, {
        to: AS_OF_DEC_14,
        machineIds: [kiscoBreakRoom.id],
      });
      const one = await service.report(ORG, {
        to: AS_OF_DEC_14,
        machineIds: [oneStop.id],
      });
      const pro = await service.report(ORG, {
        to: AS_OF_DEC_14,
        machineIds: [prographics.id],
      });

      expect(performanceOf(kisco, reeses)).toMatchObject({ units: 16, machineCount: 1 });
      expect(performanceOf(kisco, reeses).perDay).toBeCloseTo(16 / 21);
      // One Stop's A2 holds Twix now; Prographics has two days of counts.
      expect(performanceOf(one, reeses)).toMatchObject({ units: 5, perDay: null });
      expect(performanceOf(pro, reeses)).toMatchObject({ units: 5, perDay: null });
    });

    it("is unchanged for Kisco Break Room over the last 30 days: Nov 13 → 20 closes inside it", async () => {
      const report = await service.report(ORG, {
        from: "2026-11-14T00:00:00.000Z",
        to: AS_OF_DEC_14,
        machineIds: [kiscoBreakRoom.id],
      });
      const performance = performanceOf(report, reeses);

      expect(performance.units).toBe(16);
      expect(performance.perDay).toBeCloseTo(16 / 21);
    });

    it("leaves every machine's first count out of all time", async () => {
      const report = await service.report(ORG, { to: AS_OF_DEC_14 });

      // One first count per machine, plus Twix's on Nov 29.
      expect(report.coverage.notMeasured.firstCount).toBe(4);
      expect(report.products.map((each) => each.productId)).not.toContain(twix);
    });
  });

  it("worked example: two slots of Coke in one machine sell 38 over 14 days, 2.7 a day", async () => {
    const coke = product("Coke");
    const kiscoResidents = machine("Kisco Residents");
    layout(kiscoResidents, day("11-13"), [
      ["A1", coke],
      ["A2", coke],
    ]);
    visit(kiscoResidents, day("11-13"), [
      { slot: "A1", product: coke, found: 0, added: 12 },
      { slot: "A2", product: coke, found: 0, added: 10 },
    ]);
    visit(kiscoResidents, day("11-20"), [
      { slot: "A1", product: coke, found: 3, added: 9 },
      { slot: "A2", product: coke, found: 2, added: 8 },
    ]);
    visit(kiscoResidents, day("11-27"), [
      { slot: "A1", product: coke, found: 1, added: 11 },
      { slot: "A2", product: coke, found: 0, added: 10 },
    ]);

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });
    const performance = performanceOf(report, coke);

    expect(performance.units).toBe(9 + 8 + 11 + 10);
    expect(performance.perDay).toBeCloseTo(38 / 14);
    expect(performance.perDay?.toFixed(1)).toBe("2.7");
  });

  describe("worked example: two machines carrying it at the same time", () => {
    let reeses: string;
    let first: ReturnType<typeof machine>;
    let second: ReturnType<typeof machine>;

    beforeEach(() => {
      reeses = product("Reese's");
      first = machine("A");
      second = machine("B");
      layout(first, day("11-01"), [["A1", reeses]]);
      layout(second, day("11-04"), [["A1", reeses]]);
      visit(first, day("11-01"), [{ slot: "A1", product: reeses, found: 0, added: 10 }]);
      visit(first, day("11-08"), [{ slot: "A1", product: reeses, found: 3, added: 7 }]);
      visit(first, day("11-15"), [{ slot: "A1", product: reeses, found: 3, added: 7 }]);
      visit(second, day("11-04"), [{ slot: "A1", product: reeses, found: 0, added: 10 }]);
      visit(second, day("11-11"), [{ slot: "A1", product: reeses, found: 3, added: 7 }]);
    });

    it("adds the two machines' paces: 1 + 1 = 2 a day, 60 per 30 days", async () => {
      const report = await service.report(ORG, { to: AS_OF_DEC_14 });
      const performance = performanceOf(report, reeses);

      expect(performance.units).toBe(21);
      expect(performance.perDay).toBe(2);
      expect((performance.perDay ?? 0) * 30).toBe(60);
    });

    it("gives each machine alone its own units and rate under the machine filter", async () => {
      const a = await service.report(ORG, { to: AS_OF_DEC_14, machineIds: [first.id] });
      const b = await service.report(ORG, { to: AS_OF_DEC_14, machineIds: [second.id] });
      const both = await service.report(ORG, {
        to: AS_OF_DEC_14,
        machineIds: [first.id, second.id],
      });

      expect(performanceOf(a, reeses)).toMatchObject({ units: 14, perDay: 1, machineCount: 1 });
      expect(performanceOf(b, reeses)).toMatchObject({ units: 7, perDay: 1, machineCount: 1 });
      expect(performanceOf(both, reeses)).toMatchObject({ units: 21, perDay: 2, machineCount: 2 });
      expect(a.totals.units + b.totals.units).toBe(both.totals.units);
      expect(a.machines).toHaveLength(2);
    });
  });

  describe("worked example: moved from one machine to another", () => {
    let reeses: string;
    let first: ReturnType<typeof machine>;
    let second: ReturnType<typeof machine>;

    beforeEach(() => {
      reeses = product("Reese's");
      const twix = product("Twix");
      first = machine("A");
      second = machine("B");
      layout(first, day("11-01"), [["A1", reeses]]);
      visit(first, day("11-01"), [{ slot: "A1", product: reeses, found: 0, added: 10 }]);
      visit(first, day("11-08"), [
        { slot: "A1", product: reeses, found: 3, pulled: 3, reason: "transferred", added: 0 },
        { slot: "A1", product: twix, found: 0, added: 10 },
      ]);
      layout(first, day("11-08"), [["A1", twix]]);
      layout(second, day("11-08"), [["A1", reeses]]);
      visit(second, day("11-08"), [{ slot: "A1", product: reeses, found: 0, added: 10 }]);
    });

    it("books both machines' units, and gives B no rate on six days of counts", async () => {
      visit(second, day("11-14"), [{ slot: "A1", product: reeses, found: 3, added: 7 }]);

      const report = await service.report(ORG, { to: AS_OF_DEC_14 });

      expect(performanceOf(report, reeses)).toMatchObject({ units: 14, perDay: null });
    });

    it("rates only B, the machine that sells it now, once B has a week of counts", async () => {
      visit(second, day("11-15"), [{ slot: "A1", product: reeses, found: 2, added: 8 }]);

      const report = await service.report(ORG, { to: AS_OF_DEC_14 });
      const performance = performanceOf(report, reeses);

      // A's 7 over 7 days doesn't add in: the two stretches never overlapped.
      expect(performance.units).toBe(15);
      expect(performance.perDay).toBeCloseTo(8 / 7);
    });
  });

  it("counts a sold-out slot still assigned to the product as carrying it", async () => {
    const chips = product("Chips");
    const snack = machine("Snack");
    layout(snack, day("11-01"), [["B1", chips]]);
    visit(snack, day("11-01"), [{ slot: "B1", product: chips, found: 0, added: 10 }]);
    visit(snack, day("11-10"), [{ slot: "B1", product: chips, found: 0, added: 0 }]);

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });

    expect(performanceOf(report, chips).perDay).toBeCloseTo(10 / 9);
  });

  it("judges carrying by the layout at the end of the period, not today's", async () => {
    const chips = product("Chips");
    const snack = machine("Snack");
    layout(snack, day("11-01"), [["B1", chips]]);
    visit(snack, day("11-01"), [{ slot: "B1", product: chips, found: 0, added: 10 }]);
    visit(snack, day("11-10"), [{ slot: "B1", product: chips, found: 1, added: 9 }]);
    layout(snack, day("12-01"), [["B1", product("Pretzels")]]);

    const november = await service.report(ORG, {
      from: "2026-11-01T00:00:00.000Z",
      to: "2026-11-30T23:59:59.999Z",
    });
    const allTime = await service.report(ORG, { to: AS_OF_DEC_14 });

    expect(performanceOf(november, chips).perDay).toBeCloseTo(9 / 9);
    expect(performanceOf(allTime, chips).perDay).toBeNull();
  });

  it("adds nothing for unknown intervals and counts each in coverage", async () => {
    const coke = product("Coke");
    const pepsi = product("Pepsi");
    const snack = machine("Snack");
    visit(snack, day("10-01"), [
      { slot: "A1", product: coke, found: 0, added: 10 },
      { slot: "A2", product: coke, found: 0, added: 10 },
    ]);
    visit(snack, day("10-08"), [
      // A1 now holds Pepsi; A2 was skipped.
      { slot: "A1", product: pepsi, found: 0, added: 10 },
    ]);

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });

    expect(report.products).toEqual([]);
    expect(report.totals).toMatchObject({ units: 0, revenueCents: 0 });
    expect(report.coverage).toEqual({
      slotIntervals: 5,
      measured: 0,
      notMeasured: { firstCount: 3, slotNotCounted: 1, productChanged: 1 },
    });
  });

  it("nets a negative interval against the next instead of clamping it", async () => {
    const coke = product("Coke");
    const snack = machine("Snack");
    visit(snack, day("10-01"), [{ slot: "A1", product: coke, found: 0, added: 10 }]);
    visit(snack, day("10-08"), [{ slot: "A1", product: coke, found: 12, added: 0 }]);
    visit(snack, day("10-15"), [{ slot: "A1", product: coke, found: 2, added: 8 }]);

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });

    // −2, then 12 − 2 = 10: the true 8.
    expect(performanceOf(report, coke).units).toBe(8);
    expect(report.totals.revenueCents).toBe(8 * 200);
  });

  it("prices units at the opening visit's price after a price change", async () => {
    const coke = product("Coke");
    const snack = machine("Snack");
    visit(snack, day("10-01"), [{ slot: "A1", product: coke, found: 0, added: 10, priceCents: 150 }]);
    visit(snack, day("10-08"), [{ slot: "A1", product: coke, found: 4, added: 6, priceCents: 200 }]);
    visit(snack, day("10-15"), [{ slot: "A1", product: coke, found: 7, added: 3, priceCents: 200 }]);

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });

    expect(performanceOf(report, coke).revenueCents).toBe(6 * 150 + 3 * 200);
  });

  it("nulls COGS and gross profit when a product has no cost basis, never a partial sum", async () => {
    const coke = product("Coke");
    const chips = product("Chips");
    buy(coke, 30, 1500);
    const snack = machine("Snack");
    visit(snack, day("10-01"), [
      { slot: "A1", product: coke, found: 0, added: 10 },
      { slot: "A2", product: chips, found: 0, added: 10 },
    ]);
    visit(snack, day("10-08"), [
      { slot: "A1", product: coke, found: 4, added: 6 },
      { slot: "A2", product: chips, found: 5, added: 5 },
    ]);

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });

    expect(performanceOf(report, coke).cogsCents).toBe(300);
    expect(performanceOf(report, chips).cogsCents).toBeNull();
    expect(report.totals).toMatchObject({ cogsCents: null, grossProfitCents: null });
  });

  it("agrees with the month's sheet on units, revenue and COGS", async () => {
    const coke = product("Coke");
    const chips = product("Chips");
    buy(coke, 30, 1499);
    buy(chips, 24, 1199);
    const gym = machine("Gym");
    const laundromat = machine("Laundromat");
    // September counts are October's baselines.
    visit(gym, day("09-28"), [
      { slot: "A1", product: coke, found: 2, added: 8 },
      { slot: "A2", product: chips, found: 1, added: 9 },
    ]);
    visit(gym, day("10-06"), [
      { slot: "A1", product: coke, found: 3, added: 7, priceCents: 225 },
      { slot: "A2", product: chips, found: 6, pulled: 1, reason: "damaged", added: 5 },
    ]);
    visit(gym, day("10-20"), [
      { slot: "A1", product: coke, found: 1, added: 9 },
      { slot: "A2", product: chips, found: 2, added: 8 },
    ]);
    visit(laundromat, day("10-02"), [{ slot: "B1", product: chips, found: 0, added: 10 }]);
    visit(laundromat, day("10-16"), [{ slot: "B1", product: chips, found: 4, added: 6 }]);
    visit(laundromat, day("10-30"), [
      { slot: "B1", product: chips, found: 11, added: 0 },
      { slot: "B2", product: coke, found: 0, added: 10 },
    ]);
    visit(gym, day("11-03"), [{ slot: "A1", product: coke, found: 4, added: 6 }]);
    const october = { from: "2026-10-01T05:00:00.000Z", to: "2026-11-01T04:59:59.999Z" };

    const [performance, sheet] = await Promise.all([
      service.report(ORG, october),
      new PnlServiceImpl(visits, machines, locations, products, purchases).sheet(ORG, october),
    ]);

    const sheetItems = sheet.locations.flatMap((location) =>
      location.machines.flatMap((each) => each.items),
    );
    expect(performance.totals.units).toBe(sheetItems.reduce((sum, item) => sum + item.units, 0));
    expect(performance.totals.revenueCents).toBe(sheet.totals.revenueCents);
    expect(performance.totals.cogsCents).toBe(sheet.totals.cogsCents);
    expect(performance.totals.grossProfitCents).toBe(sheet.totals.grossProfitCents);
    expect(performance.coverage).toEqual(sheet.coverage);
    // Gym Coke 7 + 9, gym chips 4 + 8, laundromat chips 6 − 1.
    expect(performance.totals.units).toBe(7 + 9 + 4 + 8 + 6 - 1);
  });

  describe("org scoping", () => {
    it("reports only the caller's org, and ignores another org's machine id", async () => {
      const ours = product("Coke");
      const theirs = product("Coke", OTHER_ORG);
      const ourMachine = machine("Ours");
      const theirMachine = machine("Theirs", OTHER_ORG);
      visit(ourMachine, day("10-01"), [{ slot: "A1", product: ours, found: 0, added: 10 }]);
      visit(ourMachine, day("10-08"), [{ slot: "A1", product: ours, found: 4, added: 6 }]);
      visit(theirMachine, day("10-01"), [{ slot: "A1", product: theirs, found: 0, added: 10 }]);
      visit(theirMachine, day("10-08"), [{ slot: "A1", product: theirs, found: 1, added: 9 }]);

      const everything = await service.report(ORG, { to: AS_OF_DEC_14 });
      const theirsOnly = await service.report(ORG, {
        to: AS_OF_DEC_14,
        machineIds: [theirMachine.id],
      });

      expect(everything.products.map((each) => each.productId)).toEqual([ours]);
      expect(everything.machines.map((each) => each.machineId)).toEqual([ourMachine.id]);
      expect(theirsOnly.products).toEqual([]);
      expect(theirsOnly.coverage.slotIntervals).toBe(0);
    });
  });

  it("labels each product with its category and group", async () => {
    await categories.findOrCreate(ORG, { name: "Candy", group: "snacks" });
    const reeses = products.seed(ORG, productInput({ name: "Reese's", category: "candy" })).id;
    const snack = machine("Snack");
    visit(snack, day("10-01"), [{ slot: "A1", product: reeses, found: 0, added: 10 }]);
    visit(snack, day("10-08"), [{ slot: "A1", product: reeses, found: 4, added: 6 }]);

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });

    expect(performanceOf(report, reeses).category).toMatchObject({ name: "Candy", group: "snacks" });
  });

  it("puts packs bought in the last 90 days first", async () => {
    const coke = product("Coke");
    const snack = machine("Snack");
    layout(snack, day("10-01"), [["A1", coke]]);
    visit(snack, day("10-01"), [{ slot: "A1", product: coke, found: 0, added: 10 }]);
    visit(snack, day("10-15"), [{ slot: "A1", product: coke, found: 3, added: 7 }]);
    const big = packs.seed(ORG, {
      name: "Coke 35",
      barcodes: [],
      contents: [{ productId: coke, units: 35 }],
      active: true,
    });
    const small = packs.seed(ORG, {
      name: "Coke 24",
      barcodes: [],
      contents: [{ productId: coke, units: 24 }],
      active: true,
    });
    purchases.seed(ORG, {
      purchasedAt: "2026-11-20T00:00:00.000Z",
      vendor: "Costco",
      lines: [{ productId: coke, units: 35, totalCostCents: 1899, packId: big.id }],
      receiptTotalCents: 1899,
      notes: null,
      clientRequestId: "buy_big",
    });
    purchases.seed(ORG, {
      purchasedAt: "2026-06-01T00:00:00.000Z",
      vendor: "Costco",
      lines: [{ productId: coke, units: 24, totalCostCents: 1299, packId: small.id }],
      receiptTotalCents: 1299,
      notes: null,
      clientRequestId: "buy_small",
    });

    const report = await service.report(ORG, { to: AS_OF_DEC_14 });

    expect(report.packs.map((pack) => [pack.packName, pack.isRecentlyBought])).toEqual([
      ["Coke 35", true],
      ["Coke 24", false],
    ]);
    expect(report.packs[0]?.boxesPer30Days).toBeCloseTo((7 / 14) * 30 / 35);
  });

  describe("boxes per 30 days", () => {
    /** Sells `units` over `days` from Nov 1 in a machine of its own, so its pace is
     *  units ÷ days a day. */
    const sells = (productId: string, units: number, { days = 14 } = {}) => {
      const own = machine(`Machine for ${productId}`);
      const countedOn = day(`11-${String(1 + days).padStart(2, "0")}`);
      layout(own, day("11-01"), [["A1", productId]]);
      visit(own, day("11-01"), [{ slot: "A1", product: productId, found: 0, added: 50 }]);
      visit(own, countedOn, [{ slot: "A1", product: productId, found: 50 - units, added: units }]);
    };
    const per30Days = (units: number) => (units / 14) * 30;
    const pack = (name: string, contents: [string, number][], { active = true } = {}) =>
      packs.seed(ORG, {
        name,
        barcodes: [],
        contents: contents.map(([productId, units]) => ({ productId, units })),
        active,
      });

    it("gives the spec's Flamin Hot example: Cheetos at 10 per 30 days is 0.83 box", async () => {
      const [cheetos, fritos, doritos, limon, funyuns] = [
        "Cheetos FH",
        "Fritos FH",
        "Doritos FH",
        "Limon",
        "Funyuns FH",
      ].map((name) => product(name));
      pack("Flamin Hot variety", [
        [cheetos, 12],
        [fritos, 4],
        [doritos, 4],
        [limon, 6],
        [funyuns, 4],
      ]);
      // Over 21 days, boxes per 30: Cheetos 7 → 0.83, Fritos 2 and Doritos 2 → 0.71,
      // Limon 2 → 0.48, Funyuns 1 → 0.36.
      const threeWeeks = { days: 21 };
      sells(cheetos, 7, threeWeeks);
      sells(fritos, 2, threeWeeks);
      sells(doritos, 2, threeWeeks);
      sells(limon, 2, threeWeeks);
      sells(funyuns, 1, threeWeeks);

      const [rate] = (await service.report(ORG, { to: AS_OF_DEC_14 })).packs;

      expect(rate?.fastest?.unitsPer30Days).toBeCloseTo(10);
      expect(rate?.boxesPer30Days).toBeCloseTo(10 / 12);
      expect(rate?.boxesPer30Days?.toFixed(2)).toBe("0.83");
      expect(rate?.fastest?.productId).toBe(cheetos);
      expect(rate?.slowest?.productId).toBe(funyuns);
    });

    it("is decided by whichever flavor empties the box first, not the one that sells most units", async () => {
      const cheetos = product("Cheetos FH");
      const fritos = product("Fritos FH");
      pack("Flamin Hot variety", [
        [cheetos, 12],
        [fritos, 4],
      ]);
      sells(cheetos, 12);
      sells(fritos, 8);

      const [rate] = (await service.report(ORG, { to: AS_OF_DEC_14 })).packs;

      // Cheetos: 12 of 12 a box. Fritos: 8 of 4, two boxes' worth.
      expect(rate?.boxesPer30Days).toBeCloseTo(per30Days(8) / 4);
      expect(rate?.fastest?.productId).toBe(fritos);
    });

    it("lists a product under every pack that holds it", async () => {
      const coke = product("Coke");
      pack("Coke 35", [[coke, 35]]);
      pack("Coke 24", [[coke, 24]]);
      sells(coke, 14);

      const report = await service.report(ORG, { to: AS_OF_DEC_14 });

      expect(report.packs.map((rate) => rate.packName)).toEqual(["Coke 24", "Coke 35"]);
      expect(report.packs[0]?.boxesPer30Days).toBeCloseTo(per30Days(14) / 24);
    });

    it("skips inactive packs and packs with nothing sold in the window", async () => {
      const coke = product("Coke");
      const pepsi = product("Pepsi");
      pack("Retired", [[coke, 24]], { active: false });
      pack("Unsold", [[pepsi, 24]]);
      sells(coke, 14);
      sells(pepsi, 0);

      const report = await service.report(ORG, { to: AS_OF_DEC_14 });

      expect(report.packs).toEqual([]);
    });

    it("shows a pack whose flavors are all too new without a box count", async () => {
      const buldak = product("Buldak");
      pack("Ramen 24", [[buldak, 24]]);
      const own = machine("Snack");
      layout(own, day("12-10"), [["A1", buldak]]);
      visit(own, day("12-10"), [{ slot: "A1", product: buldak, found: 0, added: 10 }]);
      visit(own, day("12-12"), [{ slot: "A1", product: buldak, found: 3, added: 7 }]);

      const [rate] = (await service.report(ORG, { to: AS_OF_DEC_14 })).packs;

      expect(rate?.boxesPer30Days).toBeNull();
      expect(rate?.fastest).toBeNull();
    });
  });
});
