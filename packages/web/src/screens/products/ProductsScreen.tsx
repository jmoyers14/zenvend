import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { ApiLastPurchase, ApiProduct, ApiProductPricing } from "../../apiTypes.ts";
import {
  Badge,
  buttonClass,
  ErrorNote,
  focusRing,
  Page,
  PageHeader,
  RowTable,
  RowTableBody,
  RowTableCellLabel,
  RowTableEmpty,
  RowTableHeader,
  RowTableRow,
  SearchInput,
} from "../../ui.tsx";
import { formatShortDate } from "../../utils/dates.ts";
import { formatCents, formatPercent, UNKNOWN_AMOUNT } from "../../utils/money.ts";
import { matchesSearch } from "../../utils/textMatch.ts";
import { trpc } from "../../trpc.ts";
import { buildInMachinesDisplay, type PriceSuggestion } from "./pricing.ts";

/** Photo · Product · Last paid · Average · In machines · Margin · Suggest. */
const PRODUCT_COLUMNS = "40px minmax(0,1fr) 120px 90px 130px 80px 90px";

/**
 * The catalog, read for one job: what a unit costs you against what you charge,
 * so you can set a machine price.
 */
export function ProductsScreen() {
  const [query, setQuery] = useState("");
  const productsQuery = useQuery(trpc.products.list.queryOptions());
  const pricingQuery = useQuery(trpc.products.pricing.queryOptions());

  const catalog = productsQuery.data ?? [];
  // Name, category and barcodes: what you'd type to find a product. The list stays
  // in the server's name order; filtering never reorders it.
  const matches = catalog.filter((product) =>
    matchesSearch(`${product.name} ${product.category} ${product.barcodes.join(" ")}`, query),
  );
  const pricingByProduct = new Map(
    (pricingQuery.data ?? []).map((pricing) => [pricing.productId, pricing]),
  );
  const emptyMessage =
    catalog.length > 0
      ? `No products match “${query}”.`
      : "No products yet. Add one to start cataloging what you sell.";

  return (
    <Page max="wide" className="grid gap-6">
      <PageHeader
        title="Products"
        meta={
          productsQuery.isLoading
            ? undefined
            : "What each unit costs you, against what each machine charges."
        }
        aside={
          <Link to="/products/new" className={buttonClass()}>
            Add product
          </Link>
        }
      />

      <ErrorNote message={productsQuery.error?.message ?? null} />
      <ErrorNote
        message={pricingQuery.error ? `Couldn't load costs: ${pricingQuery.error.message}` : null}
      />

      {catalog.length > 0 ? (
        <div className="w-full sm:max-w-sm">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search by name, category or barcode"
          />
        </div>
      ) : null}

      {productsQuery.isLoading ? (
        <p className="text-body text-muted-strong">Loading…</p>
      ) : null}
      {productsQuery.isSuccess ? (
        <RowTable
          columns={PRODUCT_COLUMNS}
          minWidth="820px"
          // The boxed table draws the border; this adds the card's fill and shadow behind it.
          className="rounded-panel bg-card shadow-card"
        >
          <RowTableHeader>
            <span />
            <span>Product</span>
            <span className="text-right">Last paid</span>
            <span className="text-right">Average</span>
            <span className="text-right">In machines</span>
            <span className="text-right">Margin</span>
            <span className="text-right">Suggest</span>
          </RowTableHeader>
          {matches.length > 0 ? (
            <RowTableBody>
              {matches.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  pricing={pricingByProduct.get(product.id)}
                  isPricingLoading={pricingQuery.isLoading}
                />
              ))}
            </RowTableBody>
          ) : (
            <RowTableEmpty>{emptyMessage}</RowTableEmpty>
          )}
        </RowTable>
      ) : null}
    </Page>
  );
}

/**
 * One product. The name links to its edit page. Every figure cell is a single
 * right-aligned line so decimals line up down the column; detail is on hover.
 */
