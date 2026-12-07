import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ApiStorageCount } from "../../apiTypes.ts";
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
import { dateInputFor, formatCalendarDay } from "../../utils/dates.ts";
import { plural } from "../../utils/text.ts";

/** Day · Status · Products · Units. */
const COUNT_COLUMNS = "minmax(0,1fr) 120px 112px 112px";

export function InventoryScreen() {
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
    <Page max="wide" className="grid gap-6">
      <PageHeader
        title="Inventory"
        meta="What's on the storage shelves, counted by hand. Inventory value uses the latest complete count on or before its day."
      />

      <Card className="grid gap-4 border border-line p-5">
        <form
          className="flex flex-wrap items-end gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            start.mutate({ countedOn, lines: [], clientRequestId });
          }}
        >
          <Field label="Day counted" hint="A day that already has a count opens it." className="w-52">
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
    </Page>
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
