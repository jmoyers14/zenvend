import type { Cents } from "@zenvend/domain";
import type { CategoryGroup } from "@zenvend/platform";
import type { PnlCoverage } from "../PnlService/PnlService.ts";

export interface PerformanceCategory {
  id: string;
  name: string;
  group: CategoryGroup;
}

/** One product's performance over a window, every slot of every selected machine. */
export interface ProductPerformance {
  productId: string;
  productName: string;
  /** Null when the product's category can't be found. */
  category: PerformanceCategory | null;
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
export interface PerformanceMachine {
  machineId: string;
  machineName: string;
  locationId: string;
  locationName: string;
}

export interface ProductPerformanceReport {
  /** Null is all time. */
  from: string | null;
  to: string;
  products: ProductPerformance[];
  totals: {
    units: number;
    revenueCents: Cents;
    cogsCents: Cents | null;
    grossProfitCents: Cents | null;
  };
  packs: PackRate[];
  /** Every machine visited in the window, whether selected or not. */
  machines: PerformanceMachine[];
  /** The selected machines only. */
  coverage: PnlCoverage;
}

export interface ProductPerformanceQuery {
  /** Absent is all time. */
  from?: string | null;
  to: string;
  /** Absent is every machine visited in the window. */
  machineIds?: readonly string[] | null;
}

export interface ProductPerformanceService {
  /** The P&L sheet's figures regrouped by product, with each product's pace. */
  report(orgId: string, query: ProductPerformanceQuery): Promise<ProductPerformanceReport>;
}
