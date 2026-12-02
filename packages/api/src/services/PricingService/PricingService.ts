import type { Cents } from "@zenvend/domain";

/** The latest purchase line. Units and total are kept apart, as in the domain's ReplacementCost. */
export interface LastPurchase {
  units: number;
  totalCostCents: Cents;
  /** Display only; never multiply it by a count. */
  unitCostCents: Cents;
  purchasedAt: string;
  vendor: string;
}

export interface PriceRange {
  minPriceCents: Cents;
  maxPriceCents: Cents;
  machineCount: number;
}

/** One price one machine charges for a product, the slots that charge it, and the margin it makes. */
export interface MachinePrice {
  machineId: string;
  machineName: string;
  priceCents: Cents;
  slotCodes: string[];
  /** Against the last price paid. Null when there is no cost yet. */
  marginFraction: number | null;
  isUnderTargetMarkup: boolean;
}

/**
 * What one product costs and what the machines charge for it. The real sell
 * prices are slot prices in each machine's current planogram, not the
 * product's default price, and they differ by machine.
 */
export interface ProductPricing {
  productId: string;
  /** Null when the product has never been bought: no cost yet, never $0. */
  lastPurchase: LastPurchase | null;
  /** All-time weighted average, display only. Null with no purchase or no units. */
  averageUnitCostCents: Cents | null;
  /** From the last purchase. Null with no purchase, or for a free one. */
  suggestedPriceCents: Cents | null;
  /** Null when the product is in no machine. */
  priceRange: PriceRange | null;
  machinePrices: MachinePrice[];
}

export interface PricingService {
  /** One row per product, in product-list order; a product never bought has a null cost, not a zero. */
  list(orgId: string): Promise<ProductPricing[]>;
}
