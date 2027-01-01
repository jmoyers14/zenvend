import type { FailedSaleInput } from "@zenvend/platform";
import { type ReportedSale, SURCHARGE_LABEL, centsFrom, isSaleIdentifiable, translateCells } from "../cantaloupeTranslator.ts";
import { csvCells } from "../csvCells.ts";
import { instantFromPacific } from "./pacificTime.ts";

/** One transaction in the file, from every row with its number. */
export type ExportedTransaction = { lineNumbers: number[] } & (
  | { isReadable: true; sale: ReportedSale }
  | {
      isReadable: false;
      reason: string;
      /** Null, like `transactionId`, when the rows don't reliably say. */
      deviceId: string | null;
      transactionId: string | null;
      /** Null when the rows break this export's own format, which a retry can't read; the file still can. */
      failedSale: FailedSaleInput | null;
    }
);

interface Row {
  lineNumber: number;
  cells: string[];
}

const COLUMN_NAMES = [
  "Device Serial Num",
  "Ref Nbr",
  "Trans Type Code",
  "Masked Card Number",
  "Tran Amount",
  "Item",
  "Line Item Price",
  "Line Item MDB Number",
  "Quantity",
  "Tran Date",
  "Tran Time",
  "Line Item Description",
  "Card Id",
];

const COLUMN = { device: 0, transaction: 1, type: 2, total: 4, item: 5, price: 6, quantity: 8, date: 9, time: 10 } as const;

/** What every row of one transaction repeats. */
const SHARED_COLUMNS = [COLUMN.device, COLUMN.type, COLUMN.total, COLUMN.date, COLUMN.time];

// At most three digits of dollars, so a card's last four digits in the wrong column can't pass.
const AMOUNT = /^-?\d{1,3}(\.\d{1,2})?$/;
const QUANTITY = /^\d{1,2}(\.0+)?$/;

/** The file isn't the export we know. Its message never quotes the file, which has card data. */
export class UnexpectedColumnsError extends Error {}

/**
 * Reads Seed Live's "Transaction Line Item Export", which has Pacific times and a
 * row per item. Each transaction is rewritten as the row Seed Live would have
 * sent, so the same code reads both. Card numbers and card ids go no further
 * than this file.
 */
export function translateLineItemExport(csv: string): ExportedTransaction[] {
  const [header, ...rows] = csv
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\r|\n/)
    .map((line, index): Row => ({ lineNumber: index + 1, cells: line.trim() === "" ? [] : csvCells(line) }))
    .filter(({ cells }) => cells.length > 0);
  assertExpectedColumns(header?.cells ?? []);
  return rowsByTransaction(rows).map(translateTransaction);
}

function assertExpectedColumns(found: string[]): void {
  const position = COLUMN_NAMES.findIndex((name, index) => found[index] !== name);
  if (position !== -1) {
    const name = found[position] ?? "";
    const actual = COLUMN_NAMES.includes(name) ? `"${name}"` : "something else";
    throw new UnexpectedColumnsError(
      `this is not the Transaction Line Item Export as we know it: column ${position + 1} should be "${COLUMN_NAMES[position]}" but is ${name === "" ? "missing" : actual}`,
    );
  }
  if (found.length > COLUMN_NAMES.length) {
    throw new UnexpectedColumnsError(
      `this is not the Transaction Line Item Export as we know it: it has ${found.length} columns, not ${COLUMN_NAMES.length}`,
    );
  }
}

/** A row that doesn't reliably say which transaction it is stands alone. */
function rowsByTransaction(rows: Row[]): Row[][] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = isSaleIdentifiable(row.cells) ? row.cells[COLUMN.transaction]! : `line ${row.lineNumber}`;
    const group = groups.get(key) ?? [];
    groups.set(key, [...group, row]);
  }
  return [...groups.values()];
}

