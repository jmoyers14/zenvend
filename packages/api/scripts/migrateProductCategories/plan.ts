/**
 * The pure half of migrateProductCategories: from a mapping and what the
 * database holds, every category to create or regroup and every product to
 * move. Kept free of Mongo so the rules are testable.
 */
import { CATEGORY_GROUPS, type CategoryGroup } from "@zenvend/platform";

/** The approved cleanup for one business, as committed JSON. */
export interface CategoryMapping {
  orgId: string;
  /** The target list. */
  categories: { name: string; group: CategoryGroup }[];
  /** Old free-text category → target name. Matched ignoring case and surrounding whitespace. */
  byCategory: Record<string, string>;
  /** Product id → target name, for products their old category can't place. */
  byProduct?: Record<string, string>;
}

export interface ExistingCategory {
  id: string;
  name: string;
  group: CategoryGroup;
}

export interface ProductRow {
  id: string;
  name: string;
  /** The free-text category the product was written with, if any. */
  legacyCategory: string | null;
  /** Set once the product refers to a Category. */
  categoryId: string | null;
}

export interface CategoryChange {
  name: string;
  group: CategoryGroup;
  /** Null when the category is new. */
  previous: { name: string; group: CategoryGroup } | null;
}

export interface ProductMove {
  productId: string;
  productName: string;
  from: string;
  to: string;
}

export interface CategoryPlan {
  categoryChanges: CategoryChange[];
  /** Categories not in the target list; their products move first. */
  categoryRemovals: ExistingCategory[];
  productMoves: ProductMove[];
  unchangedCount: number;
  /** Anything that stops the plan being applied. */
  problems: string[];
}

export const categoryKeyFor = (name: string): string => name.trim().toLowerCase();

/**
 * A product whose category is on the target list keeps it unless `byProduct`
 * names it: its old free-text category may be stale, so re-running the
 * migration never undoes a change made in the app. A category off the list
 * (created by a save before the migration ran) is mapped through
 * `byCategory` like a free-text name, then removed.
 */
export const buildCategoryPlan = (
  mapping: CategoryMapping,
  existing: readonly ExistingCategory[],
  products: readonly ProductRow[],
): CategoryPlan => {
  const problems: string[] = [];
  const targetByKey = new Map<string, { name: string; group: CategoryGroup }>();
  for (const category of mapping.categories) {
    // The script writes past Mongoose, so nothing else checks the JSON's groups.
    if (!CATEGORY_GROUPS.includes(category.group)) {
      problems.push(`Category "${category.name}" has group "${category.group}"; use one of ${CATEGORY_GROUPS.join(", ")}`);
    }
    const key = categoryKeyFor(category.name);
    if (targetByKey.has(key)) {
      problems.push(`Category "${category.name}" is listed twice`);
    }
    targetByKey.set(key, { name: category.name.trim(), group: category.group });
  }
  const targetNameFor = (name: string, source: string): string | null => {
    const target = targetByKey.get(categoryKeyFor(name));
    if (!target) {
      problems.push(`${source} maps to "${name}", which isn't in categories`);
      return null;
    }
    return target.name;
  };

  const byCategory = new Map<string, string | null>();
  for (const [oldName, newName] of Object.entries(mapping.byCategory)) {
    byCategory.set(categoryKeyFor(oldName), targetNameFor(newName, `byCategory "${oldName}"`));
  }
  const byProduct = new Map<string, string | null>();
  for (const [productId, newName] of Object.entries(mapping.byProduct ?? {})) {
    byProduct.set(productId, targetNameFor(newName, `byProduct ${productId}`));
  }
  const knownProductIds = new Set(products.map((product) => product.id));
  for (const productId of byProduct.keys()) {
    if (!knownProductIds.has(productId)) {
      problems.push(`byProduct ${productId} is not a product in ${mapping.orgId}`);
    }
  }

  const existingByKey = new Map(existing.map((category) => [categoryKeyFor(category.name), category]));
  const categoryChanges: CategoryChange[] = [];
  for (const target of targetByKey.values()) {
    const current = existingByKey.get(categoryKeyFor(target.name));
    if (current?.name === target.name && current.group === target.group) {
      continue;
    }
    categoryChanges.push({
      ...target,
      previous: current ? { name: current.name, group: current.group } : null,
    });
  }
  const categoryRemovals = existing.filter((category) => !targetByKey.has(categoryKeyFor(category.name)));

  const existingNameById = new Map(existing.map((category) => [category.id, category.name]));
  const productMoves: ProductMove[] = [];
  let unchangedCount = 0;
  for (const product of products) {
    const currentName = product.categoryId ? (existingNameById.get(product.categoryId) ?? null) : null;
    const from = currentName ?? product.legacyCategory ?? "(none)";
    const to = targetFor(product, currentName, { targetByKey, byCategory, byProduct });
    if (to === undefined) {
      problems.push(`${product.name} (${product.id}): no mapping for "${from}"`);
      continue;
    }
    if (to === null) {
      continue;
    }
    if (currentName !== null && categoryKeyFor(currentName) === categoryKeyFor(to)) {
      unchangedCount += 1;
      continue;
    }
    productMoves.push({ productId: product.id, productName: product.name, from, to });
  }

  return { categoryChanges, categoryRemovals, productMoves, unchangedCount, problems };
};

/** The target name; null when the mapping entry is itself a problem; undefined when unmapped. */
const targetFor = (
  product: ProductRow,
  currentName: string | null,
  mappings: {
    targetByKey: Map<string, { name: string }>;
    byCategory: Map<string, string | null>;
    byProduct: Map<string, string | null>;
  },
): string | null | undefined => {
  if (mappings.byProduct.has(product.id)) {
    return mappings.byProduct.get(product.id);
  }
  const name = currentName ?? product.legacyCategory;
  if (name === null) {
    return undefined;
  }
  const key = categoryKeyFor(name);
  if (currentName !== null && mappings.targetByKey.has(key)) {
    return mappings.targetByKey.get(key)!.name;
  }
  return mappings.byCategory.get(key);
};
