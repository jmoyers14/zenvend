import type { CardReader, UnattachedSales } from "@zenvend/platform";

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

/** Sales from before the card reader's first one that were never reported, or may not have been. */
export interface MissingSales {
  /** When the card reader's first sale came. */
  before: string;
  /** False when an earlier reader reported sales since the count: it may have covered that time, or not. */
  isCertain: boolean;
}

/** What one slot should hold now: what its last count left, less what has sold since. */
export interface ExpectedSlot {
  slotCode: string;
  /** What the last count left in it and what it skipped, or the planogram's products when it left nothing. */
  productIds: string[];
  /** Products the slot held at its last count that the visit has no line for. Any at all means it was partly counted. */
  uncountedProductIds: string[];
  /** The latest visit that counted this slot, which may be older than the machine's. Null when none has. */
  lastCount: { countedAt: string; unitsLeft: number } | null;
  /** Since the last count, or ever when there is none. */
  unitsSold: number;
  /**
   * Null without a full count. Below zero when more sold than was left: a
   * count, a mapping or a restock is wrong.
   */
  expectedUnits: number | null;
  /** Set when the card reader's first sale is after this slot's count, so `unitsSold` may be short. */
  missingSales: MissingSales | null;
  /** The sales in `unitsSold` at another price than the slot charged. */
  differentPrices: ReportedPrice[];
}

/**
 * Cash and card cover the time since the machine's latest visit. Unmatched and
 * unrecognized sales go back to the slots' oldest last count, since either may
 * belong to a slot the latest visit skipped.
 */
export interface ExpectedStock {
  cardReader: CardReader;
  /** Null when the machine was never visited. */
  latestVisitAt: string | null;
  /** Null when this card reader has reported no sales here yet; `slots` is then empty. */
  lastSoldAt: string | null;
  /** Surcharges included, as the card reader's provider totals them. */
  cashCents: number;
  cardCents: number;
  /** Set when the card reader's first sale is after the latest visit. */
  missingSales: MissingSales | null;
  /** Units sold under codes that mean none of the machine's slots. */
  unmatchedCodes: { reportedSlotCode: string; unitsSold: number }[];
  /** Transactions of a type we don't recognize, which count as neither units nor money. */
  unrecognizedCount: number;
  /** Every slot, in the machine's order. */
  slots: ExpectedSlot[];
}

/**
 * Sales as card readers reported them, and nothing else. The P&L's units sold
 * come from counting machines at each visit. Both describe the same units, so
 * they may be compared but never added together.
 */
export interface SaleService {
  /** The codes sold through the machine's current card reader, in code order. */
  listReportedSlotCodes(orgId: string, machineId: string): Promise<ReportedSlotCode[]>;
  /** Null when no card reader is linked to the machine. */
  getExpectedStock(orgId: string, machineId: string): Promise<ExpectedStock | null>;
  getNeedingAttention(orgId: string): Promise<SalesNeedingAttention>;
}
