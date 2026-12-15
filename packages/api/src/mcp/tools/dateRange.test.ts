import { describe, expect, it } from "bun:test";
import type { Visit, VisitRange } from "../../services/VisitService/VisitService.ts";
import type { Purchase } from "../../services/PurchaseService/PurchaseService.ts";
import { AgentToolError, type AgentScope, type AgentServices } from "./AgentTool.ts";
import { instantRangeFor } from "./dateRange.ts";
import { machinePnl } from "./machinePnl.ts";
import { recentPurchases } from "./recentPurchases.ts";
import { recentVisits } from "./recentVisits.ts";
import { buildTestAgentServices, isInRange, testMachine } from "./testAgentServices.ts";

describe("instantRangeFor", () => {
  it("reads a from date as the start of that local day in daylight time", () => {
    const range = instantRangeFor({ from: "2026-07-04" });

    expect(range.from).toBe("2026-07-04T07:00:00.000Z");
  });

  it("reads a from date as the start of that local day in standard time", () => {
    const range = instantRangeFor({ from: "2026-12-01" });

    expect(range.from).toBe("2026-12-01T08:00:00.000Z");
  });

  it("reads a to date as the end of that local day, inclusive", () => {
    const range = instantRangeFor({ to: "2026-11-30" });

    expect(range.to).toBe("2026-12-01T07:59:59.999Z");
  });

  it("spans November across the day daylight saving ends", () => {
    const range = instantRangeFor({ from: "2026-11-01", to: "2026-11-30" });

    expect(range).toEqual({
      from: "2026-11-01T07:00:00.000Z",
      to: "2026-12-01T07:59:59.999Z",
    });
  });

  it("gives the 25-hour day of the DST change all 25 hours", () => {
    const range = instantRangeFor({ from: "2026-11-01", to: "2026-11-01" });

    expect(range).toEqual({
      from: "2026-11-01T07:00:00.000Z",
      to: "2026-11-02T07:59:59.999Z",
    });
  });

  it("passes a full ISO instant through unchanged", () => {
    const range = instantRangeFor({
      from: "2026-11-01T07:00:00.000Z",
      to: "2026-12-01T07:59:59.999Z",
    });

    expect(range).toEqual({
      from: "2026-11-01T07:00:00.000Z",
      to: "2026-12-01T07:59:59.999Z",
    });
  });

  it("leaves a missing end open", () => {
    expect(instantRangeFor({})).toEqual({ from: null, to: null });
  });

  it("passes an ISO instant with a UTC offset through unchanged", () => {
    const range = instantRangeFor({ from: "2026-11-01T00:00:00-07:00" });

    expect(range.from).toBe("2026-11-01T00:00:00-07:00");
  });

  it("rejects a date that does not exist", () => {
    expect(() => instantRangeFor({ from: "2026-02-30" })).toThrow(AgentToolError);
  });

  for (const malformed of [
    "2026-11",
    "garbage",
    "11/01/2026",
    " 2026-11-01",
    "",
    // No zone, so the server would read it in its own zone, which is UTC.
    "2026-11-01T00:00:00",
  ]) {
    it(`rejects "${malformed}", naming the forms it takes`, () => {
      const attempt = () => instantRangeFor({ to: malformed });

      expect(attempt).toThrow(AgentToolError);
      expect(attempt).toThrow(/YYYY-MM-DD/);
    });
  }

  it("rejects a window that ends before it starts, naming both ends", () => {
    const attempt = () => instantRangeFor({ from: "2026-11-30", to: "2026-11-01" });

    expect(attempt).toThrow(AgentToolError);
    expect(attempt).toThrow(/2026-11-30.*2026-11-01/);
  });
});

// The Kisco shape from November's month-end: the last visit of the month was
// 4:20pm on Nov 30 in San Diego, which is stored as Dec 1 in UTC.
const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };
const OCTOBER_31_EVENING = "2026-10-31T23:20:00.000Z";
const NOVEMBER_30_EVENING = "2026-12-01T00:20:00.000Z";
// The web form stores a purchase at local midday on its date.
const NOVEMBER_30_MIDDAY = "2026-11-30T20:00:00.000Z";

