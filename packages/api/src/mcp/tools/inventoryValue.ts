import { businessDayOf, calendarDaysUntil } from "@zenvend/domain";
import { z } from "zod";
import type {
  InventoryPlace,
  InventoryValue,
  InventoryWarning,
} from "../../services/InventoryService/InventoryService.ts";
import type {
  InventoryReport,
  InventoryReportDrift,
  InventoryReportPlaceChange,
} from "../../services/InventoryReportService/InventoryReportService.ts";
import { BUSINESS_PARAM, defineTool } from "./AgentTool.ts";
import { DAY_DESCRIPTION, pastBusinessDayFrom } from "./dateRange.ts";
import { formatMoney, pluralize } from "./format.ts";

/** Past this, a visit or count is stale enough to say so. */
const STALE_DAYS = 7;

const COST_BASIS_NOTE =
  "Cost basis: each product's average cost over every purchase logged so far, the same basis machine_pnl uses for COGS. Logging another purchase changes this figure, so record it in the books rather than recomputing it later.";

const placeLabel = (place: Pick<InventoryPlace, "name" | "locationName">): string =>
  place.locationName === null ? place.name : `${place.name} at ${place.locationName}`;

const ageText = (day: string, asOf: string): string => {
  const days = calendarDaysUntil(asOf, day);
  const age = days === 0 ? "same day" : `${pluralize(days, "day")} before`;
  return days > STALE_DAYS ? `${age}, over a week old` : age;
};

const machineLineFor = (place: InventoryPlace, asOf: string): string => {
  const inactive = place.isActive === false ? " (inactive)" : "";
  if (place.source?.kind !== "visit") {
    return `- ${placeLabel(place)}${inactive}: no visit on or before ${asOf}, so nothing is counted for it.`;
  }
  const { visitId, countedAt } = place.source;
  return `- ${placeLabel(place)}${inactive}: ${formatMoney(place.valueCents)}, ${pluralize(place.units, "unit")}. Visit ${businessDayOf(countedAt)} (${ageText(businessDayOf(countedAt), asOf)}), id ${visitId}.`;
};

const storageLineFor = (value: InventoryValue, storage: InventoryPlace | undefined): string => {
  if (storage?.source?.kind !== "storageCount") {
    const missing = value.unusedStorageDraft ? "no complete storage count yet" : "no storage count yet";
    return `  Storage:  ${missing}, so this total is machines only.`;
  }
  return `  Storage:  ${formatMoney(storage.valueCents)} (count of ${storage.source.countedOn}, ${pluralize(storage.units, "unit")})`;
};

/** Storage's own section, when there is a count or a draft to talk about. */
const storageSectionFor = (value: InventoryValue, storage: InventoryPlace | undefined): string | null => {
  const draft = value.unusedStorageDraft;
  if (storage?.source?.kind !== "storageCount" && draft === null) {
    return null;
  }
  const lines = [`Storage (the latest complete count on or before ${value.asOf}):`];
  if (storage?.source?.kind === "storageCount") {
    const { countedOn, storageCountId } = storage.source;
    lines.push(
      `- Storage: ${formatMoney(storage.valueCents)}, ${pluralize(storage.units, "unit")}. Count ${countedOn} (${ageText(countedOn, value.asOf)}), id ${storageCountId}.`,
    );
  } else {
    lines.push(`- No complete count on or before ${value.asOf}, so nothing is counted for storage.`);
  }
  if (draft !== null) {
    lines.push(`- The draft count of ${draft.countedOn} (id ${draft.storageCountId}) isn't used until it's marked complete.`);
  }
  return lines.join("\n");
};

/** Each no-cost product once, with every place it sits. */
const noCostLinesFor = (places: readonly InventoryPlace[]): string[] => {
  const byProduct = new Map<string, { name: string; units: number; where: string[] }>();
  for (const place of places) {
    for (const line of place.lines.filter((each) => each.valueCents === null)) {
      const entry = byProduct.get(line.productId) ?? { name: line.productName, units: 0, where: [] };
      entry.units += line.units;
      entry.where.push(`${line.units} in ${place.kind === "storage" ? "storage" : placeLabel(place)}`);
      byProduct.set(line.productId, entry);
    }
  }
  return [...byProduct.values()].map(
    (entry) => `- ${entry.name}: ${pluralize(entry.units, "unit")} (${entry.where.join(", ")})`,
  );
};

const warningLineFor = (warning: InventoryWarning, machineLabels: Map<string, string>): string => {
  const where = `${machineLabels.get(warning.machineId) ?? "Unknown machine"}, slot ${warning.slotCode}`;
  if (warning.kind === "uncounted-slot") {
    return `- ${where}: ${warning.units} ${warning.productName} left by the ${businessDayOf(warning.countedAt)} visit have no line at the last visit. They're not in the total.`;
  }
  return `- ${where}: ${warning.productName} went to ${warning.units} at the last visit (more pulled than was there), so the line is left out.`;
};

const signedMoney = (cents: number): string => (cents > 0 ? `+${formatMoney(cents)}` : formatMoney(cents));

