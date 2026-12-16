import type { IntervalPnlRow } from "@zenvend/domain";
import type { PnlCoverage } from "./PnlService/PnlService.ts";

/** How many slot-intervals have a sold figure, and why the rest don't. */
export const coverageOf = (rows: readonly IntervalPnlRow[]): PnlCoverage => {
  const notMeasured = { firstCount: 0, slotNotCounted: 0, productChanged: 0 };
  let measured = 0;
  for (const { interval } of rows) {
    if (interval.sold.status === "known") {
      measured += 1;
      continue;
    }
    switch (interval.sold.reason) {
      case "first-visit":
        notMeasured.firstCount += 1;
        break;
      case "slot-not-counted":
        notMeasured.slotNotCounted += 1;
        break;
      case "product-changed":
        notMeasured.productChanged += 1;
        break;
    }
  }
  return { slotIntervals: rows.length, measured, notMeasured };
};
