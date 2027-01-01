import type { SaleSource } from "../SaleRepository/types.ts";
import type { FailedSale, FailedSaleInput } from "./types.ts";

export * from "./types.ts";

/** Reported rows waiting for a parser fix. Org-scoped. */
export interface FailedSaleRepository {
  /** Keeps a row once: the same cells failing again, for any reason, change nothing. */
  record(orgId: string, input: FailedSaleInput): Promise<void>;
  countUnresolved(orgId: string): Promise<number>;
  /** Oldest first. */
  findUnresolved(orgId: string, source: SaleSource): Promise<FailedSale[]>;
  /** Stamps `resolvedAt`, unless the row already has one. */
  markResolved(orgId: string, id: string): Promise<void>;
}
