import type { Machine, Planogram, PlanogramSlot } from "@zenvend/platform";

/** One slot of a machine that is selling, as its current planogram has it. */
export interface SellingSlot {
  readonly machine: Machine;
  readonly slot: PlanogramSlot;
}

/**
 * Every slot of every active machine's current planogram, in planogram order.
 * Retired machines are skipped because nothing sells at their prices. Shared by
 * pricing and product detail so both agree on where a product is sold.
 */
export const buildSellingSlots = (
  currentPlanograms: readonly Planogram[],
  machines: readonly Machine[],
): SellingSlot[] => {
  const sellingById = new Map(
    machines.filter((machine) => machine.active).map((machine) => [machine.id, machine]),
  );
  return currentPlanograms.flatMap((planogram) => {
    const machine = sellingById.get(planogram.machineId);
    return machine ? planogram.slots.map((slot) => ({ machine, slot })) : [];
  });
};
