import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ApiInventoryReport, ApiStorageCount } from "../../apiTypes.ts";
import { queryClient, trpc } from "../../trpc.ts";
import {
  Badge,
  Button,
  Card,
  ErrorNote,
  Field,
  focusRing,
  Page,
  PageHeader,
  RowTable,
  RowTableBody,
  RowTableCellLabel,
  RowTableEmpty,
  RowTableHeader,
  RowTableRow,
  TextInput,
} from "../../ui.tsx";
import { dateInputFor, formatCalendarDay, formatShortDate } from "../../utils/dates.ts";
import { formatCents } from "../../utils/money.ts";
import { plural } from "../../utils/text.ts";

/** Day · Status · Products · Units. */
const COUNT_COLUMNS = "minmax(0,1fr) 120px 112px 112px";

/** Day · Status · Total · Finished. */
const REPORT_COLUMNS = "minmax(0,1fr) 120px 128px 128px";

const sectionTitleClass = "font-display text-heading text-ink";

export function InventoryScreen() {
  return (
    <Page max="wide" className="grid gap-8">
      <PageHeader
        title="Inventory"
        meta="Ending inventory for the books. Start a report for a day, check the machines, count storage, then finish it to freeze the figures."
      />
      <ReportsSection />
      <StorageCountsSection />
    </Page>
  );
}

function ReportsSection() {
  const navigate = useNavigate();
  const today = dateInputFor(new Date());
  const [asOf, setAsOf] = useState(today);
  const [clientRequestId, setClientRequestId] = useState(() => crypto.randomUUID());
  const reports = useQuery(trpc.inventoryReports.list.queryOptions());

  const start = useMutation(
    trpc.inventoryReports.start.mutationOptions({
      onSuccess: (report) => {
        queryClient.invalidateQueries({ queryKey: trpc.inventoryReports.list.queryKey() });
        // A fresh key, so starting another report from this page isn't read as a retry of this one.
        setClientRequestId(crypto.randomUUID());
        navigate({ to: "/inventory/$reportId", params: { reportId: report.id } });
      },
    }),
  );

  return (
    <section className="grid gap-4">
      <h2 className={sectionTitleClass}>Reports</h2>
      <Card className="grid gap-4 border border-line p-5">
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            start.mutate({ asOf, clientRequestId });
          }}
        >
          <Field label="Value stock at the end of" hint="A day that already has a report opens it." className="w-72">
            <TextInput type="date" value={asOf} max={today} required onChange={(event) => setAsOf(event.target.value)} />
          </Field>
          <Button type="submit" disabled={start.isPending || asOf === ""} className="mb-6">
            {start.isPending ? "Starting…" : "Start report"}
          </Button>
        </form>
        <ErrorNote message={start.error?.message ?? null} />
      </Card>

      <ErrorNote message={reports.error?.message ?? null} />
      {reports.isSuccess ? (
        <RowTable columns={REPORT_COLUMNS} className="rounded-panel bg-card shadow-card">
          <RowTableHeader className="max-sm:hidden">
            <span>Report</span>
            <span>Status</span>
            <span className="text-right">Total</span>
            <span className="text-right">Finished</span>
          </RowTableHeader>
          {reports.data.length > 0 ? (
            <RowTableBody>
              {reports.data.map((report) => (
                <ReportRow key={report.id} report={report} />
              ))}
            </RowTableBody>
          ) : (
            <RowTableEmpty>No reports yet. Start one at month end.</RowTableEmpty>
          )}
        </RowTable>
      ) : null}
    </section>
  );
}

function ReportRow({ report }: { report: ApiInventoryReport }) {
  const { snapshot } = report;
  return (
    <RowTableRow className="max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-y-1">
      <Link
        to="/inventory/$reportId"
        params={{ reportId: report.id }}
        className={`justify-self-start rounded-sm text-label text-ink hover:text-link hover:underline ${focusRing}`}
      >
        {formatCalendarDay(report.asOf)}
      </Link>
      <span>
        <Badge tone={snapshot ? "success" : "warning"} size="sm">
          {snapshot ? "Finished" : "Draft"}
        </Badge>
      </span>
      <span className="text-right font-mono text-mono text-ink tabular-nums max-sm:text-left">
        <RowTableCellLabel>Total</RowTableCellLabel>
        {snapshot ? formatCents(snapshot.totals.valueCents) : "Not finished"}
      </span>
      <span className="text-right text-body-sm text-ink-soft tabular-nums">
        <RowTableCellLabel>Finished</RowTableCellLabel>
        {snapshot ? formatShortDate(snapshot.finishedAt) : "Continue"}
      </span>
    </RowTableRow>
  );
}

