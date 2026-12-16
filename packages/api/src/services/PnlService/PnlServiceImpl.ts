import { inject, injectable } from "tsyringe";
import {
  buildCostBasis,
  buildPnlTotals,
  type IntervalPnlRow,
  type PnlRows,
  type UnitCost,
} from "@zenvend/domain";
import {
  CATEGORY_REPOSITORY_TOKEN,
  LOCATION_REPOSITORY_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  PACK_REPOSITORY_TOKEN,
  PLANOGRAM_REPOSITORY_TOKEN,
  PRODUCT_REPOSITORY_TOKEN,
  PURCHASE_REPOSITORY_TOKEN,
  VISIT_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  CategoryRepository,
  LocationRepository,
  MachineRepository,
  Pack,
  PackRepository,
  PlanogramRepository,
  ProductRepository,
  PurchaseCursor,
  PurchaseRepository,
  Visit,
  VisitRange,
  VisitRepository,
} from "@zenvend/platform";
import { buildPeriodPnl } from "./periodPnl.ts";
import { coverageOf } from "./pnlCoverage.ts";
import { buildPnlSheet, type MachinePeriod } from "./pnlSheet.ts";
import { knownDaysIn, type MachineRate, perDayAcross } from "./salesRate.ts";
import type {
  MachinePnl,
  PackFlavor,
  PackRate,
  PnlService,
  PnlSheet,
  ProductSales,
  SalesCategory,
  SalesMachine,
  SalesQuery,
  SalesReport,
} from "./PnlService.ts";

const RECENT_PURCHASE_DAYS = 90;
const MS_PER_DAY = 86_400_000;
const PURCHASE_PAGE_SIZE = 200;
const DAYS_PER_PERIOD = 30;
const UNKNOWN_PRODUCT_NAME = "Unknown product";

/** One selected machine's priced rows over the window. */
interface MachineSalesPeriod {
  machineId: string;
  rows: PnlRows;
  /** Products with a slot in the machine's layout at the window's end. */
  carriedProductIds: ReadonlySet<string>;
}

interface ProductLabel {
  name: string;
  category: SalesCategory | null;
}

interface MeasuredRow {
  machineId: string;
  isCarrying: boolean;
  row: IntervalPnlRow;
}

interface RatedFlavor extends PackFlavor {
  boxes: number;
}

const namesById = (
  records: readonly ({ id: string; name: string } | null)[],
): Map<string, string> =>
  new Map(
    records.flatMap((record) => (record ? [[record.id, record.name]] : [])),
  );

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

const flavorOf = ({ productId, productName, unitsPer30Days }: RatedFlavor): PackFlavor => ({
  productId,
  productName,
  unitsPer30Days,
});

/** Each machine's location at its last visit. `visits` is newest first. */
const lastLocationByMachine = (visits: readonly Visit[]): Map<string, string> => {
  const locationIdByMachine = new Map<string, string>();
  for (const visit of visits) {
    if (!locationIdByMachine.has(visit.machineId)) {
      locationIdByMachine.set(visit.machineId, visit.locationId);
    }
  }
  return locationIdByMachine;
};

@injectable()
export class PnlServiceImpl implements PnlService {
  constructor(
    @inject(VISIT_REPOSITORY_TOKEN)
    private readonly visits: VisitRepository,
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: MachineRepository,
    @inject(LOCATION_REPOSITORY_TOKEN)
    private readonly locations: LocationRepository,
    @inject(PRODUCT_REPOSITORY_TOKEN)
    private readonly products: ProductRepository,
    @inject(PURCHASE_REPOSITORY_TOKEN)
    private readonly purchases: PurchaseRepository,
    @inject(PLANOGRAM_REPOSITORY_TOKEN)
    private readonly planograms: PlanogramRepository,
    @inject(CATEGORY_REPOSITORY_TOKEN)
    private readonly categories: CategoryRepository,
    @inject(PACK_REPOSITORY_TOKEN)
    private readonly packs: PackRepository,
  ) {}

