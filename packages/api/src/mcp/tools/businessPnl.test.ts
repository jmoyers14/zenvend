import { beforeEach, describe, expect, it } from "bun:test";
import { endOfBusinessDay, type RemovalReason, startOfBusinessDay } from "@zenvend/domain";
import type { AgentIdentity } from "../../services/AuthService/AuthService.ts";
import { PnlServiceImpl } from "../../services/PnlService/PnlServiceImpl.ts";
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
} from "../../services/test-support/fakes.ts";
import { AgentToolError } from "./AgentTool.ts";
import { businessPnl } from "./businessPnl.ts";
import { buildAgentScope } from "./index.ts";
import { buildTestAgentServices } from "./testAgentServices.ts";

const ORG = "org_1";
const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };
const NOVEMBER_INSTANTS = {
  from: startOfBusinessDay(NOVEMBER.from),
  to: endOfBusinessDay(NOVEMBER.to),
};

const identity: AgentIdentity = {
  userId: "user_1",
  clientId: "client_1",
  scopes: ["profile"],
  audiences: ["https://api.zenvend.test/mcp"],
  orgId: null,
  memberships: [
    { orgId: ORG, orgName: "Moyers Vending", orgSlug: null, orgRole: "org:admin" },
  ],
};

/** The real service over fake repositories, so the tool is checked against the sheet itself. */
describe("business_pnl", () => {
  let visits: FakeVisitRepository;
  let machines: FakeMachineRepository;
  let locations: FakeLocationRepository;
  let purchases: FakePurchaseRepository;
  let pnlService: PnlServiceImpl;
  let gymId: string;
  let laundromatId: string;
  let cokeId: string;
  let chipsId: string;

  beforeEach(() => {
    visits = new FakeVisitRepository();
    machines = new FakeMachineRepository();
    locations = new FakeLocationRepository();
    const products = new FakeProductRepository();
    purchases = new FakePurchaseRepository();
    pnlService = new PnlServiceImpl(
      visits,
      machines,
      locations,
      products,
      purchases,
      new FakePlanogramRepository(),
      new FakeCategoryRepository(),
      new FakePackRepository(),
    );

    gymId = locations.seed(ORG, locationInput({ name: "Riverside Gym" })).id;
    laundromatId = locations.seed(ORG, locationInput({ name: "Oak St Laundromat" })).id;
    cokeId = products.seed(ORG, productInput({ name: "Coke 12oz" })).id;
    chipsId = products.seed(ORG, productInput({ name: "Fritos" })).id;
    purchases.seed(ORG, {
      purchasedAt: "2026-10-01T00:00:00.000Z",
      vendor: "Costco",
      lines: [
        { productId: cokeId, units: 30, totalCostCents: 1500, packId: null },
        { productId: chipsId, units: 20, totalCostCents: 1000, packId: null },
      ],
      receiptTotalCents: 2500,
      notes: null,
      clientRequestId: "buy_1",
    });
  });

  const seedMachine = (name: string, locationId: string): string =>
    machines.seed(ORG, machineInput({ name, locationId, slots: [["A1"]] })).id;

  let keySeq = 0;
  const count = (
    machineId: string,
    locationId: string,
    countedAt: string,
    {
      remaining,
      added,
      productId = cokeId,
      removed = 0,
      removedReason = null,
    }: {
      remaining: number;
      added: number;
      productId?: string;
      removed?: number;
      removedReason?: RemovalReason | null;
    },
  ) =>
    visits.seed(
      ORG,
      visitInput({
        machineId,
        locationId,
        countedAt,
        clientRequestId: `req_${(keySeq += 1)}`,
        lines: [
          {
            slotCode: "A1",
            productId,
            remaining,
            added,
            removed,
            removedReason,
            priceCents: 175,
            par: 10,
            bestBy: null,
          },
        ],
      }),
    );

  const run = (input: Record<string, unknown>) => {
    const services = { ...buildTestAgentServices(), pnlService };
    return businessPnl.execute(input, buildAgentScope(identity, services, input));
  };

  it("returns the same totals as the dashboard's sheet for the same range", async () => {
    const snackId = seedMachine("Snack", gymId);
    const comboId = seedMachine("Combo", laundromatId);
    count(snackId, gymId, "2026-10-30T17:00:00.000Z", { remaining: 0, added: 10 });
    count(snackId, gymId, "2026-11-10T17:00:00.000Z", { remaining: 4, added: 6 });
    count(snackId, gymId, "2026-11-20T17:00:00.000Z", {
      remaining: 7,
      added: 3,
      removed: 2,
      removedReason: "expired",
    });
    count(comboId, laundromatId, "2026-10-30T17:00:00.000Z", {
      productId: chipsId,
      remaining: 0,
      added: 10,
    });
    count(comboId, laundromatId, "2026-11-15T17:00:00.000Z", {
      productId: chipsId,
      remaining: 1,
      added: 9,
    });

    const output = await run(NOVEMBER);
    const sheet = await pnlService.sheet(ORG, NOVEMBER_INSTANTS);

    expect(output.data.totals).toEqual(sheet.totals);
    expect(output.data.coverage).toEqual(sheet.coverage);
    expect(output.data.from).toBe(NOVEMBER_INSTANTS.from);
    expect(output.data.to).toBe(NOVEMBER_INSTANTS.to);
    expect(sheet.totals.revenueCents).toBeGreaterThan(0);
    expect(output.text).toContain(`Revenue:      $${(sheet.totals.revenueCents / 100).toFixed(2)}`);

    const locationTotals = (output.data.locations as { totals: unknown }[]).map(
      (location) => location.totals,
    );
    expect(locationTotals).toEqual(sheet.locations.map((location) => location.totals));
  });

  it("reports a machine with no measured interval as not measured, never as sold 0", async () => {
    const snackId = seedMachine("Snack", gymId);
    const newId = seedMachine("New Drink", gymId);
    count(snackId, gymId, "2026-10-30T17:00:00.000Z", { remaining: 0, added: 10 });
    count(snackId, gymId, "2026-11-10T17:00:00.000Z", { remaining: 4, added: 6 });
    count(newId, gymId, "2026-11-12T17:00:00.000Z", { remaining: 0, added: 10 });

    const output = await run(NOVEMBER);

    expect(output.text).toContain(
      "New Drink at Riverside Gym: not measured (1 first count). Its sales are unknown, not zero.",
    );
    expect(output.text).not.toContain("New Drink at Riverside Gym: sold 0");
    expect(output.text).toContain("Revenue and COGS are floors, not totals");
    expect(output.data.omittedMachines).toEqual([
      expect.objectContaining({ machineName: "New Drink", coverage: expect.objectContaining({ measured: 0 }) }),
    ]);
  });

  it("says sold 0 for a machine that was measured and sold nothing", async () => {
    const quietId = seedMachine("Quiet Snack", laundromatId);
    count(quietId, laundromatId, "2026-10-30T17:00:00.000Z", { remaining: 10, added: 0 });
    count(quietId, laundromatId, "2026-11-10T17:00:00.000Z", { remaining: 10, added: 0 });

    const output = await run(NOVEMBER);

    expect(output.text).toContain("Quiet Snack at Oak St Laundromat: sold 0 (1 measured).");
    expect(output.text).not.toContain("not measured");
  });

  it("says there is no data, not zero sales, for a range with no visits", async () => {
    const snackId = seedMachine("Snack", gymId);
    count(snackId, gymId, "2026-10-30T17:00:00.000Z", { remaining: 0, added: 10 });

    const output = await run(NOVEMBER);

    expect(output.text).toBe(
      "Moyers Vending, 2026-11-01 to 2026-11-30: no machine was visited in this window, so there is nothing to report. That is no data, not zero sales.",
    );
    expect(output.data.locations).toEqual([]);
    expect(output.data.omittedMachines).toEqual([]);
  });

  it("says COGS is unknown, not zero, when a sold product has no purchase history", async () => {
    purchases.rows = [];
    const snackId = seedMachine("Snack", gymId);
    count(snackId, gymId, "2026-10-30T17:00:00.000Z", { remaining: 0, added: 10 });
    count(snackId, gymId, "2026-11-10T17:00:00.000Z", { remaining: 4, added: 6 });

    const output = await run(NOVEMBER);

    expect(output.text).toContain("COGS:         unknown");
    expect(output.text).toContain("COGS is unknown, not zero");
  });

  it("rejects a range that ends before it starts", async () => {
    await expect(run({ from: "2026-11-30", to: "2026-11-01" })).rejects.toThrow(AgentToolError);
  });
});
