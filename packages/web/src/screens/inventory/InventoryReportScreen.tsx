import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { businessDayOf, calendarDaysUntil } from "@zenvend/domain";
import { useState } from "react";
import type {
  ApiInventoryReport,
  ApiInventoryReportReview,
  ApiInventoryReportSnapshot,
} from "../../apiTypes.ts";
import { queryClient, trpc, trpcClient } from "../../trpc.ts";
import {
  Alert,
  Badge,
  Button,
  Card,
  DeleteSection,
  ErrorNote,
  eyebrowLinkClass,
  KpiCard,
  KpiGrid,
  Page,
  PageHeader,
  pageLinkClass,
  RowTable,
  RowTableBody,
  RowTableCellLabel,
  RowTableFooter,
  RowTableGroup,
  RowTableHeader,
  RowTableRow,
  type Step,
  Stepper,
} from "../../ui.tsx";
import { formatCalendarDay, formatShortDate } from "../../utils/dates.ts";
import { formatCents, formatSignedCents, UNKNOWN_AMOUNT } from "../../utils/money.ts";
import { plural } from "../../utils/text.ts";
import { buildInventoryCsv, inventoryCsvFileNameFor } from "./inventoryCsv.ts";

type Place = ApiInventoryReportSnapshot["places"][number];
type Warning = ApiInventoryReportSnapshot["warnings"][number];
type PlaceChange = NonNullable<ApiInventoryReportReview["drift"]>["changedPlaces"][number];
type StepId = "machines" | "storage" | "review";

/** Machine · Last visit · Units · Value. */
const MACHINE_COLUMNS = "minmax(0,1fr) 180px 96px 112px";
/** Product · Units · Unit cost · Value. */
const LINE_COLUMNS = "minmax(0,1fr) 96px 112px 112px";

const invalidateReports = () => queryClient.invalidateQueries({ queryKey: trpc.inventoryReports.pathKey() });

/** An average like 63.07…¢ shows as $0.6307, enough to check a frozen line by hand. */
const unitCostTextOf = (cents: number | null): string =>
  cents === null
    ? UNKNOWN_AMOUNT
    : (cents / 100).toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      });

const placeTitleOf = (place: Pick<Place, "name" | "locationName">): string =>
  place.locationName === null ? place.name : `${place.name} at ${place.locationName}`;

/** Where the units were read from, and how long before the report's day. */
const sourceTextOf = (place: Place, asOf: string): string => {
  if (place.source === null) {
    return place.kind === "storage" ? "No storage count" : `No visit on or before ${formatCalendarDay(asOf)}`;
  }
  const day = place.source.kind === "visit" ? businessDayOf(place.source.countedAt) : place.source.countedOn;
  const days = calendarDaysUntil(asOf, day);
  const age = days === 0 ? "same day" : `${plural(days, { one: "day", many: "days" })} before`;
  const what = place.source.kind === "visit" ? "Visit" : "Count";
  return `${what} ${formatCalendarDay(day)} · ${age}`;
};

/** "the count changed for A, and only the cost moved for B". */
const changesTextOf = (places: readonly PlaceChange[]): string => {
  const namesOf = (change: PlaceChange["change"]) =>
    places
      .filter((place) => place.change === change)
      .map(placeTitleOf)
      .join(", ");
  const counted = namesOf("count");
  const costed = namesOf("cost");
  return [counted ? `the count changed for ${counted}` : null, costed ? `only the cost moved for ${costed}` : null]
    .filter((part) => part !== null)
    .join(", and ");
};

