import { businessDayOf } from "@zenvend/domain";
import type { ApiInventoryReportSnapshot } from "../../apiTypes.ts";
import { plural } from "../../utils/text.ts";

type Place = ApiInventoryReportSnapshot["places"][number];

const HEADER = ["as_of", "place", "location", "source", "source_date", "product", "units", "unit_cost", "value", "note"];

/** Quotes a field only when it has to, doubling any quotes inside, as Sheets expects. */
const csvFieldOf = (field: string): string => (/[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field);

/** Plain dollars, no "$", so Sheets reads a number. */
const dollarsOf = (cents: number): string => (cents / 100).toFixed(2);

/** Four places: an average like 63.07…¢ is $0.6307, enough to check a line by hand. */
const unitDollarsOf = (cents: number): string => (cents / 100).toFixed(4);

const sourceFieldsOf = (place: Place): [string, string] => {
  if (place.source?.kind === "visit") {
    return ["visit", businessDayOf(place.source.countedAt)];
  }
  if (place.source?.kind === "storageCount") {
    return ["storage count", place.source.countedOn];
  }
  return ["", ""];
};

/**
 * The finished report as a CSV for the books: a row per product line, a
 * subtotal per place, then the total. Built from the snapshot alone, so the
 * file always matches the figures the report froze.
 */
export const buildInventoryCsv = (snapshot: ApiInventoryReportSnapshot): string => {
  const { asOf } = snapshot;
  const rows: string[][] = [HEADER];

  for (const place of snapshot.places) {
    const placeFields = [asOf, place.name, place.locationName ?? "", ...sourceFieldsOf(place)];
    for (const line of place.lines) {
      rows.push([
        ...placeFields,
        line.productName,
        String(line.units),
        line.unitCostCents === null ? "" : unitDollarsOf(line.unitCostCents),
        line.valueCents === null ? "" : dollarsOf(line.valueCents),
        line.valueCents === null ? "no cost" : "",
      ]);
    }
    const subtotalNote = place.source === null ? `subtotal: nothing counted on or before ${asOf}` : "subtotal";
    rows.push([...placeFields, "", String(place.units), "", dollarsOf(place.valueCents), subtotalNote]);
  }

  const { totals } = snapshot;
  const totalNote =
    totals.noCostUnits > 0
      ? `${plural(totals.noCostUnits, { one: "unit with no purchase cost is", many: "units with no purchase cost are" })} not valued`
      : "";
  rows.push([asOf, "Total", "", "", "", "", String(totals.units), "", dollarsOf(totals.valueCents), totalNote]);

  return `${rows.map((row) => row.map(csvFieldOf).join(",")).join("\r\n")}\r\n`;
};

export const inventoryCsvFileNameFor = (asOf: string): string => `zenvend-inventory-${asOf}.csv`;
