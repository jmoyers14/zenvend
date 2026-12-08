import type { CalendarDate } from "@zenvend/domain";
import type {
  InventoryReport,
  InventoryReportLine,
  InventoryReportPlace,
  InventoryReportSnapshot,
  InventoryReportWarning,
  StorageCount,
} from "@zenvend/platform";
import type { InventoryPlace, InventoryValue } from "../InventoryService/InventoryService.ts";

export type {
  InventoryReport,
  InventoryReportLine,
  InventoryReportPlace,
  InventoryReportSnapshot,
  InventoryReportWarning,
};

/** What a client sends to start a report. */
export interface InventoryReportDraft {
  asOf: CalendarDate;
  /** Client-minted idempotency key, minted once per new report. */
  clientRequestId: string;
}

export interface PlaceTotals {
  units: number;
  valueCents: number;
}

/**
 * A place that reads differently now than when Finish froze it. `count` means
 * its units or the visit or count it reads from changed; `cost` means only its
 * value moved, because purchases changed the average cost.
 */
export interface InventoryReportPlaceChange extends Pick<InventoryPlace, "kind" | "machineId" | "name" | "locationName"> {
  change: "count" | "cost";
  /** Null on the side the place is missing from. */
  frozen: PlaceTotals | null;
  live: PlaceTotals | null;
}

/** How a finished report's figures would come out now. Never changes the report. */
export interface InventoryReportDrift {
  /** Live minus frozen. */
  valueCents: number;
  units: number;
  changedPlaces: InventoryReportPlaceChange[];
}

export interface InventoryReportReview {
  /** Worked out now, for the report's day and storage count. */
  value: InventoryValue;
  /** The count the report uses, as it is now. Null when none is chosen or it was deleted. */
  storageCount: StorageCount | null;
  /** Null for a draft. For a finished report, an empty `changedPlaces` means nothing moved. */
  drift: InventoryReportDrift | null;
}

export interface InventoryReportService {
  /** Every report, newest day first. */
  list(orgId: string): Promise<InventoryReport[]>;
  /** The stored report, snapshot included. Never works out a value. NOT_FOUND when missing. */
  get(orgId: string, id: string): Promise<InventoryReport>;
  /** The report's day, if it has a report: for `inventory_value`'s note. */
  findByAsOf(orgId: string, asOf: CalendarDate): Promise<InventoryReport | null>;
  /** Live figures for the report, and for a finished one, how they differ from the snapshot. */
  review(orgId: string, id: string): Promise<InventoryReportReview>;
  /** Starts a draft. A day that already has a report gets that report back instead. */
  start(orgId: string, draft: InventoryReportDraft): Promise<InventoryReport>;
  /** Drafts only. The count must be dated on or before the report's day; it may still be a draft. */
  setStorageCount(orgId: string, id: string, storageCountId: string): Promise<InventoryReport>;
  /** Freezes the figures. Needs a complete storage count. CONFLICT otherwise. */
  finish(orgId: string, id: string): Promise<InventoryReport>;
  /** Makes a finished report a draft again and clears its snapshot. Keeps its count. */
  reopen(orgId: string, id: string): Promise<InventoryReport>;
  /** Drafts only: a finished report must be reopened first. Never deletes the count. */
  remove(orgId: string, id: string): Promise<void>;
}
