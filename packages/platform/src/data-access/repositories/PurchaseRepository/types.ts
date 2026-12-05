import type { ReplacementCostLine } from "@zenvend/domain";

/**
 * Purchase entity — one stock-buying run. Lines store the TOTAL cost, not a
 * unit cost: $14.99 / 30 doesn't divide evenly, and the total is what the
 * receipt says. Weighted-average unit cost is derived from these at read time.
 */
export interface PurchaseLine {
  productId: string;
  units: number;
  totalCostCents: number;
  /** Set when this line came from expanding a pack — provenance only. */
  packId: string | null;
}

export interface Purchase {
  id: string;
  purchasedAt: string;
  vendor: string;
  lines: PurchaseLine[];
  /** What the receipt says you paid, when recorded. Null when not entered. */
  receiptTotalCents: number | null;
  notes: string | null;
  /** Client-minted idempotency key. Required, and unique per org. */
  clientRequestId: string;
  createdAt: string;
  updatedAt: string;
}

/** One purchase line of one product, with its purchase's id, date and vendor: a product's purchase history. */
export interface ProductPurchaseLine extends ReplacementCostLine {
  readonly packId: string | null;
}

export type PurchaseInput = Omit<Purchase, "id" | "createdAt" | "updatedAt">;

/**
 * What an edit may change — everything except the idempotency key. Rewriting
 * `clientRequestId` on update would strand the key the submitting client still
 * retries under, so a later retry would create a SECOND purchase instead of
 * getting the original back. The type is what keeps that from happening.
 */
export type PurchaseUpdate = Omit<PurchaseInput, "clientRequestId">;

/**
 * A position in the purchases list. purchasedAt is NOT unique — several supply
 * runs share a date, and the web form stamps every purchase at local midday —
 * so a position is the PAIR (purchasedAt, id). Comparing dates alone would
 * re-show or skip every row sharing a date at a page boundary.
 */
export interface PurchaseCursor {
  /** Millisecond-precision ISO instant, exactly as `Purchase.purchasedAt`. */
  purchasedAt: string;
  /** 24-hex ObjectId; the tiebreaker, sorted in the same direction. */
  id: string;
}

/** A window on purchasedAt. */
export interface PurchaseDateRange {
  /** Inclusive lower bound on purchasedAt, as an ISO instant. */
  from?: string | null;
  /** Inclusive upper bound on purchasedAt, as an ISO instant. */
  to?: string | null;
}

export interface PurchaseListQuery extends PurchaseDateRange {
  /** Rows to return. The repository reads one more to learn if more exist. */
  limit: number;
  /** Start STRICTLY AFTER this position in (purchasedAt desc, _id desc). */
  cursor?: PurchaseCursor | null;
}

export interface PurchasePage {
  items: Purchase[];
  /** At least one more row exists after `items`. */
  hasMore: boolean;
}

/** What every live purchase in a date range adds up to. */
export interface PurchaseSummary {
  /** Sum of every line's totalCostCents — the same figure each row shows. */
  spentCents: number;
  count: number;
}
