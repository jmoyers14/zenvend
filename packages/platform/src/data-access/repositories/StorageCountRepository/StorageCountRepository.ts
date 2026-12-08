import type { CalendarDate } from "@zenvend/domain";
import type {
  StorageCount,
  StorageCountInput,
  StorageCountStatus,
  StorageCountUpdate,
} from "./types.ts";

export * from "./types.ts";

/**
 * Persistence boundary for storage counts. Org-scoped; deletes are soft and
 * reads exclude soft-deleted documents. One live count per org and day.
 */
export interface StorageCountRepository {
  /** Every live count, newest day first. */
  findByOrg(orgId: string): Promise<StorageCount[]>;
  findById(orgId: string, id: string): Promise<StorageCount | null>;
  findByDay(orgId: string, countedOn: CalendarDate): Promise<StorageCount | null>;
  /** The live count with the latest `countedOn` on or before `day`, optionally of one status. */
  findLatestOnOrBefore(
    orgId: string,
    day: CalendarDate,
    options?: { status?: StorageCountStatus },
  ): Promise<StorageCount | null>;
  /** Includes soft-deleted counts: a retried create must find its original. */
  findByClientRequestId(orgId: string, clientRequestId: string): Promise<StorageCount | null>;
  create(orgId: string, data: StorageCountInput): Promise<StorageCount>;
  update(orgId: string, id: string, data: StorageCountUpdate): Promise<StorageCount | null>;
  /** Null when the count isn't there or was deleted. */
  markComplete(orgId: string, id: string): Promise<StorageCount | null>;
  softDelete(orgId: string, id: string): Promise<void>;
}
