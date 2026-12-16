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

  it("creates the categories that don't exist and renames or regroups the ones that differ", () => {
    const plan = buildCategoryPlan(
      mapping,
      [
        { id: "c1", name: "soda", group: "other" },
        { id: "c2", name: "Chips", group: "snacks" },
      ],
      [],
    );

    expect(plan.categoryChanges).toEqual([
      { name: "Soda", group: "drinks", previous: { name: "soda", group: "other" } },
      { name: "Cookies & crackers", group: "snacks", previous: null },
    ]);
    expect(plan.categoryRemovals).toEqual([]);
  });

  it("maps a product off a category that isn't on the list, and removes that category", () => {
    const off = { id: "c_4", name: "4", group: "other" as const };
    const plan = buildCategoryPlan(mapping, [off], [product({ id: "p1", legacyCategory: "4", categoryId: "c_4" })]);

    expect(plan.problems).toEqual([]);
    expect(plan.productMoves.map((move) => [move.productId, move.from, move.to])).toEqual([["p1", "4", "Chips"]]);
    expect(plan.categoryRemovals).toEqual([off]);
  });

  it("reports a product on an off-list category the mapping doesn't cover", () => {
    const plan = buildCategoryPlan(
      mapping,
      [{ id: "c_gum", name: "gum", group: "other" }],
      [product({ id: "p1", name: "Trident", categoryId: "c_gum" })],
    );

    expect(plan.problems).toEqual(['Trident (p1): no mapping for "gum"']);
  });

  it("keeps a product on a listed category that only differs in case, which is renamed in place", () => {
    const plan = buildCategoryPlan(
      mapping,
      [{ id: "c_soda", name: "soda", group: "other" }],
      [product({ id: "p1", legacyCategory: "soda", categoryId: "c_soda" })],
    );

    expect(plan.productMoves).toEqual([]);
    expect(plan.unchangedCount).toBe(1);
    expect(plan.categoryChanges[0]?.previous).toEqual({ name: "soda", group: "other" });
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

  it("reports a group that isn't one of the category groups", () => {
    const plan = buildCategoryPlan(
      { ...mapping, categories: [...mapping.categories, { name: "Water", group: "drink" as never }] },
      [],
      [],
    );

    expect(plan.problems).toEqual(['Category "Water" has group "drink"; use one of drinks, snacks, other']);
  });
});
