import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { ApiExpectedSlot, ApiExpectedStock } from "../../apiTypes.ts";
import { trpc } from "../../trpc.ts";
import {
  Alert,
  Badge,
  buttonClass,
  Card,
  ErrorNote,
  RowTable,
  RowTableBody,
  RowTableCellLabel,
  RowTableHeader,
  RowTableRow,
} from "../../ui.tsx";
import { formatShortDate, formatShortDateTime } from "../../utils/dates.ts";
import { formatCents, formatCentsOrUnknown, UNKNOWN_AMOUNT } from "../../utils/money.ts";
import { plural } from "../../utils/text.ts";
import { useProductName } from "../products/useProductName.ts";
import { describeMissingSales, slotsInReadingOrder, wasSkipped } from "./expectedStock.ts";

/** Slot · Product · Left · Sold · Expected. */
const SLOT_COLUMNS = "48px minmax(0,1fr) 64px 64px 80px";
/** On a phone the product takes the first line and the numbers the second. */
const STACKED_ROW = "max-sm:grid-cols-[40px_minmax(0,1fr)_minmax(0,1fr)_96px] max-sm:gap-x-2 max-sm:gap-y-1.5";

const numberCell = "text-right font-mono text-mono text-ink tabular-nums max-sm:text-left";
const stackedLabel = "max-sm:not-sr-only max-sm:font-sans max-sm:text-body-sm max-sm:text-muted-strong";

/** What each slot should hold now. Nothing for a machine without a linked card reader. */
export function ExpectedStock({ machineId }: { machineId: string }) {
  const stockQuery = useQuery(trpc.sales.expectedStock.queryOptions({ machineId }));
  const productName = useProductName();

  if (stockQuery.error) {
    return <ErrorNote message={`Couldn't work out what's expected now: ${stockQuery.error.message}`} />;
  }
  if (!stockQuery.data) {
    return null;
  }
  return (
    <ExpectedStockCard
      stock={stockQuery.data}
      productName={productName}
      matchCodesLink={
        <Link
          to="/machines/$machineId/edit"
          params={{ machineId }}
          className={buttonClass({ variant: "secondary", size: "sm" })}
        >
          Match codes
        </Link>
      }
    />
  );
}

export function ExpectedStockCard({
  stock,
  productName,
  matchCodesLink,
}: {
  stock: ApiExpectedStock;
  productName: (productId: string) => string;
  matchCodesLink: ReactNode;
}) {
  const { cardReader, latestVisitAt, lastSoldAt, missingSales, unmatchedCodes, unrecognizedCount } = stock;
  const unmatchedUnits = unmatchedCodes.reduce((total, { unitsSold }) => total + unitsSold, 0);

  return (
    <Card className="grid gap-3 border border-line p-5">
      <div className="grid gap-1">
        <h2 className="font-display text-heading text-ink">
          Expected now
          {latestVisitAt ? ` · since ${formatShortDate(latestVisitAt)} visit` : null}
        </h2>
        <p className="text-body-sm text-muted-strong tabular-nums">
          Reader <span className="font-mono">{cardReader.deviceId}</span>
          {lastSoldAt
            ? ` · last sale ${formatShortDateTime(lastSoldAt)} · cash ${formatCents(stock.cashCents)} · card ${formatCents(stock.cardCents)}`
            : null}
        </p>
      </div>

      {missingSales ? (
        <Alert tone="warning" title={describeMissingSales({ missingSales, countedAt: latestVisitAt })}>
          {missingSales.isCertain
            ? "This reader's first sale came after the last visit, so slots may hold less than expected."
            : "An earlier reader reported sales since the last visit, but maybe not all of them, so slots may hold less than expected."}
        </Alert>
      ) : null}
      {unmatchedUnits > 0 ? (
        <Alert
          tone="warning"
          title={`${plural(unmatchedUnits, { one: "unit", many: "units" })} sold under codes that match no slot`}
          action={matchCodesLink}
        >
          {lastSoldAt ? "Not taken off any slot below. " : null}
          Codes:{" "}
          {unmatchedCodes.map(({ reportedSlotCode, unitsSold }) => `${reportedSlotCode} (${unitsSold})`).join(", ")}
        </Alert>
      ) : null}
      {unrecognizedCount > 0 ? (
        <Alert
          tone="warning"
          title={plural(unrecognizedCount, {
            one: "transaction isn't a type Zenvend recognizes",
            many: "transactions aren't a type Zenvend recognizes",
          })}
        >
          Not counted as sold, or in the cash and card totals.
        </Alert>
      ) : null}

      {lastSoldAt ? (
        <RowTable columns={SLOT_COLUMNS} variant="plain">
          <RowTableHeader className="max-sm:hidden">
            <span>Slot</span>
            <span>Product</span>
            <span className="text-right">Left</span>
            <span className="text-right">Sold</span>
            <span className="text-right">Expected</span>
          </RowTableHeader>
          <RowTableBody>
            {slotsInReadingOrder(stock.slots, { latestVisitAt }).map((slot) => (
              <ExpectedSlotRow
                key={slot.slotCode}
                slot={slot}
                latestVisitAt={latestVisitAt}
                productName={productName}
              />
            ))}
          </RowTableBody>
        </RowTable>
      ) : (
        <p className="py-4 text-body text-ink-soft">No sales received yet</p>
      )}
    </Card>
  );
}

