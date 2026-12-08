import { describe, expect, test } from "bun:test";
import type { ApiInventoryReportSnapshot } from "../../apiTypes.ts";
import { buildInventoryCsv, inventoryCsvFileNameFor } from "./inventoryCsv.ts";

const snapshot: ApiInventoryReportSnapshot = {
  asOf: "2026-11-30",
  finishedAt: "2026-12-06T18:42:10.000Z",
  totals: { valueCents: 15937, units: 195, noCostUnits: 6 },
  places: [
    {
      kind: "machine",
      machineId: "m_1",
      name: "Drink Machine",
      locationName: "Prographics, Inc",
      isActive: true,
      // 2026-11-12 in San Diego, though it's already the 13th in UTC.
      source: { kind: "visit", visitId: "v_1", countedAt: "2026-11-13T02:30:00.000Z" },
      units: 154,
      valueCents: 13351,
      noCostUnits: 6,
      lines: [
        { productId: "p_1", productName: "Coca-Cola Classic - 12 oz", units: 148, unitCostCents: 5172 / 82, valueCents: 13351 },
        { productId: "p_2", productName: 'Pistachios "Sweet Chili"', units: 6, unitCostCents: null, valueCents: null },
      ],
    },
    {
      kind: "machine",
      machineId: "m_2",
      name: "Snack Machine",
      locationName: "One Stop",
      isActive: true,
      source: null,
      units: 0,
      valueCents: 0,
      noCostUnits: 0,
      lines: [],
    },
    {
      kind: "storage",
      machineId: null,
      name: "Storage",
      locationName: null,
      isActive: null,
      source: { kind: "storageCount", storageCountId: "c_1", countedOn: "2026-11-30" },
      units: 41,
      valueCents: 2586,
      noCostUnits: 0,
      lines: [
        { productId: "p_1", productName: "Coca-Cola Classic - 12 oz", units: 41, unitCostCents: 5172 / 82, valueCents: 2586 },
      ],
    },
  ],
  warnings: [],
};

describe("buildInventoryCsv", () => {
  test("writes a row per line, a subtotal per place and a total, in plain dollars Sheets can read", () => {
    const rows = buildInventoryCsv(snapshot).split("\r\n");

    expect(rows).toEqual([
      "as_of,place,location,source,source_date,product,units,unit_cost,value,note",
      '2026-11-30,Drink Machine,"Prographics, Inc",visit,2026-11-12,Coca-Cola Classic - 12 oz,148,0.6307,133.51,',
      '2026-11-30,Drink Machine,"Prographics, Inc",visit,2026-11-12,"Pistachios ""Sweet Chili""",6,,,no cost',
      '2026-11-30,Drink Machine,"Prographics, Inc",visit,2026-11-12,,154,,133.51,subtotal',
      "2026-11-30,Snack Machine,One Stop,,,,0,,0.00,subtotal: nothing counted on or before 2026-11-30",
      "2026-11-30,Storage,,storage count,2026-11-30,Coca-Cola Classic - 12 oz,41,0.6307,25.86,",
      "2026-11-30,Storage,,storage count,2026-11-30,,41,,25.86,subtotal",
      "2026-11-30,Total,,,,,195,,159.37,6 units with no purchase cost are not valued",
      "",
    ]);
  });

  test("leaves the total's note empty when every unit has a cost", () => {
    const allCosted = { ...snapshot, totals: { ...snapshot.totals, noCostUnits: 0 } };

    expect(buildInventoryCsv(allCosted).split("\r\n").at(-2)).toBe("2026-11-30,Total,,,,,195,,159.37,");
  });
});

test("names the file after the report's day", () => {
  expect(inventoryCsvFileNameFor("2026-11-30")).toBe("zenvend-inventory-2026-11-30.csv");
});
