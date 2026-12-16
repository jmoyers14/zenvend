import { inject, injectable } from "tsyringe";
import { buildCostBasis, buildPnlTotals, type UnitCost } from "@zenvend/domain";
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
  PackRepository,
  PlanogramRepository,
  ProductRepository,
  PurchaseCursor,
  PurchaseRepository,
  Visit,
  VisitRange,
  VisitRepository,
} from "@zenvend/platform";
import { buildPackRates } from "./packRates.ts";
import { buildPeriodPnl } from "./periodPnl.ts";
import { coverageOf } from "./pnlCoverage.ts";
import { buildPnlSheet, type MachinePeriod } from "./pnlSheet.ts";
import {
  buildProductSales,
  buildSalesTotals,
  type MachineSalesPeriod,
  type ProductLabel,
} from "./productSales.ts";
import type {
  MachinePnl,
  PnlService,
  PnlSheet,
  SalesMachine,
  SalesQuery,
  SalesReport,
} from "./PnlService.ts";

const RECENT_PURCHASE_DAYS = 90;
const MS_PER_DAY = 86_400_000;
const PURCHASE_PAGE_SIZE = 200;

const namesById = (
  records: readonly ({ id: string; name: string } | null)[],
): Map<string, string> =>
  new Map(
    records.flatMap((record) => (record ? [[record.id, record.name]] : [])),
  );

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
    const products = buildProductSales(periods, labels);

    return {
      ...range,
      products,
      totals: buildSalesTotals(periods, products),
      packs: buildPackRates({ packs, products, recentlyBoughtPackIds }),
      machines,
      coverage: coverageOf(periods.flatMap((period) => period.rows.intervals)),
    };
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
