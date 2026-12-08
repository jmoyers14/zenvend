import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { ApiStorageCount } from "../../apiTypes.ts";
import { queryClient, trpc, trpcClient } from "../../trpc.ts";
import {
  Badge,
  Button,
  Card,
  DeleteSection,
  ErrorNote,
  eyebrowLinkClass,
  Field,
  NumberInput,
  Page,
  PageHeader,
  RowTable,
  RowTableBody,
  RowTableHeader,
  RowTableRow,
  SaveBar,
  TextInput,
} from "../../ui.tsx";
import { dateInputFor, formatCalendarDay } from "../../utils/dates.ts";
import { plural } from "../../utils/text.ts";
import {
  blankCountOf,
  buildCountRows,
  type CountLine,
  type CountRow,
  digitsOf,
  linesFrom,
  unitsTotalOf,
} from "./countRows.ts";
import { buildSaveQueue } from "./saveQueue.ts";

/** Long enough to finish typing a number, short enough that a closed tab loses little. */
const AUTOSAVE_DELAY_MS = 800;

/** Product · Units. */
const ROW_COLUMNS = "minmax(0,1fr) 128px";

interface CountForm {
  countedOn: string;
  notes: string;
  rows: CountRow[];
}

type SaveStatus = { kind: "saved" } | { kind: "saving" } | { kind: "failed"; message: string };

interface CountEdit {
  countedOn: string;
  lines: CountLine[];
  notes: string | null;
}

const editFrom = (form: CountForm): CountEdit => ({
  countedOn: form.countedOn,
  lines: linesFrom(form.rows),
  notes: form.notes.trim() === "" ? null : form.notes,
});

const invalidateCounts = () => queryClient.invalidateQueries({ queryKey: trpc.storageCounts.pathKey() });

export function StorageCountScreen({
  storageCountId,
  reportId,
}: {
  storageCountId: string;
  /** The report this count was opened from, if any. */
  reportId: string | null;
}) {
  const count = useQuery(trpc.storageCounts.get.queryOptions({ id: storageCountId }));
  const products = useQuery(trpc.products.list.queryOptions());

  if (count.error || products.error) {
    return (
      <Page className="grid gap-6">
        <ErrorNote message={count.error?.message ?? products.error?.message ?? null} />
      </Page>
    );
  }
  if (!count.data || !products.data) {
    return (
      <Page className="grid gap-6">
        <p className="text-body text-muted-strong">Loading…</p>
      </Page>
    );
  }
  // Keyed on the id, so opening another count starts from its own saved state.
  return <CountEditor key={count.data.id} count={count.data} products={products.data} reportId={reportId} />;
}

function CountEditor({
  count,
  products,
  reportId,
}: {
  count: ApiStorageCount;
  products: readonly { id: string; name: string }[];
  reportId: string | null;
}) {
  const navigate = useNavigate();
  const savedForm = useMemo(
    () => ({ countedOn: count.countedOn, notes: count.notes ?? "", rows: buildCountRows(products, count.lines) }),
    [count, products],
  );
  const [form, setForm] = useState<CountForm>(savedForm);
  const isDraft = count.status === "draft";
  const edit = editFrom(form);
  const isDirty = JSON.stringify(edit) !== JSON.stringify(editFrom(savedForm));

  const save = (next: CountEdit) => trpcClient.storageCounts.update.mutate({ id: count.id, ...next });
  const autosave = useAutosave({ edit, isEnabled: isDraft, save: async (next) => void (await save(next)) });

  const update = useMutation({
    mutationFn: save,
    onSuccess: () => invalidateCounts(),
  });
  const complete = useMutation({
    // The latest typing goes in before the status changes, so nothing entered is left out.
    mutationFn: async () => {
      await autosave.flush();
      return trpcClient.storageCounts.complete.mutate({ id: count.id });
    },
    onSuccess: () => {
      invalidateCounts();
      queryClient.invalidateQueries({ queryKey: trpc.inventoryReports.pathKey() });
      // Counted for a report: the report is the next thing to do.
      if (reportId !== null) {
        navigate({ to: "/inventory/$reportId", params: { reportId } });
      }
    },
  });
  const remove = useMutation(
    trpc.storageCounts.remove.mutationOptions({
      onSuccess: () => {
        invalidateCounts();
        navigate({ to: "/inventory" });
      },
    }),
  );

  const changeUnits = (productId: string, typed: string) =>
    setForm((current) => ({
      ...current,
      rows: current.rows.map((row) => (row.productId === productId ? { ...row, units: digitsOf(typed) } : row)),
    }));

  const blanks = blankCountOf(form.rows);
  const title = `Storage count, ${formatCalendarDay(form.countedOn)}`;

  return (
    <>
      <Page className="grid gap-6">
        <PageHeader
          eyebrow={
            <>
              <Link to="/inventory" className={eyebrowLinkClass}>
                Inventory
              </Link>{" "}
              /{" "}
              {reportId === null ? null : (
                <>
                  <Link to="/inventory/$reportId" params={{ reportId }} className={eyebrowLinkClass}>
                    Report
                  </Link>{" "}
                  /{" "}
                </>
              )}
              Storage count
            </>
          }
          title={title}
          badge={
            <Badge tone={isDraft ? "warning" : "success"} size="sm">
              {isDraft ? "Draft" : "Complete"}
            </Badge>
          }
          meta={
            isDraft
              ? "Saves as you type. A draft isn't used for inventory value until you mark it complete."
              : "Inventory value uses this count for storage. Changes here need Save."
          }
        />

        <Card className="grid gap-4 border border-line p-5">
          <Field label="Day counted" className="w-52">
            <TextInput
              type="date"
              value={form.countedOn}
              max={dateInputFor(new Date())}
              required
              onChange={(event) => setForm((current) => ({ ...current, countedOn: event.target.value }))}
            />
          </Field>
          <Field label="Notes" isOptional>
            <TextInput
              value={form.notes}
              onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
            />
          </Field>
        </Card>

        <CountTable rows={form.rows} onChangeUnits={changeUnits} />

        {isDraft ? (
          <Card className="grid gap-3 border border-line p-5">
            <p className="text-body text-ink">
              {plural(unitsTotalOf(form.rows), { one: "unit", many: "units" })} entered.{" "}
              {blanks > 0
                ? `${plural(blanks, { one: "product is", many: "products are" })} blank and will count as 0.`
                : "Every product has a number."}
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Button onClick={() => complete.mutate()} disabled={complete.isPending}>
                {complete.isPending ? "Completing…" : "Mark complete"}
              </Button>
              <AutosaveNote status={autosave.status} />
            </div>
            <ErrorNote message={complete.error?.message ?? null} />
          </Card>
        ) : (
          <ErrorNote message={update.error?.message ?? null} />
        )}

        <DeleteSection
          recordKind="storage count"
          recordName={title}
          description="Inventory value falls back to the count before it, if there is one."
          isDeleting={remove.isPending}
          error={remove.error?.message ?? null}
          onDelete={() => remove.mutate({ id: count.id })}
          onDismiss={() => remove.reset()}
        />
      </Page>

      {isDraft ? null : (
        <SaveBar
          isDirty={isDirty}
          saveLabel="Save count"
          onDismiss={() => setForm(savedForm)}
          onSave={() => update.mutate(edit)}
          isSaving={update.isPending}
        />
      )}
    </>
  );
}

