import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApiExpectedSlot, ApiExpectedStock } from "../../apiTypes.ts";
import { ExpectedStockCard } from "./ExpectedStockCard.tsx";

const DEC_10 = "2026-12-10T18:00:00.000Z";
const DEC_28 = "2026-12-28T18:00:00.000Z";
const DEC_29 = "2026-12-29T18:00:00.000Z";

const slot = (over: Partial<ApiExpectedSlot> = {}): ApiExpectedSlot => ({
  slotCode: "110",
  productIds: ["Pretzels"],
  uncountedProductIds: [],
  lastCount: { countedAt: DEC_28, unitsLeft: 4 },
  unitsSold: 1,
  expectedUnits: 3,
  missingSales: null,
  differentPrices: [],
  ...over,
});

const stock = (over: Partial<ApiExpectedStock> = {}): ApiExpectedStock => ({
  cardReader: { provider: "cantaloupe", deviceId: "READER-1" },
  latestVisitAt: DEC_28,
  lastSoldAt: DEC_29,
  cashCents: 0,
  cardCents: 1250,
  missingSales: null,
  unmatchedCodes: [],
  unrecognizedCount: 0,
  slots: [slot()],
  ...over,
});

/** The card's text, with a space wherever a tag was. */
const textOf = (shown: ApiExpectedStock): string =>
  renderToStaticMarkup(
    <ExpectedStockCard stock={shown} productName={(id) => id} matchCodesLink={null} />,
  )
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ");

describe("ExpectedStockCard", () => {
  test("heads the table with the reader and the cash and card totals", () => {
    const text = textOf(stock());

    expect(text).toContain("READER-1");
    expect(text).toContain("cash $0.00");
    expect(text).toContain("card $12.50");
  });

  test("lists a mixed slot's products against one number", () => {
    const text = textOf(stock({ slots: [slot({ productIds: ["Pretzels", "Popcorn"] })] }));

    expect(text).toContain("Pretzels, Popcorn");
    expect(text.match(/Expected: 3/g)).toHaveLength(1);
  });

  test("shows an expected number below zero as it is", () => {
    expect(textOf(stock({ slots: [slot({ unitsSold: 6, expectedUnits: -2 })] }))).toContain("Expected: −2");
  });

  test("dates only a slot the latest visit skipped", () => {
    expect(textOf(stock())).not.toContain("Counted Dec");
    expect(textOf(stock({ slots: [slot({ lastCount: { countedAt: DEC_10, unitsLeft: 4 } })] }))).toContain("Counted Dec 10");
  });

  test("shows a slot never counted without a number, and still its sales", () => {
    const text = textOf(stock({ slots: [slot({ lastCount: null, expectedUnits: null, unitsSold: 2 })] }));

    expect(text).toContain("Not counted");
    expect(text).toContain("Sold: 2");
    expect(text).toContain("Expected: —");
  });

  test("names the products a partly counted slot has no count for, and gives no expected number", () => {
    const partlyCounted = slot({
      productIds: ["Pretzels", "Popcorn"],
      uncountedProductIds: ["Popcorn"],
      expectedUnits: null,
    });
    const text = textOf(stock({ slots: [partlyCounted] }));

    expect(text).toContain("Partly counted No count for Popcorn");
    expect(text).toContain("Left: 4 Sold: 1 Expected: —");
    expect(text).not.toContain("Not counted");
  });

  test("says which sales are missing", () => {
    expect(textOf(stock({ missingSales: { before: DEC_29, isCertain: true } }))).toMatch(/Sales before Dec 29[^.]* are missing/);
  });

  test("says sales may be missing when an earlier reader reported some", () => {
    const text = textOf(stock({ missingSales: { before: DEC_29, isCertain: false } }));

    expect(text).toMatch(/Sales before Dec 29[^.]* may be missing/);
    expect(text).not.toContain("are missing");
  });

  test("gives the units sold under a code without a slot", () => {
    const text = textOf(stock({ unmatchedCodes: [{ reportedSlotCode: "0042", unitsSold: 2 }] }));

    expect(text).toContain("2 units sold under codes that match no slot");
    expect(text).toContain("0042 (2)");
    expect(text).toContain("Not taken off any slot below");
  });

  test("doesn't point at slots below when an earlier reader's codes show without a table", () => {
    const text = textOf(
      stock({ lastSoldAt: null, slots: [], unmatchedCodes: [{ reportedSlotCode: "0042", unitsSold: 2 }] }),
    );

    expect(text).toContain("0042 (2)");
    expect(text).not.toContain("below");
  });

  test("gives the transactions it doesn't recognize", () => {
    expect(textOf(stock({ unrecognizedCount: 1 }))).toContain("1 transaction isn't a type Zenvend recognizes");
  });

  test("shows no table before the reader's first sale", () => {
    const text = textOf(stock({ lastSoldAt: null, slots: [] }));

    expect(text).toContain("No sales received yet");
    expect(text).not.toContain("Expected:");
    expect(text).not.toContain("$");
  });
});
