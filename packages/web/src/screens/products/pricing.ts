import {
  type Cents,
  grossPerUnitCentsAtPrice,
  isUnderTargetMarkup,
  marginFractionAtPrice,
  replacementCostCentsForDisplay,
  suggestedPriceCentsFor,
} from "@zenvend/domain";
import type { ApiLastPurchase, ApiPriceRange, ApiProductPricing } from "../../apiTypes.ts";

/**
 * Shaping for the pricing columns and the product form's hint. Assembly only —
 * every figure comes from a domain function or the server, so iOS and a future
 * caller cannot drift from what the web shows.
 */
export interface PricingDisplay {
  readonly unitCostCents: Cents;
  readonly suggestedPriceCents: Cents | null;
  /** Null at a zero price — an empty form field parses to zero. */
  readonly marginFraction: number | null;
  readonly grossPerUnitCents: Cents;
  readonly isUnderTarget: boolean;
}

/**
 * Every pricing figure for one product at one candidate price. Takes the price
 * as an argument rather than reading the saved one, so the product form can
 * recompute against the field on each keystroke.
 */
export const buildPricingDisplay = (
  lastPurchase: ApiLastPurchase,
  priceCents: Cents,
): PricingDisplay => ({
  unitCostCents: replacementCostCentsForDisplay(lastPurchase),
  suggestedPriceCents: suggestedPriceCentsFor(lastPurchase),
  marginFraction: marginFractionAtPrice(priceCents, lastPurchase),
  grossPerUnitCents: grossPerUnitCentsAtPrice(priceCents, lastPurchase),
  isUnderTarget: isUnderTargetMarkup(priceCents, lastPurchase),
});

/**
 * `reprice`: the cheapest machine price is under target. `new-slot`: the
 * product is in no machine, so the figure is a starting price, not a fix.
 */
export type PriceSuggestion =
  | { readonly kind: "reprice"; readonly priceCents: Cents }
  | { readonly kind: "new-slot"; readonly priceCents: Cents };

export interface InMachinesDisplay {
  /** Null when the product is in no machine. */
  readonly range: ApiPriceRange | null;
  /** At the lowest machine price, the worst case. Null with no cost yet. */
  readonly marginFraction: number | null;
  readonly isUnderTarget: boolean;
  readonly suggestion: PriceSuggestion | null;
}

/** The In machines and Suggest columns for one product. */
export const buildInMachinesDisplay = (pricing: ApiProductPricing): InMachinesDisplay => {
  const { priceRange, machinePrices, suggestedPriceCents } = pricing;
  const cheapest = machinePrices.find(
    (price) => price.priceCents === priceRange?.minPriceCents,
  );
  const marginFraction = cheapest?.marginFraction ?? null;
  const isUnderTarget = cheapest?.isUnderTargetMarkup ?? false;

  return {
    range: priceRange,
    marginFraction,
    isUnderTarget,
    suggestion: suggestionFor({ priceRange, suggestedPriceCents, isUnderTarget }),
  };
};

const suggestionFor = ({
  priceRange,
  suggestedPriceCents,
  isUnderTarget,
}: {
  priceRange: ApiPriceRange | null;
  suggestedPriceCents: Cents | null;
  isUnderTarget: boolean;
}): PriceSuggestion | null => {
  if (suggestedPriceCents === null) {
    return null;
  }
  if (priceRange === null) {
    return { kind: "new-slot", priceCents: suggestedPriceCents };
  }
  // A $0 slot is never "under target" by the markup rule, but it needs a price most of all.
  if (isUnderTarget || priceRange.minPriceCents === 0) {
    return { kind: "reprice", priceCents: suggestedPriceCents };
  }
  return null;
};
