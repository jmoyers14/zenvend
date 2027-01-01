import { BUSINESS_TIME_ZONE, formatCents, slotCodeFor, slotWhenSold } from "@zenvend/domain";
import type { Email, Machine, Planogram, Sale, SaleItem } from "@zenvend/platform";

const SETTINGS_URL = "https://zenvend.app/settings";

const PAYMENT_LABELS = { cash: "Cash", card: "Card" };

const soldAtFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

// British English, because American puts a comma before the "or".
const eitherFormat = new Intl.ListFormat("en-GB", { type: "disjunction" });

interface ItemDescription {
  /** Every product it could be. Null when the slot or what it held is unknown. */
  productNames: string | null;
  lines: string[];
}

/** What a member reads about one sale. It never guesses: a mixed slot lists all its products. */
export function buildSaleEmail({
  sale,
  machine,
  planograms,
  productNameById,
}: {
  sale: Sale;
  /** Null when the card reader isn't linked to one. */
  machine: Machine | null;
  /** The machine's, newest first. */
  planograms: Planogram[];
  productNameById: ReadonlyMap<string, string>;
}): Pick<Email, "subject" | "text"> {
  const items = sale.items.map((item) => describeItem(item, { sale, machine, planograms, productNameById }));
  const amount = formatCents(itemsTotalCents(sale));
  const [firstItem] = items;
  const place = machine?.name ?? `Unlinked reader ${sale.deviceId}`;
  const title = items.length > 1 ? `${items.length} items` : (firstItem?.productNames ?? place);

  const details = [
    machine ? `Machine: ${machine.name}` : `Card reader: ${sale.deviceId}, not linked to a machine`,
    sale.paymentMethod ? `Payment: ${PAYMENT_LABELS[sale.paymentMethod]}` : null,
    sale.surchargeCents > 0 ? `Card surcharge: ${formatCents(sale.surchargeCents)}` : null,
    `Sold: ${formatSoldAt(sale.soldAt)}`,
  ].filter((line) => line !== null);

  return {
    subject: `${amount} · ${title}`,
    text: [
      ...(firstItem ? items.flatMap(({ lines }) => lines) : [`The card reader didn't say what sold: ${amount}`]),
      "",
      ...details,
      "",
      "You got this because you turned on sale emails in Zenvend.",
      `Turn them off in Settings: ${SETTINGS_URL}`,
    ].join("\n"),
  };
}

function describeItem(
  { reportedSlotCode, priceCents }: SaleItem,
  {
    sale,
    machine,
    planograms,
    productNameById,
  }: {
    sale: Sale;
    machine: Machine | null;
    planograms: Planogram[];
    productNameById: ReadonlyMap<string, string>;
  },
): ItemDescription {
  const price = formatCents(priceCents);
  const slotCode = machine ? slotCodeFor(reportedSlotCode, machine) : null;
  if (slotCode === null) {
    return { productNames: null, lines: [`Unknown slot (the card reader sent ${reportedSlotCode}): ${price}`] };
  }

  const slot = slotWhenSold({ slotCode, soldAt: sale.soldAt, planograms });
  const names = slot?.productIds.flatMap((productId) => productNameById.get(productId) ?? []) ?? [];
  const productNames = names.length > 0 ? eitherFormat.format(names) : null;
  const lines = [`${productNames ?? "Unknown product"}, slot ${slotCode}: ${price}`];
  if (slot && slot.priceCents !== priceCents) {
    lines.push(`Zenvend has ${formatCents(slot.priceCents)} for this slot.`);
  }
  return { productNames, lines };
}

/** Without the surcharge, which has its own line. */
const itemsTotalCents = ({ items, totalCents, surchargeCents }: Sale): number =>
  items.length > 0 ? items.reduce((sum, { priceCents }) => sum + priceCents, 0) : totalCents - surchargeCents;

/** Takes only the parts from the formatter: what it puts between them differs by platform. */
const formatSoldAt = (soldAt: string): string => {
  const parts = Object.fromEntries(
    soldAtFormat.formatToParts(new Date(soldAt)).map(({ type, value }) => [type, value]),
  );
  const day = `${parts.weekday}, ${parts.month} ${parts.day}, ${parts.year}`;
  return `${day} at ${parts.hour}:${parts.minute} ${parts.dayPeriod} ${parts.timeZoneName}`;
};
