import { z } from "zod";
import type { PnlTotals } from "@zenvend/domain";
import type {
  PnlCoverage,
  PnlSheetMachine,
  PnlSheetOmittedMachine,
} from "../../services/PnlService/PnlService.ts";
import { BUSINESS_PARAM, defineTool } from "./AgentTool.ts";
import { closedInstantRangeFor, FROM_DESCRIPTION, TO_DESCRIPTION } from "./dateRange.ts";
import { formatMoney, formatMoneyOrUnknown, pluralize } from "./format.ts";
import { measuredSummaryOf } from "./machinePnlNarration.ts";

const isFullyMeasured = (coverage: PnlCoverage): boolean =>
  coverage.measured === coverage.slotIntervals;

const figuresOf = (totals: PnlTotals): string =>
  `${formatMoney(totals.revenueCents)} revenue, ${formatMoneyOrUnknown(totals.cogsCents)} COGS, ${formatMoneyOrUnknown(totals.writeOffCents)} written off (${pluralize(totals.writeOffUnits, "unit")})`;

const machineLineFor = (machine: PnlSheetMachine): string => {
  const floor = isFullyMeasured(machine.coverage) ? "" : "; revenue is a floor";
  return `    - ${machine.machineName}: ${figuresOf(machine.totals)}. Measured ${measuredSummaryOf(machine.coverage)}${floor}.`;
};

/** Worded like `machine_pnl`'s product lines, so "sold 0" never stands in for "not measured". */
const omittedLineFor = (machine: PnlSheetOmittedMachine): string => {
  const place = `${machine.machineName} at ${machine.locationName}`;
  const { measured, slotIntervals, notMeasured } = machine.coverage;
  const unmeasured = slotIntervals - measured;
  if (measured === 0) {
    const why =
      notMeasured.firstCount === unmeasured
        ? pluralize(unmeasured, "first count")
        : pluralize(unmeasured, "slot-interval");
    return `  - ${place}: not measured (${why}). Its sales are unknown, not zero.`;
  }
  const counts = [`${measured} measured`, unmeasured > 0 ? `${unmeasured} not measured` : null]
    .filter((count) => count !== null)
    .join(", ");
  return `  - ${place}: sold 0 (${counts}).`;
};

/**
 * The web dashboard's P&L sheet for the whole business, machine by machine.
 * Every figure comes from `pnlService.sheet`, so the totals match the
 * dashboard for the same range.
 */
export const businessPnl = defineTool({
  name: "business_pnl",
  title: "Business profit and loss",
  description:
    "Revenue, cost of goods (COGS), write-offs and net profit for every machine in the business over a date range, grouped by location, with business totals. The same figures as the web dashboard's P&L sheet. Use it for month close: compare its COGS with the books' COGS to find shrink. Costs can legitimately be unknown — report an unknown figure as unknown, never as zero. A machine that was not measured has unknown sales, not zero sales.",
  inputSchema: {
    ...BUSINESS_PARAM,
    from: z.string().describe(FROM_DESCRIPTION),
    to: z.string().describe(TO_DESCRIPTION),
  },
  execute: async (input, scope) => {
    const range = closedInstantRangeFor(input);
    const sheet = await scope.services.pnlService.sheet(scope.orgId, range);
    const { totals, coverage } = sheet;

    const data = {
      business: scope.orgName,
      from: sheet.from,
      to: sheet.to,
      totals,
      coverage,
      locations: sheet.locations.map((location) => ({
        locationId: location.locationId,
        locationName: location.locationName,
        totals: location.totals,
        machines: location.machines.map((machine) => ({
          machineId: machine.machineId,
          machineName: machine.machineName,
          totals: machine.totals,
          coverage: machine.coverage,
        })),
      })),
      omittedMachines: sheet.omittedMachines,
    };

    if (sheet.locations.length === 0 && sheet.omittedMachines.length === 0) {
      return {
        text: `${scope.orgName}, ${input.from} to ${input.to}: no machine was visited in this window, so there is nothing to report. That is no data, not zero sales.`,
        data,
      };
    }

    const summary = [
      `${scope.orgName}, ${input.from} to ${input.to} (all machines):`,
      `  Revenue:      ${formatMoney(totals.revenueCents)}`,
      `  COGS:         ${formatMoneyOrUnknown(totals.cogsCents)}`,
      `  Gross profit: ${formatMoneyOrUnknown(totals.grossProfitCents)}`,
      `  Write-offs:   ${formatMoneyOrUnknown(totals.writeOffCents)} (${pluralize(totals.writeOffUnits, "unit")})`,
      `  Net profit:   ${formatMoneyOrUnknown(totals.netProfitCents)}`,
      `  Measured:     ${measuredSummaryOf(coverage)}`,
    ];

    const locationSections = sheet.locations.map((location) =>
      [
        `  ${location.locationName}: ${figuresOf(location.totals)}`,
        ...location.machines.map(machineLineFor),
      ].join("\n"),
    );

    const sections = [summary.join("\n")];
    if (locationSections.length > 0) {
      sections.push(`By location:\n${locationSections.join("\n")}`);
    }
    if (sheet.omittedMachines.length > 0) {
      sections.push(
        `Visited, but nothing sold or pulled on record (not in the totals):\n${sheet.omittedMachines.map(omittedLineFor).join("\n")}`,
      );
    }

    const caveats: string[] = [];
    if (totals.cogsCents === null) {
      caveats.push(
        `COGS is unknown, not zero: ${pluralize(totals.unknownCostRows, "slot-interval")} on products with no purchase history to cost against. Gross and net profit are unknown for the same reason. Use machine_pnl on the machines whose COGS is unknown to see which products.`,
      );
    }
    if (!isFullyMeasured(coverage)) {
      caveats.push(
        `Revenue and COGS are floors, not totals: ${coverage.slotIntervals - coverage.measured} of ${pluralize(coverage.slotIntervals, "slot-interval")} have no sold figure. Use machine_pnl on a machine for the slots and days.`,
      );
    }
    if (totals.unknownRemovalReasonRows > 0) {
      caveats.push(
        `${pluralize(totals.unknownRemovalReasonRows, "removal")} have no reason recorded, so they count as neither a write-off nor a transfer, and write-offs are unknown.`,
      );
    }
    if (caveats.length > 0) {
      sections.push(`What this does not know:\n${caveats.map((caveat) => `  - ${caveat}`).join("\n")}`);
    }

    return { text: sections.join("\n\n"), data };
  },
});
