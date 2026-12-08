import type { CalendarDate } from "@zenvend/domain";

export type InventoryReportStatus = "draft" | "finished";

/** One product in one place, as it was valued at Finish. */
export interface InventoryReportLine {
  productId: string;
  productName: string;
  units: number;
  /** The average cost per unit at Finish, unrounded. Null when the product had no cost. */
  unitCostCents: number | null;
  valueCents: number | null;
}

export type InventoryReportSource =
  | { kind: "visit"; visitId: string; countedAt: string }
  | { kind: "storageCount"; storageCountId: string; countedOn: CalendarDate };

export interface InventoryReportPlace {
  kind: "machine" | "storage";
  machineId: string | null;
  name: string;
  locationName: string | null;
  isActive: boolean | null;
  source: InventoryReportSource | null;
  units: number;
  valueCents: number;
  noCostUnits: number;
  lines: InventoryReportLine[];
}

export type InventoryReportWarning =
  | {
      kind: "uncounted-slot";
      machineId: string;
      slotCode: string;
      productId: string;
      productName: string;
      units: number;
      countedVisitId: string;
      countedAt: string;
    }
  | {
      kind: "negative-level";
      machineId: string;
      slotCode: string;
      productId: string;
      productName: string;
      units: number;
      visitId: string;
    };

/**
 * The figures Finish froze. Everything a finished report shows is read from
 * here, so a later visit, purchase or cost-basis change can't move it.
 */
export interface InventoryReportSnapshot {
  asOf: CalendarDate;
  finishedAt: string;
  totals: { valueCents: number; units: number; noCostUnits: number };
  places: InventoryReportPlace[];
  warnings: InventoryReportWarning[];
}

/** Ending inventory for one business day: a draft until Finish freezes its figures. */
export interface InventoryReport {
  id: string;
  asOf: CalendarDate;
  status: InventoryReportStatus;
  /** The storage count the report values storage from. */
  storageCountId: string | null;
  /** Null exactly while the report is a draft. */
  snapshot: InventoryReportSnapshot | null;
  /** Client-minted idempotency key. Required, and unique per org. */
  clientRequestId: string;
  createdAt: string;
  updatedAt: string;
}

/** What starting a report writes; it always starts as a draft with no snapshot. */
export interface InventoryReportInput {
  asOf: CalendarDate;
  storageCountId: string | null;
  clientRequestId: string;
}
