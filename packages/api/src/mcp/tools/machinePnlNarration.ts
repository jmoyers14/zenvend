import {
  buildPnlTotals,
  businessDayOf,
  type IntervalPnlRow,
  type PnlRows,
  type SlotInterval,
  type VisitAnomaly,
} from "@zenvend/domain";
import { formatMoney, formatMoneyOrUnknown, pluralize } from "./format.ts";
import { nameOr } from "./lookups.ts";

/**
 * How `machine_pnl` puts its rows into words. Every line here has to keep
 * "sold 0" and "not measured" apart: a model shown only the unmeasured count
 * concludes the measured intervals were dropped.
 */

interface ProductTotals {
  productId: string;
  productName: string;
  unitsSold: number;
  revenueCents: number;
  /** Null the moment ONE interval's cost is unknown. Never a partial sum. */
  cogsCents: number | null;
  /** Intervals with a sold figure, zero included. */
  measuredIntervals: number;
  /** Intervals with no sold figure at all, so this row understates. */
  unmeasuredIntervals: number;
  /** The unmeasured intervals that are a slot's first count. */
  firstCountIntervals: number;
}

interface Coverage {
  slotIntervals: number;
  measured: number;
  notMeasured: {
    firstCount: number;
    slotNotCounted: number;
    productChanged: number;
  };
}

type NegativeSold = Extract<VisitAnomaly, { kind: "negative-sold" }>;

type DataQualityEntry =
  | {
      kind: "negative-sold";
      slotCode: string;
      productId: string;
      productName: string;
      units: number;
      from: string;
      to: string;
      opening: NegativeSold["opening"];
      closingFound: number;
      text: string;
    }
  | {
      kind: "unknown-removal-reason";
      slotCode: string;
      productId: string;
      productName: string;
      count: number;
      units: number;
      dates: string[];
      text: string;
    }
  | {
      kind: "over-removed";
      slotCode: string;
      productId: string;
      productName: string;
      count: number;
      text: string;
    }
  | {
      kind: "unknown-cost";
      products: { productId: string; productName: string }[];
      text: string;
    };

const MAX_SLOTS_LISTED = 8;

/** A group always holds at least the row that opened it. */
type NonEmpty<Row> = [Row, ...Row[]];

/** Rows grouped by a key, as `[key, rows]` pairs in first-seen order. */
const groupedBy = <Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
): [string, NonEmpty<Row>][] => {
  const groups = new Map<string, NonEmpty<Row>>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [row]);
      continue;
    }
    group.push(row);
  }
  return [...groups];
};

const bySlotCode = (left: string, right: string): number =>
  left.localeCompare(right, "en", { numeric: true });

const unknownReasonOf = (interval: SlotInterval) =>
  interval.sold.status === "unknown" ? interval.sold.reason : null;

const slotProductKey = (row: { slotCode: string; productId: string }): string =>
  `${row.slotCode}\u0000${row.productId}`;

/** Money comes from `buildPnlTotals`, so a product line follows the machine total's unknown-cost rule. */
export const buildProductTotals = (
  rows: readonly IntervalPnlRow[],
  productNames: Map<string, string>,
): ProductTotals[] => {
  const products = groupedBy(rows, (row) => row.interval.productId).map(
    ([productId, intervals]): ProductTotals => {
      const totals = buildPnlTotals({ intervals, removals: [] });
      const product: ProductTotals = {
        productId,
        productName: nameOr(productNames, productId),
        unitsSold: 0,
        revenueCents: totals.revenueCents,
        cogsCents: totals.cogsCents,
        measuredIntervals: 0,
        unmeasuredIntervals: 0,
        firstCountIntervals: 0,
      };
      for (const { interval } of intervals) {
        if (interval.sold.status === "known") {
          product.measuredIntervals += 1;
          product.unitsSold += interval.sold.units;
          continue;
        }
        product.unmeasuredIntervals += 1;
        if (interval.sold.reason === "first-visit") {
          product.firstCountIntervals += 1;
        }
      }
      return product;
    },
  );

  return products.sort(
    (left, right) =>
      right.revenueCents - left.revenueCents ||
      left.productName.localeCompare(right.productName),
  );
};