function translateTransaction(rows: Row[]): ExportedTransaction {
  const lineNumbers = rows.map(({ lineNumber }) => lineNumber);
  const { cells } = rows[0]!;
  const isIdentifiable = isSaleIdentifiable(cells);
  const unreadable = {
    isReadable: false as const,
    lineNumbers,
    deviceId: isIdentifiable ? cells[COLUMN.device]! : null,
    transactionId: isIdentifiable ? cells[COLUMN.transaction]! : null,
  };

  const problem = problemWith(rows);
  if (problem) {
    return { ...unreadable, reason: problem, failedSale: null };
  }
  const translated = translateCells(pushedCellsFrom(rows));
  if (!translated.isReadable) {
    const { failedSale } = translated;
    return { ...unreadable, reason: failedSale.reason, failedSale };
  }
  if (!addsUp(rows)) {
    return { ...unreadable, reason: "items-do-not-add-up-to-total", failedSale: null };
  }
  return { isReadable: true, lineNumbers, sale: translated.sale };
}

/** Why the rows can't be rewritten as the one Seed Live would have sent. */
function problemWith(rows: Row[]): string | null {
  const first = rows[0]!;
  if (rows.some(({ cells }) => cells.length !== COLUMN_NAMES.length)) {
    return "wrong-column-count";
  }
  if (!isSaleIdentifiable(first.cells)) {
    return "unreadable-device-transaction-or-type";
  }
  if (rows.some(({ cells }) => SHARED_COLUMNS.some((column) => cells[column] !== first.cells[column]))) {
    return "rows-disagree";
  }
  if (!AMOUNT.test(first.cells[COLUMN.total]!)) {
    return "unreadable-total";
  }
  if (rows.some(({ cells }) => !AMOUNT.test(cells[COLUMN.price]!))) {
    return "unreadable-price";
  }
  if (rows.some((row) => !isSurcharge(row) && !QUANTITY.test(row.cells[COLUMN.quantity]!))) {
    return "unreadable-quantity";
  }
  if (!instantFromPacific(first.cells[COLUMN.date]!, first.cells[COLUMN.time]!)) {
    return "unreadable-time";
  }
  return null;
}

/** The nine columns Seed Live sends for a sale: one row, UTC, and like `0005($3.50), Two-Tier Pricing($0.10)`. */
function pushedCellsFrom(rows: Row[]): string[] {
  const { cells } = rows[0]!;
  const items = rows.map((row) => `${row.cells[COLUMN.item]}($${paddedAmount(row.cells[COLUMN.price]!)})`);
  const quantity = rows.filter((row) => !isSurcharge(row)).reduce((sum, row) => sum + quantityOf(row), 0);
  const soldAt = instantFromPacific(cells[COLUMN.date]!, cells[COLUMN.time]!)!.toISOString();
  const [year, month, day] = soldAt.slice(0, 10).split("-");
  return [
    cells[COLUMN.device]!,
    cells[COLUMN.transaction]!,
    cells[COLUMN.type]!,
    "",
    paddedAmount(cells[COLUMN.total]!),
    items.join(", "),
    String(quantity),
    `${month}/${day}/${year}`,
    soldAt.slice(11, 19),
  ];
}

/**
 * The first copy of a sale is kept for good, so one with a row missing mustn't be
 * saved. A price may be for one unit or the whole line, so either sum is accepted.
 */
function addsUp(rows: Row[]): boolean {
  const totalCents = centsFrom(rows[0]!.cells[COLUMN.total]!);
  const prices = rows.map((row) => ({
    lineCents: centsFrom(row.cells[COLUMN.price]!),
    units: isSurcharge(row) ? 1 : quantityOf(row),
  }));
  const asLinePrices = prices.reduce((sum, { lineCents }) => sum + lineCents, 0);
  const asUnitPrices = prices.reduce((sum, { lineCents, units }) => sum + lineCents * units, 0);
  return totalCents === asLinePrices || totalCents === asUnitPrices;
}

function isSurcharge({ cells }: Row): boolean {
  return cells[COLUMN.item] === SURCHARGE_LABEL;
}

function quantityOf({ cells }: Row): number {
  return Number.parseInt(cells[COLUMN.quantity]!, 10);
}

/** `1.5` as `1.50`. */
function paddedAmount(amount: string): string {
  const [dollars, cents = ""] = amount.split(".");
  return `${dollars}.${cents.padEnd(2, "0")}`;
}
