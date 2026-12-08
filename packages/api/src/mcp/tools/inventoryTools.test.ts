import { describe, expect, it } from "bun:test";
import type { AgentIdentity } from "../../services/AuthService/AuthService.ts";
import type {
  InventoryPlace,
  InventoryValue,
} from "../../services/InventoryService/InventoryService.ts";
import type {
  InventoryReport,
  InventoryReportDrift,
} from "../../services/InventoryReportService/InventoryReportService.ts";
import type { Visit } from "../../services/VisitService/VisitService.ts";
import { AgentToolError, type AgentServices } from "./AgentTool.ts";
import { buildAgentScope } from "./index.ts";
import { inventoryValue } from "./inventoryValue.ts";
import {
  buildTestAgentServices,
  testLocation,
  testMachine,
  testProduct,
} from "./testAgentServices.ts";
import { visitDetail } from "./visitDetail.ts";

const identity: AgentIdentity = {
  userId: "user_1",
  clientId: "client_1",
  scopes: ["profile"],
  audiences: ["https://api.zenvend.test/mcp"],
  orgId: null,
  memberships: [{ orgId: "org_1", orgName: "Moyers Vending", orgSlug: null, orgRole: "org:admin" }],
};

const scopeFor = (services: AgentServices) => buildAgentScope(identity, services, {});

const machinePlace = (over: Partial<InventoryPlace>): InventoryPlace => ({
  kind: "machine",
  machineId: "machine_1",
  name: "Snack Machine",
  locationName: "One Stop",
  isActive: true,
  source: null,
  units: 0,
  valueCents: 0,
  noCostUnits: 0,
  lines: [],
  ...over,
});

const visitSource = (visitId: string, countedAt: string) => ({ kind: "visit" as const, visitId, countedAt });

const storage: InventoryPlace = {
  kind: "storage",
  machineId: null,
  name: "Storage",
  locationName: null,
  isActive: null,
  source: null,
  units: 0,
  valueCents: 0,
  noCostUnits: 0,
  lines: [],
};

const NOV_30: InventoryValue = {
  asOf: "2026-11-30",
  asOfEnd: "2026-12-01T07:59:59.999Z",
  totals: { valueCents: 8118, units: 139, noCostUnits: 6 },
  places: [
    machinePlace({
      machineId: "machine_br",
      name: "Break Room Combo",
      locationName: "Rich2Snack Office",
      isActive: false,
      source: visitSource("visit_br", "2026-11-24T19:00:00.000Z"),
      units: 6,
      valueCents: 600,
    }),
    machinePlace({
      machineId: "machine_pd",
      name: "Drink Machine",
      locationName: "Prographics",
      // 4pm Nov 20 in San Diego, Nov 21 in UTC.
      source: visitSource("visit_pd", "2026-11-21T00:00:00.000Z"),
      units: 42,
      valueCents: 2610,
    }),
    machinePlace({ machineId: "machine_fbm", name: "FBM Snack", locationName: "FBM" }),
    machinePlace({
      machineId: "machine_os",
      source: visitSource("visit_os", "2026-11-28T19:00:00.000Z"),
      units: 91,
      valueCents: 4908,
      noCostUnits: 6,
      lines: [
        { productId: "p_cheetos", productName: "Cheetos", units: 85, unitCostCents: 57.74, valueCents: 4908 },
        { productId: "p_pistachio", productName: "Pistachios Sweet Chili", units: 6, unitCostCents: null, valueCents: null },
      ],
    }),
    storage,
  ],
  warnings: [
    {
      kind: "uncounted-slot",
      machineId: "machine_os",
      slotCode: "A2",
      productId: "p_cheetos",
      productName: "Cheetos",
      units: 4,
      countedVisitId: "visit_earlier",
      countedAt: "2026-11-14T19:00:00.000Z",
    },
    {
      kind: "negative-level",
      machineId: "machine_os",
      slotCode: "A1",
      productId: "p_cheetos",
      productName: "Cheetos",
      units: -2,
      visitId: "visit_os",
    },
  ],
  unusedStorageDraft: null,
};

