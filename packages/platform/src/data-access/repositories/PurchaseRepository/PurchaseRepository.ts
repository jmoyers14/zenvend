import type { CostBasisLine, ReplacementCostLine } from "@zenvend/domain";
import type {
  Purchase,
  PurchaseDateRange,
  ProductPurchaseLine,
  PurchaseInput,
  PurchaseListQuery,
  PurchasePage,
  PurchaseSummary,
  PurchaseUpdate,
} from "./types.ts";

export * from "./types.ts";

/**
 * Persistence boundary for purchases. Org-scoped; deletes are soft and reads
 * exclude soft-deleted documents.
 */
export interface PurchaseRepository {
  /**
   * One page of the org's purchases, newest first, keyed on
   * (purchasedAt desc, _id desc). Replaces an unbounded findByOrg: this is the
   * only list in the app that grows without limit.
   */
  findPageByOrg(orgId: string, query: PurchaseListQuery): Promise<PurchasePage>;
  /** Spend and count over every purchase findPageByOrg would page through. */
  findSummaryByOrg(orgId: string, range: PurchaseDateRange): Promise<PurchaseSummary>;
  findById(orgId: string, id: string): Promise<Purchase | null>;
  /**
   * Every line of every live purchase in the org, flattened — the P&L engine's
   * cost-basis input. Projected to the three fields it reads.
   *
   * Unpaginated and unwindowed on purpose: the weighted average is ALL-TIME per
   * product, so a page would cost goods against part of their history and a
   * date window would stop a late receipt correcting what it should.
   */
  findCostBasisLines(orgId: string): Promise<CostBasisLine[]>;
  /**
   * The same flattened read for the PRICING basis — every live line plus its
   * purchase's id, date and vendor. A sibling rather than extra fields on
   * findCostBasisLines, so the P&L read path keeps its narrow projection.
   */
  findReplacementCostLines(orgId: string): Promise<ReplacementCostLine[]>;
  /**
   * Every live line of one product, newest purchase first. A purchase with two
   * lines of the product (loose and in a pack) returns both.
   */
  findLinesByProduct(orgId: string, productId: string): Promise<ProductPurchaseLine[]>;
  /**
   * The idempotency read, for clients that submit a key (the phone). Returns
   * null for the web's keyless purchases — a null key matches nothing.
   */
  findByClientRequestId(
    orgId: string,
    clientRequestId: string,
  ): Promise<Purchase | null>;
  create(orgId: string, data: PurchaseInput): Promise<Purchase>;
  /** Cannot change `clientRequestId` — see PurchaseUpdate for why. */
  update(orgId: string, id: string, data: PurchaseUpdate): Promise<Purchase | null>;
  softDelete(orgId: string, id: string): Promise<void>;
}
