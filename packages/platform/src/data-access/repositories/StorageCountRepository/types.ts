import type { CalendarDate } from "@zenvend/domain";

export type StorageCountStatus = "draft" | "complete";

/** Units of one product on the storage shelves. */
export interface StorageCountLine {
  productId: string;
  units: number;
}

/**
 * What was on the storage shelves on one business day. A draft is never used
 * for a value, so a half-entered count can't make storage look smaller than it is.
 */
export interface StorageCount {
  id: string;
  countedOn: CalendarDate;
  status: StorageCountStatus;
  lines: StorageCountLine[];
  notes: string | null;
  /** Client-minted idempotency key. Required, and unique per org. */
  clientRequestId: string;
  createdAt: string;
  updatedAt: string;
}

export type StorageCountInput = Omit<StorageCount, "id" | "createdAt" | "updatedAt">;

/** Everything but the idempotency key, which an edit must never rewrite. */
export type StorageCountUpdate = Omit<StorageCountInput, "clientRequestId">;
