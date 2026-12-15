import { describe, expect, it } from "bun:test";
import { buildCostBasis, buildPnlTotals, type CostBasisLine } from "@zenvend/domain";
import type { AgentIdentity } from "../../services/AuthService/AuthService.ts";
import type { MachinePnl } from "../../services/PnlService/PnlService.ts";
import { buildPeriodPnl } from "../../services/PnlService/periodPnl.ts";
import { coverageOf } from "../../services/PnlService/pnlCoverage.ts";
import type { Visit, VisitLine } from "../../services/VisitService/VisitService.ts";
import { buildAgentScope } from "./index.ts";
import { machinePnl } from "./machinePnl.ts";
import {
  buildTestAgentServices,
  testLocation,
  testMachine,
  testProduct,
} from "./testAgentServices.ts";

const identity: AgentIdentity = {
  userId: "user_1",
  clientId: "client_1",
  scopes: ["profile"],
  audiences: ["https://api.zenvend.test/mcp"],
  orgId: null,
  memberships: [
    { orgId: "org_1", orgName: "Moyers Vending", orgSlug: null, orgRole: "org:admin" },
  ],
};

const line = (over: Partial<VisitLine> & Pick<VisitLine, "slotCode" | "productId">): VisitLine => ({
  remaining: 10,
  added: 0,
  removed: 0,
  removedReason: null,
  priceCents: 150,
  par: 10,
  bestBy: null,
  ...over,
});

const visitOn = (day: string, lines: VisitLine[]): Visit => ({
  id: `visit_${day}`,
  machineId: "machine_1",
  locationId: "location_1",
  planogramId: null,
  countedAt: `${day}T15:00:00.000Z`,
  recordedByUserId: "user_1",
  lines,
  notes: null,
  clientRequestId: `req_${day}`,
  createdAt: `${day}T15:00:00.000Z`,
  updatedAt: `${day}T15:00:00.000Z`,
});

/** Each sold unit refilled on the spot, so every slot walks away at 10. */
const refilled = (slotCode: string, productId: string, sold: number, priceCents = 150): VisitLine =>
  line({ slotCode, productId, remaining: 10 - sold, added: sold, priceCents });

const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };

/** Runs visits through the real period engine, as `PnlService.byMachine` does. */
const pnlFrom = (visits: Visit[], costLines: CostBasisLine[]): MachinePnl => {
  const { rows, anomalies } = buildPeriodPnl({
    visits,
    range: NOVEMBER,
    costBasis: buildCostBasis(costLines),
  });
  return {
    machineId: "machine_1",
    ...NOVEMBER,
    rows,
    totals: buildPnlTotals(rows),
    coverage: coverageOf(rows.intervals),
    anomalies,
  };
};

const costOf = (productId: string, unitCents: number): CostBasisLine => ({
  productId,
  units: 100,
  totalCostCents: unitCents * 100,
});

const run = async (pnl: MachinePnl, world: { visits?: Visit[]; products: ReturnType<typeof testProduct>[] }) => {
  const services = buildTestAgentServices({
    machines: [testMachine({ name: "Drink Machine" })],
    locations: [testLocation({ name: "Prographics" })],
    products: world.products,
    visits: world.visits ?? [],
    pnl,
  });
  const scope = buildAgentScope(identity, services, {});
  return machinePnl.execute({ machine: "machine_1", ...NOVEMBER }, scope);
};

/**
 * Prographics Drink in November 2026: first visit ever on Nov 1, A6 skipped on
 * Nov 15, and four of the seven products sold nothing.
 */
const drinkSales: Record<string, [string, number[], number?]> = {
  A1: ["coke", [3, 2, 2]],
  A2: ["coke", [2, 1, 2]],
  A3: ["diet", [0, 0, 0]],
  A4: ["sprite", [0, 0, 0]],
  A5: ["drpepper", [0, 1, 1]],
  A6: ["dasani", [0, 0, 0]],
  A7: ["dasani", [0, 0, 0]],
  A8: ["punch", [1, 1, 1], 200],
  A9: ["blue", [0, 0, 0], 200],
};

const drinkVisit = (day: string, week: number | null, { skip = [] as string[] } = {}): Visit =>
  visitOn(
    day,
    Object.entries(drinkSales)
      .filter(([slotCode]) => !skip.includes(slotCode))
      .map(([slotCode, [productId, sold, priceCents]]) =>
        refilled(slotCode, productId, week === null ? 0 : (sold[week] ?? 0), priceCents),
      ),
  );

