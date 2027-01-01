import type { FailedSaleInput, SaleInput, SaleItem } from "@zenvend/platform";
import { csvCells } from "./csvCells.ts";

/** A sale as Cantaloupe reports it, before anyone works out which machine it belongs to. */
export type ReportedSale = Omit<SaleInput, "machineId">;

export type TranslatedRow =
  | { isReadable: true; columnCount: number; sale: ReportedSale }
  | {
      isReadable: false;
      columnCount: number;
      /** Whether `failedSale` keeps its transaction number, so we can tell which sale it is. */
      isIdentifiable: boolean;
      failedSale: FailedSaleInput;
    };

type Reading = { sale: ReportedSale } | { reason: string };

const SOURCE = "cantaloupe";

const COLUMN = {
  device: 0,
  transaction: 1,
  type: 2,
  cardNumber: 3,
  total: 4,
  items: 5,
  quantity: 6,
  date: 7,
  time: 8,
} as const;

const REQUIRED_COLUMN_COUNT = 9;

// These decide both what is readable and what a failed row may keep, so none may
// match a card number, its last four digits, or a card id.
const DEVICE = /^[A-Z]{2}\d{6,12}$/;
const TRANSACTION = /^\d{8,12}$/;
const TYPE = /^[A-Za-z]{1,10}$/;
const MONEY = /^\d{1,5}\.\d{1,2}$/;
// A failed row keeps a negative total, so a retry still has the amount.
const SIGNED_MONEY = /^-?\d{1,5}\.\d{1,2}$/;
const QUANTITY = /^\d{1,2}(\.0+)?$/;
const DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const TIME = /^(\d{2}):(\d{2}):(\d{2})$/;

const PATTERN_BY_COLUMN: Record<number, RegExp> = {
  [COLUMN.device]: DEVICE,
  [COLUMN.transaction]: TRANSACTION,
  [COLUMN.type]: TYPE,
  [COLUMN.total]: SIGNED_MONEY,
  [COLUMN.quantity]: QUANTITY,
  [COLUMN.date]: DATE,
  [COLUMN.time]: TIME,
};

const ITEM = /^([^()$]+)\(\$(\d{1,5}\.\d{1,2})\)$/;
export const SURCHARGE_LABEL = "Two-Tier Pricing";
// 8 or more digits, or digits beside mask characters. Fixed counts, not `+`: runs take quadratic time.
const CARD_LIKE = /(\d[ -]?){8}|([*•]|#{2}|[xX]{4})[ -]*\d{2}|\d{2}[ -]*([*•]|#{2}|[xX]{4})/;

const PAYMENT_METHODS: Record<string, "cash" | "card"> = { C: "cash", R: "card" };

/**
 * Reads Seed Live's "Single Transaction Data Export(CSV) with UTC". Each line
 * stands alone, so an unreadable one doesn't affect the rest. Card numbers and
 * card ids go no further than this file.
 */
export function translateReport(csv: string): TranslatedRow[] {
  return csv
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() !== "")
    .map((line) => translateCells(csvCells(line)));
}

/** Reads one row, in the column order of the report Seed Live sends. */
export function translateCells(cells: string[]): TranslatedRow {
  const columnCount = cells.length;
  const reading = readSale(cells);
  if ("sale" in reading) {
    return { isReadable: true, columnCount, sale: reading.sale };
  }
  return {
    isReadable: false,
    columnCount,
    isIdentifiable: isSaleIdentifiable(cells),
    failedSale: { source: SOURCE, reason: reading.reason, cells: cardFreeCells(cells) },
  };
}

