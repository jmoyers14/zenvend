import { describe, expect, it } from "bun:test";
import {
  CARD_ID,
  cardSaleRows,
  EXPORT_HEADER,
  exportFile,
  exportRow,
  MASKED_CARD,
} from "../../../test-support/lineItemExport.ts";
import { translateReport } from "../cantaloupeTranslator.ts";
import { type ExportedTransaction, translateLineItemExport } from "./lineItemExport.ts";

const only = (...rows: string[]): ExportedTransaction => {
  const transactions = translateLineItemExport(exportFile(...rows));
  expect(transactions).toHaveLength(1);
  return transactions[0]!;
};

const saleFrom = (...rows: string[]) => {
  const transaction = only(...rows);
  if (!transaction.isReadable) {
    throw new Error(`unreadable: ${transaction.reason}`);
  }
  return transaction.sale;
};

describe("translateLineItemExport: sales", () => {
  it("reads a sale exactly as the live report does", () => {
    const [pushed] = translateReport(
      `"VK000000001",23466047999,"R","${MASKED_CARD}",3.60,"0005($3.50), Two-Tier Pricing($0.10)",1.0,"12/30/2026","19:33:40",${CARD_ID}`,
    );

    expect(pushed).toMatchObject({ isReadable: true, sale: saleFrom(...cardSaleRows()) });
  });

  it("reads a cash sale, keeping its item's leading zeros", () => {
    expect(saleFrom(exportRow())).toEqual({
      source: "cantaloupe",
      transactionId: "23466047620",
      deviceId: "VJ000000001",
      soldAt: "2026-12-30T19:33:40.000Z",
      kind: "sale",
      sourceTypeCode: "C",
      paymentMethod: "cash",
      items: [{ reportedSlotCode: "0143", priceCents: 150 }],
      surchargeCents: 0,
      totalCents: 150,
      issues: [],
    });
  });

  it("joins a card sale's rows, counting the surcharge as no item", () => {
    expect(saleFrom(...cardSaleRows())).toMatchObject({
      paymentMethod: "card",
      items: [{ reportedSlotCode: "0005", priceCents: 350 }],
      surchargeCents: 10,
      totalCents: 360,
      issues: [],
    });
  });

  it("joins one transaction's rows when others come between them", () => {
    const [item = "", surcharge = ""] = cardSaleRows();

    const transactions = translateLineItemExport(exportFile(item, exportRow(), surcharge));

    expect(transactions).toMatchObject([
      { isReadable: true, lineNumbers: [2, 4], sale: { transactionId: "23466047999", surchargeCents: 10 } },
      { isReadable: true, lineNumbers: [3], sale: { transactionId: "23466047620" } },
    ]);
  });

  it.each([
    ["1.5", 150],
    ["2", 200],
    ["3.6", 360],
    ["4.35", 435],
  ])("converts %s dollars to exactly %d cents", (amount, cents) => {
    expect(saleFrom(exportRow({ total: amount, price: amount }))).toMatchObject({
      totalCents: cents,
      items: [{ priceCents: cents }],
    });
  });

  it("reads a summer time as daylight time", () => {
    expect(saleFrom(exportRow({ date: "07/04/2026" })).soldAt).toBe("2026-07-04T18:33:40.000Z");
  });

  it.each(["3", "1.5"])("notes a quantity of 2 on one row, as the live report does, when the total is %s", (total) => {
    expect(saleFrom(exportRow({ quantity: "2", total }))).toMatchObject({
      items: [{ reportedSlotCode: "0143", priceCents: 150 }],
      issues: ["quantity-mismatch"],
    });
  });

  it("accepts a byte order mark, quoted cells and blank lines", () => {
    const quoted = (line: string) => line.split(",").map((cell) => `"${cell}"`).join(",");

    const csv = `\uFEFF${quoted(EXPORT_HEADER)}\n\n${quoted(exportRow())}\n`;

    expect(translateLineItemExport(csv)).toMatchObject([{ isReadable: true, lineNumbers: [3] }]);
  });
});

