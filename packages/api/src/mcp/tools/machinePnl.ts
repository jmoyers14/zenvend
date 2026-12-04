import type { VisitAnomaly } from "@zenvend/domain";
import { z } from "zod";
import { BUSINESS_PARAM, defineTool } from "./AgentTool.ts";
import { FROM_DESCRIPTION, instantRangeFor, TO_DESCRIPTION } from "./dateRange.ts";
import { formatMoney, formatMoneyOrUnknown, pluralize } from "./format.ts";
import {
  buildProductNames,
  MACHINE_DESCRIPTION,
  resolveMachine,
} from "./lookups.ts";
import {
  buildDataQuality,
  buildProductTotals,
  coverageOf,
  measuredSummaryOf,
  negativeSpanOf,
  productLineFor,
  unmeasuredLinesFor,
} from "./machinePnlNarration.ts";

/**
 * `par` is a placeholder 10 on every slot in the system, so every well-stocked
 * machine trips over-par. Reporting it would train the user to ignore the
 * anomaly list, which is where the real warnings live.
 */
const isNoise = (anomaly: VisitAnomaly): boolean => anomaly.kind === "over-par";

/**
 * Product-level profitability for one machine. Every money figure that can be
 * null IS null here rather than zero, and the narration says so in words —
 * a model shown `cogsCents: 0` reports a business with free inventory.
 */
export const machinePnl = defineTool({
  name: "machine_pnl",
  title: "Machine profit and loss",
  description:
    "Revenue, cost of goods, write-offs and net profit for one machine over a date range, broken down by product. Costs can legitimately be unknown when a product has no purchase history — when this says a figure is unknown, report it as unknown and never as zero.",
  inputSchema: {
    ...BUSINESS_PARAM,
    machine: z
      .string()
      .describe(MACHINE_DESCRIPTION),
    from: z
      .string()
      .optional()
      .describe(`${FROM_DESCRIPTION} Defaults to all history.`),
    to: z.string().optional().describe(TO_DESCRIPTION),
  },
  execute: async (input, scope) => {
    const range = instantRangeFor(input);
    const machine = await resolveMachine(scope, input.machine);
    const [pnl, productNames] = await Promise.all([
      scope.services.pnlService.byMachine(scope.orgId, machine.id, range),
      buildProductNames(scope),
    ]);

    const products = buildProductTotals(pnl.rows.intervals, productNames);
    const coverage = coverageOf(pnl.rows.intervals);
    const unitsSold = products.reduce((sum, product) => sum + product.unitsSold, 0);

    // Only a negative needs the raw counts, so only a negative pays for the read.
    const span = negativeSpanOf(pnl.rows.intervals);
    const visits =
      span === null
        ? []
        : await scope.services.visitService.list(scope.orgId, {
            machineId: machine.id,
            from: span.from,
            to: span.to,
          });
    const dataQuality = buildDataQuality({
      rows: pnl.rows,
      anomalies: pnl.anomalies.filter((anomaly) => !isNoise(anomaly)),
      visits,
      productNames,
    });

    const data = {
      business: scope.orgName,
      machine: {
        id: machine.id,
        name: machine.name,
        locationName: machine.locationName,
      },
      from: pnl.from,
      to: pnl.to,
      totals: pnl.totals,
      unitsSold,
      coverage,
      products,
      dataQuality,
    };

    // The days the caller asked for; `pnl.from`/`pnl.to` are the instants they became.
    const window =
      input.from === undefined && input.to === undefined
        ? "all history"
        : `${input.from ?? "the beginning"} to ${input.to ?? "now"}`;

    const summary = [
      // Machine names repeat across locations; the location tells the answers apart.
      `${machine.name} at ${machine.locationName}, ${window}:`,
      `  Revenue:      ${formatMoney(pnl.totals.revenueCents)}`,
      `  COGS:         ${formatMoneyOrUnknown(pnl.totals.cogsCents)}`,
      `  Gross profit: ${formatMoneyOrUnknown(pnl.totals.grossProfitCents)}`,
      `  Write-offs:   ${formatMoneyOrUnknown(pnl.totals.writeOffCents)} (${pluralize(pnl.totals.writeOffUnits, "unit")})`,
      `  Net profit:   ${formatMoneyOrUnknown(pnl.totals.netProfitCents)}`,
      `  Units sold:   ${unitsSold}`,
      `  Measured:     ${measuredSummaryOf(coverage)}`,
    ];

    if (pnl.totals.returnedToStockUnits > 0) {
      summary.push(
        `  ${pluralize(pnl.totals.returnedToStockUnits, "unit")} moved to other stock — still yours, so no cost is charged here.`,
      );
    }

    const caveats: string[] = [];
    if (pnl.totals.cogsCents === null) {
      caveats.push(
        `COGS is unknown, not zero: ${pluralize(pnl.totals.unknownCostRows, "slot-interval")} on products with no purchase history to cost against. Gross and net profit are unknown for the same reason.`,
      );
    }
    if (coverage.measured < coverage.slotIntervals) {
      const unmeasured = coverage.slotIntervals - coverage.measured;
      const causes = unmeasuredLinesFor(pnl.rows.intervals, productNames).map(
        (cause) => `\n    - ${cause}`,
      );
      caveats.push(
        `Revenue is a floor, not a total: ${unmeasured} of ${pluralize(coverage.slotIntervals, "slot-interval")} have no sold figure.${causes.join("")}`,
      );
    }
    if (pnl.totals.unknownRemovalReasonRows > 0) {
      caveats.push(
        `${pluralize(pnl.totals.unknownRemovalReasonRows, "removal")} have no reason recorded, so they count as neither a write-off nor a transfer.`,
      );
    }

    const productLines =
      products.length === 0
        ? ["  (no product rows in this window)"]
        : products.map(productLineFor);

    const sections = [summary.join("\n"), `By product:\n${productLines.join("\n")}`];
    if (caveats.length > 0) {
      sections.push(`What this does not know:\n${caveats.map((caveat) => `  - ${caveat}`).join("\n")}`);
    }
    if (dataQuality.length > 0) {
      sections.push(
        `Data quality:\n${dataQuality.map((entry) => `  - ${entry.text}`).join("\n")}`,
      );
    }

    return { text: sections.join("\n\n"), data };
  },
});