export const coverageOf = (rows: readonly IntervalPnlRow[]): Coverage => {
  const coverage: Coverage = {
    slotIntervals: rows.length,
    measured: 0,
    notMeasured: { firstCount: 0, slotNotCounted: 0, productChanged: 0 },
  };
  for (const { interval } of rows) {
    switch (unknownReasonOf(interval)) {
      case null:
        coverage.measured += 1;
        break;
      case "first-visit":
        coverage.notMeasured.firstCount += 1;
        break;
      case "slot-not-counted":
        coverage.notMeasured.slotNotCounted += 1;
        break;
      case "product-changed":
        coverage.notMeasured.productChanged += 1;
        break;
    }
  }
  return coverage;
};

/** The `Measured:` line's value, e.g. "25 of 36 slot-intervals (10 first counts, 1 skipped slot)". */
export const measuredSummaryOf = (coverage: Coverage): string => {
  const total = pluralize(coverage.slotIntervals, "slot-interval");
  if (coverage.measured === coverage.slotIntervals) {
    return `all ${total}`;
  }
  const { firstCount, slotNotCounted, productChanged } = coverage.notMeasured;
  const causes = [
    firstCount > 0 ? pluralize(firstCount, "first count") : null,
    slotNotCounted > 0 ? pluralize(slotNotCounted, "skipped slot") : null,
    productChanged > 0 ? pluralize(productChanged, "product change") : null,
  ].filter((cause) => cause !== null);
  return `${coverage.measured} of ${total} (${causes.join(", ")})`;
};

export const productLineFor = (product: ProductTotals): string => {
  const counts = [
    product.measuredIntervals > 0 ? `${product.measuredIntervals} measured` : null,
    product.unmeasuredIntervals > 0 ? `${product.unmeasuredIntervals} not measured` : null,
  ].filter((count) => count !== null);

  if (product.measuredIntervals === 0) {
    const why =
      product.firstCountIntervals === product.unmeasuredIntervals
        ? pluralize(product.unmeasuredIntervals, "first count")
        : pluralize(product.unmeasuredIntervals, "slot-interval");
    return `  ${product.productName}: not measured (${why})`;
  }
  if (product.unitsSold === 0) {
    return `  ${product.productName}: sold 0 (${counts.join(", ")})`;
  }
  return `  ${product.productName}: ${pluralize(product.unitsSold, "unit")}, ${formatMoney(product.revenueCents)} revenue, ${formatMoneyOrUnknown(product.cogsCents)} cost (${counts.join(", ")})`;
};

/**
 * Why revenue is a floor: one line for every first count, grouped by day, then
 * one line per skipped or replaced slot. A new machine's sixty first counts
 * are one fact, not sixty.
 */
export const unmeasuredLinesFor = (
  rows: readonly IntervalPnlRow[],
  productNames: Map<string, string>,
): string[] => {
  const intervals = rows.map((row) => row.interval);
  const dayOf = new Map(intervals.map((each) => [each, businessDayOf(each.to)]));
  const daysWithAMeasurement = new Set(
    intervals.filter((each) => unknownReasonOf(each) === null).map((each) => dayOf.get(each)),
  );
  const firstCounts = intervals.filter((each) => unknownReasonOf(each) === "first-visit");
  const lines: string[] = [];

  if (firstCounts.length > 0) {
    const days = groupedBy(firstCounts, (each) => dayOf.get(each) ?? "").map(
      ([day, onDay]) => {
        // Skipped and replaced slots weren't counted that day, so they don't break "every".
        const slots = daysWithAMeasurement.has(day)
          ? firstCountSlotsOf(onDay)
          : "every slot counted that day";
        return `${onDay.length} on ${day} (${slots})`;
      },
    );
    lines.push(
      `${pluralize(firstCounts.length, "first count")}, with nothing earlier to measure from: ${days.join(", ")}.`,
    );
  }

  const missing = (reason: "slot-not-counted" | "product-changed", verb: string) =>
    groupedBy(
      intervals.filter((each) => unknownReasonOf(each) === reason),
      slotProductKey,
    )
      .map(([, group]) => group)
      .sort((left, right) => bySlotCode(left[0].slotCode, right[0].slotCode))
      .map((group) => {
        const [{ slotCode, productId }] = group;
        const dates = group.map((each) => dayOf.get(each)).join(", ");
        return `${slotCode} ${nameOr(productNames, productId)} ${verb} on ${pluralize(group.length, "visit")} (${dates}).`;
      });

  lines.push(...missing("slot-not-counted", "skipped"));
  lines.push(...missing("product-changed", "replaced without being counted out"));
  return lines;
};

