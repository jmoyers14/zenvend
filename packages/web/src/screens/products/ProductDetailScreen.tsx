import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import type {
  ApiProductCost,
  ApiProductDetail,
  ApiProductMachine,
  ApiProductPurchase,
} from "../../apiTypes.ts";
import {
  Badge,
  buttonClass,
  Card,
  ErrorNote,
  eyebrowLinkClass,
  focusRing,
  KpiCard,
  KpiGrid,
  Page,
  PageHeader,
  RowTable,
  RowTableBody,
  RowTableCellLabel,
  RowTableEmpty,
  RowTableHeader,
  RowTableRow,
} from "../../ui.tsx";
import { formatShortDate } from "../../utils/dates.ts";
import { formatCents, formatPercent, UNKNOWN_AMOUNT } from "../../utils/money.ts";
import { plural } from "../../utils/text.ts";
import { trpc } from "../../trpc.ts";
import { buildDetailSummary, buildMachineDisplay } from "./productDetail.ts";

type Tab = "machines" | "purchases";

/**
 * One product: what it costs, where it is sold and how many are left there,
 * and every purchase of it. The iOS detail screen follows this layout.
 */
export function ProductDetailScreen({ productId }: { productId: string }) {
  const detailQuery = useQuery(trpc.products.detail.queryOptions({ id: productId }));
  const detail = detailQuery.data;

  return (
    <Page max="form" className="grid gap-6">
      <PageHeader
        eyebrow={
          <>
            <Link to="/products" className={eyebrowLinkClass}>
              Products
            </Link>{" "}
            / Product
          </>
        }
        title={detail?.product.name ?? "…"}
        badge={
          detail && !detail.product.active ? <Badge tone="neutral">Inactive</Badge> : undefined
        }
        meta={detail?.product.category}
        aside={
          <Link
            to="/products/$productId/edit"
            params={{ productId }}
            className={buttonClass({ variant: "secondary" })}
          >
            Edit
          </Link>
        }
      />

      <ErrorNote message={detailQuery.error?.message ?? null} />
      {detailQuery.isLoading ? <p className="text-body text-muted-strong">Loading…</p> : null}
      {detail ? <ProductDetailBody detail={detail} /> : null}
    </Page>
  );
}

function ProductDetailBody({ detail }: { detail: ApiProductDetail }) {
  const [tab, setTab] = useState<Tab>("machines");
  return (
    <>
      <Summary detail={detail} />
      <SectionTabs
        tab={tab}
        onChange={setTab}
        machineCount={detail.machines.length}
        purchaseCount={detail.purchases.length}
      >
        {tab === "machines" ? (
          <MachineList machines={detail.machines} />
        ) : (
          <PurchaseHistory purchases={detail.purchases} />
        )}
      </SectionTabs>
    </>
  );
}

/** The four numbers you look for first, then where they come from. */
function Summary({ detail }: { detail: ApiProductDetail }) {
  const { cost } = detail;
  const { priceRange, unitsLeft, unvisitedMachineCount } = buildDetailSummary(detail.machines);
  return (
    <section aria-label="Summary" className="grid gap-2">
      <KpiGrid>
        <KpiCard
          label="Last paid"
          value={cost.lastPurchase ? formatCents(cost.lastPurchase.unitCostCents) : UNKNOWN_AMOUNT}
        />
        <KpiCard
          label="Average"
          value={
            cost.averageUnitCostCents === null
              ? UNKNOWN_AMOUNT
              : formatCents(cost.averageUnitCostCents)
          }
        />
        <KpiCard
          label="Machine price"
          value={
            priceRange
              ? formatPriceSpan(priceRange.minPriceCents, priceRange.maxPriceCents)
              : UNKNOWN_AMOUNT
          }
        />
        <KpiCard label="Left in machines" value={unitsLeft ?? UNKNOWN_AMOUNT} />
      </KpiGrid>
      <p className="text-body-sm text-muted-strong">
        {lastPurchaseSentence(cost)}
        {unvisitedMachineCount > 0
          ? ` ${plural(unvisitedMachineCount, { one: "machine has", many: "machines have" })} no visit yet.`
          : ""}
      </p>
    </section>
  );
}

