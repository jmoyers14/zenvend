import type { CalendarDate } from "@zenvend/domain";
import type { InventoryReport, InventoryReportInput, InventoryReportSnapshot } from "./types.ts";

export * from "./types.ts";

/**
 * Persistence boundary for inventory reports. Org-scoped; deletes are soft and
 * reads exclude soft-deleted documents. One live report per org and day.
 *
 * Each status change is conditional on the current status, so a Finish racing
 * a Reopen can't leave a draft holding a snapshot. Those methods return null
 * when the report isn't there, was deleted, or isn't in the status they need.
 */
export interface InventoryReportRepository {
  /** Live reports, newest day first. */
  findByOrg(orgId: string): Promise<InventoryReport[]>;
  findById(orgId: string, id: string): Promise<InventoryReport | null>;
  findByAsOf(orgId: string, asOf: CalendarDate): Promise<InventoryReport | null>;
  /** Includes soft-deleted reports: a retried start must find its original. */
  findByClientRequestId(orgId: string, clientRequestId: string): Promise<InventoryReport | null>;
  create(orgId: string, data: InventoryReportInput): Promise<InventoryReport>;
  /** Drafts only. */
  setStorageCount(orgId: string, id: string, storageCountId: string): Promise<InventoryReport | null>;
  /** Drafts only: stores the snapshot and makes the report finished. */
  markFinished(orgId: string, id: string, snapshot: InventoryReportSnapshot): Promise<InventoryReport | null>;
  /** Finished reports only: clears the snapshot and makes the report a draft again. */
  markDraft(orgId: string, id: string): Promise<InventoryReport | null>;
  /** Drafts only. Returns whether a report was deleted. */
  softDelete(orgId: string, id: string): Promise<boolean>;
}
