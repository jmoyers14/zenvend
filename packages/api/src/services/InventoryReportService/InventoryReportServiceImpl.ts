import { inject, injectable } from "tsyringe";
import { businessDayToday, type CalendarDate } from "@zenvend/domain";
import { INVENTORY_REPORT_REPOSITORY_TOKEN, STORAGE_COUNT_REPOSITORY_TOKEN } from "@zenvend/platform";
import type {
  InventoryReport,
  InventoryReportRepository,
  InventoryReportSnapshot,
  StorageCount,
  StorageCountRepository,
} from "@zenvend/platform";
import { isDuplicateKey, ServiceError } from "../errors.ts";
import type { InventoryPlace, InventoryService } from "../InventoryService/InventoryService.ts";
import { INVENTORY_SERVICE_TOKEN } from "../tokens.ts";
import type {
  InventoryReportDraft,
  InventoryReportDrift,
  InventoryReportPlaceChange,
  InventoryReportReview,
  InventoryReportService,
  PlaceTotals,
} from "./InventoryReportService.ts";

type ComparablePlace = Pick<InventoryPlace, "kind" | "machineId" | "units" | "valueCents" | "source">;

/** Storage has no machine id; it's the one place of its kind. */
const placeKeyOf = (place: ComparablePlace) => (place.kind === "storage" ? "storage" : (place.machineId ?? ""));

const sourceIdOf = (place: ComparablePlace | undefined): string | null => {
  const source = place?.source ?? null;
  if (source === null) {
    return null;
  }
  return source.kind === "visit" ? source.visitId : source.storageCountId;
};

const placeTotalsOf = (place: ComparablePlace | undefined): PlaceTotals | null =>
  place ? { units: place.units, valueCents: place.valueCents } : null;

const changeBetween = (
  frozen: ComparablePlace | undefined,
  live: ComparablePlace | undefined,
): InventoryReportPlaceChange["change"] | null => {
  if (frozen?.units !== live?.units || sourceIdOf(frozen) !== sourceIdOf(live)) {
    return "count";
  }
  return frozen?.valueCents === live?.valueCents ? null : "cost";
};

@injectable()
export class InventoryReportServiceImpl implements InventoryReportService {
  constructor(
    @inject(INVENTORY_REPORT_REPOSITORY_TOKEN)
    private readonly reports: InventoryReportRepository,
    @inject(STORAGE_COUNT_REPOSITORY_TOKEN)
    private readonly storageCounts: StorageCountRepository,
    @inject(INVENTORY_SERVICE_TOKEN)
    private readonly inventory: InventoryService,
  ) {}

  list(orgId: string): Promise<InventoryReport[]> {
    return this.reports.findByOrg(orgId);
  }

  async get(orgId: string, id: string): Promise<InventoryReport> {
    const report = await this.reports.findById(orgId, id);
    if (!report) {
      throw new ServiceError("NOT_FOUND", "Inventory report not found");
    }
    return report;
  }

  findByAsOf(orgId: string, asOf: CalendarDate): Promise<InventoryReport | null> {
    return this.reports.findByAsOf(orgId, asOf);
  }

  async review(orgId: string, id: string): Promise<InventoryReportReview> {
    const report = await this.get(orgId, id);
    const storageCount = await this.loadStorageCount(orgId, report);
    const value = await this.inventory.value(orgId, report.asOf, { storageCountId: storageCount?.id ?? null });
    return {
      value,
      storageCount,
      drift: report.snapshot ? this.driftOf(report.snapshot, value.places, value.totals) : null,
    };
  }

  async start(orgId: string, draft: InventoryReportDraft): Promise<InventoryReport> {
    const replay = await this.reports.findByClientRequestId(orgId, draft.clientRequestId);
    if (replay) {
      return this.get(orgId, replay.id);
    }
    if (draft.asOf > businessDayToday()) {
      throw new ServiceError("BAD_REQUEST", `${draft.asOf} hasn't happened yet`);
    }
    const sameDay = await this.reports.findByAsOf(orgId, draft.asOf);
    if (sameDay) {
      return sameDay;
    }

    try {
      return await this.reports.create(orgId, {
        asOf: draft.asOf,
        storageCountId: null,
        clientRequestId: draft.clientRequestId,
      });
    } catch (error) {
      if (!isDuplicateKey(error)) {
        throw error;
      }
      // Two starts raced past the reads above; the unique indexes picked a winner.
      const winner =
        (await this.reports.findByClientRequestId(orgId, draft.clientRequestId)) ??
        (await this.reports.findByAsOf(orgId, draft.asOf));
      if (!winner) {
        throw error;
      }
      return winner;
    }
  }

