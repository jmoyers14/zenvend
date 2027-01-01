import type { ApiExpectedSlot, ApiMissingSales } from "../../apiTypes.ts";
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
