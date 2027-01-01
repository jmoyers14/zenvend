/**
 * Which slot a card reader's code means, and what that slot held when it sold.
 * A code means the slot it is mapped to, or else the slot with the same number
 * once leading zeros are gone.
 */

interface MachineSlots {
  /** One array per shelf. */
  slots: readonly (readonly string[])[];
  slotCodeMappings: readonly { reportedSlotCode: string; slotCode: string }[];
}

interface PlanogramVersion {
  effectiveFrom: string;
  slots: readonly { slotCode: string; productId: string; priceCents: number }[];
}

export interface SlotWhenSold {
  /** Front to back; more than one in a mixed slot. */
  productIds: string[];
  priceCents: number;
}

/** The slot a code matches by number, whatever it is mapped to. */
export const automaticSlotCodeFor = (
  reportedSlotCode: string,
  { slots }: Pick<MachineSlots, "slots">,
): string | null => {
  const withoutZeros = reportedSlotCode.replace(/^0+/, "");
  return slots.flat().find((slotCode) => slotCode === withoutZeros) ?? null;
};

export const slotCodeFor = (reportedSlotCode: string, machine: MachineSlots): string | null => {
  const mapping = machine.slotCodeMappings.find((candidate) => candidate.reportedSlotCode === reportedSlotCode);
  return mapping?.slotCode ?? automaticSlotCodeFor(reportedSlotCode, machine);
};

/**
 * The slot in the planogram in effect at `soldAt`. Null when that planogram
 * didn't fill it. `planograms` are newest first.
 */
export const slotWhenSold = ({
  slotCode,
  soldAt,
  planograms,
}: {
  slotCode: string;
  soldAt: string;
  planograms: readonly PlanogramVersion[];
}): SlotWhenSold | null => {
  const planogram = planograms.find(({ effectiveFrom }) => effectiveFrom <= soldAt);
  const entries = planogram?.slots.filter((slot) => slot.slotCode === slotCode) ?? [];
  const [first] = entries;
  if (!first) {
    return null;
  }
  // Every product in a mixed slot shares the slot's price.
  return { productIds: entries.map(({ productId }) => productId), priceCents: first.priceCents };
};
