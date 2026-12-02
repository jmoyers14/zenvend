import type { Cents } from "../types/index.ts";
import {
  buildReplacementCosts,
  isUnderTargetMarkup,
  marginFractionAtPrice,
  type ReplacementCost,
  type ReplacementCostLine,
  replacementCostCentsForDisplay,
  suggestedPriceCentsFor,
} from "./suggestedPrice.ts";
import { buildCostBasis, unitCostCentsForDisplay } from "./unitCost.ts";

/**
 * What each product costs and what the machines charge for it. The real sell
 * prices are slot prices in each machine's current planogram, not the
 * product's default price, and they differ by machine.
 */

/** A machine whose current planogram is in play: the caller has already left out retired and deleted ones. */
export interface PricedMachine {
  readonly machineId: string;
  readonly machineName: string;
  readonly slots: readonly {
    readonly slotCode: string;
    readonly productId: string;
    readonly priceCents: Cents;
  }[];
}

/** One price one machine charges for a product, and the slots that charge it. */
export interface MachinePrice {
  readonly machineId: string;
  readonly machineName: string;
  readonly priceCents: Cents;
  readonly slotCodes: readonly string[];
}

export interface PriceRange {
  readonly minPriceCents: Cents;
  readonly maxPriceCents: Cents;
  readonly machineCount: number;
}

/**
 * Index machine prices by product. A product in two slots of one machine at
 * two prices gets two entries; a mixed slot prices every product in it.
 */
export const buildMachinePrices = (
  machines: readonly PricedMachine[],
): Map<string, MachinePrice[]> => {
  // productId → (machineId + price) → entry
  const entries = new Map<string, Map<string, MachinePrice & { slotCodes: string[] }>>();

  for (const machine of machines) {
    for (const slot of machine.slots) {
      const forProduct = entries.get(slot.productId) ?? new Map();
      const key = `${machine.machineId}\u0000${slot.priceCents}`;
      const entry = forProduct.get(key) ?? {
        machineId: machine.machineId,
        machineName: machine.machineName,
        priceCents: slot.priceCents,
        slotCodes: [],
      };
      if (!entry.slotCodes.includes(slot.slotCode)) {
        entry.slotCodes.push(slot.slotCode);
      }
      forProduct.set(key, entry);
      entries.set(slot.productId, forProduct);
    }
  }

  const byProduct = new Map<string, MachinePrice[]>();
  for (const [productId, forProduct] of entries) {
    const prices = [...forProduct.values()].sort(
      (a, b) =>
        a.machineName.localeCompare(b.machineName) ||
        a.machineId.localeCompare(b.machineId) ||
        a.priceCents - b.priceCents,
    );
    byProduct.set(productId, prices);
  }
  return byProduct;
};

/** Null when the product is in no machine. */
export const priceRangeFor = (prices: readonly MachinePrice[]): PriceRange | null => {
  if (prices.length === 0) {
    return null;
  }
  const cents = prices.map((price) => price.priceCents);
  return {
    minPriceCents: Math.min(...cents),
    maxPriceCents: Math.max(...cents),
    machineCount: new Set(prices.map((price) => price.machineId)).size,
  };
};

export interface LastPurchase extends ReplacementCost {
  /** Display only; never multiply it by a count. */
  readonly unitCostCents: Cents;
}

export interface MachinePriceWithMargin extends MachinePrice {
  /** Against the last price paid. Null when there is no cost yet. */
  readonly marginFraction: number | null;
  readonly isUnderTargetMarkup: boolean;
}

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
  readonly machinePrices: readonly MachinePriceWithMargin[];
}

const withMargin = (
  price: MachinePrice,
  cost: ReplacementCost | undefined,
): MachinePriceWithMargin => ({
  ...price,
  marginFraction: cost ? marginFractionAtPrice(price.priceCents, cost) : null,
  isUnderTargetMarkup: cost ? isUnderTargetMarkup(price.priceCents, cost) : false,
});

const buildLastPurchase = (cost: ReplacementCost | undefined): LastPurchase | null =>
  cost ? { ...cost, unitCostCents: replacementCostCentsForDisplay(cost) } : null;

/**
 * One row per product in `productIds`, in that order. Purchase lines arrive
 * with packs already expanded, so a pack-only purchase needs nothing special.
 */
export const buildProductPricing = ({
  productIds,
  purchaseLines,
  machines,
}: {
  productIds: readonly string[];
  purchaseLines: readonly ReplacementCostLine[];
  machines: readonly PricedMachine[];
}): ProductPricing[] => {
  const replacementCosts = buildReplacementCosts(purchaseLines);
  const costBasis = buildCostBasis(purchaseLines);
  const machinePrices = buildMachinePrices(machines);

  return productIds.map((productId) => {
    const cost = replacementCosts.get(productId);
    const basis = costBasis.get(productId);
    const prices = machinePrices.get(productId) ?? [];
    return {
      productId,
      lastPurchase: buildLastPurchase(cost),
      averageUnitCostCents: basis ? unitCostCentsForDisplay(basis) : null,
      suggestedPriceCents: cost ? suggestedPriceCentsFor(cost) : null,
      priceRange: priceRangeFor(prices),
      machinePrices: prices.map((price) => withMargin(price, cost)),
    };
  });
};