const downloadCsv = (snapshot: ApiInventoryReportSnapshot) => {
  const blob = new Blob([buildInventoryCsv(snapshot)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = inventoryCsvFileNameFor(snapshot.asOf);
  link.click();
  URL.revokeObjectURL(url);
};

export function InventoryReportScreen({ reportId }: { reportId: string }) {
  const report = useQuery(trpc.inventoryReports.get.queryOptions({ id: reportId }));
  const review = useQuery(trpc.inventoryReports.review.queryOptions({ id: reportId }));

  if (report.error) {
    return (
      <Page className="grid gap-6">
        <ErrorNote message={report.error.message} />
      </Page>
    );
  }
  if (!report.data) {
    return (
      <Page className="grid gap-6">
        <p className="text-body text-muted-strong">Loading…</p>
      </Page>
    );
  }
  return report.data.snapshot ? (
    <FinishedReport report={report.data} snapshot={report.data.snapshot} review={review.data ?? null} />
  ) : (
    <DraftReport report={report.data} review={review.data ?? null} reviewError={review.error?.message ?? null} />
  );
}

export function ReportStatusBadge({ report }: { report: ApiInventoryReport }) {
  const isFinished = report.snapshot !== null;
  return (
    <Badge tone={isFinished ? "success" : "warning"} size="sm">
      {isFinished ? "Finished" : "Draft"}
    </Badge>
  );
}

function ReportHeader({ report, meta }: { report: ApiInventoryReport; meta: string }) {
  return (
    <PageHeader
      eyebrow={
        <>
          <Link to="/inventory" className={eyebrowLinkClass}>
            Inventory
          </Link>{" "}
          / Report
        </>
      }
      title={`Inventory at the end of ${formatCalendarDay(report.asOf)}`}
      badge={<ReportStatusBadge report={report} />}
      meta={meta}
    />
  );
}

/* ------------------------------------------------------------------ Draft */

function DraftReport({
  report,
  review,
  reviewError,
}: {
  report: ApiInventoryReport;
  review: ApiInventoryReportReview | null;
  reviewError: string | null;
}) {
  const navigate = useNavigate();
  const [current, setCurrent] = useState<StepId>("machines");
  const machines = review?.value.places.filter((place) => place.kind === "machine") ?? [];
  const storageCount = review?.storageCount ?? null;

  const remove = useMutation(
    trpc.inventoryReports.remove.mutationOptions({
      onSuccess: () => {
        invalidateReports();
        navigate({ to: "/inventory" });
      },
    }),
  );

  const stepOrder: StepId[] = ["machines", "storage", "review"];
  const statusOf = (id: StepId) => {
    if (id === current) {
      return "current" as const;
    }
    return stepOrder.indexOf(id) < stepOrder.indexOf(current) ? ("done" as const) : ("upcoming" as const);
  };
  const steps: Step<StepId>[] = [
    { id: "machines", label: "Check machines", detail: plural(machines.length, { one: "machine", many: "machines" }), status: statusOf("machines") },
    {
      id: "storage",
      label: "Count storage",
      detail: storageCount
        ? `${formatCalendarDay(storageCount.countedOn)} · ${storageCount.status === "complete" ? "complete" : "draft"}`
        : "Not chosen yet",
      status: statusOf("storage"),
    },
    {
      id: "review",
      label: "Review and finish",
      detail: review ? formatCents(review.value.totals.valueCents) : "…",
      status: statusOf("review"),
    },
  ];

  return (
    <Page max="wide" className="grid gap-6">
      <ReportHeader
        report={report}
        meta="A draft works its figures out live. Finish freezes them, so later visits and purchases don't change what you booked."
      />
      <Stepper label="Report steps" steps={steps} onSelect={setCurrent} />
      <ErrorNote message={reviewError} />

      {review && current === "machines" ? (
        <MachinesStep asOf={report.asOf} review={review} onNext={() => setCurrent("storage")} />
      ) : null}
      {review && current === "storage" ? (
        <StorageStep report={report} review={review} onNext={() => setCurrent("review")} />
      ) : null}
      {review && current === "review" ? <ReviewStep report={report} review={review} /> : null}

      <DeleteSection
        recordKind="report"
        recordName={`the ${formatCalendarDay(report.asOf)} report`}
        description="Deletes the draft report. Its storage count stays."
        isDeleting={remove.isPending}
        error={remove.error?.message ?? null}
        onDelete={() => remove.mutate({ id: report.id })}
        onDismiss={() => remove.reset()}
      />
    </Page>
  );
}

function MachinesStep({
  asOf,
  review,
  onNext,
}: {
  asOf: string;
  review: ApiInventoryReportReview;
  onNext: () => void;
}) {
  const machines = review.value.places.filter((place) => place.kind === "machine");
  return (
    <section className="grid gap-4">
      <p className="text-body text-ink-soft">
        Each machine counts what its last visit on or before {formatCalendarDay(asOf)} left in it. If a visit is
        missing or wrong, fix it under Machines, then come back.
      </p>
      <RowTable columns={MACHINE_COLUMNS} className="rounded-panel bg-card shadow-card">
        <RowTableHeader className="max-sm:hidden">
          <span>Machine</span>
          <span>Last visit</span>
          <span className="text-right">Units</span>
          <span className="text-right">Value</span>
        </RowTableHeader>
        <RowTableBody>
          {machines.map((place) => (
            <RowTableRow key={place.machineId ?? place.name}>
              <span className="min-w-0 truncate text-label text-ink">{placeTitleOf(place)}</span>
              <span className="text-body-sm text-ink-soft">
                {place.source?.kind === "visit" && place.machineId ? (
                  <Link
                    to="/machines/$machineId/visits"
                    params={{ machineId: place.machineId }}
                    className={pageLinkClass}
                  >
                    {sourceTextOf(place, asOf)}
                  </Link>
                ) : (
                  sourceTextOf(place, asOf)
                )}
              </span>
              <span className="text-right font-mono text-mono tabular-nums">
                <RowTableCellLabel>Units</RowTableCellLabel>
                {place.units}
              </span>
              <span className="text-right font-mono text-mono tabular-nums">
                <RowTableCellLabel>Value</RowTableCellLabel>
                {formatCents(place.valueCents)}
              </span>
            </RowTableRow>
          ))}
        </RowTableBody>
      </RowTable>
      <WarningsAlert warnings={review.value.warnings} places={review.value.places} />
      <div>
        <Button onClick={onNext}>Next: count storage</Button>
      </div>
    </section>
  );
}

function StorageStep({
  report,
  review,
  onNext,
}: {
  report: ApiInventoryReport;
  review: ApiInventoryReportReview;
  onNext: () => void;
}) {
  const navigate = useNavigate();
  const counts = useQuery(trpc.storageCounts.list.queryOptions());
  const chosen = review.storageCount;
  // The list is newest day first, so the first complete one on or before the day is the latest.
  const latestComplete =
    counts.data?.find((count) => count.status === "complete" && count.countedOn <= report.asOf) ?? null;

  const choose = useMutation(
    trpc.inventoryReports.setStorageCount.mutationOptions({ onSuccess: () => invalidateReports() }),
  );
  const countNow = useMutation({
    // Opens the day's count if it already has one, so this never makes a second count for the day.
    mutationFn: async () => {
      const count = await trpcClient.storageCounts.create.mutate({
        countedOn: report.asOf,
        lines: [],
        notes: null,
        clientRequestId: crypto.randomUUID(),
      });
      await trpcClient.inventoryReports.setStorageCount.mutate({ id: report.id, storageCountId: count.id });
      return count;
    },
    onSuccess: (count) => {
      invalidateReports();
      queryClient.invalidateQueries({ queryKey: trpc.storageCounts.pathKey() });
      navigate({
        to: "/inventory/storage-counts/$storageCountId",
        params: { storageCountId: count.id },
        search: { reportId: report.id },
      });
    },
  });

  const units = chosen?.lines.reduce((sum, line) => sum + line.units, 0) ?? 0;
  const canUseLatest = latestComplete !== null && latestComplete.id !== chosen?.id;
  // A day that already has a complete count needs no new one: "Use the count of …" covers it.
  const canCountNow = chosen?.countedOn !== report.asOf && latestComplete?.countedOn !== report.asOf;

  return (
    <section className="grid gap-4">
      <Card className="grid gap-3 border border-line p-5">
        {chosen ? (
          <p className="text-body text-ink">
            Storage comes from the count of <strong>{formatCalendarDay(chosen.countedOn)}</strong>:{" "}
            {plural(units, { one: "unit", many: "units" })},{" "}
            {chosen.status === "complete" ? "complete." : "still a draft."}{" "}
            <Link
              to="/inventory/storage-counts/$storageCountId"
              params={{ storageCountId: chosen.id }}
              search={{ reportId: report.id }}
              className={pageLinkClass}
            >
              {chosen.status === "complete" ? "Open the count" : "Continue the count"}
            </Link>
          </p>
        ) : (
          <p className="text-body text-ink">Count the shelves now, or reuse a count you've already finished.</p>
        )}
        {chosen?.status === "draft" ? (
          <Alert tone="warning" title="Mark this count complete before you finish the report." />
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {canCountNow ? (
            <Button variant={chosen ? "secondary" : "primary"} onClick={() => countNow.mutate()} disabled={countNow.isPending}>
              {countNow.isPending ? "Starting…" : `Count storage for ${formatCalendarDay(report.asOf)}`}
            </Button>
          ) : null}
          {canUseLatest ? (
            <Button
              variant="secondary"
              onClick={() => choose.mutate({ id: report.id, storageCountId: latestComplete.id })}
              disabled={choose.isPending}
            >
              Use the count of {formatCalendarDay(latestComplete.countedOn)}
            </Button>
          ) : null}
        </div>
        <ErrorNote message={countNow.error?.message ?? choose.error?.message ?? null} />
      </Card>
      <div>
        <Button onClick={onNext} disabled={chosen === null}>
          Next: review
        </Button>
      </div>
    </section>
  );
}

function ReviewStep({ report, review }: { report: ApiInventoryReport; review: ApiInventoryReportReview }) {
  const finish = useMutation(trpc.inventoryReports.finish.mutationOptions({ onSuccess: () => invalidateReports() }));
  const { totals } = review.value;
  const isReady = review.storageCount?.status === "complete";
  return (
    <section className="grid gap-4">
      <Totals totals={totals} />
      <PlacesTable asOf={report.asOf} places={review.value.places} />
      <Card className="grid gap-3 border border-line p-5">
        <p className="text-body text-ink">
          Finish freezes these figures, each line's unit cost included. Reopen it later if something before{" "}
          {formatCalendarDay(report.asOf)} needs fixing.
        </p>
        {isReady ? null : <Alert tone="warning" title="Choose a complete storage count first." />}
        <div>
          <Button onClick={() => finish.mutate({ id: report.id })} disabled={!isReady || finish.isPending}>
            {finish.isPending ? "Finishing…" : "Finish report"}
          </Button>
        </div>
        <ErrorNote message={finish.error?.message ?? null} />
      </Card>
    </section>
  );
}

/* --------------------------------------------------------------- Finished */

function FinishedReport({
  report,
  snapshot,
  review,
}: {
  report: ApiInventoryReport;
  snapshot: ApiInventoryReportSnapshot;
  review: ApiInventoryReportReview | null;
}) {
  const reopen = useMutation(trpc.inventoryReports.reopen.mutationOptions({ onSuccess: () => invalidateReports() }));
  const drift = review?.drift ?? null;
  const hasMoved = drift !== null && drift.changedPlaces.length > 0;
  const reopenButton = (
    <Button variant="secondary" size="sm" onClick={() => reopen.mutate({ id: report.id })} disabled={reopen.isPending}>
      {reopen.isPending ? "Reopening…" : "Reopen"}
    </Button>
  );

  return (
    <Page max="wide" className="grid gap-6">
      <ReportHeader
        report={report}
        meta={`Finished ${formatShortDate(snapshot.finishedAt)}. These figures are frozen: later visits and purchases don't change them.`}
      />

      {hasMoved && drift ? (
        <Alert
          tone="warning"
          title={`Worked out now, this would be ${formatCents(snapshot.totals.valueCents + drift.valueCents)} (${formatSignedCents(drift.valueCents)})`}
          action={reopenButton}
        >
          Since it was finished, {changesTextOf(drift.changedPlaces)}. Reopen and finish again to book the new figure.
        </Alert>
      ) : null}
      <ErrorNote message={reopen.error?.message ?? null} />

      <Totals totals={snapshot.totals} />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => downloadCsv(snapshot)}>Download CSV</Button>
        {hasMoved ? null : reopenButton}
      </div>
      <WarningsAlert warnings={snapshot.warnings} places={snapshot.places} />
      <PlacesTable asOf={snapshot.asOf} places={snapshot.places} />
    </Page>
  );
}

/* ----------------------------------------------------------------- Shared */

/** Slots left out of the value, with the machine each sits in. */
function WarningsAlert({ warnings, places }: { warnings: readonly Warning[]; places: readonly Place[] }) {
  if (warnings.length === 0) {
    return null;
  }
  const titleByMachine = new Map(places.map((place) => [place.machineId, placeTitleOf(place)]));
  return (
    <Alert tone="warning" title={`${plural(warnings.length, { one: "slot isn't", many: "slots aren't" })} counted`}>
      <ul className="list-disc pl-5">
        {warnings.map((warning) => (
          <li key={`${warning.machineId}-${warning.slotCode}-${warning.productId}`}>
            {titleByMachine.get(warning.machineId) ?? "Unknown machine"}, slot {warning.slotCode}: {warning.productName},{" "}
            {plural(warning.units, { one: "unit", many: "units" })}
            {warning.kind === "uncounted-slot"
              ? " left by an earlier visit that the last visit has no line for."
              : " below zero after the last visit."}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

function Totals({ totals }: { totals: ApiInventoryReportSnapshot["totals"] }) {
  return (
    <KpiGrid>
      <KpiCard label="Total at cost" value={formatCents(totals.valueCents)} />
      <KpiCard label="Units" value={totals.units} />
      <KpiCard label="Not valued" value={plural(totals.noCostUnits, { one: "unit", many: "units" })} />
    </KpiGrid>
  );
}

/** Every place with its lines. Takes live places or a snapshot's, which share a shape. */
function PlacesTable({ asOf, places }: { asOf: string; places: readonly Place[] }) {
  return (
    <RowTable columns={LINE_COLUMNS} className="rounded-panel bg-card shadow-card">
      <RowTableHeader className="max-sm:hidden">
        <span>Product</span>
        <span className="text-right">Units</span>
        <span className="text-right">Unit cost</span>
        <span className="text-right">Value</span>
      </RowTableHeader>
      {places.map((place) => (
        <RowTableGroup
          key={place.machineId ?? place.kind}
          title={placeTitleOf(place)}
          aside={`${sourceTextOf(place, asOf)} · ${formatCents(place.valueCents)}`}
        >
          {place.lines.length === 0 ? (
            <RowTableRow>
              <span className="text-body-sm text-muted-strong">Nothing counted.</span>
            </RowTableRow>
          ) : (
            place.lines.map((line) => (
              <RowTableRow key={line.productId}>
                <span className="min-w-0 truncate text-body text-ink">{line.productName}</span>
                <span className="text-right font-mono text-mono tabular-nums">
                  <RowTableCellLabel>Units</RowTableCellLabel>
                  {line.units}
                </span>
                <span className="text-right font-mono text-mono text-ink-soft tabular-nums">
                  <RowTableCellLabel>Unit cost</RowTableCellLabel>
                  {unitCostTextOf(line.unitCostCents)}
                </span>
                <span className="text-right font-mono text-mono tabular-nums">
                  <RowTableCellLabel>Value</RowTableCellLabel>
                  {line.valueCents === null ? "No cost" : formatCents(line.valueCents)}
                </span>
              </RowTableRow>
            ))
          )}
        </RowTableGroup>
      ))}
      <RowTableFooter>
        <span>Total</span>
        <span className="text-right font-mono text-mono tabular-nums">
          {places.reduce((sum, place) => sum + place.units, 0)}
        </span>
        <span />
        <span className="text-right font-mono text-mono tabular-nums">
          {formatCents(places.reduce((sum, place) => sum + place.valueCents, 0))}
        </span>
      </RowTableFooter>
    </RowTable>
  );
}
