import type { FailedSaleInput } from "./types.ts";

export * from "./types.ts";

/** Reported rows waiting for a parser fix. Org-scoped. */
export interface FailedSaleRepository {
  /** Keeps a row once: the same cells failing again, for any reason, change nothing. */
  record(orgId: string, input: FailedSaleInput): Promise<void>;
  countUnresolved(orgId: string): Promise<number>;
}