const TABS: { value: Tab; label: string }[] = [
  { value: "machines", label: "Machines" },
  { value: "purchases", label: "Purchases" },
];

function SectionTabs({
  tab,
  onChange,
  machineCount,
  purchaseCount,
  children,
}: {
  tab: Tab;
  onChange: (tab: Tab) => void;
  machineCount: number;
  purchaseCount: number;
  children: ReactNode;
}) {
  const idPrefix = useId();
  const countFor = (value: Tab) => (value === "machines" ? machineCount : purchaseCount);
  return (
    <div className="grid gap-4">
      <div role="tablist" aria-label="Product sections" className="flex gap-6 border-b border-line">
        {TABS.map((option) => {
          const isSelected = option.value === tab;
          return (
            <button
              key={option.value}
              id={`${idPrefix}-${option.value}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${idPrefix}-panel`}
              onClick={() => onChange(option.value)}
              className={`-mb-px rounded-t-sm border-b-2 py-2.5 text-label ${isSelected ? "border-tab-indicator text-tab-active" : "border-transparent text-tab hover:text-ink"} ${focusRing}`}
            >
              {option.label} <span className="tabular-nums">· {countFor(option.value)}</span>
            </button>
          );
        })}
      </div>
      <div id={`${idPrefix}-panel`} role="tabpanel" aria-labelledby={`${idPrefix}-${tab}`}>
        {children}
      </div>
    </div>
  );
}

function MachineList({ machines }: { machines: ApiProductMachine[] }) {
  if (machines.length === 0) {
    return (
      <Card className="border border-line px-4 py-7 text-center text-body text-muted-strong">
        Not in a machine.
      </Card>
    );
  }
  return (
    <div className="grid gap-3">
      {machines.map((machine) => (
        <MachineCard key={machine.machineId} machine={machine} />
      ))}
    </div>
  );
}