const drinkProducts = [
  testProduct({ id: "coke", name: "Coke" }),
  testProduct({ id: "diet", name: "Diet Coke" }),
  testProduct({ id: "sprite", name: "Sprite" }),
  testProduct({ id: "drpepper", name: "Dr Pepper" }),
  testProduct({ id: "dasani", name: "Dasani" }),
  testProduct({ id: "punch", name: "Gatorade Fruit Punch" }),
  testProduct({ id: "blue", name: "Gatorade Cool Blue" }),
];

const prographicsDrink = () =>
  pnlFrom(
    [
      drinkVisit("2026-11-01", null),
      drinkVisit("2026-11-08", 0),
      drinkVisit("2026-11-15", 1, { skip: ["A6"] }),
      drinkVisit("2026-11-22", 2),
    ],
    [
      costOf("coke", 56),
      costOf("diet", 56),
      costOf("sprite", 56),
      costOf("drpepper", 56),
      costOf("dasani", 30),
      costOf("punch", 90),
      costOf("blue", 90),
    ],
  );

/**
 * Green Horizons Snack: measured from an October baseline, B2 counted one more
 * than it was left at, and F2 pulled three times with no reason recorded.
 */
const snackVisits = [
  visitOn("2026-10-29", [
    line({ slotCode: "A1", productId: "doritos" }),
    line({ slotCode: "B2", productId: "cheezit" }),
    line({ slotCode: "F2", productId: "sunchips" }),
  ]),
  visitOn("2026-11-05", [
    refilled("A1", "doritos", 4),
    refilled("B2", "cheezit", 2),
    line({ slotCode: "F2", productId: "sunchips", remaining: 8, removed: 1, added: 3 }),
  ]),
  visitOn("2026-11-12", [
    refilled("A1", "doritos", 5),
    line({ slotCode: "B2", productId: "cheezit", remaining: 2, added: 6 }),
    line({ slotCode: "F2", productId: "sunchips", remaining: 9, removed: 2, added: 3 }),
  ]),
  visitOn("2026-11-19", [
    refilled("A1", "doritos", 5),
    line({ slotCode: "B2", productId: "cheezit", remaining: 9, added: 1 }),
    line({ slotCode: "F2", productId: "sunchips", remaining: 8, removed: 2, added: 4 }),
  ]),
];

const snackProducts = [
  testProduct({ id: "doritos", name: "Doritos Nacho" }),
  testProduct({ id: "cheezit", name: "Cheez-It" }),
  testProduct({ id: "sunchips", name: "Sun Chips" }),
];

const greenHorizonsSnack = () =>
  pnlFrom(snackVisits, [costOf("doritos", 60), costOf("cheezit", 45), costOf("sunchips", 50)]);