const firstCountSlotsOf = (onDay: NonEmpty<SlotInterval>): string => {
  // A mixed slot holds several products, each its own first count.
  const slots = groupedBy(onDay, (each) => each.slotCode)
    .sort(([left], [right]) => bySlotCode(left, right))
    .map(([slotCode, group]) => (group.length === 1 ? slotCode : `${slotCode} ×${group.length}`));
  const listed = slots.slice(0, MAX_SLOTS_LISTED).join(", ");
  const extra = slots.length - MAX_SLOTS_LISTED;
  return extra > 0 ? `${listed} +${extra} more` : listed;
};

/**
 * One entry per slot and kind. Skips, product changes and first counts are
 * left out: they are why revenue is a floor, and that caveat lists them.
 */
export const buildDataQuality = ({
  rows,
  anomalies,
  productNames,
}: {
  rows: PnlRows;
  anomalies: readonly VisitAnomaly[];
  productNames: Map<string, string>;
}): DataQualityEntry[] => {
  const nameOf = (productId: string) => nameOr(productNames, productId);

  const negatives = anomalies
    .filter((anomaly) => anomaly.kind === "negative-sold")
    .map((anomaly) => negativeEntryFor(anomaly, nameOf(anomaly.productId)));

  const unexplained = groupedBy(
    rows.removals.filter((row) => row.disposition === null).map((row) => row.removal),
    slotProductKey,
  ).map(([, group]): DataQualityEntry => {
    const [{ slotCode, productId }] = group;
    const dates = group.map((removal) => businessDayOf(removal.countedAt));
    const units = group.reduce((sum, removal) => sum + removal.units, 0);
    return {
      kind: "unknown-removal-reason",
      slotCode,
      productId,
      productName: nameOf(productId),
      count: group.length,
      units,
      dates,
      text: `${slotCode} ${nameOf(productId)}: units pulled with no reason recorded on ${pluralize(group.length, "visit")} (${dates.join(", ")}), ${pluralize(units, "unit")} in all.`,
    };
  });

  const overRemoved = groupedBy(
    anomalies.filter((anomaly) => anomaly.kind === "over-removed"),
    slotProductKey,
  ).map(([, group]): DataQualityEntry => {
    const [{ slotCode, productId }] = group;
    return {
      kind: "over-removed",
      slotCode,
      productId,
      productName: nameOf(productId),
      count: group.length,
      text: `${slotCode} ${nameOf(productId)}: more pulled out than was in it on ${pluralize(group.length, "visit")}.`,
    };
  });

  return [...negatives, ...unexplained, ...overRemoved, ...unknownCostsOf(anomalies, nameOf)];
};

const unknownCostsOf = (
  anomalies: readonly VisitAnomaly[],
  nameOf: (productId: string) => string,
): DataQualityEntry[] => {
  const products = [
    ...new Set(
      anomalies.filter((anomaly) => anomaly.kind === "unknown-cost").map((anomaly) => anomaly.productId),
    ),
  ].map((productId) => ({ productId, productName: nameOf(productId) }));
  if (products.length === 0) {
    return [];
  }
  const names = products.map((product) => product.productName);
  const text =
    products.length === 1
      ? `${names[0]} has no purchase history, so its cost is unknown.`
      : `${products.length} products have no purchase history, so their cost is unknown: ${names.join(", ")}.`;
  return [{ kind: "unknown-cost", products, text }];
};

const negativeEntryFor = (anomaly: NegativeSold, productName: string): DataQualityEntry => {
  const { slotCode, productId, units, from, to, opening, closingFound } = anomaly;
  const fromDay = businessDayOf(from);
  const toDay = businessDayOf(to);
  const openingCounts = [
    `found ${opening.found}`,
    opening.removed > 0 ? `pulled ${opening.removed}` : null,
    `added ${opening.added}`,
  ]
    .filter((part) => part !== null)
    .join(", ");

  return {
    kind: "negative-sold",
    slotCode,
    productId,
    productName,
    units,
    from,
    to,
    opening,
    closingFound,
    text: `${slotCode} ${productName} sold ${units} from ${fromDay} to ${toDay}: left at ${opening.leftAt} on ${fromDay} (${openingCounts}), found ${closingFound} on ${toDay}. Stock was added outside a visit, or one of those counts is wrong.`,
  };
};
