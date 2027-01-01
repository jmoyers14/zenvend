import type { ApiExpectedSlot, ApiMissingSales } from "../../apiTypes.ts";
import { formatShortDate, formatShortDateTime } from "../../utils/dates.ts";

interface SinceVisit {
  /** The machine's latest visit, which may not have counted every slot. */
  latestVisitAt: string | null;
}

export const wasSkipped = ({ lastCount }: ApiExpectedSlot, { latestVisitAt }: SinceVisit): boolean =>
  lastCount !== null && lastCount.countedAt !== latestVisitAt;

const needsLook = (slot: ApiExpectedSlot, { latestVisitAt }: SinceVisit): boolean =>
  slot.unitsSold > 0 ||
  (slot.expectedUnits ?? 0) < 0 ||
  slot.uncountedProductIds.length > 0 ||
  slot.differentPrices.length > 0 ||
  (slot.missingSales !== null && wasSkipped(slot, { latestVisitAt }));

/** Slots with sales or a warning first, each group still in the machine's order. */
export const slotsInReadingOrder = (
  slots: readonly ApiExpectedSlot[],
  { latestVisitAt }: SinceVisit,
): ApiExpectedSlot[] => [
  ...slots.filter((slot) => needsLook(slot, { latestVisitAt })),
  ...slots.filter((slot) => !needsLook(slot, { latestVisitAt })),
];

/** "Sales before Dec 29 are missing", with the time too when the count was that same day. */
export const describeMissingSales = ({
  missingSales: { before, isCertain },
  countedAt,
  now = new Date(),
}: {
  missingSales: ApiMissingSales;
  countedAt: string | null;
  now?: Date;
}): string => {
  const day = formatShortDate(before, { now });
  const isSameDay = countedAt !== null && formatShortDate(countedAt, { now }) === day;
  const start = isSameDay ? formatShortDateTime(before, { now }) : day;
  return `Sales before ${start} ${isCertain ? "are" : "may be"} missing`;
};