describe("translateLineItemExport: unreadable rows", () => {
  const [ITEM_ROW = "", SURCHARGE_ROW = ""] = cardSaleRows();

  it.each([
    ["wrong-column-count", [`${exportRow()},extra`]],
    ["unreadable-device-transaction-or-type", [exportRow({ device: "kiosk" })]],
    ["unreadable-device-transaction-or-type", [exportRow({ transaction: "2.3466E+10" })]],
    ["unreadable-device-transaction-or-type", [exportRow({ type: "" })]],
    ["rows-disagree", [ITEM_ROW, SURCHARGE_ROW.replace("3.6", "4.6")]],
    ["rows-disagree", [ITEM_ROW, SURCHARGE_ROW.replace("VK000000001", "VK000000002")]],
    ["unreadable-total", [exportRow({ total: "free" })]],
    ["unreadable-total", [exportRow({ total: "9876", price: "9876" })]],
    ["unreadable-price", [exportRow({ price: "" })]],
    ["unreadable-quantity", [exportRow({ quantity: "1.5" })]],
    ["unreadable-time", [exportRow({ date: "03/14/2027", time: "02:30:00" })]],
    ["items-do-not-add-up-to-total", [ITEM_ROW]],
    ["items-do-not-add-up-to-total", [ITEM_ROW, ITEM_ROW, SURCHARGE_ROW]],
  ])("reports %s and leaves nothing to retry, because only the file can fix it", (reason, rows) => {
    expect(only(...rows)).toMatchObject({ isReadable: false, reason, failedSale: null });
  });

  it("doesn't read part of a sale when one of its rows can't be read", () => {
    expect(only(ITEM_ROW, `${SURCHARGE_ROW},extra`)).toMatchObject({
      isReadable: false,
      reason: "wrong-column-count",
      lineNumbers: [2, 3],
      transactionId: "23466047999",
    });
  });

  it("keeps a refund for a retry as the live path does, with its time in UTC", () => {
    expect(only(exportRow({ total: "-1.5" }))).toMatchObject({
      isReadable: false,
      reason: "unreadable-total",
      deviceId: "VJ000000001",
      transactionId: "23466047620",
      failedSale: {
        source: "cantaloupe",
        reason: "unreadable-total",
        cells: ["VJ000000001", "23466047620", "C", "", "-1.50", "0143($1.50)", "1", "12/30/2026", "19:33:40"],
      },
    });
  });
});

describe("translateLineItemExport: unexpected columns", () => {
  const names = EXPORT_HEADER.split(",");

  it.each<[string, string[], string]>([
    ["moved", [...names.slice(0, 3), "Tran Amount", "Masked Card Number", ...names.slice(5)], `column 4 should be "Masked Card Number" but is "Tran Amount"`],
    ["renamed", ["Device Serial Num", "Reference", ...names.slice(2)], `column 2 should be "Ref Nbr" but is something else`],
    ["removed from the end", names.slice(0, -1), `column 13 should be "Card Id" but is missing`],
    ["added at the end", [...names, "New"], "it has 14 columns, not 13"],
    ["missing because the file is empty", [], `column 1 should be "Device Serial Num" but is missing`],
  ])("refuses a file with a column %s", (_change, header, message) => {
    expect(() => translateLineItemExport(header.join(","))).toThrow(message);
  });

  it("doesn't quote the file when its header is missing", () => {
    const [row = ""] = cardSaleRows();
    // The card number comes first, where the message names what it found.
    const rotated = [MASKED_CARD, CARD_ID, row].join(",");

    for (const csv of [row, rotated]) {
      try {
        translateLineItemExport(csv);
        throw new Error("expected a refusal");
      } catch (error) {
        const { message } = error as Error;
        expect(message).toContain("something else");
        expect(message).not.toMatch(/9876|411111|7730/);
      }
    }
  });
});

describe("translateLineItemExport: card data", () => {
  const CARD_NUMBERS = [MASKED_CARD, "4111111111119876", "**** **** **** 9876", "XXXXXXXXXXXX9876", "9876"];
  const CARD_IDS = [CARD_ID, "77300188421", "a7f3-7730"];

  const expectNoCardData = (csv: string): void => {
    const output = JSON.stringify(translateLineItemExport(csv));
    for (const secret of ["9876", "411111", "7730"]) {
      if (output.includes(secret)) {
        throw new Error(`${secret} survived in ${output} from ${csv}`);
      }
    }
  };

  it("never comes out of a readable sale", () => {
    for (const card of CARD_NUMBERS) {
      for (const cardId of CARD_IDS) {
        const rows = cardSaleRows({ card, cardId });
        saleFrom(...rows);
        expectNoCardData(exportFile(...rows));
      }
    }
  });

  it("never comes out of a refund kept for a retry", () => {
    for (const card of CARD_NUMBERS) {
      const rows = cardSaleRows({ card, total: "-3.6" });
      expect(only(...rows)).toMatchObject({ failedSale: { reason: "unreadable-total" } });
      expectNoCardData(exportFile(...rows));
    }
  });

  it("never comes out when cells are removed from one place and added in another", () => {
    for (const card of CARD_NUMBERS) {
      for (const cardId of CARD_IDS) {
        const cells = cardSaleRows({ card, cardId })[0]!.split(",");
        for (let from = 0; from <= cells.length; from += 1) {
          for (let count = 0; count <= 4; count += 1) {
            const shortened = [...cells.slice(0, from), ...cells.slice(from + count)];
            for (let to = 0; to <= shortened.length; to += 1) {
              for (const added of ["", "new", "1"]) {
                const addedCells = Array<string>(count).fill(added);
                const shifted = [...shortened.slice(0, to), ...addedCells, ...shortened.slice(to)];
                expectNoCardData(exportFile(shifted.join(",")));
              }
            }
          }
        }
      }
    }
  });
});
