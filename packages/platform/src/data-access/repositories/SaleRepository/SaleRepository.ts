import type { SaleInput } from "./types.ts";

export * from "./types.ts";

/** Sales reported by card readers. Org-scoped. */
export interface SaleRepository {
  /**
   * Saves a sale once per transaction id. A repeat changes nothing, even one
   * arriving at the same time: the first copy wins.
   */
  record(orgId: string, input: SaleInput): Promise<{ alreadySaved: boolean }>;
}
