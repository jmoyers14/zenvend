import { inject, injectable } from "tsyringe";
import {
  businessDayToday,
  buildCostBasis,
  type CalendarDate,
  cogsForUnits,
  diffVisits,
  endOfBusinessDay,
  levelAfter,
  type UnitCost,
} from "@zenvend/domain";
import {
  LOCATION_REPOSITORY_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  PRODUCT_REPOSITORY_TOKEN,
  PURCHASE_REPOSITORY_TOKEN,
  STORAGE_COUNT_REPOSITORY_TOKEN,
  VISIT_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  LastTwoVisits,
  LocationRepository,
  Machine,
  MachineRepository,
  ProductRepository,
  PurchaseRepository,
  StorageCount,
  StorageCountRepository,
  Visit,
  VisitRepository,
} from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import type {
  InventoryLine,
  InventoryPlace,
  InventoryService,
  InventoryValue,
  InventoryWarning,
} from "./InventoryService.ts";

type CostBasis = ReadonlyMap<string, UnitCost>;
type Names = ReadonlyMap<string, string>;

interface MachineReading {
  place: InventoryPlace;
  warnings: InventoryWarning[];
}

const UNKNOWN_PRODUCT = "Unknown product";

const sumOf = (lines: readonly InventoryLine[]) => ({
  units: lines.reduce((sum, line) => sum + line.units, 0),
  valueCents: lines.reduce((sum, line) => sum + (line.valueCents ?? 0), 0),
  noCostUnits: lines.reduce((sum, line) => sum + (line.valueCents === null ? line.units : 0), 0),
});

/** Storage is always listed, counted or not, so callers never have to ask whether it was left out. */
const STORAGE_FIELDS = {
  kind: "storage" as const,
  machineId: null,
  name: "Storage",
  locationName: null,
  isActive: null,
};

