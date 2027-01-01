import { beforeEach, describe, expect, it } from "bun:test";
import { FakeFailedSaleRepository, FakeMachineRepository, FakeSaleRepository } from "../../../test-support/fakes.ts";
import { cardSaleRows, exportFile, exportRow } from "../../../test-support/lineItemExport.ts";
import { SaleImporter } from "./SaleImporter.ts";
import { SaleRecorder } from "../SaleRecorder.ts";
import { translateLineItemExport } from "./lineItemExport.ts";

// exportRow's reader, and when it sold.
const cardReader = { provider: "cantaloupe", deviceId: "VJ000000001" } as const;
const SOLD_AT = "2026-12-30T19:33:40.000Z";

let sales: FakeSaleRepository;
let failedSales: FakeFailedSaleRepository;
let machines: FakeMachineRepository;
let importer: SaleImporter;

const transactionsFrom = (...rows: string[]) => translateLineItemExport(exportFile(...rows));

const written = () => structuredClone([sales.saved, failedSales.saved]);

beforeEach(() => {
  sales = new FakeSaleRepository();
  failedSales = new FakeFailedSaleRepository();
  machines = new FakeMachineRepository();
  importer = new SaleImporter(new SaleRecorder(sales, machines), sales, failedSales);
});

describe("SaleImporter.preview", () => {
  it("counts each reader's new, saved and unreadable rows, writing nothing", async () => {
    await importer.save("org_1", transactionsFrom(exportRow()));
    const before = written();

    const readers = await importer.preview(
      "org_1",
      transactionsFrom(
        exportRow(),
        exportRow({ transaction: "23466047621" }),
        exportRow({ transaction: "23466047622", total: "free" }),
        exportRow({ transaction: "23466047623", total: "-1.5" }),
        ...cardSaleRows(),
        exportRow({ device: "kiosk" }),
      ),
    );

    expect(readers).toMatchObject([
      {
        deviceId: "VJ000000001",
        newSales: [{ sale: { transactionId: "23466047621" } }],
        alreadySavedCount: 1,
        unreadable: [
          { lineNumbers: [4], reason: "unreadable-total", failedSale: "none" },
          { lineNumbers: [5], reason: "unreadable-total", failedSale: "to-keep" },
        ],
      },
      { deviceId: "VK000000001", newSales: [{ sale: { transactionId: "23466047999" } }], alreadySavedCount: 0, unreadable: [] },
      { deviceId: null, newSales: [], unreadable: [{ lineNumbers: [8] }] },
    ]);
    expect(written()).toEqual(before);
  });

  it("counts a saved sale as saved even when its row in the file can't be read", async () => {
    await importer.save("org_1", transactionsFrom(exportRow()));

    expect(await importer.preview("org_1", transactionsFrom(exportRow({ total: "free" })))).toMatchObject([
      { newSales: [], alreadySavedCount: 1, unreadable: [] },
    ]);
  });

  it("doesn't count another org's copy as saved", async () => {
    await importer.save("org_2", transactionsFrom(exportRow()));

    expect(await importer.preview("org_1", transactionsFrom(exportRow()))).toMatchObject([
      { newSales: [{}], alreadySavedCount: 0 },
    ]);
  });
});

describe("SaleImporter: the reader's machine", () => {
  it.each([
    ["at the moment the reader was linked", SOLD_AT, { machineId: "residents" }],
    ["before the reader was linked", "2026-12-30T19:33:41.000Z", { machineId: null, reason: "sold-before-link" }],
    ["by a reader with no link date", null, { machineId: null, reason: "no-reader-linked" }],
  ] as const)("previews and saves the same machine for a sale made %s", async (_when, linkedAt, attachment) => {
    machines.link("org_1", { machineId: "residents", cardReader, linkedAt });
    const transactions = transactionsFrom(exportRow());

    const [reader] = await importer.preview("org_1", transactions);
    await importer.save("org_1", transactions);

    expect(reader?.newSales[0]?.attachment).toEqual(attachment);
    expect(sales.saved).toMatchObject([{ machineId: attachment.machineId }]);
  });

  it("ignores another org's link to the same reader", async () => {
    machines.link("org_2", { machineId: "theirs", cardReader, linkedAt: SOLD_AT });

    await importer.save("org_1", transactionsFrom(exportRow()));

    expect(sales.saved).toMatchObject([{ orgId: "org_1", machineId: null }]);
  });
});

