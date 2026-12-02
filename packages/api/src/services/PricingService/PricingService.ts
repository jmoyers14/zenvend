import type { Cents, ReplacementCost } from "@zenvend/domain";

export interface LastPurchase extends ReplacementCost {
  /** Display only; never multiply it by a count. */
  readonly unitCostCents: Cents;
}

export interface PriceRange {
  readonly minPriceCents: Cents;
  readonly maxPriceCents: Cents;
  readonly machineCount: number;
}

/** One price one machine charges for a product, the slots that charge it, and the margin it makes. */
export interface MachinePrice {
  readonly machineId: string;
  readonly machineName: string;
  readonly priceCents: Cents;
  readonly slotCodes: readonly string[];
  /** Against the last price paid. Null when there is no cost yet. */
  readonly marginFraction: number | null;
  readonly isUnderTargetMarkup: boolean;
}

/**
 * What one product costs and what the machines charge for it. The real sell
 * prices are slot prices in each machine's current planogram, not the
 * product's default price, and they differ by machine.
 */
export interface ProductPricing {
  readonly productId: string;
  /** Null when the product has never been bought: no cost yet, never $0. */
  readonly lastPurchase: LastPurchase | null;
  /** All-time weighted average, display only. Null with no purchase or no units. */
  readonly averageUnitCostCents: Cents | null;
  /** From the last purchase. Null with no purchase, or for a free one. */
  readonly suggestedPriceCents: Cents | null;
  /** Null when the product is in no machine. */
  readonly priceRange: PriceRange | null;
  readonly machinePrices: readonly MachinePrice[];
}

export interface PricingService {
  /** One row per product, in product-list order; a product never bought has a null cost, not a zero. */
  list(orgId: string): Promise<ProductPricing[]>;
}