@injectable()
export class InventoryServiceImpl implements InventoryService {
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
    @inject(STORAGE_COUNT_REPOSITORY_TOKEN)
    private readonly storageCounts: StorageCountRepository,
  ) {}

  async value(orgId: string, asOf: CalendarDate): Promise<InventoryValue> {
    if (asOf > businessDayToday()) {
      throw new ServiceError("BAD_REQUEST", `${asOf} hasn't happened yet`);
    }
    const asOfEnd = endOfBusinessDay(asOf);

    const [machines, lastTwoVisits, costBasis, storageCount, latestStorageCount] = await Promise.all([
      this.machines.findByOrg(orgId),
      this.visits.findLastTwoPerMachine(orgId, asOfEnd),
      this.loadCostBasis(orgId),
      this.storageCounts.findLatestOnOrBefore(orgId, asOf, { status: "complete" }),
      this.storageCounts.findLatestOnOrBefore(orgId, asOf),
    ]);
    const lastTwoVisitsByMachine = new Map(lastTwoVisits.map((visits) => [visits.latest.machineId, visits]));
    // Stock in a retired machine is still ours; a retired machine never visited is noise.
    const valued = machines.filter((machine) => machine.active || lastTwoVisitsByMachine.has(machine.id));

    const [productNames, locationNames] = await Promise.all([
      this.loadProductNames(orgId, lastTwoVisits, storageCount),
      this.loadLocationNames(
        orgId,
        valued.map((machine) => lastTwoVisitsByMachine.get(machine.id)?.latest.locationId ?? machine.locationId),
      ),
    ]);

    const readings = valued
      .map((machine) =>
        this.machineReadingFor({
          machine,
          lastTwoVisits: lastTwoVisitsByMachine.get(machine.id) ?? null,
          costBasis,
          productNames,
          locationNames,
        }),
      )
      .sort(
        (a, b) =>
          a.place.name.localeCompare(b.place.name) ||
          (a.place.locationName ?? "").localeCompare(b.place.locationName ?? ""),
      );

    const storage = this.storagePlaceFor({ storageCount, costBasis, productNames });
    const places = [...readings.map((reading) => reading.place), storage];
    return {
      asOf,
      asOfEnd,
      totals: {
        valueCents: places.reduce((sum, place) => sum + place.valueCents, 0),
        units: places.reduce((sum, place) => sum + place.units, 0),
        noCostUnits: places.reduce((sum, place) => sum + place.noCostUnits, 0),
      },
      places,
      warnings: readings.flatMap((reading) => reading.warnings),
      unusedStorageDraft:
        latestStorageCount?.status === "draft"
          ? { storageCountId: latestStorageCount.id, countedOn: latestStorageCount.countedOn }
          : null,
    };
  }

  /** Storage holds what its count says, valued like a machine's lines. A product counted as 0 has no line. */
  private storagePlaceFor({
    storageCount,
    costBasis,
    productNames,
  }: {
    storageCount: StorageCount | null;
    costBasis: CostBasis;
    productNames: Names;
  }): InventoryPlace {
    if (!storageCount) {
      return { ...STORAGE_FIELDS, source: null, lines: [], ...sumOf([]) };
    }
    const lines = storageCount.lines
      .filter((line) => line.units > 0)
      .map((line) =>
        this.inventoryLineFor({
          productId: line.productId,
          productName: productNames.get(line.productId) ?? UNKNOWN_PRODUCT,
          units: line.units,
          costBasis,
        }),
      )
      .sort((a, b) => a.productName.localeCompare(b.productName));
    return {
      ...STORAGE_FIELDS,
      source: { kind: "storageCount", storageCountId: storageCount.id, countedOn: storageCount.countedOn },
      lines,
      ...sumOf(lines),
    };
  }

  /**
   * A machine holds what its last visit left in each slot (`levelAfter`),
   * summed per product. Lines below zero, and slots the last visit skipped,
   * are left out and reported instead of guessed at.
   */
  private machineReadingFor({
    machine,
    lastTwoVisits,
    costBasis,
    productNames,
    locationNames,
  }: {
    machine: Machine;
    lastTwoVisits: LastTwoVisits | null;
    costBasis: CostBasis;
    productNames: Names;
    locationNames: Names;
  }): MachineReading {
    const machineFields = {
      kind: "machine" as const,
      machineId: machine.id,
      name: machine.name,
      locationName: locationNames.get(lastTwoVisits?.latest.locationId ?? machine.locationId) ?? null,
      isActive: machine.active,
    };
    if (!lastTwoVisits) {
      return { place: { ...machineFields, source: null, lines: [], ...sumOf([]) }, warnings: [] };
    }

    const { latest, previous } = lastTwoVisits;
    const nameOf = (productId: string) => productNames.get(productId) ?? UNKNOWN_PRODUCT;
    const warnings: InventoryWarning[] = [];
    const unitsByProduct = new Map<string, number>();

    for (const line of latest.lines) {
      const units = levelAfter(line);
      if (units < 0) {
        warnings.push({
          kind: "negative-level",
          machineId: machine.id,
          slotCode: line.slotCode,
          productId: line.productId,
          productName: nameOf(line.productId),
          units,
          visitId: latest.id,
        });
        continue;
      }
      unitsByProduct.set(line.productId, (unitsByProduct.get(line.productId) ?? 0) + units);
    }
    if (previous) {
      warnings.push(...this.uncountedSlotsOf(machine.id, previous, latest, nameOf));
    }

    const lines = [...unitsByProduct]
      .filter(([, units]) => units > 0)
      .map(([productId, units]) => this.inventoryLineFor({ productId, productName: nameOf(productId), units, costBasis }))
      .sort((a, b) => a.productName.localeCompare(b.productName));

    return {
      place: {
        ...machineFields,
        source: { kind: "visit", visitId: latest.id, countedAt: latest.countedAt },
        lines,
        ...sumOf(lines),
      },
      warnings,
    };
  }

  /** Slots the previous visit left stock in that the last visit has no line for, by the P&L's rule (`diffVisits`). */
  private uncountedSlotsOf(
    machineId: string,
    previous: Visit,
    latest: Visit,
    nameOf: (productId: string) => string,
  ): InventoryWarning[] {
    const { anomalies } = diffVisits({ previous, current: latest });
    return anomalies.flatMap((anomaly) => {
      if (anomaly.kind !== "slot-not-counted" && anomaly.kind !== "product-changed") {
        return [];
      }
      const prior = previous.lines.find(
        (line) => line.slotCode === anomaly.slotCode && line.productId === anomaly.productId,
      );
      return [
        {
          kind: "uncounted-slot" as const,
          machineId,
          slotCode: anomaly.slotCode,
          productId: anomaly.productId,
          productName: nameOf(anomaly.productId),
          units: prior ? levelAfter(prior) : 0,
          countedVisitId: previous.id,
          countedAt: previous.countedAt,
        },
      ];
    });
  }

  /** `cogsForUnits` rounds once, from the summed cost, exactly as the P&L does. */
  private inventoryLineFor({
    productId,
    productName,
    units,
    costBasis,
  }: {
    productId: string;
    productName: string;
    units: number;
    costBasis: CostBasis;
  }): InventoryLine {
    const cost = cogsForUnits(units, costBasis.get(productId));
    return {
      productId,
      productName,
      units,
      valueCents: cost.status === "known" ? cost.cogsCents : null,
    };
  }

  /** The P&L's cost basis: all-time weighted average, so the value moves as purchases are logged. */
  private async loadCostBasis(orgId: string): Promise<CostBasis> {
    const costLines = await this.purchases.findCostBasisLines(orgId);
    return buildCostBasis(costLines);
  }

  private async loadProductNames(
    orgId: string,
    lastTwoVisits: readonly LastTwoVisits[],
    storageCount: StorageCount | null,
  ): Promise<Names> {
    const productIds = new Set<string>(storageCount?.lines.map((line) => line.productId) ?? []);
    for (const { latest, previous } of lastTwoVisits) {
      for (const line of [...latest.lines, ...(previous?.lines ?? [])]) {
        productIds.add(line.productId);
      }
    }
    const products = await this.products.findByIdsIncludingDeleted(orgId, [...productIds]);
    return new Map(products.map((product) => [product.id, product.name]));
  }

  /** Deleted-tolerant: the visit recorded where the machine stood, even if that location is gone. */
  private async loadLocationNames(orgId: string, locationIds: readonly string[]): Promise<Names> {
    const locations = await Promise.all(
      [...new Set(locationIds)].map((id) => this.locations.findByIdIncludingDeleted(orgId, id)),
    );
    return new Map(
      locations.flatMap((location) => (location ? [[location.id, location.name] as const] : [])),
    );
  }
}
