import type { Cents } from "@zenvend/domain";
import type { ApiPriceRange, ApiProductMachine } from "../../apiTypes.ts";

export type PriceRange = Pick<ApiPriceRange, "minPriceCents" | "maxPriceCents">;

interface DetailSummary {
  /** Across every slot of every machine. Null when the product is in no machine. */
  readonly priceRange: PriceRange | null;
  /** Null when no machine's last visit counted the product. */
  readonly unitsLeft: number | null;
  readonly unvisitedMachineCount: number;
}

const priceRangeOf = (prices: readonly Cents[]): PriceRange | null =>
  prices.length === 0
    ? null
    : { minPriceCents: Math.min(...prices), maxPriceCents: Math.max(...prices) };

/** The summary cards above the tabs. */
export const buildDetailSummary = (machines: readonly ApiProductMachine[]): DetailSummary => {
  const counted = machines.flatMap((machine) =>
    machine.unitsLeft === null ? [] : [machine.unitsLeft],
  );
  return {
    priceRange: priceRangeOf(
      machines.flatMap((machine) => machine.slots.map((slot) => slot.priceCents)),
    ),
    unitsLeft: counted.length > 0 ? counted.reduce((sum, units) => sum + units, 0) : null,
    unvisitedMachineCount: machines.filter((machine) => machine.lastVisitAt === null).length,
  };
};

interface MachineDisplay extends PriceRange {
  /** At the cheapest slot, the worst case. Null with no cost yet. */
  readonly marginFraction: number | null;
  readonly isUnderTargetMarkup: boolean;
}

/** One machine card's price and margin. A machine always has at least one slot of the product. */
export const buildMachineDisplay = ({ slots }: ApiProductMachine): MachineDisplay => {
  const cheapest = slots.reduce((low, slot) => (slot.priceCents < low.priceCents ? slot : low));
  return {
    minPriceCents: cheapest.priceCents,
    maxPriceCents: Math.max(...slots.map((slot) => slot.priceCents)),
    marginFraction: cheapest.marginFraction,
    isUnderTargetMarkup: cheapest.isUnderTargetMarkup,
  };
};
