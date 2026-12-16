const MS_PER_DAY = 86_400_000;

export const MINIMUM_KNOWN_DAYS = 7;

/** One machine's measured selling of one product over a period. */
export interface MachineRate {
  units: number;
  /** Days covered by its measured intervals, overlaps counted once. */
  knownDays: number;
  /** The product still has a slot in the machine's layout at the period's end. */
  isCarrying: boolean;
}

/** Whether a machine's pace counts toward a product's rate. Its units sold count
 *  in units and revenue regardless. */
export const countsTowardRate = (machine: {
  isCarrying: boolean;
  knownDays: number;
}): boolean => machine.isCarrying && machine.knownDays >= MINIMUM_KNOWN_DAYS;

/** The business's units a day: each counting machine's own pace, added up.
 *  Null ("too new to tell") when no machine counts. */
export const perDayAcross = (machines: readonly MachineRate[]): number | null => {
  const counting = machines.filter(countsTowardRate);
  if (counting.length === 0) {
    return null;
  }
  return counting.reduce((sum, machine) => sum + machine.units / machine.knownDays, 0);
};

/** Length of the union of the spans, in elapsed days. Two slots selling over
 *  the same week are one week of data, not two. */
export const knownDaysIn = (
  spans: readonly { from: string; to: string }[],
): number => {
  const ordered = spans
    .map((span) => ({ start: Date.parse(span.from), end: Date.parse(span.to) }))
    .sort((a, b) => a.start - b.start);

  let totalMs = 0;
  let current: { start: number; end: number } | null = null;
  for (const span of ordered) {
    if (current === null || span.start > current.end) {
      totalMs += current ? current.end - current.start : 0;
      current = { ...span };
      continue;
    }
    current.end = Math.max(current.end, span.end);
  }
  totalMs += current ? current.end - current.start : 0;
  return totalMs / MS_PER_DAY;
};