function ProductRow({
  product,
  pricing,
  isPricingLoading,
}: {
  product: ApiProduct;
  pricing: ApiProductPricing | undefined;
  isPricingLoading: boolean;
}) {
  // Until the costs arrive every empty state would be a guess, so the cells stay blank.
  const hasPricing = pricing !== undefined && !isPricingLoading;
  const inMachines = pricing ? buildInMachinesDisplay(pricing) : null;
  const range = inMachines?.range ?? null;

  return (
    <RowTableRow>
      {product.imageUrl ? (
        <img src={product.imageUrl} alt="" className="size-10 rounded-control object-contain" />
      ) : (
        <span aria-hidden className="size-10 rounded-control bg-divider" />
      )}
      <div className="min-w-0">
        <Link
          to="/products/$productId/edit"
          params={{ productId: product.id }}
          className={`rounded-sm text-label text-ink hover:text-link hover:underline ${focusRing}`}
        >
          {product.name}
        </Link>
        <p className="flex flex-wrap items-center gap-2 text-body-sm text-muted-strong">
          {product.category}
          {product.active ? null : (
            <Badge size="sm" tone="neutral">
              Inactive
            </Badge>
          )}
        </p>
      </div>
      {pricing?.lastPurchase ? (
        <MoneyCell label="Last paid" title={lastPurchaseDetail(pricing.lastPurchase)}>
          {formatCents(pricing.lastPurchase.unitCostCents)}
        </MoneyCell>
      ) : (
        <EmptyCell label="Last paid">{hasPricing ? "No cost yet" : null}</EmptyCell>
      )}
      {pricing && pricing.averageUnitCostCents !== null ? (
        <MoneyCell label="Average" title="All-time weighted average">
          {formatCents(pricing.averageUnitCostCents)}
        </MoneyCell>
      ) : (
        <EmptyCell label="Average">{hasPricing ? UNKNOWN_AMOUNT : null}</EmptyCell>
      )}
      {pricing && range ? (
        <MoneyCell label="In machines" title={machinePricesDetail(pricing)}>
          {range.minPriceCents === range.maxPriceCents
            ? formatCents(range.minPriceCents)
            : `${formatCents(range.minPriceCents)}–${formatCents(range.maxPriceCents)}`}
        </MoneyCell>
      ) : (
        <EmptyCell label="In machines">{hasPricing ? "Not in a machine" : null}</EmptyCell>
      )}
      {inMachines && inMachines.marginFraction !== null ? (
        <MoneyCell
          label="Margin"
          title="At the lowest machine price, over the last price paid"
          tone={inMachines.isUnderTarget ? "warning" : "profit"}
        >
          {formatPercent(inMachines.marginFraction)}
        </MoneyCell>
      ) : (
        <EmptyCell label="Margin">{null}</EmptyCell>
      )}
      {inMachines?.suggestion ? (
        <SuggestionCell suggestion={inMachines.suggestion} />
      ) : (
        <EmptyCell label="Suggest">{null}</EmptyCell>
      )}
    </RowTableRow>
  );
}

const TONE_CLASS = {
  ink: "text-ink",
  muted: "text-muted-strong",
  profit: "text-profit",
  warning: "text-warning",
} as const;

/** One right-aligned line of tabular figures. */
function MoneyCell({
  label,
  title,
  tone = "ink",
  children,
}: {
  label: string;
  title?: string;
  tone?: keyof typeof TONE_CLASS;
  children: ReactNode;
}) {
  return (
    <p
      title={title}
      className={`truncate text-right font-mono text-mono tabular-nums ${TONE_CLASS[tone]}`}
    >
      <RowTableCellLabel>{label}</RowTableCellLabel>
      {children}
    </p>
  );
}

function EmptyCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="truncate text-right text-body-sm text-muted">
      <RowTableCellLabel>{label}</RowTableCellLabel>
      {children}
    </p>
  );
}

/**
 * Plain figure, in the column's alignment. Under target it takes the warning
 * color; a starting price for a product in no machine stays muted.
 */
function SuggestionCell({ suggestion }: { suggestion: PriceSuggestion }) {
  const isReprice = suggestion.kind === "reprice";
  return (
    <MoneyCell
      label={isReprice ? "Suggested price, current price under target" : "Suggested starting price"}
      title={
        isReprice
          ? "The cheapest machine price is under the target markup"
          : "Not in a machine yet: a starting price for a new slot"
      }
      tone={isReprice ? "warning" : "muted"}
    >
      {formatCents(suggestion.priceCents)}
    </MoneyCell>
  );
}

const lastPurchaseDetail = (lastPurchase: ApiLastPurchase): string =>
  `${lastPurchase.vendor} · ${formatShortDate(lastPurchase.purchasedAt)} · ${lastPurchase.units} for ${formatCents(lastPurchase.totalCostCents)}`;

const machinePricesDetail = ({ priceRange, machinePrices }: ApiProductPricing): string => {
  const machineCount = priceRange?.machineCount ?? 0;
  const heading = machineCount === 1 ? "1 machine" : `${machineCount} machines`;
  const lines = machinePrices.map(
    (price) =>
      `${price.machineName}: ${formatCents(price.priceCents)} (${price.slotCodes.join(", ")})`,
  );
  return [heading, ...lines].join("\n");
};
