import { describe, expect, it } from "bun:test";
import { translateReport, type TranslatedRow } from "./cantaloupeTranslator.ts";

const SAMPLE_ROW = `"VJ300320551",23466047620,"C","",1.50,"0140($1.50)",1.0,"12/30/2026","19:33:49",`;

// Invented card details.
const MASKED_CARD = "411111******9876";
const CARD_ID = "7730018842";

const CELLS = {
  device: `"VJ300320551"`,
  transaction: "23466047620",
  type: `"R"`,
  card: `"${MASKED_CARD}"`,
  total: "3.60",
  items: `"0005($3.50), Two-Tier Pricing($0.10)"`,
  quantity: "1.0",
  date: `"12/30/2026"`,
  time: `"19:33:49"`,
  cardId: CARD_ID,
};

const row = (over: Partial<typeof CELLS> = {}): string => Object.values({ ...CELLS, ...over }).join(",");

const only = (csv: string): TranslatedRow => {
  const rows = translateReport(csv);
  expect(rows).toHaveLength(1);
  return rows[0]!;
};

const saleFrom = (csv: string) => {
  const translated = only(csv);
  if (!translated.isReadable) {
    throw new Error(`unreadable: ${translated.failedSale.reason}`);
  }
  return translated.sale;
};

const failedSaleFrom = (csv: string) => {
  const translated = only(csv);
  if (translated.isReadable) {
    throw new Error("expected an unreadable row");
  }
  return translated.failedSale;
};

describe("translateReport: readable rows", () => {
  it("reads Seed Live's sample cash row, trailing comma included", () => {
    expect(only(SAMPLE_ROW)).toEqual({
      isReadable: true,
      columnCount: 10,
      sale: {
        source: "cantaloupe",
        transactionId: "23466047620",
        deviceId: "VJ300320551",
        soldAt: "2026-12-30T19:33:49.000Z",
        kind: "sale",
        sourceTypeCode: "C",
        paymentMethod: "cash",
        items: [{ reportedSlotCode: "0140", priceCents: 150 }],
        surchargeCents: 0,
        totalCents: 150,
        issues: [],
      },
    });
  });

  it("reads a card sale's surcharge separately and counts one unit", () => {
    expect(saleFrom(row())).toMatchObject({
      paymentMethod: "card",
      items: [{ reportedSlotCode: "0005", priceCents: 350 }],
      surchargeCents: 10,
      totalCents: 360,
      issues: [],
    });
  });

  it("reads one item per unit when several are sold", () => {
    const sale = saleFrom(row({ items: `"0110($1.25), 0110($1.25), 0139($2.00)"`, quantity: "3.0", total: "4.50" }));

    expect(sale.items).toEqual([
      { reportedSlotCode: "0110", priceCents: 125 },
      { reportedSlotCode: "0110", priceCents: 125 },
      { reportedSlotCode: "0139", priceCents: 200 },
    ]);
    expect(sale.issues).toEqual([]);
  });

  it("saves a sale whose units differ from its quantity, with the issue noted", () => {
    expect(saleFrom(row({ quantity: "2.0" })).issues).toEqual(["quantity-mismatch"]);
    expect(saleFrom(row({ items: `""` }))).toMatchObject({ items: [], issues: ["quantity-mismatch"] });
  });

  it("saves an unrecognized type code as other, with no payment method", () => {
    for (const type of ["Q", "VOID", "ADJUSTMENT"]) {
      expect(saleFrom(row({ type: `"${type}"` }))).toMatchObject({ kind: "other", sourceTypeCode: type, paymentMethod: null });
    }
  });

  it("ignores columns after the ninth, and does without them", () => {
    const expected = saleFrom(row());

    expect(saleFrom(`${row()},"new column",42`)).toEqual(expected);
    expect(saleFrom(row().split(",").slice(0, -1).join(","))).toEqual(expected);
  });

  it.each([
    ["0.29", 29],
    ["1.10", 110],
    ["4.35", 435],
    ["19.99", 1999],
    ["1.5", 150],
  ])("converts %s to exactly %d cents", (total, cents) => {
    expect(saleFrom(row({ total })).totalCents).toBe(cents);
  });

  it("reads each line on its own, whatever the line endings, and skips blank ones", () => {
    const rows = translateReport(`\r\n${SAMPLE_ROW}\r\n\n${row({ transaction: "23466047621" })}\n`);

    expect(rows.map((translated) => translated.isReadable)).toEqual([true, true]);
    expect(translateReport(" \r\n")).toEqual([]);
  });
});

