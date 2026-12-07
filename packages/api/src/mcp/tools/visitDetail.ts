import {
  BUSINESS_TIME_ZONE,
  businessDayOf,
  endOfBusinessDay,
  levelAfter,
  startOfBusinessDay,
} from "@zenvend/domain";
import { z } from "zod";
import type { Visit } from "../../services/VisitService/VisitService.ts";
import { type AgentScope, AgentToolError, BUSINESS_PARAM, defineTool } from "./AgentTool.ts";
import { DAY_DESCRIPTION, pastBusinessDayFrom } from "./dateRange.ts";
import { formatMoney } from "./format.ts";
import {
  buildLocationNames,
  buildProductNames,
  MACHINE_DESCRIPTION,
  nameOr,
  resolveMachine,
} from "./lookups.ts";

const READING_NOTE =
  "Found is what was in the slot on arrival; Left is what the visit walked away with (found − pulled + added). Units sold aren't part of one visit: use machine_pnl for sales.";

const localTime = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});

/** The visit asked for, by id or as the machine's one visit on a day. */
const findVisit = async (
  scope: AgentScope,
  input: { visit?: string; machine?: string; date?: string },
): Promise<Visit> => {
  if (input.visit !== undefined) {
    const visit = await scope.services.visitService.get(scope.orgId, input.visit);
    if (visit === null) {
      throw new AgentToolError(`No visit with id ${input.visit}. recent_visits lists visit ids.`);
    }
    return visit;
  }
  if (input.machine === undefined || input.date === undefined) {
    throw new AgentToolError("Pass a visit id, or a machine and a date.");
  }

  const date = pastBusinessDayFrom(input.date);
  const machine = await resolveMachine(scope, input.machine);
  const visits = await scope.services.visitService.list(scope.orgId, {
    machineId: machine.id,
    from: startOfBusinessDay(date),
    to: endOfBusinessDay(date),
  });
  const [onlyVisit] = visits;
  if (onlyVisit === undefined) {
    throw new AgentToolError(
      `${machine.name} at ${machine.locationName} had no visit on ${date}. recent_visits lists its visits.`,
    );
  }
  if (visits.length > 1) {
    throw new AgentToolError(
      `${machine.name} at ${machine.locationName} had ${visits.length} visits on ${date}. Pass one of these visit ids:\n${visits
        .map((visit) => `- ${visit.id}, counted at ${localTime.format(Date.parse(visit.countedAt))}`)
        .join("\n")}`,
      { visits: visits.map((visit) => ({ id: visit.id, countedAt: visit.countedAt })) },
    );
  }
  return onlyVisit;
};

/** Text columns padded so the model reads a table, not a run-on list. */
const tableOf = (rows: string[][]): string[] => {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  const isNumeric = [false, false, true, false, true, true, true];
  return rows.map((row) =>
    row
      .map((cell, column) => (isNumeric[column] ? cell.padStart(widths[column]) : cell.padEnd(widths[column])))
      .join("  ")
      .trimEnd(),
  );
};

/** In order of first appearance, so the summary reads like the visit did. */
const pulledSummaryOf = (lines: readonly { pulled: number; pulledReason: string | null }[]): string => {
  const byReason = new Map<string, number>();
  for (const line of lines.filter((each) => each.pulled > 0)) {
    const reason = line.pulledReason ?? "no reason recorded";
    byReason.set(reason, (byReason.get(reason) ?? 0) + line.pulled);
  }
  return [...byReason].map(([reason, units]) => `${units} ${reason}`).join(", ");
};

/**
 * One visit slot by slot. `recent_visits` only summarises a visit; this is
 * what a close needs to check a machine's figure against.
 */
export const visitDetail = defineTool({
  name: "visit_detail",
  title: "Visit detail",
  description:
    "One visit slot by slot: what was found, pulled (and why), added, and left in each slot, with prices. Pass a visit id from recent_visits or inventory_value, or a machine and the day it was visited.",
  inputSchema: {
    ...BUSINESS_PARAM,
    visit: z.string().optional().describe("The visit id."),
    machine: z.string().optional().describe(`Instead of an id, with date. ${MACHINE_DESCRIPTION}`),
    date: z.string().optional().describe(`With machine: the day of the visit. ${DAY_DESCRIPTION}`),
  },
  execute: async (input, scope) => {
    const visit = await findVisit(scope, input);
    const [machine, productNames, locationNames] = await Promise.all([
      scope.services.machineService.get(scope.orgId, visit.machineId),
      buildProductNames(scope),
      buildLocationNames(scope),
    ]);

    const lines = visit.lines.map((line) => ({
      slotCode: line.slotCode,
      productId: line.productId,
      productName: nameOr(productNames, line.productId),
      found: line.remaining,
      pulled: line.removed,
      pulledReason: line.removedReason,
      added: line.added,
      left: levelAfter(line),
      priceCents: line.priceCents,
      bestBy: line.bestBy,
    }));
    const machineName = machine?.name ?? "Unknown machine";
    const locationName = nameOr(locationNames, visit.locationId, "unknown location");
    const day = businessDayOf(visit.countedAt);

    const table = tableOf([
      ["Slot", "Product", "Found", "Pulled", "Added", "Left", "Price"],
      ...lines.map((line) => [
        line.slotCode,
        line.productName,
        String(line.found),
        line.pulled > 0 ? `${line.pulled} ${line.pulledReason ?? "no reason recorded"}` : "0",
        String(line.added),
        String(line.left),
        formatMoney(line.priceCents),
      ]),
    ]);
    const sum = (pick: (line: (typeof lines)[number]) => number) =>
      lines.reduce((total, line) => total + pick(line), 0);
    const pulled = sum((line) => line.pulled);
    const totals = `Totals: found ${sum((line) => line.found)}, pulled ${pulled}${
      pulled > 0 ? ` (${pulledSummaryOf(lines)})` : ""
    }, added ${sum((line) => line.added)}, left ${sum((line) => line.left)}.`;

    const sections = [
      `${machineName} at ${locationName}: visit of ${day} (visit id ${visit.id})`,
      lines.length === 0 ? "No slots were counted." : table.join("\n"),
      visit.notes === null ? totals : `${totals}\nNote: ${visit.notes}`,
      READING_NOTE,
    ];

    return {
      text: sections.join("\n\n"),
      data: {
        business: scope.orgName,
        visit: { id: visit.id, machineId: visit.machineId, machineName, locationName, countedAt: visit.countedAt, notes: visit.notes },
        lines,
      },
    };
  },
});
