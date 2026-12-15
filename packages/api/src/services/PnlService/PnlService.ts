import type {
  Cents,
  PnlRows,
  PnlTotals,
  VisitAnomaly,
} from "@zenvend/domain";
import type { VisitRange } from "@zenvend/platform";

/**
 * How much of a window has a sold figure. An unmeasured slot-interval is
 * revenue nobody can see, not zero sales.
 */
export interface PnlCoverage {
  slotIntervals: number;
  /** Intervals with a sold figure, zero included. */
  measured: number;
  notMeasured: {
    firstCount: number;
    slotNotCounted: number;
    productChanged: number;
  };
}

/** One machine's product-level profitability over a window. */
export interface MachinePnl {
  machineId: string;
  /** Echoed back so a caller can label the period it asked for. */
  from: string | null;
  to: string | null;
  rows: PnlRows;
  totals: PnlTotals;
  coverage: PnlCoverage;
  anomalies: VisitAnomaly[];
}

/** One product's sales in one machine, all of its slots combined. */
export interface PnlSheetItem {
  productId: string;
  productName: string;
  units: number;
  revenueCents: Cents;
  cogsCents: Cents | null;
  grossProfitCents: Cents | null;
}

/** One product's written-off units in one machine, at cost. */
export interface PnlSheetPulledItem {
  productId: string;
  productName: string;
  units: number;
  costCents: Cents | null;
}

export interface PnlSheetMachine {
  machineId: string;
  machineName: string;
  items: PnlSheetItem[];
  pulled: PnlSheetPulledItem[];
  totals: PnlTotals;
  coverage: PnlCoverage;
}

export interface PnlSheetLocation {
  locationId: string;
  locationName: string;
  machines: PnlSheetMachine[];
  totals: PnlTotals;
}

/** A machine visited in the window with nothing sold or pulled on record. */
export interface PnlSheetOmittedMachine {
  machineId: string;
  machineName: string;
  locationId: string;
  locationName: string;
  /** Tells "sold 0" (measured) apart from "not measured". */
  coverage: PnlCoverage;
}

/** Every machine's P&L over one window, grouped location → machine → item. */
export interface PnlSheet {
  from: string;
  to: string;
  locations: PnlSheetLocation[];
  totals: PnlTotals;
  /** Left out of `locations` and `totals`. */
  omittedMachines: PnlSheetOmittedMachine[];
  /** Every machine visited in the window, omitted ones included. */
  coverage: PnlCoverage;
}

export interface PnlService {
  byMachine(
    orgId: string,
    machineId: string,
    range?: VisitRange,
  ): Promise<MachinePnl>;
  /** A machine is filed under the location of its last visit in the window. */
  sheet(orgId: string, range: { from: string; to: string }): Promise<PnlSheet>;
}
