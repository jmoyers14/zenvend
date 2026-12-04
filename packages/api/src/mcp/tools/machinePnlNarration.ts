import {
  levelAfter,
  type IntervalPnlRow,
  type PnlRows,
  type SlotInterval,
  type VisitAnomaly,
} from "@zenvend/domain";
import type { Visit } from "../../services/VisitService/VisitService.ts";
import { formatDay, formatMoney, formatMoneyOrUnknown, pluralize } from "./format.ts";
import { nameOr } from "./lookups.ts";

/**
 * How `machine_pnl` puts its rows into words. Every line here has to keep
 * "sold 0" and "not measured" apart: a model shown only the unmeasured count
 * concludes the measured intervals were dropped.
 */

export interface ProductTotals {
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

export interface Coverage {
  slotIntervals: number;
  measured: number;
  notMeasured: {
    firstCount: number;
    slotNotCounted: number;
    productChanged: number;
  };
}

interface VisitCounts {
  countedAt: string;
  found: number;
  pulled: number;
  added: number;
  leftAt: number;
}

export type DataQualityEntry =
  | {
      kind: "negative-sold";
      slotCode: string;
      productId: string;
      productName: string;
      units: number;
      from: string;
      to: string;
      /** Null when the visit can no longer be read. */
      opening: VisitCounts | null;
      closing: { countedAt: string; found: number } | null;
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

const bySlotCode = (left: string, right: string): number =>
  left.localeCompare(right, "en", { numeric: true });

const unknownReasonOf = (interval: SlotInterval) =>
  interval.sold.status === "unknown" ? interval.sold.reason : null;

/** Rows grouped by a key, in first-seen order. */
const groupBy = <Row>(rows: readonly Row[], keyOf: (row: Row) => string): Row[][] => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()];
};

const slotProductKey = (row: { slotCode: string; productId: string }): string =>
  `${row.slotCode}\u0000${row.productId}`;

export const buildProductTotals = (
  rows: readonly IntervalPnlRow[],
  productNames: Map<string, string>,
): ProductTotals[] => {
  const byProduct = new Map<string, ProductTotals>();
  for (const row of rows) {
    const { productId, sold } = row.interval;
    const totals = byProduct.get(productId) ?? {
      productId,
      productName: nameOr(productNames, productId),
      unitsSold: 0,
      revenueCents: 0,
      cogsCents: 0,
      measuredIntervals: 0,
      unmeasuredIntervals: 0,
      firstCountIntervals: 0,
    };
    byProduct.set(productId, totals);

    if (sold.status === "unknown") {
      totals.unmeasuredIntervals += 1;
      if (sold.reason === "first-visit") {
        totals.firstCountIntervals += 1;
      }
      continue;
    }
    totals.measuredIntervals += 1;
    totals.unitsSold += sold.units;
    totals.revenueCents += row.revenueCents;
    totals.cogsCents =
      row.cogsCents === null || totals.cogsCents === null
        ? null
        : totals.cogsCents + row.cogsCents;
  }

  return [...byProduct.values()].sort(
    (left, right) =>
      right.revenueCents - left.revenueCents ||
      left.productName.localeCompare(right.productName),
  );
};

export const coverageOf = (rows: readonly IntervalPnlRow[]): Coverage => {
  const reasons = rows.map((row) => unknownReasonOf(row.interval));
  const countOf = (reason: string | null) =>
    reasons.filter((each) => each === reason).length;
  return {
    slotIntervals: rows.length,
    measured: countOf(null),
    notMeasured: {
      firstCount: countOf("first-visit"),
      slotNotCounted: countOf("slot-not-counted"),
      productChanged: countOf("product-changed"),
    },
  };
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
  const firstCounts = intervals.filter((each) => unknownReasonOf(each) === "first-visit");
  const lines: string[] = [];

  if (firstCounts.length > 0) {
    const days = groupBy(firstCounts, (each) => formatDay(each.to)).map((onDay) => {
      const day = formatDay(onDay[0]?.to ?? "");
      const countedThatDay = intervals.filter(
        (each) =>
          formatDay(each.to) === day &&
          unknownReasonOf(each) !== "slot-not-counted" &&
          unknownReasonOf(each) !== "product-changed",
      );
      return `${onDay.length} on ${day} (${firstCountSlotsOf(onDay, countedThatDay.length)})`;
    });
    lines.push(
      `${pluralize(firstCounts.length, "first count")}, with nothing earlier to measure from: ${days.join(", ")}.`,
    );
  }

  const missing = (reason: "slot-not-counted" | "product-changed", verb: string) =>
    groupBy(
      intervals.filter((each) => unknownReasonOf(each) === reason),
      slotProductKey,
    )
      .sort((left, right) => bySlotCode(left[0]?.slotCode ?? "", right[0]?.slotCode ?? ""))
      .map((group) => {
        const first = group[0];
        const name = nameOr(productNames, first?.productId ?? "");
        const dates = group.map((each) => formatDay(each.to)).join(", ");
        return `${first?.slotCode} ${name} ${verb} on ${pluralize(group.length, "visit")} (${dates}).`;
      });

  lines.push(...missing("slot-not-counted", "skipped"));
  lines.push(...missing("product-changed", "replaced without being counted out"));
  return lines;
};

