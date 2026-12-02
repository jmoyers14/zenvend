import type { ProductPricing } from "@zenvend/domain";

export type { ProductPricing };

export interface PricingService {
  /** One row per product, in product-list order; a product never bought has a null cost, not a zero. */
  list(orgId: string): Promise<ProductPricing[]>;
}