function StorageCountsSection() {
  const navigate = useNavigate();
  const today = dateInputFor(new Date());
  const [countedOn, setCountedOn] = useState(today);
  const [clientRequestId, setClientRequestId] = useState(() => crypto.randomUUID());
  const counts = useQuery(trpc.storageCounts.list.queryOptions());

  const start = useMutation(
    trpc.storageCounts.create.mutationOptions({
      onSuccess: (count) => {
        queryClient.invalidateQueries({ queryKey: trpc.storageCounts.list.queryKey() });
        // A fresh key, so starting another count from this page isn't read as a retry of this one.
        setClientRequestId(crypto.randomUUID());
        navigate({ to: "/inventory/storage-counts/$storageCountId", params: { storageCountId: count.id } });
      },
    }),
  );

  return (
    <section className="grid gap-4">
      <div>
        <h2 className={sectionTitleClass}>Storage counts</h2>
        <p className="mt-1.5 text-body-sm text-muted-strong">
          What's on the storage shelves, counted by hand. A report can count storage for you, or reuse a count.
        </p>
      </div>
      <Card className="grid gap-4 border border-line p-5">
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            start.mutate({ countedOn, lines: [], clientRequestId });
          }}
        >
          <Field label="Day counted" hint="A day that already has a count opens it." className="w-72">
            <TextInput
              type="date"
              value={countedOn}
              max={today}
              required
              onChange={(event) => setCountedOn(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={start.isPending || countedOn === ""} className="mb-6">
            {start.isPending ? "Starting…" : "Start storage count"}
          </Button>
        </form>
        <ErrorNote message={start.error?.message ?? null} />
      </Card>

      <ErrorNote message={counts.error?.message ?? null} />
      {counts.isLoading ? <p className="text-body text-muted-strong">Loading…</p> : null}

      {counts.isSuccess ? (
        <RowTable columns={COUNT_COLUMNS} className="rounded-panel bg-card shadow-card">
          <RowTableHeader className="max-sm:hidden">
            <span>Storage count</span>
            <span>Status</span>
            <span className="text-right">Products</span>
            <span className="text-right">Units</span>
          </RowTableHeader>
          {counts.data.length > 0 ? (
            <RowTableBody>
              {counts.data.map((count) => (
                <CountRow key={count.id} count={count} />
              ))}
            </RowTableBody>
          ) : (
            <RowTableEmpty>No storage counts yet. Start one when you count the shelves.</RowTableEmpty>
          )}
        </RowTable>
      ) : null}
    </section>
  );
}

function CountRow({ count }: { count: ApiStorageCount }) {
  const units = count.lines.reduce((sum, line) => sum + line.units, 0);
  return (
    <RowTableRow className="max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-y-1">
      <Link
        to="/inventory/storage-counts/$storageCountId"
        params={{ storageCountId: count.id }}
        className={`justify-self-start rounded-sm text-label text-ink hover:text-link hover:underline ${focusRing}`}
      >
        {formatCalendarDay(count.countedOn)}
      </Link>
      <span>
        <Badge tone={count.status === "complete" ? "success" : "warning"} size="sm">
          {count.status === "complete" ? "Complete" : "Draft"}
        </Badge>
      </span>
      <span className="text-right text-body-sm text-ink-soft tabular-nums max-sm:text-left max-sm:text-muted-strong">
        <RowTableCellLabel>Products</RowTableCellLabel>
        {plural(count.lines.length, { one: "product", many: "products" })}
      </span>
      <span className="text-right font-mono text-mono text-ink tabular-nums">
        <RowTableCellLabel>Units</RowTableCellLabel>
        {units}
      </span>
    </RowTableRow>
  );
}