describe("SaleImporter.save", () => {
  it("leaves a live sale that has a machine as it is, though its time differs", async () => {
    await importer.save("org_1", transactionsFrom(exportRow()));
    Object.assign(sales.saved[0]!, { soldAt: "2026-12-30T19:33:49.000Z", machineId: "old" });
    const before = written();
    machines.link("org_1", { machineId: "residents", cardReader, linkedAt: "2026-12-01T00:00:00.000Z" });

    expect(await importer.preview("org_1", transactionsFrom(exportRow()))).toMatchObject([{ savedToAttachCount: 0 }]);
    expect(await importer.save("org_1", transactionsFrom(exportRow()))).toEqual({ addedCount: 0, keptCount: 0, attachedCount: 0 });

    expect(written()).toEqual(before);
  });

  // The file says 19:33:40, and the saved copy 19:33:49.
  it.each([
    ["attaches", "at its own saved time", "2026-12-30T19:33:49.000Z", "residents", 1],
    ["leaves", "after its own saved time", "2026-12-30T19:33:50.000Z", null, 0],
  ] as const)("%s a saved sale with no machine when the reader was linked %s", async (_does, _when, linkedAt, machineId, count) => {
    await importer.save("org_1", transactionsFrom(exportRow()));
    sales.saved[0]!.soldAt = "2026-12-30T19:33:49.000Z";
    const before = structuredClone(sales.saved[0]!);
    machines.link("org_1", { machineId: "residents", cardReader, linkedAt });

    expect(await importer.preview("org_1", transactionsFrom(exportRow()))).toMatchObject([{ savedToAttachCount: count }]);
    expect(sales.saved).toEqual([before]);
    expect(await importer.save("org_1", transactionsFrom(exportRow()))).toMatchObject({ attachedCount: count });

    expect(sales.saved).toEqual([{ ...before, machineId }]);
  });

  it("repairs, when run again, an import that stopped before a sale's machine was found", async () => {
    machines.link("org_1", { machineId: "residents", cardReader, linkedAt: SOLD_AT });
    const find = machines.findByCardReader.bind(machines);
    machines.findByCardReader = async () => {
      throw new Error("database down");
    };
    await expect(importer.save("org_1", transactionsFrom(exportRow()))).rejects.toThrow("database down");
    machines.findByCardReader = find;

    await importer.save("org_1", transactionsFrom(exportRow()));

    expect(sales.saved).toMatchObject([{ machineId: "residents" }]);
  });

  it("changes nothing the second time", async () => {
    const transactions = transactionsFrom(
      exportRow(),
      exportRow({ transaction: "23466047622", total: "free" }),
      exportRow({ transaction: "23466047623", total: "-1.5" }),
      ...cardSaleRows(),
    );
    expect(await importer.save("org_1", transactions)).toEqual({ addedCount: 2, keptCount: 1, attachedCount: 0 });
    const afterFirst = written();

    expect(await importer.save("org_1", transactions)).toEqual({ addedCount: 0, keptCount: 0, attachedCount: 0 });

    expect(written()).toEqual(afterFirst);
  });

  it("keeps a refund as a failed sale, and only reports a row a retry couldn't read", async () => {
    await importer.save(
      "org_1",
      transactionsFrom(exportRow({ total: "-1.5" }), exportRow({ transaction: "23466047622", total: "free" })),
    );

    expect(sales.saved).toEqual([]);
    expect(failedSales.saved).toMatchObject([{ orgId: "org_1", reason: "unreadable-total" }]);
    expect(failedSales.saved[0]?.cells[1]).toBe("23466047620");
  });

  it("doesn't keep a second copy of a refund a live delivery already kept", async () => {
    const liveRefund = {
      source: "cantaloupe",
      reason: "unreadable-total",
      cells: ["VJ000000001", "23466047620", "C", "", "-1.50", "0143($1.50)", "1.0", "12/30/2026", "19:33:49"],
    } as const;
    await failedSales.record("org_1", { ...liveRefund, cells: [...liveRefund.cells] });

    const refund = transactionsFrom(exportRow({ total: "-1.5" }));
    expect(await importer.preview("org_1", refund)).toMatchObject([{ unreadable: [{ failedSale: "already-kept" }] }]);
    await importer.save("org_1", refund);
    await importer.save("org_2", transactionsFrom(exportRow({ total: "-1.5" })));

    expect(await failedSales.countUnresolved("org_1")).toBe(1);
    expect(await failedSales.countUnresolved("org_2")).toBe(1);
  });

  it("keeps no failed sale for a transaction that is already saved", async () => {
    await importer.save("org_1", transactionsFrom(exportRow()));

    await importer.save("org_1", transactionsFrom(exportRow({ total: "-1.5" })));

    expect(failedSales.saved).toEqual([]);
  });
});