const firstCountSlotsOf = (onDay: readonly SlotInterval[], countedThatDay: number): string => {
  if (onDay.length === countedThatDay) {
    return "every slot counted that day";
  }
  // A mixed slot holds several products, each its own first count.
  const slots = groupBy(onDay, (each) => each.slotCode)
    .map((group) => ({ slotCode: group[0]?.slotCode ?? "", count: group.length }))
    .sort((left, right) => bySlotCode(left.slotCode, right.slotCode))
    .map(({ slotCode, count }) => (count === 1 ? slotCode : `${slotCode} ×${count}`));
  const listed = slots.slice(0, MAX_SLOTS_LISTED).join(", ");
  const extra = slots.length - MAX_SLOTS_LISTED;
  return extra > 0 ? `${listed} +${extra} more` : listed;
};

/** The span of visits a negative's counts live in, or null when there is none. */
export const negativeSpanOf = (
  rows: readonly IntervalPnlRow[],
): { from: string; to: string } | null => {
  const negatives = rows.filter(isNegative).map((row) => row.interval);
  if (negatives.length === 0) {
    return null;
  }
  const earliest = negatives.reduce((min, each) =>
    Date.parse(each.from) < Date.parse(min.from) ? each : min,
  );
  const latest = negatives.reduce((max, each) =>
    Date.parse(each.to) > Date.parse(max.to) ? each : max,
  );
  return { from: earliest.from, to: latest.to };
};

const isNegative = (row: IntervalPnlRow): boolean =>
  row.interval.sold.status === "known" && row.interval.sold.units < 0;

/**
 * One entry per slot and kind. Skips, product changes and first counts are
 * left out: they are why revenue is a floor, and that caveat lists them.
 */
export const buildDataQuality = ({
  rows,
  anomalies,
  visits,
  productNames,
}: {
  rows: PnlRows;
  anomalies: readonly VisitAnomaly[];
  /** The visits a negative's counts come from; may be empty. */
  visits: readonly Visit[];
  productNames: Map<string, string>;
}): DataQualityEntry[] => {
  const nameOf = (productId: string) => nameOr(productNames, productId);

  const negatives = rows.intervals
    .filter(isNegative)
    .map((row) => negativeEntryFor(row.interval, visits, nameOf(row.interval.productId)));

  const unexplained = groupBy(
    rows.removals.filter((row) => row.disposition === null).map((row) => row.removal),
    slotProductKey,
  ).map((group): DataQualityEntry => {
    const { slotCode = "", productId = "" } = group[0] ?? {};
    const dates = group.map((removal) => formatDay(removal.countedAt));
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

  const overRemoved = groupBy(
    anomalies.filter((anomaly) => anomaly.kind === "over-removed"),
    slotProductKey,
  ).map((group): DataQualityEntry => {
    const { slotCode = "", productId = "" } = group[0] ?? {};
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
  const [only] = products;
  if (only === undefined) {
    return [];
  }
  const text =
    products.length === 1
      ? `${only.productName} has no purchase history, so its cost is unknown.`
      : `${products.length} products have no purchase history, so their cost is unknown: ${products.map((product) => product.productName).join(", ")}.`;
  return [{ kind: "unknown-cost", products, text }];
};

const negativeEntryFor = (
  interval: SlotInterval,
  visits: readonly Visit[],
  productName: string,
): DataQualityEntry => {
  const units = interval.sold.status === "known" ? interval.sold.units : 0;
  const lineAt = (countedAt: string) =>
    visits
      .find((visit) => Date.parse(visit.countedAt) === Date.parse(countedAt))
      ?.lines.find(
        (line) => line.slotCode === interval.slotCode && line.productId === interval.productId,
      ) ?? null;
  const openingLine = lineAt(interval.from);
  const closingLine = lineAt(interval.to);

  const opening: VisitCounts | null =
    openingLine === null
      ? null
      : {
          countedAt: interval.from,
          found: openingLine.remaining,
          pulled: openingLine.removed,
          added: openingLine.added,
          leftAt: levelAfter(openingLine),
        };
  const closing =
    closingLine === null ? null : { countedAt: interval.to, found: closingLine.remaining };

  const fromDay = formatDay(interval.from);
  const toDay = formatDay(interval.to);
  const counts =
    opening === null || closing === null
      ? ""
      : `: left at ${opening.leftAt} on ${fromDay} (${openingCountsOf(opening)}), found ${closing.found} on ${toDay}`;

  return {
    kind: "negative-sold",
    slotCode: interval.slotCode,
    productId: interval.productId,
    productName,
    units,
    from: interval.from,
    to: interval.to,
    opening,
    closing,
    text: `${interval.slotCode} ${productName} sold ${units} from ${fromDay} to ${toDay}${counts}. Stock was added outside a visit, or one of those counts is wrong.`,
  };
};

const openingCountsOf = (opening: VisitCounts): string =>
  [
    `found ${opening.found}`,
    opening.pulled > 0 ? `pulled ${opening.pulled}` : null,
    `added ${opening.added}`,
  ]
    .filter((part) => part !== null)
    .join(", ");