function ExpectedSlotRow({
  slot,
  latestVisitAt,
  productName,
}: {
  slot: ApiExpectedSlot;
  latestVisitAt: string | null;
  productName: (productId: string) => string;
}) {
  const {
    slotCode,
    productIds,
    uncountedProductIds,
    lastCount,
    unitsSold,
    expectedUnits,
    missingSales,
    differentPrices,
  } = slot;
  const isBelowZero = expectedUnits !== null && expectedUnits < 0;
  return (
    <RowTableRow className={STACKED_ROW}>
      <span className="font-mono text-mono text-ink max-sm:self-start">
        <RowTableCellLabel>Slot</RowTableCellLabel>
        {slotCode}
      </span>
      <div className="grid min-w-0 gap-1 text-body-sm text-muted-strong max-sm:col-span-3">
        <span className="text-ink">{productIds.map(productName).join(", ") || "No product"}</span>
        {lastCount === null ? <span>Not counted</span> : null}
        {lastCount && wasSkipped(slot, { latestVisitAt }) ? (
          <span>
            Counted {formatShortDate(lastCount.countedAt)}
            {missingSales ? `. ${describeMissingSales({ missingSales, countedAt: lastCount.countedAt })}` : null}
          </span>
        ) : null}
        {uncountedProductIds.length > 0 ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge size="sm" tone="warning">
              Partly counted
            </Badge>
            No count for {uncountedProductIds.map(productName).join(", ")}
          </span>
        ) : null}
        {differentPrices.map(({ priceCents, slotPriceCents, unitsSold: unitsAtPrice }) => (
          <span
            key={`${priceCents}/${slotPriceCents}`}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums"
          >
            <Badge size="sm" tone="warning">
              Price differs
            </Badge>
            {unitsAtPrice} at {formatCents(priceCents)}, slot price {formatCentsOrUnknown(slotPriceCents)}
          </span>
        ))}
        {isBelowZero ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge size="sm" tone="warning">
              Below zero
            </Badge>
            A count, a code's slot or a restock is wrong
          </span>
        ) : null}
      </div>
      <span className={`${numberCell} max-sm:col-start-2`}>
        <RowTableCellLabel className={stackedLabel}>Left</RowTableCellLabel>
        {lastCount ? formatUnits(lastCount.unitsLeft) : UNKNOWN_AMOUNT}
      </span>
      <span className={numberCell}>
        <RowTableCellLabel className={stackedLabel}>Sold</RowTableCellLabel>
        {unitsSold}
      </span>
      <span className={`${numberCell} font-bold`}>
        <RowTableCellLabel className={stackedLabel}>Expected</RowTableCellLabel>
        {expectedUnits === null ? UNKNOWN_AMOUNT : formatUnits(expectedUnits)}
      </span>
    </RowTableRow>
  );
}

/** With a true minus sign, like signed money. */
const formatUnits = (units: number): string => (units < 0 ? `−${Math.abs(units)}` : String(units));