describe("machine_pnl coverage", () => {
  it("tells a machine's measured zero sales apart from its first counts and skips", async () => {
    const output = await run(prographicsDrink(), { products: drinkProducts });

    expect(output.text).toBe(
      [
        "Drink Machine at Prographics, 2026-11-01 to 2026-11-30:",
        "  Revenue:      $27.00",
        "  COGS:         $10.54",
        "  Gross profit: $16.46",
        "  Write-offs:   $0.00 (0 units)",
        "  Net profit:   $16.46",
        "  Units sold:   17",
        "  Measured:     25 of 36 slot-intervals (10 first counts, 1 skipped slot)",
        "",
        "By product:",
        "  Coke: 12 units, $18.00 revenue, $6.72 cost (6 measured, 2 not measured)",
        "  Gatorade Fruit Punch: 3 units, $6.00 revenue, $2.70 cost (3 measured, 1 not measured)",
        "  Dr Pepper: 2 units, $3.00 revenue, $1.12 cost (3 measured, 1 not measured)",
        "  Dasani: sold 0 (4 measured, 4 not measured)",
        "  Diet Coke: sold 0 (3 measured, 1 not measured)",
        "  Gatorade Cool Blue: sold 0 (3 measured, 1 not measured)",
        "  Sprite: sold 0 (3 measured, 1 not measured)",
        "",
        "What this does not know:",
        "  - Revenue is a floor, not a total: 11 of 36 slot-intervals have no sold figure.",
        "    - 10 first counts, with nothing earlier to measure from: 9 on 2026-11-01 (every slot counted that day), 1 on 2026-11-22 (A6).",
        "    - A6 Dasani skipped on 1 visit (2026-11-15).",
      ].join("\n"),
    );
  });

  it("reports the same coverage as values", async () => {
    const output = await run(prographicsDrink(), { products: drinkProducts });

    expect(output.data.coverage).toEqual({
      slotIntervals: 36,
      measured: 25,
      notMeasured: { firstCount: 10, slotNotCounted: 1, productChanged: 0 },
    });
    expect(output.data.products).toContainEqual({
      productId: "dasani",
      productName: "Dasani",
      unitsSold: 0,
      revenueCents: 0,
      cogsCents: 0,
      measuredIntervals: 4,
      unmeasuredIntervals: 4,
      firstCountIntervals: 3,
    });
  });

  it("drops the floor caveat when every slot-interval was measured", async () => {
    const output = await run(
      pnlFrom(
        [
          visitOn("2026-10-29", [line({ slotCode: "A1", productId: "coke" })]),
          visitOn("2026-11-05", [refilled("A1", "coke", 0)]),
        ],
        [costOf("coke", 56)],
      ),
      { products: drinkProducts },
    );

    expect(output.text).toContain("  Measured:     all 1 slot-interval\n");
    expect(output.text).toContain("  Coke: sold 0 (1 measured)");
    expect(output.text).not.toContain("a floor");
    expect(output.text).not.toContain("What this does not know");
  });

  it("calls a product with no measured interval not measured", async () => {
    const output = await run(
      pnlFrom([visitOn("2026-11-05", [refilled("A1", "coke", 0)])], [costOf("coke", 56)]),
      { products: drinkProducts },
    );

    expect(output.text).toContain("  Coke: not measured (1 first count)");
    expect(output.text).toContain("  Measured:     0 of 1 slot-interval (1 first count)");
  });

  it("summarises a new machine's first counts in one line instead of listing each slot", async () => {
    const slotCodes = Array.from({ length: 60 }, (_, index) => `S${index + 1}`);
    const output = await run(
      pnlFrom(
        [visitOn("2026-11-12", slotCodes.map((slotCode) => line({ slotCode, productId: "coke" })))],
        [costOf("coke", 56)],
      ),
      { products: drinkProducts },
    );

    expect(output.text).toContain(
      "    - 60 first counts, with nothing earlier to measure from: 60 on 2026-11-12 (every slot counted that day).",
    );
    expect(output.text).not.toContain("S17");
    expect(output.text).not.toContain("Data quality");
  });

  it("lists the slots of a partial first-count day, eight at most", async () => {
    const before = Array.from({ length: 10 }, (_, index) => `S${index + 1}`);
    const output = await run(
      pnlFrom(
        [
          visitOn("2026-10-29", [line({ slotCode: "A1", productId: "coke" })]),
          visitOn("2026-11-12", [
            refilled("A1", "coke", 1),
            ...before.map((slotCode) => line({ slotCode, productId: "coke" })),
          ]),
        ],
        [costOf("coke", 56)],
      ),
      { products: drinkProducts },
    );

    expect(output.text).toContain(
      "10 on 2026-11-12 (S1, S2, S3, S4, S5, S6, S7, S8 +2 more)",
    );
  });

  it("shows how many first counts a mixed slot holds, so the slots add up to the count", async () => {
    const output = await run(
      pnlFrom(
        [
          visitOn("2026-10-29", [line({ slotCode: "A1", productId: "coke" })]),
          visitOn("2026-11-14", [
            refilled("A1", "coke", 1),
            line({ slotCode: "111", productId: "coke" }),
            line({ slotCode: "111", productId: "sprite" }),
            line({ slotCode: "124", productId: "coke" }),
          ]),
        ],
        [costOf("coke", 56), costOf("sprite", 56)],
      ),
      { products: drinkProducts },
    );

    expect(output.text).toContain("3 on 2026-11-14 (111 ×2, 124)");
  });

  // Kisco's first visit was the evening of Nov 12, already Nov 13 in UTC.
  it("dates first counts by the business's day", async () => {
    const output = await run(
      pnlFrom(
        [
          {
            ...visitOn("2026-11-12", [line({ slotCode: "A1", productId: "coke" })]),
            countedAt: "2026-11-13T02:00:00.000Z",
          },
        ],
        [costOf("coke", 56)],
      ),
      { products: drinkProducts },
    );

    expect(output.text).toContain("1 on 2026-11-12 (every slot counted that day)");
  });

  it("groups a slot skipped on several visits into one line with its dates", async () => {
    const output = await run(
      pnlFrom(
        [
          visitOn("2026-10-29", [line({ slotCode: "A1", productId: "coke" }), line({ slotCode: "E9", productId: "dasani" })]),
          visitOn("2026-11-05", [refilled("A1", "coke", 1)]),
          visitOn("2026-11-12", [refilled("A1", "coke", 1), line({ slotCode: "E9", productId: "dasani" })]),
          visitOn("2026-11-19", [refilled("A1", "coke", 1)]),
          visitOn("2026-11-26", [refilled("A1", "coke", 1), line({ slotCode: "E9", productId: "dasani" })]),
          visitOn("2026-11-28", [refilled("A1", "coke", 1)]),
        ],
        [costOf("coke", 56), costOf("dasani", 30)],
      ),
      { products: drinkProducts },
    );

    expect(output.text).toContain(
      "    - E9 Dasani skipped on 3 visits (2026-11-05, 2026-11-19, 2026-11-28).",
    );
    expect(output.text.match(/E9 Dasani skipped/g)).toHaveLength(1);
  });
});

