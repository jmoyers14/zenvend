import type { CalendarDate } from "@zenvend/domain";

/** One product in one place. */
export interface InventoryLine {
  productId: string;
  productName: string;
  units: number;
  /**
   * The average cost per unit that priced the line, unrounded (1581¢ / 30 = 52.7).
   * Null when the product has no purchase cost.
   */
  unitCostCents: number | null;
  /** Null when the product has no purchase cost. Never 0 for "unknown". */
  valueCents: number | null;
}

/** Where a place's units were read from. */
export type InventorySource =
  | { kind: "visit"; visitId: string; countedAt: string }
  | { kind: "storageCount"; storageCountId: string; countedOn: CalendarDate };

/** A machine, or storage. */
export interface InventoryPlace {
  kind: "machine" | "storage";
  machineId: string | null;
  name: string;
  /** Where the machine stood at the visit used; null for storage. */
  locationName: string | null;
  /** Null for storage. An inactive machine's stock still counts. */
  isActive: boolean | null;
  /** Null when nothing was counted by the as-of date: no visit, or no storage count. */
  source: InventorySource | null;
  units: number;
  /** Excludes lines with no cost. */
  valueCents: number;
  noCostUnits: number;
  lines: InventoryLine[];
}

/** Units the value leaves out, and why. Each is a data problem to look at. */
export type InventoryWarning =
  | {
      /** The previous visit left units the last visit has no line for. */
      kind: "uncounted-slot";
      machineId: string;
      slotCode: string;
      productId: string;
      productName: string;
      units: number;
      /** The previous visit: the last one that counted this slot. */
      countedVisitId: string;
      countedAt: string;
    }
  | {
      /** More pulled than was there, so the level after the visit is below zero. */
      kind: "negative-level";
      machineId: string;
      slotCode: string;
      productId: string;
      productName: string;
      units: number;
      visitId: string;
    };

export interface InventoryValue {
  asOf: CalendarDate;
  /** The last instant of `asOf` in the business's zone: what "on or before" compares with. */
  asOfEnd: string;
  totals: { valueCents: number; units: number; noCostUnits: number };
  /** Machines by name then location, storage last. */
  places: InventoryPlace[];
  warnings: InventoryWarning[];
  /** A draft count on or before `asOf`, newer than any count used. Not in the value until it's complete. */
  unusedStorageDraft: { storageCountId: string; countedOn: CalendarDate } | null;
}

export interface InventoryValueOptions {
  /**
   * Value storage from this count instead of the latest complete one, as an
   * inventory report does. A draft or deleted count counts nothing.
   */
  storageCountId?: string;
}

export interface InventoryService {
  /**
   * What the stock was worth at cost at the end of `asOf`, a business calendar
   * day: each machine as its last visit left it, plus the latest complete
   * storage count on or before it. Valued at the same average cost the P&L
   * uses, so it moves as purchases are logged.
   */
  value(orgId: string, asOf: CalendarDate, options?: InventoryValueOptions): Promise<InventoryValue>;
}