  async byMachine(
    orgId: string,
    machineId: string,
    range: VisitRange = {},
  ): Promise<MachinePnl> {
    const [visits, costBasis] = await Promise.all([
      this.visits.findByMachineAscending(orgId, machineId, range),
      this.loadCostBasis(orgId),
    ]);
    const { rows, anomalies } = buildPeriodPnl({ visits, range, costBasis });

    return {
      machineId,
      from: range.from ?? null,
      to: range.to ?? null,
      rows,
      totals: buildPnlTotals(rows),
      coverage: coverageOf(rows.intervals),
      anomalies,
    };
  }

  async sheet(
    orgId: string,
    range: { from: string; to: string },
  ): Promise<PnlSheet> {
    const [inWindow, costBasis] = await Promise.all([
      this.visits.findByOrg(orgId, range),
      this.loadCostBasis(orgId),
    ]);
    const locationIdByMachine = lastLocationByMachine(inWindow);

    const [periodRows, machineNames, locationNames] = await Promise.all([
      Promise.all(
        [...locationIdByMachine].map(async ([machineId, locationId]) => {
          const visits = await this.visits.findByMachineAscending(
            orgId,
            machineId,
            range,
          );
          const { rows } = buildPeriodPnl({ visits, range, costBasis });
          return { machineId, locationId, rows };
        }),
      ),
      this.loadMachineNames(orgId, [...locationIdByMachine.keys()]),
      this.loadLocationNames(orgId, [...new Set(locationIdByMachine.values())]),
    ]);

    const periods: MachinePeriod[] = periodRows.map((period) => ({
      ...period,
      machineName: machineNames.get(period.machineId) ?? null,
      locationName: locationNames.get(period.locationId) ?? null,
    }));
    const productNames = await this.loadProductNames(orgId, periods);

    return { ...range, ...buildPnlSheet(periods, productNames) };
  }

  async productSales(orgId: string, query: SalesQuery): Promise<SalesReport> {
    const range = { from: query.from ?? null, to: query.to };
    const [inWindow, costBasis] = await Promise.all([
      this.visits.findByOrg(orgId, range),
      this.loadCostBasis(orgId),
    ]);
    const locationIdByMachine = lastLocationByMachine(inWindow);
    // Only machines visited in this org's window, so another org's id selects nothing.
    const requested = query.machineIds ? new Set(query.machineIds) : null;
    const selectedIds = [...locationIdByMachine.keys()].filter(
      (machineId) => requested === null || requested.has(machineId),
    );

    const [periods, machines] = await Promise.all([
      Promise.all(
        selectedIds.map(async (machineId): Promise<MachineSalesPeriod> => {
          const [visits, carriedProductIds] = await Promise.all([
            this.visits.findByMachineAscending(orgId, machineId, range),
            this.loadCarriedProductIds(orgId, machineId, range.to),
          ]);
          const { rows } = buildPeriodPnl({ visits, range, costBasis });
          return { machineId, rows, carriedProductIds };
        }),
      ),
      this.loadSalesMachines(orgId, locationIdByMachine),
    ]);

    const [labels, packs, recentlyBoughtPackIds] = await Promise.all([
      this.loadProductLabels(orgId, periods),
      this.packs.findByOrg(orgId),
      this.loadRecentlyBoughtPackIds(orgId, range.to),
    ]);
    const products = this.productSalesFrom(periods, labels);

    return {
      ...range,
      products,
      totals: this.salesTotalsFrom(periods, products),
      packs: this.packRatesFor({ packs, products, recentlyBoughtPackIds }),
      machines,
      coverage: coverageOf(periods.flatMap((period) => period.rows.intervals)),
    };
  }

  /** Every product with a measured interval, best sellers first. Unknown
   *  intervals are left out: they carry no sold figure. */
  private productSalesFrom(
    periods: readonly MachineSalesPeriod[],
    labels: ReadonlyMap<string, ProductLabel>,
  ): ProductSales[] {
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
        const machineRates = this.machineRatesOf(measured);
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
  }