  async setStorageCount(orgId: string, id: string, storageCountId: string): Promise<InventoryReport> {
    const report = await this.loadDraft(orgId, id);
    const storageCount = await this.storageCounts.findById(orgId, storageCountId);
    if (!storageCount) {
      throw new ServiceError("NOT_FOUND", "Storage count not found");
    }
    if (storageCount.countedOn > report.asOf) {
      throw new ServiceError(
        "BAD_REQUEST",
        `The ${storageCount.countedOn} count is after ${report.asOf}, so it can't be this report's storage`,
      );
    }
    const updated = await this.reports.setStorageCount(orgId, id, storageCountId);
    return updated ?? this.loadDraft(orgId, id);
  }

  async finish(orgId: string, id: string): Promise<InventoryReport> {
    const report = await this.loadDraft(orgId, id);
    const storageCount = await this.loadStorageCount(orgId, report);
    if (!storageCount) {
      throw new ServiceError("CONFLICT", "Choose a storage count before finishing");
    }
    if (storageCount.status !== "complete") {
      throw new ServiceError("CONFLICT", `Finish the ${storageCount.countedOn} storage count first`);
    }

    const value = await this.inventory.value(orgId, report.asOf, { storageCountId: storageCount.id });
    const snapshot: InventoryReportSnapshot = {
      asOf: value.asOf,
      finishedAt: new Date().toISOString(),
      totals: value.totals,
      places: value.places,
      warnings: value.warnings,
    };
    const finished = await this.reports.markFinished(orgId, id, snapshot);
    return finished ?? this.loadDraft(orgId, id);
  }

  async reopen(orgId: string, id: string): Promise<InventoryReport> {
    const reopened = await this.reports.markDraft(orgId, id);
    if (reopened) {
      return reopened;
    }
    await this.get(orgId, id);
    throw new ServiceError("CONFLICT", "This report isn't finished");
  }

  async remove(orgId: string, id: string): Promise<void> {
    const isDeleted = await this.reports.softDelete(orgId, id);
    if (isDeleted) {
      return;
    }
    await this.get(orgId, id);
    throw new ServiceError("CONFLICT", "Reopen this report before deleting it");
  }

  /** The report when it's a draft; CONFLICT once it's finished, NOT_FOUND when it's gone. */
  private async loadDraft(orgId: string, id: string): Promise<InventoryReport> {
    const report = await this.get(orgId, id);
    if (report.status !== "draft") {
      throw new ServiceError("CONFLICT", "This report is finished. Reopen it to change it");
    }
    return report;
  }

  /** A deleted count reads as no count, so the report asks for one again. */
  private async loadStorageCount(orgId: string, report: InventoryReport): Promise<StorageCount | null> {
    if (report.storageCountId === null) {
      return null;
    }
    return this.storageCounts.findById(orgId, report.storageCountId);
  }

  /** Live minus frozen, and every place that changed, matched by machine. */
  private driftOf(
    snapshot: InventoryReportSnapshot,
    livePlaces: readonly InventoryPlace[],
    liveTotals: PlaceTotals,
  ): InventoryReportDrift {
    const frozenByKey = new Map(snapshot.places.map((place) => [placeKeyOf(place), place]));
    const liveByKey = new Map(livePlaces.map((place) => [placeKeyOf(place), place]));
    const keys = [...new Set([...frozenByKey.keys(), ...liveByKey.keys()])];

    const changedPlaces = keys.flatMap((key): InventoryReportPlaceChange[] => {
      const frozen = frozenByKey.get(key);
      const live = liveByKey.get(key);
      const change = changeBetween(frozen, live);
      const place = frozen ?? live;
      if (change === null || !place) {
        return [];
      }
      return [
        {
          kind: place.kind,
          machineId: place.machineId,
          name: place.name,
          locationName: place.locationName,
          change,
          frozen: placeTotalsOf(frozen),
          live: placeTotalsOf(live),
        },
      ];
    });

    return {
      valueCents: liveTotals.valueCents - snapshot.totals.valueCents,
      units: liveTotals.units - snapshot.totals.units,
      changedPlaces,
    };
  }
}
