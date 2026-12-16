import { buildPnlTotals, type IntervalPnlRow, type PnlRows } from "@zenvend/domain";
import { knownDaysIn, type MachineRate, perDayAcross } from "./salesRate.ts";
import type { ProductSales, SalesCategory, SalesReport } from "./PnlService.ts";

/** One selected machine's priced rows over the window. */
export interface MachineSalesPeriod {
  machineId: string;
  rows: PnlRows;
  /** Products with a slot in the machine's layout at the window's end. */
  carriedProductIds: ReadonlySet<string>;
}

export interface ProductLabel {
  name: string;
  category: SalesCategory | null;
}

const UNKNOWN_PRODUCT_NAME = "Unknown product";

interface MeasuredRow {
  machineId: string;
  isCarrying: boolean;
  row: IntervalPnlRow;
}

const appendTo = <Value>(groups: Map<string, Value[]>, key: string, value: Value): void => {
  const group = groups.get(key);
  if (group === undefined) {
    groups.set(key, [value]);
    return;
  }
  group.push(value);
};

const unitsOf = (row: IntervalPnlRow): number =>
  row.interval.sold.status === "known" ? row.interval.sold.units : 0;

const machineRatesOf = (measured: readonly MeasuredRow[]): MachineRate[] => {
  const byMachine = new Map<string, MeasuredRow[]>();
  for (const entry of measured) {
    appendTo(byMachine, entry.machineId, entry);
  }
  return [...byMachine.values()].map((entries) => ({
    units: entries.reduce((sum, { row }) => sum + unitsOf(row), 0),
    knownDays: knownDaysIn(entries.map(({ row }) => row.interval)),
    isCarrying: entries[0]?.isCarrying ?? false,
  }));
};

/** Every product with a measured interval, best sellers first. Unknown
 *  intervals are left out: they carry no sold figure. */
export const buildProductSales = (
  periods: readonly MachineSalesPeriod[],
  labels: ReadonlyMap<string, ProductLabel>,
): ProductSales[] => {
  const byProduct = new Map<string, MeasuredRow[]>();
  for (const period of periods) {
    for (const row of period.rows.intervals) {
      if (row.interval.sold.status !== "known") {
        continue;
      }
      const { productId } = row.interval;
      appendTo(byProduct, productId, {
        machineId: period.machineId,
        isCarrying: period.carriedProductIds.has(productId),
        row,
      });
    }
  }

  return [...byProduct]
    .map(([productId, measured]): ProductSales => {
      const totals = buildPnlTotals({
        intervals: measured.map(({ row }) => row),
        removals: [],
      });
      const machineRates = machineRatesOf(measured);
      const label = labels.get(productId);
      return {
        productId,
        productName: label?.name ?? UNKNOWN_PRODUCT_NAME,
        category: label?.category ?? null,
        units: measured.reduce((sum, { row }) => sum + unitsOf(row), 0),
        revenueCents: totals.revenueCents,
        cogsCents: totals.cogsCents,
        grossProfitCents: totals.grossProfitCents,
        perDay: perDayAcross(machineRates),
        machineCount: machineRates.length,
      };
    })
    .sort((a, b) => b.units - a.units || a.productName.localeCompare(b.productName));
};

/** Built from the same rows as `products`, so the totals follow the P&L's
 *  unknown-cost rule: one product without a cost basis nulls the COGS. */
export const buildSalesTotals = (
  periods: readonly MachineSalesPeriod[],
  products: readonly ProductSales[],
): SalesReport["totals"] => {
  const totals = buildPnlTotals({
    intervals: periods.flatMap((period) => period.rows.intervals),
    removals: [],
  });
  return {
    units: products.reduce((sum, product) => sum + product.units, 0),
    revenueCents: totals.revenueCents,
    cogsCents: totals.cogsCents,
    grossProfitCents: totals.grossProfitCents,
  };
};
