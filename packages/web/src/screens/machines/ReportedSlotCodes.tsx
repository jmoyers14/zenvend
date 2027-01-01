import { useQuery } from "@tanstack/react-query";
import type { ApiReportedSlotCode } from "../../apiTypes.ts";
import { trpc } from "../../trpc.ts";
import {
  Badge,
  ErrorNote,
  RowTable,
  RowTableBody,
  RowTableCellLabel,
  RowTableHeader,
  RowTableRow,
  Select,
} from "../../ui.tsx";
import { formatCents, formatCentsOrUnknown } from "../../utils/money.ts";

/** Code · Slot · Reported sold and slot price, one line per price. */
const CODE_COLUMNS = "64px 200px minmax(0,1fr)";
const PRICE_COLUMNS = "grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3";

export interface SlotOption {
  slotCode: string;
  /** What the slot charges now. Null when the planogram doesn't fill it. */
  priceCents: number | null;
}

/** The codes this machine's reader has sent, and a picker for the slot each one means. */
export function ReportedSlotCodes({
  machineId,
  slotOptions,
  slotCodeByReportedCode,
  savedSlotCodeByReportedCode,
  onChange,
}: {
  machineId: string;
  slotOptions: SlotOption[];
  slotCodeByReportedCode: Record<string, string>;
  savedSlotCodeByReportedCode: Record<string, string>;
  onChange: (slotCodeByReportedCode: Record<string, string>) => void;
}) {
  const codesQuery = useQuery(trpc.sales.reportedSlotCodes.queryOptions({ machineId }));

  const pickSlot = (reportedSlotCode: string, slotCode: string) => {
    const { [reportedSlotCode]: _previous, ...others } = slotCodeByReportedCode;
    onChange(slotCode ? { ...others, [reportedSlotCode]: slotCode } : others);
  };

  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <h3 className="text-label text-ink">Codes from this reader</h3>
        <p className="text-body-sm text-muted-strong">
          Each code is matched to the slot with the same number. Pick another slot if that's wrong;
          past sales follow.
        </p>
      </div>
      <ErrorNote
        message={codesQuery.error ? `Couldn't load the reader's codes: ${codesQuery.error.message}` : null}
      />
      {codesQuery.isLoading ? <p className="text-body-sm text-muted-strong">Loading…</p> : null}
      {codesQuery.data?.length === 0 ? (
        <p className="text-body-sm text-muted-strong">No sales received for this machine yet.</p>
      ) : null}
      {codesQuery.data && codesQuery.data.length > 0 ? (
        <RowTable columns={CODE_COLUMNS} minWidth="620px">
          <RowTableHeader>
            <span>Code</span>
            <span>Slot</span>
            <div className={PRICE_COLUMNS}>
              <span>Reported sold</span>
              <span>Slot price then</span>
            </div>
          </RowTableHeader>
          <RowTableBody>
            {codesQuery.data.map((code) => {
              const picked = slotCodeByReportedCode[code.reportedSlotCode] ?? "";
              const saved = savedSlotCodeByReportedCode[code.reportedSlotCode] ?? "";
              return (
                <ReportedSlotCodeRow
                  key={code.reportedSlotCode}
                  code={code}
                  pickedSlotCode={picked}
                  isPickSaved={picked === saved}
                  slotOptions={slotOptions}
                  onPick={(slotCode) => pickSlot(code.reportedSlotCode, slotCode)}
                />
              );
            })}
          </RowTableBody>
        </RowTable>
      ) : null}
    </div>
  );
}

function ReportedSlotCodeRow({
  code,
  pickedSlotCode,
  isPickSaved,
  slotOptions,
  onPick,
}: {
  code: ApiReportedSlotCode;
  /** "" is no pick: the slot with the same number. */
  pickedSlotCode: string;
  isPickSaved: boolean;
  slotOptions: SlotOption[];
  onPick: (slotCode: string) => void;
}) {
  const { reportedSlotCode, slotCode, automaticSlotCode, prices } = code;
  const isPickOffLayout =
    pickedSlotCode !== "" && !slotOptions.some((option) => option.slotCode === pickedSlotCode);
  return (
    <RowTableRow>
      <span className="font-mono text-mono text-ink">
        <RowTableCellLabel>Code</RowTableCellLabel>
        {reportedSlotCode}
      </span>
      <Select
        aria-label={`Slot for code ${reportedSlotCode}`}
        value={pickedSlotCode}
        onChange={(event) => onPick(event.target.value)}
      >
        <option value="">{automaticSlotCode ? `${automaticSlotCode} (same number)` : "No match"}</option>
        {isPickOffLayout ? <option value={pickedSlotCode}>{pickedSlotCode} (not in the layout)</option> : null}
        {slotOptions.map((option) => (
          <option key={option.slotCode} value={option.slotCode}>
            {option.slotCode}
            {option.priceCents === null ? "" : ` · ${formatCents(option.priceCents)}`}
          </option>
        ))}
      </Select>
      <div className="grid gap-1.5">
        {prices.map((price) => (
          <div
            key={`${price.priceCents}/${price.slotPriceCents}`}
            className={`${PRICE_COLUMNS} items-center text-body-sm text-ink tabular-nums`}
          >
            <span>
              <RowTableCellLabel>Reported sold</RowTableCellLabel>
              {price.unitsSold} at {formatCents(price.priceCents)}
            </span>
            {isPickSaved ? (
              <span className="flex flex-wrap items-center gap-2">
                <RowTableCellLabel>Slot price then</RowTableCellLabel>
                {slotCode ? (
                  formatCentsOrUnknown(price.slotPriceCents)
                ) : (
                  <Badge size="sm" tone="warning">
                    No slot
                  </Badge>
                )}
                {price.isDifferent ? (
                  <Badge size="sm" tone="warning">
                    Price differs
                  </Badge>
                ) : null}
              </span>
            ) : (
              <span className="text-muted-strong">Save to check</span>
            )}
          </div>
        ))}
      </div>
    </RowTableRow>
  );
}
