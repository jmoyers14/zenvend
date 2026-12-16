import { keepPreviousData, skipToken, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { ApiProductPerformanceReport } from "../../apiTypes.ts";
import { trpc } from "../../trpc.ts";
import {
  Button,
  ChipGroup,
  type ChipOption,
  ErrorNote,
  Field,
  KpiCard,
  Page,
  PageHeader,
  profitToneFor,
  TextInput,
} from "../../ui.tsx";
import { formatShortDate } from "../../utils/dates.ts";
import { formatCents, formatCentsOrUnknown, formatSignedCentsOrUnknown } from "../../utils/money.ts";
import { plural } from "../../utils/text.ts";
import { BestSellersCard } from "./BestSellersCard.tsx";
import { MachineFilter } from "./MachineFilter.tsx";
import { formatMargin } from "./performanceFormat.ts";
import { CategoryPerformancePanel, PackRatePanel } from "./PerformancePanels.tsx";
import { type CustomDays, daysIn, type PeriodId, performanceRangeFor } from "./performancePeriod.ts";
import {
  buildCategoryFilterGroups,
  buildCategoryPerformance,
  type CategoryFilter,
  type CategoryFilterGroup,
  isCategoryFilterOffered,
  machineIdsVisitedIn,
  marginOf,
  packsHolding,
  productsMatching,
  totalsOf,
} from "./performanceView.ts";

const PERIODS: ChipOption<PeriodId>[] = [
  { value: "all", label: "All time" },
  { value: "last30", label: "Last 30 days" },
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "custom", label: "Custom" },
];

const GROUP_LABEL: Record<CategoryFilterGroup["group"], string> = {
  drinks: "All drinks",
  snacks: "All snacks",
  other: "All other",
};

/** What sells, how fast, and how many boxes of each pack that comes to. */
export function ProductPerformanceScreen() {
  const [period, setPeriod] = useState<PeriodId>("all");
  const [custom, setCustom] = useState<CustomDays>({ from: "", to: "" });
  const [machineIds, setMachineIds] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  const range = useMemo(() => performanceRangeFor(period, { now: new Date(), custom }), [period, custom]);
  const report = useQuery({
    ...trpc.productPerformance.byProduct.queryOptions(
      range ? { ...range, machineIds: machineIds.length > 0 ? machineIds : undefined } : skipToken,
    ),
    placeholderData: keepPreviousData,
  });

  // A choice can outlive the period or machines it was made under. Reset it
  // once the new report is in, not against the previous one shown meanwhile.
  const freshReport = report.isPlaceholderData ? undefined : report.data;
  useEffect(() => {
    if (!freshReport) {
      return;
    }
    const visitedIds = machineIdsVisitedIn(machineIds, freshReport.machines);
    if (visitedIds.length !== machineIds.length) {
      setMachineIds(visitedIds);
    }
    if (!isCategoryFilterOffered(categoryFilter, buildCategoryFilterGroups(freshReport.products))) {
      setCategoryFilter("all");
    }
  }, [freshReport, machineIds, categoryFilter]);

  return (
    <Page max="wide" className="grid gap-6">
      <PageHeader
        title="Product performance"
        meta="What sells and how fast, worked out from your visit counts."
        aside={
          <MachineFilter
            machines={report.data?.machines ?? []}
            selectedIds={machineIds}
            onChange={setMachineIds}
          />
        }
      />

      <div className="grid gap-4">
        <ChipGroup label="Period" options={PERIODS} value={period} onChange={setPeriod} />
        {period === "custom" ? (
          <div className="flex flex-wrap items-end gap-4">
            <Field label="From" className="w-44">
              <TextInput
                type="date"
                value={custom.from}
                max={custom.to || undefined}
                onChange={(event) => setCustom({ ...custom, from: event.target.value })}
              />
            </Field>
            <Field label="To" className="w-44">
              <TextInput
                type="date"
                value={custom.to}
                min={custom.from || undefined}
                onChange={(event) => setCustom({ ...custom, to: event.target.value })}
              />
            </Field>
          </div>
        ) : null}
        {report.data ? <PeriodSummary report={report.data} /> : null}
      </div>

      {range === null ? (
        <p className="text-body text-ink-soft">Pick the first and last day to see what sold.</p>
      ) : null}
      {report.isLoading ? <p className="text-body text-muted-strong">Loading…</p> : null}
      <ErrorNote message={report.error ? `Couldn't load product performance: ${report.error.message}` : null} />

      {report.data ? (
        <ReportView
          report={report.data}
          categoryFilter={categoryFilter}
          onCategoryFilterChange={setCategoryFilter}
        />
      ) : null}
    </Page>
  );
}

