import type { Cents } from "@zenvend/domain";
import type { ApiProductMachine } from "../../apiTypes.ts";

/**
 * Shaping for the product detail page. Assembly only: units left and margins
 * come from the server, so the phone shows the same numbers.
 */
interface PriceSpan {
  readonly minPriceCents: Cents;
  readonly maxPriceCents: Cents;
}

interface DetailSummary {
  /** Across every slot of every machine. Null when the product is in no machine. */
  readonly priceRange: PriceSpan | null;
  /** Null when no machine's last visit counted the product. */
  readonly unitsLeft: number | null;
  readonly unvisitedMachineCount: number;
}

const priceSpanOf = (prices: readonly Cents[]): PriceSpan | null =>
  prices.length === 0
    ? null
    : { minPriceCents: Math.min(...prices), maxPriceCents: Math.max(...prices) };

/** The summary cards above the tabs. */
export const buildDetailSummary = (machines: readonly ApiProductMachine[]): DetailSummary => {
  const counted = machines.flatMap((machine) =>
    machine.unitsLeft === null ? [] : [machine.unitsLeft],
  );
  return {
    priceRange: priceSpanOf(
      machines.flatMap((machine) => machine.slots.map((slot) => slot.priceCents)),
    ),
    unitsLeft: counted.length > 0 ? counted.reduce((sum, units) => sum + units, 0) : null,
    unvisitedMachineCount: machines.filter((machine) => machine.lastVisitAt === null).length,
  };
};

interface MachineDisplay extends PriceSpan {
  /** At the cheapest slot, the worst case. Null with no cost yet. */
  readonly marginFraction: number | null;
  readonly isUnderTarget: boolean;
}

/** One machine card's price and margin. A machine always has at least one slot of the product. */
export const buildMachineDisplay = ({ slots }: ApiProductMachine): MachineDisplay => {
  const cheapest = slots.reduce((low, slot) => (slot.priceCents < low.priceCents ? slot : low));
  return {
    minPriceCents: cheapest.priceCents,
    maxPriceCents: Math.max(...slots.map((slot) => slot.priceCents)),
    marginFraction: cheapest.marginFraction,
    isUnderTarget: cheapest.isUnderTargetMarkup,
  };
};