function readSale(cells: string[]): Reading {
  if (cells.length < REQUIRED_COLUMN_COUNT) {
    return { reason: "too-few-columns" };
  }
  const deviceId = cells[COLUMN.device]!;
  if (!DEVICE.test(deviceId)) {
    return { reason: "unreadable-device" };
  }
  const transactionId = cells[COLUMN.transaction]!;
  if (!TRANSACTION.test(transactionId)) {
    return { reason: "unreadable-transaction" };
  }
  const sourceTypeCode = cells[COLUMN.type]!;
  if (!TYPE.test(sourceTypeCode)) {
    return { reason: "unreadable-type" };
  }
  const total = cells[COLUMN.total]!;
  if (!MONEY.test(total)) {
    return { reason: "unreadable-total" };
  }
  const contents = readItems(cells[COLUMN.items]!);
  if (!contents) {
    return { reason: "unreadable-items" };
  }
  const quantity = cells[COLUMN.quantity]!;
  if (!QUANTITY.test(quantity)) {
    return { reason: "unreadable-quantity" };
  }
  const soldAt = readInstant(cells[COLUMN.date]!, cells[COLUMN.time]!);
  if (!soldAt) {
    return { reason: "unreadable-time" };
  }

  const paymentMethod = PAYMENT_METHODS[sourceTypeCode] ?? null;
  return {
    sale: {
      source: SOURCE,
      transactionId,
      deviceId,
      soldAt,
      kind: paymentMethod ? "sale" : "other",
      sourceTypeCode,
      paymentMethod,
      items: contents.items,
      surchargeCents: contents.surchargeCents,
      totalCents: centsFrom(total),
      issues: contents.items.length === Number.parseInt(quantity, 10) ? [] : ["quantity-mismatch"],
    },
  };
}

/** `0005($3.50), Two-Tier Pricing($0.10)` as units and a surcharge. */
function readItems(text: string): { items: SaleItem[]; surchargeCents: number } | null {
  const items: SaleItem[] = [];
  let surchargeCents = 0;
  for (const entry of itemEntries(text)) {
    const [, label, price] = ITEM.exec(entry) ?? [];
    if (label === undefined || price === undefined || CARD_LIKE.test(entry)) {
      return null;
    }
    if (label.trim() === SURCHARGE_LABEL) {
      surchargeCents += centsFrom(price);
      continue;
    }
    items.push({ reportedSlotCode: label, priceCents: centsFrom(price) });
  }
  return { items, surchargeCents };
}

function itemEntries(text: string): string[] {
  return text === "" ? [] : text.split(",").map((entry) => entry.trim());
}

/** Works on the digits, because `4.35 * 100` is 434.99999999999994. */
export function centsFrom(money: string): number {
  const [dollars = "", cents = ""] = money.split(".");
  return Number.parseInt(dollars + cents.padEnd(2, "0"), 10);
}

function readInstant(date: string, time: string): string | null {
  const [, month, day, year] = DATE.exec(date) ?? [];
  if (year === undefined || !TIME.test(time)) {
    return null;
  }
  const iso = `${year}-${month}-${day}T${time}.000Z`;
  const instant = new Date(iso);
  // Some runtimes roll Feb 30 or 24:00:00 over to the next day instead of rejecting it.
  if (Number.isNaN(instant.getTime()) || instant.toISOString() !== iso) {
    return null;
  }
  return iso;
}

/**
 * Decides both the reply and whether a failed row keeps its transaction number.
 * A card id can look like one, so its neighbours must look right too.
 */
export function isSaleIdentifiable(cells: string[]): boolean {
  return (
    cells.length >= REQUIRED_COLUMN_COUNT &&
    DEVICE.test(cells[COLUMN.device]!) &&
    TRANSACTION.test(cells[COLUMN.transaction]!) &&
    TYPE.test(cells[COLUMN.type]!)
  );
}

/** What a failed row may keep: cells that look right for their column, and only the shape of the rest. */
function cardFreeCells(cells: string[]): string[] {
  const isTransactionKept = isSaleIdentifiable(cells);

  return cells.slice(0, REQUIRED_COLUMN_COUNT).map((cell, index) => {
    if (index === COLUMN.cardNumber) {
      return "";
    }
    if (index === COLUMN.items) {
      return cardFreeItems(cell);
    }
    if (index === COLUMN.transaction && !isTransactionKept) {
      return shapeOf(cell);
    }
    return PATTERN_BY_COLUMN[index]?.test(cell) ? cell : shapeOf(cell);
  });
}

/** Keeps entries that carry a price, since a shifted column could put a card id here. */
function cardFreeItems(text: string): string {
  return itemEntries(text)
    .map((entry) => (entry.includes("$") && !CARD_LIKE.test(entry) ? entry : shapeOf(entry)))
    .join(", ");
}

function shapeOf(cell: string): string {
  if (cell === "") {
    return "";
  }
  const unit = /^\d+$/.test(cell) ? "digit" : /^[A-Za-z]+$/.test(cell) ? "letter" : "character";
  return `${cell.length} ${unit}${cell.length === 1 ? "" : "s"}`;
}