function PeriodSummary({ report }: { report: ApiProductPerformanceReport }) {
  const now = new Date();
  const machineCount = plural(report.machines.length, { one: "machine", many: "machines" });
  if (report.from === null) {
    return (
      <p className="text-body text-muted-strong">
        All time to {formatShortDate(report.to, { now })} · {machineCount} counted
      </p>
    );
  }
  const end = Math.min(Date.parse(report.to), now.getTime());
  const days = plural(daysIn({ from: report.from, to: report.to }, { now }), { one: "day", many: "days" });
  return (
    <p className="text-body text-muted-strong">
      {formatShortDate(report.from, { now })} – {formatShortDate(new Date(end).toISOString(), { now })} ·{" "}
      {days} · {machineCount} counted
    </p>
  );
}

function ReportView({
  report,
  categoryFilter,
  onCategoryFilterChange,
}: {
  report: ApiProductPerformanceReport;
  categoryFilter: CategoryFilter;
  onCategoryFilterChange: (filter: CategoryFilter) => void;
}) {
  const products = productsMatching(report.products, categoryFilter);
  // Unfiltered, the server's totals are the ones proven equal to the P&L.
  const totals = categoryFilter === "all" ? report.totals : totalsOf(products);

  return (
    <>
      <CategoryFilterChips
        groups={buildCategoryFilterGroups(report.products)}
        value={categoryFilter}
        onChange={onCategoryFilterChange}
      />

      <section aria-label="Totals" className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Units sold" value={totals.units} />
        <KpiCard label="Revenue" value={formatCents(totals.revenueCents)} />
        <KpiCard
          label="Gross profit"
          value={
            <>
              {formatSignedCentsOrUnknown(totals.grossProfitCents)}
              <MarginNote totals={totals} />
            </>
          }
          tone={profitToneFor(totals.grossProfitCents)}
        />
      </section>
      {totals.cogsCents === null ? <UnknownCostNote products={products} /> : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <BestSellersCard products={products} />
        <div className="grid gap-6">
          <CategoryPerformancePanel categories={buildCategoryPerformance(products)} />
          <PackRatePanel packs={packsHolding(report.packs, products)} />
        </div>
      </div>

      <CoverageNote coverage={report.coverage} />
    </>
  );
}

function CategoryFilterChips({
  groups,
  value,
  onChange,
}: {
  groups: CategoryFilterGroup[];
  value: CategoryFilter;
  onChange: (filter: CategoryFilter) => void;
}) {
  if (groups.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <ChipGroup
        label="Category"
        options={[{ value: "all" as CategoryFilter, label: "All" }]}
        value={value === "all" ? "all" : null}
        onChange={onChange}
      />
      {groups.map((group) => {
        const options: ChipOption<CategoryFilter>[] = [
          { value: `group:${group.group}`, label: GROUP_LABEL[group.group] },
          ...group.categories.map((category) => ({
            value: `category:${category.id}` as const,
            label: category.name,
          })),
        ];
        const isInGroup = options.some((option) => option.value === value);
        return (
          <ChipGroup
            key={group.group}
            label={GROUP_LABEL[group.group]}
            options={options}
            value={isInGroup ? value : null}
            onChange={onChange}
          />
        );
      })}
    </div>
  );
}

function MarginNote({ totals }: { totals: ApiProductPerformanceReport["totals"] }) {
  const margin = marginOf(totals);
  if (margin === null) {
    return null;
  }
  return (
    <span className="block font-sans text-body-sm font-normal text-muted-strong">
      {formatMargin(margin)} margin · COGS {formatCentsOrUnknown(totals.cogsCents)}
    </span>
  );
}

function UnknownCostNote({ products }: { products: ApiProductPerformanceReport["products"] }) {
  const names = products.filter((product) => product.cogsCents === null).map((product) => product.productName);
  return (
    <p className="text-body-sm text-muted-strong">
      — means the cost is unknown: no purchase is recorded for {names.join(", ")}.
    </p>
  );
}

function CoverageNote({ coverage }: { coverage: ApiProductPerformanceReport["coverage"] }) {
  const { firstCount, slotNotCounted, productChanged } = coverage.notMeasured;
  return (
    <p className="max-w-4xl text-body-sm text-muted-strong">
      Based on {coverage.measured} of {coverage.slotIntervals} slot counts. Not measured:{" "}
      {plural(firstCount, { one: "first count", many: "first counts" })},{" "}
      {plural(slotNotCounted, { one: "slot skipped", many: "slots skipped" })},{" "}
      {plural(productChanged, { one: "product change", many: "product changes" })}. A slot's first count
      has nothing to compare with. “Too new” means no machine that still carries the product has a week
      of counts yet.
    </p>
  );
}
