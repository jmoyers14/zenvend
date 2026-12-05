import type { Cents } from "@zenvend/domain";
import type { Product } from "@zenvend/platform";
import type { LastPurchase } from "../PricingService/PricingService.ts";

/** What one unit costs, the same figures `products.pricing` gives for this product. */
export interface ProductCost {
  /** Null when the product has never been bought: no cost yet, never $0. */
  lastPurchase: LastPurchase | null;
  averageUnitCostCents: Cents | null;
  suggestedPriceCents: Cents | null;
}

/** One slot holding the product in a machine's current planogram. */
export interface ProductSlot {
  slotCode: string;
  priceCents: Cents;
  /** Against the last price paid. Null when there is no cost yet. */
  marginFraction: number | null;
  isUnderTargetMarkup: boolean;
  /** Another product is in the slot too; `unitsLeft` is still only this product's. */
  isShared: boolean;
  /** Left when the last visit walked away. Null when that visit did not count this product here. */
  unitsLeft: number | null;
}

/** A selling machine whose current planogram holds the product. */
export interface ProductMachine {
  machineId: string;
  machineName: string;
  locationId: string;
  /** Null when the machine's location has been deleted. */
  locationName: string | null;
  /** Null when the machine has never been visited. */
  lastVisitAt: string | null;
  /** Summed over the counted slots. Null when no slot of the product was counted. */
  unitsLeft: number | null;
  slots: ProductSlot[];
}

/** One purchase that included the product, totalled over its lines of this product. */
export interface ProductPurchase {
  purchaseId: string;
  purchasedAt: string;
  vendor: string;
  units: number;
  totalCostCents: Cents;
  /** Display only. Null for a line with no units. */
  unitCostCents: Cents | null;
  /** The packs the units came in; empty when bought loose. */
  packNames: string[];
}

/**
 * Everything the product detail screen shows in one read, so a phone on weak
 * signal makes one request.
 */
export interface ProductDetail {
  product: Product;
  cost: ProductCost;
  /** By machine name. */
  machines: ProductMachine[];
  /** Newest first. */
  purchases: ProductPurchase[];
}

export interface ProductDetailService {
  /** Throws NOT_FOUND for a missing or deleted product. */
  get(orgId: string, productId: string): Promise<ProductDetail>;
}
