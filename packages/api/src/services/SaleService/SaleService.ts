import type { UnattachedSales } from "@zenvend/platform";

export type { UnattachedSales };

/** Units a code sold at one price, against what its slot charged at the time. */
export interface ReportedPrice {
  priceCents: number;
  /** The slot's price in the planogram in effect when these sold. Null when the
   * code has no slot, or that planogram didn't fill it. */
  slotPriceCents: number | null;
  isDifferent: boolean;
  unitsSold: number;
  lastSoldAt: string;
}

/** A code the machine's card reader has sent, and the slot it means. */
export interface ReportedSlotCode {
  /** Exactly as sent. */
  reportedSlotCode: string;
  /** The planogram's slot. Null when nothing matches. */
  slotCode: string | null;
  /** The slot it matches by number when it has no mapping. */
  automaticSlotCode: string | null;
  /** Newest first. */
  prices: ReportedPrice[];
}

export interface SalesNeedingAttention {
  /** Card readers with sales that belong to no machine. */
  unattached: UnattachedSales[];
  /** Reported rows that couldn't be read. */
  failedSaleCount: number;
}

/**
 * Sales as card readers reported them, and nothing else: the P&L's units sold
 * come from counting machines at each visit, never from here.
 */
export interface SaleService {
  /** The codes sold through the machine's current card reader, in code order. */
  listReportedSlotCodes(orgId: string, machineId: string): Promise<ReportedSlotCode[]>;
  getNeedingAttention(orgId: string): Promise<SalesNeedingAttention>;
}