  private machineRatesOf(measured: readonly MeasuredRow[]): MachineRate[] {
    const byMachine = new Map<string, MeasuredRow[]>();
    for (const entry of measured) {
      appendTo(byMachine, entry.machineId, entry);
    }
    return [...byMachine.values()].map((entries) => ({
      units: entries.reduce((sum, { row }) => sum + unitsOf(row), 0),
      knownDays: knownDaysIn(entries.map(({ row }) => row.interval)),
      isCarrying: entries[0]?.isCarrying ?? false,
    }));
  }

  /** Built from the same rows as `products`, so the totals follow the P&L's
   *  unknown-cost rule: one product without a cost basis nulls the COGS. */
  private salesTotalsFrom(
    periods: readonly MachineSalesPeriod[],
    products: readonly ProductSales[],
  ): SalesReport["totals"] {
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
  }

  /**
   * Boxes or cases per 30 days for every active pack holding a product sold in
   * the window. A variety box is set by its fastest flavor, which decides when
   * the next box is bought. Packs bought recently come first.
   */
  private packRatesFor({
    packs,
    products,
    recentlyBoughtPackIds,
  }: {
    packs: readonly Pack[];
    products: readonly ProductSales[];
    recentlyBoughtPackIds: ReadonlySet<string>;
  }): PackRate[] {
    const salesById = new Map(products.map((product) => [product.productId, product]));

    return packs
      .filter((pack) => pack.active)
      .filter((pack) =>
        pack.contents.some((content) => (salesById.get(content.productId)?.units ?? 0) > 0),
      )
      .map((pack): PackRate => {
        const flavors = pack.contents
          .flatMap((content): RatedFlavor[] => {
            const sales = salesById.get(content.productId);
            if (!sales || sales.perDay === null || content.units <= 0) {
              return [];
            }
            const unitsPer30Days = sales.perDay * DAYS_PER_PERIOD;
            return [
              {
                productId: sales.productId,
                productName: sales.productName,
                unitsPer30Days,
                boxes: unitsPer30Days / content.units,
              },
            ];
          })
          .sort((a, b) => b.boxes - a.boxes);

        const fastest = flavors[0] ?? null;
        const slowest = flavors.length > 1 ? (flavors.at(-1) ?? null) : null;
        return {
          packId: pack.id,
          packName: pack.name,
          boxesPer30Days: fastest?.boxes ?? null,
          productIds: pack.contents.map((content) => content.productId),
          fastest: fastest && flavorOf(fastest),
          slowest: slowest && flavorOf(slowest),
          isRecentlyBought: recentlyBoughtPackIds.has(pack.id),
        };
      })
      .sort(
        (a, b) =>
          Number(b.isRecentlyBought) - Number(a.isRecentlyBought) ||
          (b.boxesPer30Days ?? -1) - (a.boxesPer30Days ?? -1) ||
          a.packName.localeCompare(b.packName),
      );
  }

  /** "Still carries it": the product has a slot in the layout in effect at
   *  `to`, which includes any change made at the machine's last visit. A
   *  sold-out slot still assigned to the product counts. */
  private async loadCarriedProductIds(
    orgId: string,
    machineId: string,
    to: string,
  ): Promise<Set<string>> {
    const versions = await this.planograms.findByMachine(orgId, machineId);
    const toMs = Date.parse(to);
    const inEffect = versions.find(
      (version) => Date.parse(version.effectiveFrom) <= toMs,
    );
    return new Set(inEffect?.slots.map((slot) => slot.productId) ?? []);
  }

