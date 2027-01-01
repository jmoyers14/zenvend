import type { ApiExpectedSlot } from "../../apiTypes.ts";
import { formatShortDate, formatShortDateTime } from "../../utils/dates.ts";

const needsLook = ({
  unitsSold,
  expectedUnits,
  uncountedProductIds,
  differentPrices,
}: ApiExpectedSlot): boolean =>
  unitsSold > 0 || (expectedUnits ?? 0) < 0 || uncountedProductIds.length > 0 || differentPrices.length > 0;

/** Slots with sales or a warning first, each group still in the machine's order. */
export const slotsInReadingOrder = (slots: readonly ApiExpectedSlot[]): ApiExpectedSlot[] => [
  ...slots.filter(needsLook),
  ...slots.filter((slot) => !needsLook(slot)),
];

/** The day sales start, with the time when the count was that same day. */
export const formatMissingSince = ({
  firstSoldAt,
  countedAt,
  now = new Date(),
}: {
  firstSoldAt: string;
  countedAt: string | null;
  now?: Date;
}): string => {
  const day = formatShortDate(firstSoldAt, { now });
  const isSameDay = countedAt !== null && formatShortDate(countedAt, { now }) === day;
  return isSameDay ? formatShortDateTime(firstSoldAt, { now }) : day;
};