const KISCO = testMachine({ id: "machine_kisco", name: "Kisco Residents" });

const kiscoVisit = (id: string, countedAt: string): Visit => ({
  id,
  machineId: KISCO.id,
  locationId: "location_1",
  planogramId: null,
  countedAt,
  recordedByUserId: "user_1",
  lines: [],
  notes: null,
  clientRequestId: id,
  createdAt: countedAt,
  updatedAt: countedAt,
});

const walmartRun: Purchase = {
  id: "purchase_walmart",
  purchasedAt: NOVEMBER_30_MIDDAY,
  vendor: "Walmart",
  lines: [{ productId: "product_1", units: 12, totalCostCents: 2071, packId: null }],
  receiptTotalCents: null,
  notes: null,
  clientRequestId: "req_walmart",
  createdAt: NOVEMBER_30_MIDDAY,
  updatedAt: NOVEMBER_30_MIDDAY,
};

const scopeOver = (services: AgentServices): AgentScope => ({
  orgId: "org_1",
  orgName: "Moyers Vending",
  services,
});

describe("a November window of local calendar days", () => {
  it("keeps the Nov 30 evening visit in recent_visits and leaves Oct 31 out", async () => {
    const services = buildTestAgentServices({
      machines: [KISCO],
      visits: [
        kiscoVisit("visit_nov30", NOVEMBER_30_EVENING),
        kiscoVisit("visit_oct31", OCTOBER_31_EVENING),
      ],
    });

    const output = await recentVisits.execute(NOVEMBER, scopeOver(services));

    const visitIds = (output.data.visits as { id: string }[]).map((row) => row.id);
    expect(visitIds).toEqual(["visit_nov30"]);
  });

  it("keeps a purchase dated Nov 30 in recent_purchases", async () => {
    const services = buildTestAgentServices({ purchases: [walmartRun] });

    const output = await recentPurchases.execute(NOVEMBER, scopeOver(services));

    expect(output.text).toContain("Walmart");
  });

  it("asks machine_pnl for a window holding Nov 30 evening, with Oct 31 as the baseline before it", async () => {
    const pnlRanges: VisitRange[] = [];
    const services = buildTestAgentServices({
      machines: [KISCO],
      pnlRanges,
      pnl: {
        machineId: KISCO.id,
        from: null,
        to: null,
        rows: { intervals: [], removals: [] },
        totals: {
          revenueCents: 0,
          cogsCents: 0,
          grossProfitCents: 0,
          writeOffCents: 0,
          writeOffUnits: 0,
          returnedToStockUnits: 0,
          netProfitCents: 0,
          unknownSoldRows: 0,
          unknownCostRows: 0,
          unknownRemovalReasonRows: 0,
        },
        coverage: {
          slotIntervals: 0,
          measured: 0,
          notMeasured: { firstCount: 0, slotNotCounted: 0, productChanged: 0 },
        },
        anomalies: [],
      },
    });

    await machinePnl.execute(
      { machine: "Kisco Residents", ...NOVEMBER },
      scopeOver(services),
    );

    const [range] = pnlRanges;
    expect(range).toEqual({
      from: "2026-11-01T07:00:00.000Z",
      to: "2026-12-01T07:59:59.999Z",
    });
    expect(isInRange(NOVEMBER_30_EVENING, range ?? {})).toBe(true);
    expect(isInRange(OCTOBER_31_EVENING, range ?? {})).toBe(false);
  });

  it("tells the model when its window ends before it starts", async () => {
    const services = buildTestAgentServices({ purchases: [walmartRun] });

    const attempt = recentPurchases.execute(
      { from: "2026-11-30", to: "2026-11-01" },
      scopeOver(services),
    );

    await expect(attempt).rejects.toThrow(AgentToolError);
  });
});
