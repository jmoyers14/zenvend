import { describe, expect, it } from "bun:test";
import { buildCategoryPlan, type CategoryMapping, type ProductRow } from "./plan.ts";

const mapping: CategoryMapping = {
  orgId: "org_1",
  categories: [
    { name: "Soda", group: "drinks" },
    { name: "Cookies & crackers", group: "snacks" },
    { name: "Chips", group: "snacks" },
  ],
  byCategory: { soda: "Soda", cookies: "Cookies & crackers", chips: "Chips", "4": "Chips" },
};

const product = (over: Partial<ProductRow> & Pick<ProductRow, "id">): ProductRow => ({
  name: over.id,
  legacyCategory: null,
  categoryId: null,
  ...over,
});

describe("buildCategoryPlan", () => {
  it("maps each old category ignoring case and surrounding whitespace", () => {
    const plan = buildCategoryPlan(mapping, [], [
      product({ id: "p1", legacyCategory: "Cookies" }),
      product({ id: "p2", legacyCategory: "cookies " }),
      product({ id: "p3", legacyCategory: "4" }),
    ]);

    expect(plan.problems).toEqual([]);
    expect(plan.productMoves.map((move) => [move.productId, move.from, move.to])).toEqual([
      ["p1", "Cookies", "Cookies & crackers"],
      ["p2", "cookies ", "Cookies & crackers"],
      ["p3", "4", "Chips"],
    ]);
  });

  it("moves a product by id ahead of its old category", () => {
    const plan = buildCategoryPlan(
      { ...mapping, byProduct: { p_oreo: "Cookies & crackers" } },
      [],
      [product({ id: "p_oreo", legacyCategory: "chips" })],
    );

    expect(plan.productMoves[0]?.to).toBe("Cookies & crackers");
  });

  it("creates the categories that don't exist and regroups the ones in the wrong group", () => {
    const plan = buildCategoryPlan(
      mapping,
      [
        { id: "c1", name: "soda", group: "other" },
        { id: "c2", name: "Chips", group: "snacks" },
      ],
      [],
    );

    expect(plan.categoryChanges).toEqual([
      { name: "Soda", group: "drinks", previousGroup: "other" },
      { name: "Cookies & crackers", group: "snacks", previousGroup: null },
    ]);
  });

  it("leaves a product that already has a category where it is on a re-run", () => {
    const plan = buildCategoryPlan(
      mapping,
      [{ id: "c_soda", name: "Soda", group: "drinks" }],
      [product({ id: "p1", legacyCategory: "chips", categoryId: "c_soda" })],
    );

    expect(plan.productMoves).toEqual([]);
    expect(plan.unchangedCount).toBe(1);
  });

  it("reports an old category with no mapping instead of guessing", () => {
    const plan = buildCategoryPlan(mapping, [], [product({ id: "p1", name: "Trident", legacyCategory: "gum" })]);

    expect(plan.problems).toEqual(['Trident (p1): no mapping for "gum"']);
    expect(plan.productMoves).toEqual([]);
  });

  it("reports a target missing from the list and a product id the org doesn't have", () => {
    const plan = buildCategoryPlan(
      { ...mapping, byCategory: { soda: "Sodas" }, byProduct: { p_gone: "Soda" } },
      [],
      [],
    );

    expect(plan.problems).toEqual([
      'byCategory "soda" maps to "Sodas", which isn\'t in categories',
      "byProduct p_gone is not a product in org_1",
    ]);
  });
});