describe("translateReport: unreadable rows", () => {
  it.each([
    ["too-few-columns", row().split(",").slice(0, 6).join(",")],
    ["unreadable-device", row({ device: `"kiosk"` })],
    ["unreadable-transaction", row({ transaction: "n/a" })],
    ["unreadable-type", row({ type: `""` })],
    ["unreadable-type", row({ type: `"  "` })],
    ["unreadable-type", row({ type: `"C2"` })],
    ["unreadable-type", row({ type: `"NO SALE"` })],
    ["unreadable-type", row({ type: `"ADJUSTMENTS"` })],
    ["unreadable-total", row({ total: "free" })],
    ["unreadable-items", row({ items: `"0005"` })],
    ["unreadable-quantity", row({ quantity: "1.5" })],
    ["unreadable-time", row({ date: `"02/30/2026"` })],
    ["unreadable-time", row({ time: `"24:00:00"` })],
  ])("reports %s", (reason, csv) => {
    expect(failedSaleFrom(csv).reason).toBe(reason);
  });

  it.each([
    ["the total is unreadable", row({ total: "free" }), true],
    ["the total is negative", row({ total: "-3.60" }), true],
    ["a one-word column is added after the transaction number", row({ transaction: `23466047620,"Lobby"` }), true],
    ["a two-word column is added after the transaction number", row({ transaction: `23466047620,"Break Room"` }), false],
    ["an empty column is added after the transaction number", row({ transaction: `23466047620,""` }), false],
    ["only the device and card id are left", `"VJ300320551",${CARD_ID}`, false],
    ["the last required column is missing", row().split(",").slice(0, 8).join(","), false],
    ["the device is unreadable", row({ device: `"kiosk"` }), false],
    ["the transaction number is unreadable", row({ transaction: "n/a" }), false],
    ["a column is added at the front", `"new",${row()}`, false],
  ])("is identifiable exactly when it keeps its transaction number: %s", (_case, csv, isIdentifiable) => {
    expect(only(csv)).toMatchObject({ isReadable: false, isIdentifiable });
    expect(failedSaleFrom(csv).cells[1] === "23466047620").toBe(isIdentifiable);
  });

  it("keeps cells that look right, and only the shape of one that doesn't", () => {
    expect(failedSaleFrom(row({ total: "free!" })).cells).toEqual([
      "VJ300320551",
      "23466047620",
      "R",
      "",
      "5 characters",
      "0005($3.50), Two-Tier Pricing($0.10)",
      "1.0",
      "12/30/2026",
      "19:33:49",
    ]);
  });

  it("doesn't read a negative total as a sale, but keeps its amount for a retry", () => {
    const failedSale = failedSaleFrom(row({ total: "-3.60" }));

    expect(failedSale.reason).toBe("unreadable-total");
    expect(failedSale.cells[4]).toBe("-3.60");
  });

  it.each(["*", "#", "x", "1", "-", "* ", "1-", "#-"])("reads a long run of %p in the items quickly", (run) => {
    const csv = row({ items: `"${run.repeat(20_000)}$"` });
    const startedAt = performance.now();

    failedSaleFrom(csv);

    expect(performance.now() - startedAt).toBeLessThan(500);
  });

  it("keeps an items text it can't read, so a parser fix can retry it", () => {
    expect(failedSaleFrom(row({ items: `"0005(2 @ $3.50)"` })).cells[5]).toBe("0005(2 @ $3.50)");
  });

  it("doesn't let a broken quote swallow the row after it", () => {
    const rows = translateReport(`${row({ items: `"0005($3.50)` })}\n${SAMPLE_ROW}`);

    expect(rows.map((translated) => translated.isReadable)).toEqual([false, true]);
  });
});

describe("translateReport: card data", () => {
  const CARD_NUMBERS = [MASKED_CARD, "4111111111119876", "**** **** **** 9876", "XXXXXXXXXXXX9876", "4111 11** **** 9876", "9876"];
  const CARD_IDS = [CARD_ID, "77300188421", "a7f3-7730"];

  const expectNoCardData = (translated: TranslatedRow[], csv: string): void => {
    const output = JSON.stringify(translated);
    for (const secret of ["9876", "411111", "4111 11", "7730"]) {
      if (output.includes(secret)) {
        throw new Error(`${secret} survived in ${output} from ${csv}`);
      }
    }
  };

  it("never appears in a readable row", () => {
    for (const card of CARD_NUMBERS) {
      for (const cardId of CARD_IDS) {
        const csv = row({ card: `"${card}"`, cardId });
        saleFrom(csv);
        expectNoCardData(translateReport(csv), csv);
      }
    }
  });

  it("never appears when a column is missing or added anywhere", () => {
    for (const card of CARD_NUMBERS) {
      for (const cardId of CARD_IDS) {
        const cells = Object.values({ ...CELLS, card: `"${card}"`, cardId });
        for (let index = 0; index <= cells.length; index += 1) {
          for (let count = 1; count <= cells.length; count += 1) {
            const shortened = [...cells.slice(0, index), ...cells.slice(index + count)].join(",");
            const lengthened = [...cells.slice(0, index), ...Array(count).fill(`"new"`), ...cells.slice(index)].join(",");
            expectNoCardData(translateReport(`${shortened}\n${lengthened}`), `${shortened}\n${lengthened}`);
          }
        }
      }
    }
  });

  it("never appears when a quote is broken anywhere", () => {
    for (const card of CARD_NUMBERS) {
      const csv = row({ card: `"${card}"`, cardId: `"${CARD_ID}"` });
      for (let index = 0; index < csv.length; index += 1) {
        if (csv[index] === `"`) {
          const broken = csv.slice(0, index) + csv.slice(index + 1);
          expectNoCardData(translateReport(broken), broken);
        }
      }
    }
  });

  it("is removed from inside the items text", () => {
    for (const card of CARD_NUMBERS.slice(0, -1)) {
      const csv = row({ items: `"0005($3.50), ${card}($1.00)"` });
      expect(failedSaleFrom(csv).cells[5]).toStartWith("0005($3.50), ");
      expectNoCardData(translateReport(csv), csv);
    }
  });
});