describe("machine_pnl header", () => {
  it("shows the days the caller asked for, not the instants they became", async () => {
    // What PnlService echoes back since the range became whole local days.
    const pnl = {
      ...prographicsDrink(),
      from: "2026-11-01T07:00:00.000Z",
      to: "2026-12-01T07:59:59.999Z",
    };

    const output = await run(pnl, { products: drinkProducts });

    expect(output.text).toStartWith("Drink Machine at Prographics, 2026-11-01 to 2026-11-30:");
    expect(output.text).not.toContain("T07:00");
  });
});

describe("machine_pnl data quality", () => {
  // No visits in the world: the counts must come from the P&L, not a second read.
  it("names the visits and counts behind a negative sold figure", async () => {
    const output = await run(greenHorizonsSnack(), { products: snackProducts });

    expect(output.text).toContain(
      "  - B2 Cheez-It sold -1 from 2026-11-12 to 2026-11-19: left at 8 on 2026-11-12 (found 2, added 6), found 9 on 2026-11-19. Stock was added outside a visit, or one of those counts is wrong.",
    );
    expect(output.data.dataQuality).toContainEqual(
      expect.objectContaining({
        kind: "negative-sold",
        slotCode: "B2",
        productName: "Cheez-It",
        units: -1,
        from: "2026-11-12T15:00:00.000Z",
        to: "2026-11-19T15:00:00.000Z",
        opening: { found: 2, removed: 0, added: 6, leftAt: 8 },
        closingFound: 9,
      }),
    );
  });

  it("groups removals with no reason into one line per slot, after the floor caveat order", async () => {
    const output = await run(greenHorizonsSnack(), {
      products: snackProducts,
      visits: snackVisits,
    });

    expect(output.text).toContain(
      "  - F2 Sun Chips: units pulled with no reason recorded on 3 visits (2026-11-05, 2026-11-12, 2026-11-19), 5 units in all.",
    );
    expect(output.text).toContain("  Measured:     all 9 slot-intervals\n");
    expect(output.text).toContain(
      "What this does not know:\n  - 3 removals have no reason recorded, so they count as neither a write-off nor a transfer.",
    );
  });

  it("puts the floor caveat before removals with no reason", async () => {
    const output = await run(
      pnlFrom(
        [
          visitOn("2026-11-05", [line({ slotCode: "F2", productId: "sunchips", remaining: 8, removed: 1, added: 3 })]),
        ],
        [costOf("sunchips", 50)],
      ),
      { products: snackProducts },
    );

    const floor = output.text.indexOf("Revenue is a floor");
    const removals = output.text.indexOf("have no reason recorded");
    expect(floor).toBeGreaterThan(-1);
    expect(removals).toBeGreaterThan(floor);
  });

  it("names every product with an unknown cost on one line", async () => {
    const output = await run(
      pnlFrom(
        [
          visitOn("2026-10-29", [line({ slotCode: "A1", productId: "cheezit" }), line({ slotCode: "A2", productId: "sunchips" })]),
          visitOn("2026-11-05", [refilled("A1", "cheezit", 1), refilled("A2", "sunchips", 2)]),
        ],
        [],
      ),
      { products: snackProducts },
    );

    expect(output.text).toContain(
      "  - 2 products have no purchase history, so their cost is unknown: Cheez-It, Sun Chips.",
    );
    expect(output.text).toContain("COGS is unknown, not zero: 2 slot-intervals on products");
  });

  it("names the product whose cost is unknown, once", async () => {
    const output = await run(
      pnlFrom(
        [
          visitOn("2026-10-29", [line({ slotCode: "A1", productId: "cheezit" }), line({ slotCode: "A2", productId: "cheezit" })]),
          visitOn("2026-11-05", [refilled("A1", "cheezit", 1), refilled("A2", "cheezit", 2)]),
        ],
        [],
      ),
      { products: snackProducts },
    );

    expect(output.text).toContain(
      "  - Cheez-It has no purchase history, so its cost is unknown.",
    );
    expect(output.text.match(/no purchase history, so its cost/g)).toHaveLength(1);
  });
});
