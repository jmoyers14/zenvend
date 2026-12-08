import type { CalendarDate } from "@zenvend/domain";
import type { StorageCount, StorageCountLine } from "@zenvend/platform";

export type { StorageCount, StorageCountLine };

/** What a client sends to start a count. A product left out was left blank. */
export interface StorageCountDraft {
  countedOn: CalendarDate;
  lines: StorageCountLine[];
  notes: string | null;
  /** Client-minted idempotency key, minted once per new count. */
  clientRequestId: string;
}

/** What a client sends to edit a count: everything but the key, which is fixed at create. */
export type StorageCountEditDraft = Omit<StorageCountDraft, "clientRequestId">;

export interface StorageCountService {
  /** Every count, newest day first. */
  list(orgId: string): Promise<StorageCount[]>;
  /** Throws NOT_FOUND for a count that isn't there or was deleted. */
  get(orgId: string, id: string): Promise<StorageCount>;
  /**
   * Starts a draft. A day that already has a count gets that count back
   * instead, so "new count for Nov 30" twice opens one count. A retry of a
   * count deleted since throws NOT_FOUND.
   */
  create(orgId: string, draft: StorageCountDraft): Promise<StorageCount>;
  /** Replaces the lines, day and notes. Keeps the status. */
  update(orgId: string, id: string, edit: StorageCountEditDraft): Promise<StorageCount>;
  /** Marks a count complete, so values use it. A product with no line counts as 0. */
  complete(orgId: string, id: string): Promise<StorageCount>;
  remove(orgId: string, id: string): Promise<void>;
}