/** Name and price on top; slots and units left at the last visit under a rule. */
function MachineCard({ machine }: { machine: ApiProductMachine }) {
  const display = buildMachineDisplay(machine);
  return (
    <Card className="grid gap-3 border border-line p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to="/machines/$machineId/visits"
            params={{ machineId: machine.machineId }}
            className={`rounded-sm text-label text-ink hover:text-link hover:underline ${focusRing}`}
          >
            {machine.machineName}
          </Link>
          <p className="truncate text-body-sm text-muted-strong">
            {machine.locationName ?? "No location"}
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-mono text-ink tabular-nums">
            {formatPriceSpan(display.minPriceCents, display.maxPriceCents)}
          </p>
          <p
            title="At the lowest price here, over the last price paid"
            className={`font-mono text-mono tabular-nums ${display.isUnderTarget ? "text-warning" : "text-muted-strong"}`}
          >
            {display.marginFraction === null
              ? "No cost yet"
              : `${formatPercent(display.marginFraction)} margin`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-divider pt-3 text-body-sm">
        <span className="text-muted-strong">
          {machine.slots.length > 1 ? "Slots" : "Slot"}{" "}
          {machine.slots.map((slot, index) => (
            <span key={slot.slotCode} className="tabular-nums">
              {index > 0 ? ", " : null}
              <span className="text-ink">{slot.slotCode}</span>
              {slot.isShared ? " (shared)" : null}
            </span>
          ))}
        </span>
        <UnitsLeft machine={machine} />
      </div>
    </Card>
  );
}

/** "10 left after Dec 3", with a per-slot line when the product is in more than one slot. */
function UnitsLeft({ machine }: { machine: ApiProductMachine }) {
  if (machine.lastVisitAt === null) {
    return <span className="text-muted-strong">No visit yet</span>;
  }
  const visitDate = formatShortDate(machine.lastVisitAt);
  if (machine.unitsLeft === null) {
    return <span className="text-muted-strong">Not counted on {visitDate}</span>;
  }
  const breakdown =
    machine.slots.length > 1
      ? machine.slots
          .map((slot) => `${slot.slotCode}: ${slot.unitsLeft ?? UNKNOWN_AMOUNT}`)
          .join(" · ")
      : null;
  return (
    <span className="text-right text-ink">
      <span className="font-mono tabular-nums">{machine.unitsLeft}</span> left after {visitDate}
      {breakdown ? (
        <span className="block text-muted-strong tabular-nums">{breakdown}</span>
      ) : null}
    </span>
  );
}

/** Date · Vendor · Units · Unit cost · Line total. */
const PURCHASE_COLUMNS = "90px minmax(0,1fr) 70px 90px 100px";

function PurchaseHistory({ purchases }: { purchases: ApiProductPurchase[] }) {
  return (
    <RowTable columns={PURCHASE_COLUMNS} className="rounded-panel bg-card shadow-card">
      <RowTableHeader className="max-sm:hidden">
        <span>Date</span>
        <span>Vendor</span>
        <span className="text-right">Units</span>
        <span className="text-right">Unit cost</span>
        <span className="text-right">Line total</span>
      </RowTableHeader>
      {purchases.length > 0 ? (
        <RowTableBody>
          {purchases.map((purchase) => (
            <PurchaseRow key={purchase.purchaseId} purchase={purchase} />
          ))}
        </RowTableBody>
      ) : (
        <RowTableEmpty>No purchases yet.</RowTableEmpty>
      )}
    </RowTable>
  );
}

/** The vendor links to the purchase. */
function PurchaseRow({ purchase }: { purchase: ApiProductPurchase }) {
  return (
    // On a phone: vendor and unit cost on top, date · units and the total under them.
    <RowTableRow className="max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-y-1">
      <span className="text-body-sm text-ink max-sm:order-3 max-sm:text-muted-strong">
        <RowTableCellLabel>Date</RowTableCellLabel>
        {formatShortDate(purchase.purchasedAt)}
        <span className="sm:hidden"> · {plural(purchase.units, { one: "unit", many: "units" })}</span>
      </span>
      <div className="min-w-0 max-sm:order-1">
        <Link
          to="/purchases/$purchaseId/edit"
          params={{ purchaseId: purchase.purchaseId }}
          className={`rounded-sm text-label text-ink hover:text-link hover:underline ${focusRing}`}
        >
          {purchase.vendor}
        </Link>
        {purchase.packNames.length > 0 ? (
          <p className="flex items-center gap-1.5 truncate text-body-sm text-muted-strong">
            <Badge size="sm" tone="action">
              Pack
            </Badge>
            {purchase.packNames.join(", ")}
          </p>
        ) : null}
      </div>
      <span className="text-right font-mono text-mono text-ink-soft tabular-nums max-sm:hidden">
        <RowTableCellLabel>Units</RowTableCellLabel>
        {purchase.units}
      </span>
      <span className="text-right font-mono text-mono text-ink tabular-nums max-sm:order-2">
        <RowTableCellLabel>Unit cost</RowTableCellLabel>
        {purchase.unitCostCents === null ? UNKNOWN_AMOUNT : formatCents(purchase.unitCostCents)}
      </span>
      <span className="text-right font-mono text-mono text-ink-soft tabular-nums max-sm:order-4 max-sm:text-body-sm max-sm:text-muted-strong">
        <RowTableCellLabel>Line total</RowTableCellLabel>
        {formatCents(purchase.totalCostCents)}
      </span>
    </RowTableRow>
  );
}

const formatPriceSpan = (minPriceCents: number, maxPriceCents: number): string =>
  minPriceCents === maxPriceCents
    ? formatCents(minPriceCents)
    : `${formatCents(minPriceCents)}–${formatCents(maxPriceCents)}`;

const lastPurchaseSentence = ({ lastPurchase }: ApiProductCost): string =>
  lastPurchase
    ? `Last bought at ${lastPurchase.vendor}, ${formatShortDate(lastPurchase.purchasedAt)}: ${lastPurchase.units} for ${formatCents(lastPurchase.totalCostCents)}.`
    : "No purchases yet.";
