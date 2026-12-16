import { describe, expect, it } from "bun:test";
import type { ApiPackRate, ApiProductPerformance } from "../../apiTypes.ts";
import {
  buildCategoryFilterGroups,
  buildCategoryPerformance,
  isCategoryFilterOffered,
  machineIdsVisitedIn,
  marginOf,
  packsHolding,
  productsMatching,
  totalsOf,
} from "./performanceView.ts";

const SODA = { id: "soda", name: "Soda", group: "drinks" as const };
const CANDY = { id: "candy", name: "Candy", group: "snacks" as const };

const product = (
  productId: string,
  category: ApiProductPerformance["category"],
  over: Partial<ApiProductPerformance> = {},
): ApiProductPerformance => ({
  productId,
  productName: productId,
  category,
  units: 10,
  revenueCents: 2000,
  cogsCents: 800,
  grossProfitCents: 1200,
  perDay: 1,
  machineCount: 1,
  ...over,
});

const COKE = product("Coke", SODA);
const PEPSI = product("Pepsi", SODA, { units: 4, revenueCents: 800, cogsCents: null, grossProfitCents: null });
const REESES = product("Reese's", CANDY, { units: 6 });
const MYSTERY = product("Mystery", null, { units: 1 });

describe("category filter", () => {
  it("offers only groups and categories with units sold, uncategorized under other", () => {
    expect(buildCategoryFilterGroups([COKE, REESES, MYSTERY])).toEqual([
      { group: "drinks", categories: [{ id: "soda", name: "Soda" }] },
      { group: "snacks", categories: [{ id: "candy", name: "Candy" }] },
      { group: "other", categories: [{ id: "uncategorized", name: "Uncategorized" }] },
    ]);
  });

  it("matches a whole group or one category", () => {
    const all = [COKE, PEPSI, REESES, MYSTERY];

    expect(productsMatching(all, "group:drinks")).toEqual([COKE, PEPSI]);
    expect(productsMatching(all, "category:candy")).toEqual([REESES]);
    expect(productsMatching(all, "category:uncategorized")).toEqual([MYSTERY]);
    expect(productsMatching(all, "all")).toEqual(all);
  });
});

describe("totalsOf", () => {
  it("adds up units and revenue, and leaves COGS unknown if any product's is", () => {
    expect(totalsOf([COKE, PEPSI])).toEqual({
      units: 14,
      revenueCents: 2800,
      cogsCents: null,
      grossProfitCents: null,
    });
    expect(totalsOf([COKE, REESES])).toEqual({
      units: 16,
      revenueCents: 4000,
      cogsCents: 1600,
      grossProfitCents: 2400,
    });
  });
});

describe("buildCategoryPerformance", () => {
  it("totals units, revenue and profit by category, best seller first", () => {
    expect(buildCategoryPerformance([REESES, COKE])).toEqual([
      { id: "soda", name: "Soda", units: 10, revenueCents: 2000, grossProfitCents: 1200 },
      { id: "candy", name: "Candy", units: 6, revenueCents: 2000, grossProfitCents: 1200 },
    ]);
  });

  it("leaves a category's profit unknown when one of its products has no cost", () => {
    expect(buildCategoryPerformance([COKE, PEPSI])).toEqual([
      { id: "soda", name: "Soda", units: 14, revenueCents: 2800, grossProfitCents: null },
    ]);
  });
});

describe("packsHolding", () => {
  it("keeps the packs that hold a product shown", () => {
    const pack = (packId: string, productIds: string[]): ApiPackRate => ({
      packId,
      packName: packId,
      boxesPer30Days: 1,
      productIds,
      fastest: null,
      slowest: null,
      isRecentlyBought: false,
    });

    expect(
      packsHolding([pack("Coke 35", ["Coke"]), pack("Candy box", ["Reese's", "Twix"])], [REESES]),
    ).toEqual([pack("Candy box", ["Reese's", "Twix"])]);
  });
});

describe("marginOf", () => {
  it("is unknown without a profit or a sale", () => {
    expect(marginOf({ revenueCents: 2000, grossProfitCents: 1200 })).toBe(0.6);
    expect(marginOf({ revenueCents: 2000, grossProfitCents: null })).toBeNull();
    expect(marginOf({ revenueCents: 0, grossProfitCents: 0 })).toBeNull();
  });
});

describe("isCategoryFilterOffered", () => {
  const groups = buildCategoryFilterGroups([COKE]);

  it("offers all, and the groups and categories that sold", () => {
    expect(isCategoryFilterOffered("all", groups)).toBe(true);
    expect(isCategoryFilterOffered("group:drinks", groups)).toBe(true);
    expect(isCategoryFilterOffered("category:soda", groups)).toBe(true);
  });

  it("doesn't offer a category with nothing sold in the report", () => {
    expect(isCategoryFilterOffered("category:candy", groups)).toBe(false);
    expect(isCategoryFilterOffered("group:snacks", groups)).toBe(false);
  });
});

describe("machineIdsVisitedIn", () => {
  it("drops a selected machine with no visit in the period", () => {
    expect(machineIdsVisitedIn(["a", "b"], [{ machineId: "b" }, { machineId: "c" }])).toEqual(["b"]);
  });
});