  private async loadSalesMachines(
    orgId: string,
    locationIdByMachine: ReadonlyMap<string, string>,
  ): Promise<SalesMachine[]> {
    const [machineNames, locationNames] = await Promise.all([
      this.loadMachineNames(orgId, [...locationIdByMachine.keys()]),
      this.loadLocationNames(orgId, [...new Set(locationIdByMachine.values())]),
    ]);
    return [...locationIdByMachine]
      .map(([machineId, locationId]) => ({
        machineId,
        machineName: machineNames.get(machineId) ?? "Unknown machine",
        locationId,
        locationName: locationNames.get(locationId) ?? "Unknown location",
      }))
      .sort(
        (a, b) =>
          a.locationName.localeCompare(b.locationName) ||
          a.machineName.localeCompare(b.machineName),
      );
  }

  /** Categories are matched by name, which is unique in an org ignoring case. */
  private async loadProductLabels(
    orgId: string,
    periods: readonly MachineSalesPeriod[],
  ): Promise<Map<string, ProductLabel>> {
    const productIds = new Set(
      periods.flatMap((period) =>
        period.rows.intervals.map((row) => row.interval.productId),
      ),
    );
    const [products, categories] = await Promise.all([
      this.products.findByIdsIncludingDeleted(orgId, [...productIds]),
      this.categories.findByOrg(orgId),
    ]);
    const categoryByName = new Map(
      categories.map((category) => [
        category.name.trim().toLowerCase(),
        { id: category.id, name: category.name, group: category.group },
      ]),
    );
    return new Map(
      products.map((product) => [
        product.id,
        {
          name: product.name,
          category: categoryByName.get(product.category.trim().toLowerCase()) ?? null,
        },
      ]),
    );
  }

  private async loadRecentlyBoughtPackIds(
    orgId: string,
    to: string,
  ): Promise<Set<string>> {
    const from = new Date(Date.parse(to) - RECENT_PURCHASE_DAYS * MS_PER_DAY).toISOString();
    const packIds = new Set<string>();
    let cursor: PurchaseCursor | null = null;
    for (;;) {
      const page = await this.purchases.findPageByOrg(orgId, {
        from,
        to,
        limit: PURCHASE_PAGE_SIZE,
        cursor,
      });
      for (const purchase of page.items) {
        for (const line of purchase.lines) {
          if (line.packId) {
            packIds.add(line.packId);
          }
        }
      }
      const last = page.items.at(-1);
      if (!page.hasMore || !last) {
        return packIds;
      }
      cursor = { purchasedAt: last.purchasedAt, id: last.id };
    }
  }

  /** All-time and org-wide: the weighted average IS all-time, so a receipt
   *  entered three weeks late still corrects a visit that predates it. */
  private async loadCostBasis(
    orgId: string,
  ): Promise<ReadonlyMap<string, UnitCost>> {
    const costLines = await this.purchases.findCostBasisLines(orgId);
    return buildCostBasis(costLines);
  }

  /** Deleted-tolerant: a machine retired since still earned that month's sales. */
  private async loadMachineNames(
    orgId: string,
    machineIds: readonly string[],
  ): Promise<Map<string, string>> {
    const machines = await Promise.all(
      machineIds.map((id) => this.machines.findByIdIncludingDeleted(orgId, id)),
    );
    return namesById(machines);
  }

  private async loadLocationNames(
    orgId: string,
    locationIds: readonly string[],
  ): Promise<Map<string, string>> {
    const locations = await Promise.all(
      locationIds.map((id) => this.locations.findByIdIncludingDeleted(orgId, id)),
    );
    return namesById(locations);
  }

  private async loadProductNames(
    orgId: string,
    periods: readonly MachinePeriod[],
  ): Promise<Map<string, string>> {
    const productIds = new Set<string>();
    for (const { rows } of periods) {
      for (const row of rows.intervals) {
        productIds.add(row.interval.productId);
      }
      for (const row of rows.removals) {
        productIds.add(row.removal.productId);
      }
    }
    const products = await this.products.findByIdsIncludingDeleted(orgId, [
      ...productIds,
    ]);
    return new Map(products.map((product) => [product.id, product.name]));
  }
}