const changesText = (places: readonly InventoryReportPlaceChange[]): string => {
  const namesOf = (change: InventoryReportPlaceChange["change"]) =>
    places
      .filter((place) => place.change === change)
      .map((place) => (place.kind === "storage" ? "storage" : placeLabel(place)))
      .join(", ");
  const counted = namesOf("count");
  const costed = namesOf("cost");
  return [
    counted ? `the count changed for ${counted}` : null,
    costed ? `only the cost moved for ${costed}` : null,
  ]
    .filter((part) => part !== null)
    .join(", and ");
};

/** Where the day's report stands: the figure to book, or that nothing is booked yet. */
const reportNoteFor = (report: InventoryReport, drift: InventoryReportDrift | null): string => {
  const { snapshot } = report;
  if (!snapshot) {
    return `A draft report for ${report.asOf} is open (id ${report.id}). It isn't finished, so nothing is booked for this date yet.`;
  }
  const booked = `Finished report for ${report.asOf}: ${formatMoney(snapshot.totals.valueCents)} (${pluralize(snapshot.totals.units, "unit")}), finished ${businessDayOf(snapshot.finishedAt)}, id ${report.id}. That's the figure to book.`;
  if (drift === null || drift.changedPlaces.length === 0) {
    return `${booked}\nThe live figures below match it.`;
  }
  const liveCents = snapshot.totals.valueCents + drift.valueCents;
  return `${booked}\nThe live figures below are now ${formatMoney(liveCents)} (${signedMoney(drift.valueCents)}). Since it was finished, ${changesText(drift.changedPlaces)}. To book the new figure, reopen the report in Zenvend and finish it again.`;
};

const narrationFor = (value: InventoryValue, orgName: string, reportNote: string | null): string => {
  const machines = value.places.filter((place) => place.kind === "machine");
  const storage = value.places.find((place) => place.kind === "storage");
  const machineCents = machines.reduce((sum, place) => sum + place.valueCents, 0);
  const machineUnits = machines.reduce((sum, place) => sum + place.units, 0);

  const summary = [
    `Inventory at cost for ${orgName} as of ${value.asOf} (the end of that day, San Diego time):`,
    "",
    ...(reportNote === null ? [] : [reportNote, ""]),
    `Total: ${formatMoney(value.totals.valueCents)} (${pluralize(value.totals.units, "unit")})`,
    `  Machines: ${formatMoney(machineCents)} (${pluralize(machines.length, "machine")}, ${pluralize(machineUnits, "unit")})`,
    storageLineFor(value, storage),
  ];
  if (value.totals.noCostUnits > 0) {
    summary.push(
      `  Not valued: ${pluralize(value.totals.noCostUnits, "unit")} of products with no purchase cost, left out of the total rather than counted as $0.`,
    );
  }

  const sections = [
    summary.join("\n"),
    [
      `Machines (what each one's last visit on or before ${value.asOf} left in it):`,
      ...machines.map((place) => machineLineFor(place, value.asOf)),
    ].join("\n"),
  ];
  const storageSection = storageSectionFor(value, storage);
  if (storageSection !== null) {
    sections.push(storageSection);
  }
  const noCost = noCostLinesFor(value.places);
  if (noCost.length > 0) {
    sections.push(["No purchase cost yet (left out of the total):", ...noCost].join("\n"));
  }
  if (value.warnings.length > 0) {
    const machineLabels = new Map(machines.map((place) => [place.machineId ?? "", placeLabel(place)]));
    sections.push(
      [
        "Not counted, worth checking:",
        ...value.warnings.map((warning) => warningLineFor(warning, machineLabels)),
      ].join("\n"),
    );
  }
  sections.push(COST_BASIS_NOTE);
  return sections.join("\n\n");
};

/**
 * Ending inventory for the books: what stock was worth at cost at the end of a
 * day. A figure that can't be known is left out and named, never counted as $0.
 */
export const inventoryValue = defineTool({
  name: "inventory_value",
  title: "Inventory value",
  description:
    "What the business's stock was worth at cost at the end of one day: each machine as its last visit on or before that day left it, plus storage. Use it for ending inventory in a month close. Products with no purchase cost are listed apart and not counted as $0.",
  inputSchema: {
    ...BUSINESS_PARAM,
    asOf: z.string().describe(`${DAY_DESCRIPTION} Inclusive of that whole day.`),
  },
  execute: async (input, scope) => {
    const asOf = pastBusinessDayFrom(input.asOf);
    const { inventoryReportService, inventoryService } = scope.services;
    const report = await inventoryReportService.findByAsOf(scope.orgId, asOf);
    if (report?.status === "finished") {
      // The review values the report's own storage count, so the live figures and the difference agree.
      const review = await inventoryReportService.review(scope.orgId, report.id);
      return {
        text: narrationFor(review.value, scope.orgName, reportNoteFor(report, review.drift)),
        data: { business: scope.orgName, ...review.value, inventoryReport: { ...report, drift: review.drift } },
      };
    }
    const value = await inventoryService.value(scope.orgId, asOf);
    return {
      text: narrationFor(value, scope.orgName, report ? reportNoteFor(report, null) : null),
      data: { business: scope.orgName, ...value, ...(report ? { inventoryReport: report } : {}) },
    };
  },
});
