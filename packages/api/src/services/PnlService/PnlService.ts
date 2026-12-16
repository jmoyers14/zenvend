import type {
  Cents,
  PnlRows,
  PnlTotals,
  VisitAnomaly,
} from "@zenvend/domain";
import type { CategoryGroup, VisitRange } from "@zenvend/platform";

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

export interface SalesCategory {
  id: string;
  name: string;
  group: CategoryGroup;
}

/** One product's sales over a window, every slot of every selected machine. */
export interface ProductSales {
  productId: string;
  productName: string;
  /** Null when the product's category can't be found. */
  category: SalesCategory | null;
  /** Never clamped: a negative interval nets against the next. */
  units: number;
  revenueCents: Cents;
  /** Null when the product has no cost basis. */
  cogsCents: Cents | null;
  grossProfitCents: Cents | null;
  /** The summed pace of the machines that count toward the rate. Null is
   *  "too new to tell": no machine counts. */
  perDay: number | null;
  /** Machines with a measured interval of the product. */
  machineCount: number;
}

/** How many of a pack a business goes through in 30 days. */
export interface PackRate {
  packId: string;
  packName: string;
  /** Set by the fastest flavor. Null when no flavor has a rate. */
  boxesPer30Days: number | null;
  /** Every product in the pack, so a page can filter packs by category. */
  productIds: string[];
  fastest: PackFlavor | null;
  /** Null when the pack has only one flavor with a rate. */
  slowest: PackFlavor | null;
  /** Bought in the 90 days before the window's end. */
  isRecentlyBought: boolean;
}

export interface PackFlavor {
  productId: string;
  productName: string;
  unitsPer30Days: number;
}

/** A machine with a visit in the window, offered by the machine filter. */
export interface SalesMachine {
  machineId: string;
  machineName: string;
  locationId: string;
  locationName: string;
}

export interface SalesReport {
  /** Null is all time. */
  from: string | null;
  to: string;
  products: ProductSales[];
  totals: {
    units: number;
    revenueCents: Cents;
    cogsCents: Cents | null;
    grossProfitCents: Cents | null;
  };
  packs: PackRate[];
  /** Every machine visited in the window, whether selected or not. */
  machines: SalesMachine[];
  /** The selected machines only. */
  coverage: PnlCoverage;
}

export interface SalesQuery {
  /** Absent is all time. */
  from?: string | null;
  to: string;
  /** Absent is every machine visited in the window. */
  machineIds?: readonly string[] | null;
}

export interface PnlService {
  byMachine(
    orgId: string,
    machineId: string,
    range?: VisitRange,
  ): Promise<MachinePnl>;
  /** A machine is filed under the location of its last visit in the window. */
  sheet(orgId: string, range: { from: string; to: string }): Promise<PnlSheet>;
  /** The sheet's figures regrouped by product, with each product's pace. */
  productSales(orgId: string, query: SalesQuery): Promise<SalesReport>;
}