const countedStorage = (countedOn: string): InventoryPlace => ({
  ...storage,
  source: { kind: "storageCount", storageCountId: "count_1", countedOn },
  units: 42,
  valueCents: 2130,
  noCostUnits: 12,
  lines: [
    { productId: "p_cheetos", productName: "Cheetos", units: 30, unitCostCents: 71, valueCents: 2130 },
    { productId: "p_pistachio", productName: "Pistachios Sweet Chili", units: 12, unitCostCents: null, valueCents: null },
  ],
});

const withStorage = (place: InventoryPlace, over: Partial<InventoryValue> = {}): InventoryValue => ({
  ...NOV_30,
  totals: { valueCents: 8118 + place.valueCents, units: 139 + place.units, noCostUnits: 6 + place.noCostUnits },
  places: [...NOV_30.places.slice(0, -1), place],
  ...over,
});

const runInventoryValue = async (input: Record<string, unknown>, inventory = NOV_30) => {
  const inventoryDays: string[] = [];
  const services = buildTestAgentServices({ inventory, inventoryDays });
  const output = await inventoryValue.execute(input, scopeFor(services));
  return { output, inventoryDays };
};

describe("inventory_value", () => {
  it("asks for the day given and leads with the total", async () => {
    const { output, inventoryDays } = await runInventoryValue({ asOf: "2026-11-30" });

    expect(inventoryDays).toEqual(["2026-11-30"]);
    expect(output.text).toStartWith(
      [
        "Inventory at cost for Moyers Vending as of 2026-11-30 (the end of that day, San Diego time):",
        "",
        "Total: $81.18 (139 units)",
        "  Machines: $81.18 (4 machines, 139 units)",
        "  Storage:  no storage count yet, so this total is machines only.",
        "  Not valued: 6 units of products with no purchase cost, left out of the total rather than counted as $0.",
      ].join("\n"),
    );
  });

  it("lists each machine with the visit it was valued from and how old that visit was", async () => {
    const { output } = await runInventoryValue({ asOf: "2026-11-30" });

    expect(output.text).toContain(
      [
        "Machines (what each one's last visit on or before 2026-11-30 left in it):",
        "- Break Room Combo at Rich2Snack Office (inactive): $6.00, 6 units. Visit 2026-11-24 (6 days before), id visit_br.",
        "- Drink Machine at Prographics: $26.10, 42 units. Visit 2026-11-20 (10 days before, over a week old), id visit_pd.",
        "- FBM Snack at FBM: no visit on or before 2026-11-30, so nothing is counted for it.",
        "- Snack Machine at One Stop: $49.08, 91 units. Visit 2026-11-28 (2 days before), id visit_os.",
      ].join("\n"),
    );
  });

  it("lists products with no cost apart, with where they are", async () => {
    const { output } = await runInventoryValue({ asOf: "2026-11-30" });

    expect(output.text).toContain(
      [
        "No purchase cost yet (left out of the total):",
        "- Pistachios Sweet Chili: 6 units (6 in Snack Machine at One Stop)",
      ].join("\n"),
    );
  });

  it("says which units it couldn't count and that they aren't in the total", async () => {
    const { output } = await runInventoryValue({ asOf: "2026-11-30" });

    expect(output.text).toContain(
      [
        "Not counted, worth checking:",
        "- Snack Machine at One Stop, slot A2: 4 Cheetos left by the 2026-11-14 visit have no line at the last visit. They're not in the total.",
        "- Snack Machine at One Stop, slot A1: Cheetos went to -2 at the last visit (more pulled than was there), so the line is left out.",
      ].join("\n"),
    );
  });

  it("ends by saying the figure moves as purchases are logged", async () => {
    const { output } = await runInventoryValue({ asOf: "2026-11-30" });

    expect(output.text).toEndWith(
      "Cost basis: each product's average cost over every purchase logged so far, the same basis machine_pnl uses for COGS. Logging another purchase changes this figure, so record it in the books rather than recomputing it later.",
    );
  });

  it("leaves out the no-cost and warning sections when there is nothing to say", async () => {
    const clean: InventoryValue = {
      ...NOV_30,
      totals: { ...NOV_30.totals, noCostUnits: 0 },
      places: [storage],
      warnings: [],
    };

    const { output } = await runInventoryValue({ asOf: "2026-11-30" }, clean);

    expect(output.text).not.toContain("Not valued");
    expect(output.text).not.toContain("No purchase cost yet");
    expect(output.text).not.toContain("Not counted, worth checking");
  });

  it("adds a counted storage into the total, with the count it came from", async () => {
    const { output } = await runInventoryValue({ asOf: "2026-11-30" }, withStorage(countedStorage("2026-11-28")));

    expect(output.text).toContain(
      [
        "Total: $102.48 (181 units)",
        "  Machines: $81.18 (4 machines, 139 units)",
        "  Storage:  $21.30 (count of 2026-11-28, 42 units)",
      ].join("\n"),
    );
    expect(output.text).toContain("Storage: $21.30, 42 units. Count 2026-11-28 (2 days before), id count_1.");
    expect(output.text).toContain("- Pistachios Sweet Chili: 18 units (6 in Snack Machine at One Stop, 12 in storage)");
  });

  it("says when the storage count is over a week old", async () => {
    const { output } = await runInventoryValue({ asOf: "2026-11-30" }, withStorage(countedStorage("2026-11-15")));

    expect(output.text).toContain("Count 2026-11-15 (15 days before, over a week old), id count_1.");
  });

  it("names a draft count that isn't in the value yet", async () => {
    const value = withStorage(countedStorage("2026-11-28"), {
      unusedStorageDraft: { storageCountId: "count_2", countedOn: "2026-11-30" },
    });

    const { output } = await runInventoryValue({ asOf: "2026-11-30" }, value);

    expect(output.text).toContain(
      "The draft count of 2026-11-30 (id count_2) isn't used until it's marked complete.",
    );
  });

  it("says a draft is all there is when no count is complete", async () => {
    const value = { ...NOV_30, unusedStorageDraft: { storageCountId: "count_2", countedOn: "2026-11-30" } };

    const { output } = await runInventoryValue({ asOf: "2026-11-30" }, value);

    expect(output.text).toContain("  Storage:  no complete storage count yet, so this total is machines only.");
    expect(output.text).toContain("The draft count of 2026-11-30 (id count_2) isn't used until it's marked complete.");
  });

  describe("with an inventory report for the day", () => {
    const report = (over: Partial<InventoryReport>): InventoryReport => ({
      id: "report_1",
      asOf: "2026-11-30",
      status: "finished",
      storageCountId: "count_1",
      snapshot: {
        asOf: "2026-11-30",
        finishedAt: "2026-12-06T18:42:10.000Z",
        totals: { valueCents: 83141, units: 1087, noCostUnits: 55 },
        places: [],
        warnings: [],
      },
      clientRequestId: "req_1",
      createdAt: "2026-12-06T18:00:00.000Z",
      updatedAt: "2026-12-06T18:42:10.000Z",
      ...over,
    });

    const runWithReport = async (inventoryReport: InventoryReport, inventoryDrift: InventoryReportDrift | null) => {
      const inventoryDays: string[] = [];
      const services = buildTestAgentServices({ inventory: NOV_30, inventoryDays, inventoryReport, inventoryDrift });
      const output = await inventoryValue.execute({ asOf: "2026-11-30" }, scopeFor(services));
      return { output, inventoryDays };
    };

    const FINISHED_LINE =
      "Finished report for 2026-11-30: $831.41 (1087 units), finished 2026-12-06, id report_1. That's the figure to book.";

    it("leads with the booked figure and says the live figures match it", async () => {
      const { output, inventoryDays } = await runWithReport(report({}), { valueCents: 0, units: 0, changedPlaces: [] });

      expect(output.text).toStartWith(
        [
          "Inventory at cost for Moyers Vending as of 2026-11-30 (the end of that day, San Diego time):",
          "",
          FINISHED_LINE,
          "The live figures below match it.",
          "",
          "Total: $81.18 (139 units)",
        ].join("\n"),
      );
      // The live figures come from the report's review, so they use the report's own storage count.
      expect(inventoryDays).toEqual([]);
    });

    it("says how far the live figures have moved and how to book them", async () => {
      const drift: InventoryReportDrift = {
        valueCents: 312,
        units: 2,
        changedPlaces: [
          {
            kind: "machine",
            machineId: "machine_1",
            name: "Snack Machine",
            locationName: "One Stop",
            change: "count",
            frozen: { units: 16, valueCents: 470 },
            live: { units: 18, valueCents: 564 },
          },
          {
            kind: "storage",
            machineId: null,
            name: "Storage",
            locationName: null,
            change: "cost",
            frozen: { units: 30, valueCents: 1410 },
            live: { units: 30, valueCents: 1628 },
          },
        ],
      };

      const { output } = await runWithReport(report({}), drift);

      expect(output.text).toContain(
        [
          FINISHED_LINE,
          "The live figures below are now $834.53 (+$3.12). Since it was finished, the count changed for Snack Machine at One Stop, and only the cost moved for storage. To book the new figure, reopen the report in Zenvend and finish it again.",
        ].join("\n"),
      );
    });

    it("says a draft report books nothing yet", async () => {
      const { output, inventoryDays } = await runWithReport(report({ status: "draft", snapshot: null }), null);

      expect(output.text).toContain(
        "A draft report for 2026-11-30 is open (id report_1). It isn't finished, so nothing is booked for this date yet.",
      );
      expect(inventoryDays).toEqual(["2026-11-30"]);
    });
  });

  it("returns the value as data too", async () => {
    const { output } = await runInventoryValue({ asOf: "2026-11-30" });

    expect(output.data).toEqual({ business: "Moyers Vending", ...NOV_30 });
  });

  for (const asOf of ["Nov 30", "2026-11-30T12:00:00Z", "2026-02-30"]) {
    it(`refuses "${asOf}" as a day`, async () => {
      const error = await runInventoryValue({ asOf }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(AgentToolError);
    });
  }

  it("refuses a day that hasn't happened yet", async () => {
    const error = await runInventoryValue({ asOf: "2999-01-01" }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AgentToolError);
    expect((error as AgentToolError).message).toContain("hasn't happened yet");
  });
});

const oneStopVisit = (over: Partial<Visit> = {}): Visit => ({
  id: "visit_os",
  machineId: "machine_os",
  locationId: "loc_os",
  planogramId: null,
  countedAt: "2026-11-28T19:00:00.000Z",
  recordedByUserId: "user_1",
  lines: [
    { slotCode: "A0", productId: "p_ruffles", remaining: 2, added: 8, removed: 0, removedReason: null, priceCents: 150, par: 10, bestBy: null },
    { slotCode: "C4", productId: "p_calbee", remaining: 3, added: 0, removed: 3, removedReason: "destocked", priceCents: 150, par: 10, bestBy: null },
    { slotCode: "D5", productId: "p_hersheys", remaining: 3, added: 3, removed: 1, removedReason: "expired", priceCents: 175, par: 10, bestBy: null },
  ],
  notes: "Swapped Calbee out.",
  clientRequestId: "req_os",
  createdAt: "2026-11-28T19:00:00.000Z",
  updatedAt: "2026-11-28T19:00:00.000Z",
  ...over,
});

const detailWorld = (visits: Visit[]) =>
  buildTestAgentServices({
    machines: [testMachine({ id: "machine_os", name: "Snack Machine", locationId: "loc_os" })],
    locations: [testLocation({ id: "loc_os", name: "One Stop" })],
    products: [
      testProduct({ id: "p_ruffles", name: "Ruffles" }),
      testProduct({ id: "p_calbee", name: "Calbee" }),
      testProduct({ id: "p_hersheys", name: "Hershey's" }),
    ],
    visits,
  });

describe("visit_detail", () => {
  it("shows each slot's found, pulled, added and left, by visit id", async () => {
    const output = await visitDetail.execute({ visit: "visit_os" }, scopeFor(detailWorld([oneStopVisit()])));

    expect(output.text).toStartWith("Snack Machine at One Stop: visit of 2026-11-28 (visit id visit_os)\n");
    expect(output.text).toMatch(/Slot\s+Product\s+Found\s+Pulled\s+Added\s+Left\s+Price/);
    expect(output.text).toMatch(/A0\s+Ruffles\s+2\s+0\s+8\s+10\s+\$1\.50/);
    expect(output.text).toMatch(/C4\s+Calbee\s+3\s+3 destocked\s+0\s+0\s+\$1\.50/);
    expect(output.text).toMatch(/D5\s+Hershey's\s+3\s+1 expired\s+3\s+5\s+\$1\.75/);
    expect(output.text).toContain("Totals: found 8, pulled 4 (3 destocked, 1 expired), added 11, left 15.");
    expect(output.text).toContain("Note: Swapped Calbee out.");
    expect(output.text).toContain("use machine_pnl for sales");
  });

  it("returns each line as data, with what was left", async () => {
    const output = await visitDetail.execute({ visit: "visit_os" }, scopeFor(detailWorld([oneStopVisit()])));

    expect(output.data.lines).toContainEqual({
      slotCode: "D5",
      productId: "p_hersheys",
      productName: "Hershey's",
      found: 3,
      pulled: 1,
      pulledReason: "expired",
      added: 3,
      left: 5,
      priceCents: 175,
      bestBy: null,
    });
  });

  it("finds a machine's visit by its San Diego day", async () => {
    // 6pm Nov 28 in San Diego, Nov 29 in UTC.
    const evening = oneStopVisit({ id: "visit_evening", countedAt: "2026-11-29T02:00:00.000Z" });

    const output = await visitDetail.execute(
      { machine: "Snack Machine", date: "2026-11-28" },
      scopeFor(detailWorld([evening])),
    );

    expect(output.text).toStartWith("Snack Machine at One Stop: visit of 2026-11-28 (visit id visit_evening)");
  });

  it("says so when the machine had no visit that day", async () => {
    const error = await visitDetail
      .execute({ machine: "Snack Machine", date: "2026-11-27" }, scopeFor(detailWorld([oneStopVisit()])))
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AgentToolError);
    expect((error as AgentToolError).message).toContain("no visit on 2026-11-27");
  });

  it("asks which one when a machine had two visits that day", async () => {
    const error = await visitDetail
      .execute(
        { machine: "Snack Machine", date: "2026-11-28" },
        scopeFor(detailWorld([oneStopVisit(), oneStopVisit({ id: "visit_second", countedAt: "2026-11-28T22:00:00.000Z" })])),
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AgentToolError);
    expect((error as AgentToolError).data.visits).toHaveLength(2);
    // 2pm in San Diego, not UTC's 22:00, so the model can't relay a wrong time.
    expect((error as AgentToolError).message).toContain("- visit_second, counted at 2:00 PM");
  });

  it("needs a visit id, or a machine and a date", async () => {
    const error = await visitDetail
      .execute({ machine: "Snack Machine" }, scopeFor(detailWorld([oneStopVisit()])))
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AgentToolError);
  });

  it("says so when the visit id matches nothing", async () => {
    const error = await visitDetail
      .execute({ visit: "visit_missing" }, scopeFor(detailWorld([oneStopVisit()])))
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AgentToolError);
  });
});
