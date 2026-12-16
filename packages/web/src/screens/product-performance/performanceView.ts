import type { ApiPackRate, ApiProductPerformance, ApiProductPerformanceReport } from "../../apiTypes.ts";

type CategoryGroup = NonNullable<ApiProductPerformance["category"]>["group"];

/** "all", a whole group ("group:drinks") or one category ("category:<id>"). */
export type CategoryFilter = "all" | `group:${CategoryGroup}` | `category:${string}`;

const UNCATEGORIZED_ID = "uncategorized";
const UNCATEGORIZED_NAME = "Uncategorized";
const GROUP_ORDER: CategoryGroup[] = ["drinks", "snacks", "other"];

export interface CategoryFilterGroup {
  group: CategoryGroup;
  categories: { id: string; name: string }[];
}

const categoryIdOf = (product: ApiProductPerformance): string =>
  product.category?.id ?? UNCATEGORIZED_ID;

const groupOf = (product: ApiProductPerformance): CategoryGroup => product.category?.group ?? "other";

/** The groups and categories with units sold, for the filter chips. */
export const buildCategoryFilterGroups = (
  products: readonly ApiProductPerformance[],
): CategoryFilterGroup[] =>
  GROUP_ORDER.flatMap((group) => {
    const names = new Map<string, string>();
    for (const product of products) {
      if (groupOf(product) === group) {
        names.set(categoryIdOf(product), product.category?.name ?? UNCATEGORIZED_NAME);
      }
    }
    if (names.size === 0) {
      return [];
    }
    const categories = [...names]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [{ group, categories }];
  });

export const productsMatching = (
  products: readonly ApiProductPerformance[],
  filter: CategoryFilter,
): ApiProductPerformance[] => {
  if (filter === "all") {
    return [...products];
  }
  if (filter.startsWith("group:")) {
    return products.filter((product) => `group:${groupOf(product)}` === filter);
  }
  return products.filter((product) => `category:${categoryIdOf(product)}` === filter);
};

/** As the server totals them: one unknown cost makes COGS and profit unknown. */
export const totalsOf = (
  products: readonly ApiProductPerformance[],
): ApiProductPerformanceReport["totals"] => {
  const totals: ApiProductPerformanceReport["totals"] = {
    units: 0,
    revenueCents: 0,
    cogsCents: 0,
    grossProfitCents: 0,
  };
  for (const product of products) {
    totals.units += product.units;
    totals.revenueCents += product.revenueCents;
    totals.cogsCents =
      totals.cogsCents === null || product.cogsCents === null
        ? null
        : totals.cogsCents + product.cogsCents;
  }
  totals.grossProfitCents =
    totals.cogsCents === null ? null : totals.revenueCents - totals.cogsCents;
  return totals;
};

export interface CategoryPerformance {
  id: string;
  name: string;
  units: number;
  revenueCents: number;
  /** Null when any product in the category has no cost basis. */
  grossProfitCents: number | null;
}

/** Best-selling category first. */
export const buildCategoryPerformance = (products: readonly ApiProductPerformance[]): CategoryPerformance[] => {
  const byId = new Map<string, CategoryPerformance>();
  for (const product of products) {
    const id = categoryIdOf(product);
    const current = byId.get(id) ?? {
      id,
      name: product.category?.name ?? UNCATEGORIZED_NAME,
      units: 0,
      revenueCents: 0,
      grossProfitCents: 0,
    };
    current.units += product.units;
    current.revenueCents += product.revenueCents;
    current.grossProfitCents =
      current.grossProfitCents === null || product.grossProfitCents === null
        ? null
        : current.grossProfitCents + product.grossProfitCents;
    byId.set(id, current);
  }
  return [...byId.values()].sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
};

/** Packs holding at least one of the products shown. */
export const packsHolding = (
  packs: readonly ApiPackRate[],
  products: readonly ApiProductPerformance[],
): ApiPackRate[] => {
  const shown = new Set(products.map((product) => product.productId));
  return packs.filter((pack) => pack.productIds.some((productId) => shown.has(productId)));
};

/** Gross profit over revenue. Null when either is unknown or nothing was taken. */
export const marginOf = ({
  revenueCents,
  grossProfitCents,
}: {
  revenueCents: number;
  grossProfitCents: number | null;
}): number | null =>
  grossProfitCents === null || revenueCents <= 0 ? null : grossProfitCents / revenueCents;

/** Whether the filter's chip is on offer, so a filter left over from another
 *  period or machine can be reset instead of showing an empty table. */
export const isCategoryFilterOffered = (
  filter: CategoryFilter,
  groups: readonly CategoryFilterGroup[],
): boolean =>
  filter === "all" ||
  groups.some(
    (group) =>
      filter === `group:${group.group}` ||
      group.categories.some((category) => filter === `category:${category.id}`),
  );

/** The selected machines that still had a visit in the period. */
export const machineIdsVisitedIn = (
  selectedIds: readonly string[],
  machines: readonly { machineId: string }[],
): string[] => {
  const visited = new Set(machines.map((machine) => machine.machineId));
  return selectedIds.filter((machineId) => visited.has(machineId));
};
