import type { ApiPackRate } from "../../apiTypes.ts";
import { Card } from "../../ui.tsx";
import { formatCents, formatCentsOrUnknown, formatSignedCents } from "../../utils/money.ts";
import { formatBoxes } from "./performanceFormat.ts";
import type { CategoryPerformance } from "./performanceView.ts";

const panelClass = "grid content-start gap-3.5 border border-line p-5";

/** Positives unsigned, as in the best-sellers table. */
const formatProfit = (cents: number | null): string =>
  cents !== null && cents < 0 ? formatSignedCents(cents) : formatCentsOrUnknown(cents);

/** Units by category with their share, and the revenue and profit they bring in. */
export function CategoryPerformancePanel({ categories }: { categories: readonly CategoryPerformance[] }) {
  const totalUnits = categories.reduce((sum, category) => sum + category.units, 0);
  const mostUnits = Math.max(1, ...categories.map((category) => category.units));

  return (
    <Card className={panelClass}>
      <div className="grid gap-1">
        <h2 className="font-display text-heading text-ink">By category</h2>
        <p className="text-body-sm text-muted-strong">
          Units sold and their share of all {totalUnits}, then revenue and profit
        </p>
      </div>
      <ul className="grid gap-2.5">
        {categories.map((category) => (
          <li
            key={category.id}
            className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5"
          >
            <span className="truncate font-bold text-ink">{category.name}</span>
            <span className="h-2 rounded-full bg-divider" aria-hidden="true">
              <span
                className="block h-2 rounded-full bg-muted"
                style={{ width: `${Math.max(0, (category.units / mostUnits) * 100)}%` }}
              />
            </span>
            <span className="text-right font-mono text-body-sm whitespace-nowrap tabular-nums">
              {category.units} · {totalUnits > 0 ? Math.round((category.units / totalUnits) * 100) : 0}%
            </span>
            <span className="col-span-3 font-mono text-body-sm text-muted-strong tabular-nums">
              {formatCents(category.revenueCents)} revenue · {formatProfit(category.grossProfitCents)}{" "}
              profit
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const packDetailOf = (pack: ApiPackRate): string => {
  if (pack.fastest === null) {
    return "Too new to tell";
  }
  if (pack.productIds.length === 1) {
    return `${Math.round(pack.fastest.unitsPer30Days)} units`;
  }
  const slowest = pack.slowest ? ` · ${pack.slowest.productName} piles up` : "";
  return `${pack.fastest.productName} runs out first${slowest}`;
};

/** How many of each pack the business goes through in 30 days. */
export function PackRatePanel({ packs }: { packs: readonly ApiPackRate[] }) {
  return (
    <Card className={panelClass}>
      <div className="grid gap-1">
        <h2 className="font-display text-heading text-ink">By box or case</h2>
        <p className="text-body-sm text-muted-strong">
          How many you go through in 30 days. A variety box is set by the flavor that runs out
          first. Packs bought in the last 90 days come first.
        </p>
      </div>
      {packs.length === 0 ? (
        <p className="text-body-sm text-ink-soft">No pack holds a product sold in this period.</p>
      ) : (
        <ul className="grid divide-y divide-divider">
          {packs.map((pack) => (
            <li key={pack.packId} className="flex justify-between gap-3 py-2.5">
              <div className="grid gap-0.5">
                <span className="font-bold text-ink">{pack.packName}</span>
                <span className="text-body-sm text-muted-strong">{packDetailOf(pack)}</span>
              </div>
              <span className="font-mono font-bold whitespace-nowrap text-ink tabular-nums">
                {pack.boxesPer30Days === null ? "—" : formatBoxes(pack.boxesPer30Days)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
