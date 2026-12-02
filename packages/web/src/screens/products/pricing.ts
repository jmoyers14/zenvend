import {
  type Cents,
  grossPerUnitCentsAtPrice,
  isUnderTargetMarkup,
  marginFractionAtPrice,
} from "@zenvend/domain";
import type { ApiLastPurchase, ApiProductPricing } from "../../apiTypes.ts";

/**
 * Shaping for the pricing columns and the product form's hint. Assembly only —
 * every figure comes from a domain function or the server, so iOS and a future
 * caller cannot drift from what the web shows.
 */
interface PricingDisplay {
  /** Null at a zero price — an empty form field parses to zero. */
  readonly marginFraction: number | null;
  readonly grossPerUnitCents: Cents;
  readonly isUnderTarget: boolean;
}

/**
 * The figures that move with the price, for the product form to recompute on
 * each keystroke. Unit cost and the suggestion come from the server as they are.
 */
export const buildPricingDisplay = (
  lastPurchase: ApiLastPurchase,
  priceCents: Cents,
): PricingDisplay => ({
  marginFraction: marginFractionAtPrice(priceCents, lastPurchase),
  grossPerUnitCents: grossPerUnitCentsAtPrice(priceCents, lastPurchase),
  isUnderTarget: isUnderTargetMarkup(priceCents, lastPurchase),
});

/**
 * A reprice is a fix for a price already charged under target; otherwise the
 * product is in no machine and the figure is a starting price for a new slot.
 */
export interface PriceSuggestion {
  readonly priceCents: Cents;
  readonly isReprice: boolean;
}

interface InMachinesDisplay {
  /** At the lowest machine price, the worst case. Null with no cost yet. */
  readonly marginFraction: number | null;
  readonly isUnderTarget: boolean;
  readonly suggestion: PriceSuggestion | null;
}

/** The Margin and Suggest columns for one product. */
export const buildInMachinesDisplay = ({
  priceRange,
  machinePrices,
  suggestedPriceCents,
}: ApiProductPricing): InMachinesDisplay => {
  const cheapest = machinePrices.find(
    (price) => price.priceCents === priceRange?.minPriceCents,
  );
  const isUnderTarget = cheapest?.isUnderTargetMarkup ?? false;
  // A $0 slot is never "under target" by the markup rule, but it needs a price most of all.
  const needsReprice = isUnderTarget || priceRange?.minPriceCents === 0;

  return {
    marginFraction: cheapest?.marginFraction ?? null,
    isUnderTarget,
    suggestion:
      suggestedPriceCents !== null && (priceRange === null || needsReprice)
        ? { priceCents: suggestedPriceCents, isReprice: priceRange !== null }
        : null,
  };
};