/** One row per product, A to Z. Enter moves to the next box, so a sheet can be typed straight down. */
function CountTable({
  rows,
  onChangeUnits,
}: {
  rows: readonly CountRow[];
  onChangeUnits: (productId: string, typed: string) => void;
}) {
  const tableRef = useRef<HTMLDivElement>(null);
  const focusNext = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") {
      return;
    }
    event.preventDefault();
    const inputs = [...(tableRef.current?.querySelectorAll("input") ?? [])];
    inputs[inputs.indexOf(event.currentTarget) + 1]?.focus();
  };

  return (
    <div ref={tableRef}>
      <RowTable columns={ROW_COLUMNS} className="rounded-panel bg-card shadow-card">
        <RowTableHeader>
          <span>Product</span>
          <span className="text-right">Units</span>
        </RowTableHeader>
        <RowTableBody>
          {rows.map((row) => (
            <RowTableRow key={row.productId}>
              <span className="min-w-0 truncate text-body text-ink">{row.name}</span>
              <NumberInput
                size="sm"
                className="text-right"
                aria-label={`${row.name} units`}
                placeholder="–"
                value={row.units}
                onChange={(event) => onChangeUnits(row.productId, event.target.value)}
                onKeyDown={focusNext}
              />
            </RowTableRow>
          ))}
        </RowTableBody>
      </RowTable>
    </div>
  );
}

function AutosaveNote({ status }: { status: SaveStatus }) {
  if (status.kind === "failed") {
    return <ErrorNote message={`Not saved: ${status.message}`} />;
  }
  return (
    <span className="text-body-sm text-muted-strong" aria-live="polite">
      {status.kind === "saving" ? "Saving…" : "All changes saved"}
    </span>
  );
}

/**
 * Saves a draft a moment after typing stops. `flush` saves now and resolves when
 * the server has everything, for the moment a count is marked complete.
 */
function useAutosave({
  edit,
  isEnabled,
  save,
}: {
  edit: CountEdit;
  isEnabled: boolean;
  save: (edit: CountEdit) => Promise<void>;
}) {
  const [status, setStatus] = useState<SaveStatus>({ kind: "saved" });
  const serialized = JSON.stringify(edit);
  const lastSentRef = useRef(serialized);
  const latestRef = useRef(edit);
  latestRef.current = edit;
  const saveRef = useRef(save);
  saveRef.current = save;
  const [queue] = useState(() => buildSaveQueue((next: CountEdit) => saveRef.current(next)));
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const send = async (next: CountEdit): Promise<void> => {
    lastSentRef.current = JSON.stringify(next);
    setStatus({ kind: "saving" });
    try {
      await queue.push(next);
      setStatus({ kind: "saved" });
      // The list only: refetching the open count would race the next keystroke.
      queryClient.invalidateQueries({ queryKey: trpc.storageCounts.list.queryKey() });
    } catch (error) {
      // Typed again after the failure, so the next change retries it.
      lastSentRef.current = "";
      setStatus({ kind: "failed", message: error instanceof Error ? error.message : "Save failed" });
      throw error;
    }
  };

  // `send` reads refs, so the typed value is the only trigger.
  useEffect(() => {
    if (!isEnabled || serialized === lastSentRef.current) {
      return;
    }
    timerRef.current = setTimeout(() => {
      // A failure is already on screen through `status`.
      send(latestRef.current).catch(() => undefined);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timerRef.current);
  }, [serialized, isEnabled]);

  return {
    status,
    // The waiting save is cancelled, or it would land after Mark complete.
    flush: () => {
      clearTimeout(timerRef.current);
      return send(latestRef.current);
    },
  };
}
