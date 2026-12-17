import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ApiProductPerformance } from "../../apiTypes.ts";
import { Button, Card, focusRing } from "../../ui.tsx";
import { formatCents, formatCentsOrUnknown, formatSignedCents } from "../../utils/money.ts";
import { formatMargin, formatPer30Days, formatPerDay } from "./performanceFormat.ts";
import { marginOf } from "./performanceView.ts";

const TOP_COUNT = 15;

const cell = "border-b border-divider px-3 py-2.5";
const numberCell = `${cell} text-right font-mono tabular-nums`;
const headerCell = "border-b border-line px-3 py-2.5 text-overline text-muted-strong uppercase";

/** Positives unsigned, as in the month sheet: a column of "+" reads as noise. */
const formatProfit = (cents: number | null): string =>
  cents !== null && cents < 0 ? formatSignedCents(cents) : formatCentsOrUnknown(cents);

/** What sells and how fast, best seller first. */
export function BestSellersCard({ products }: { products: readonly ApiProductPerformance[] }) {
  const [isShowingAll, setIsShowingAll] = useState(false);
  const shown = isShowingAll ? products : products.slice(0, TOP_COUNT);
  const mostUnits = Math.max(1, ...products.map((product) => product.units));

  return (
    <Card className="grid min-w-0 content-start overflow-hidden border border-line">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 pb-3">
        <h2 className="font-display text-heading text-ink">Best sellers</h2>
        <span className="text-body-sm text-muted-strong">Sorted by units sold</span>
      </div>

      {products.length === 0 ? (
        <p className="px-5 pb-5 text-body text-ink-soft">Nothing sold in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-body-sm">
            <thead>
              <tr>
                <th scope="col" className={`${headerCell} pl-5 text-right`}>
                  #
                </th>
                <th scope="col" className={`${headerCell} text-left`}>
                  Product
                </th>
                <th scope="col" className={`${headerCell} text-left`}>
                  Units sold
                </th>
                <th scope="col" className={`${headerCell} text-right`}>
                  Per day
                </th>
                <th scope="col" className={`${headerCell} text-right`}>
                  Per 30 days
                </th>
                <th scope="col" className={`${headerCell} text-right`}>
                  Revenue
                </th>
                <th scope="col" className={`${headerCell} text-right`}>
                  Profit
                </th>
                <th scope="col" className={`${headerCell} text-right`}>
                  Margin
                </th>
                <th scope="col" className={`${headerCell} pr-5 text-right`}>
                  Machines
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((product, index) => (
                <BestSellerRow
                  key={product.productId}
                  rank={index + 1}
                  product={product}
                  mostUnits={mostUnits}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {products.length > TOP_COUNT ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <span className="text-body-sm text-muted-strong">
            {isShowingAll ? `All ${products.length} products` : `Showing the top ${TOP_COUNT}`}
          </span>
          <Button variant="secondary" size="sm" onClick={() => setIsShowingAll(!isShowingAll)}>
            {isShowingAll ? `Show the top ${TOP_COUNT}` : "Show all products"}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function BestSellerRow({
  rank,
  product,
  mostUnits,
}: {
  rank: number;
  product: ApiProductPerformance;
  mostUnits: number;
}) {
  const margin = marginOf(product);
  const isLoss = (product.grossProfitCents ?? 0) < 0;
  const barPercent = Math.max(0, (product.units / mostUnits) * 100);

  return (
    <tr>
      <td className={`${numberCell} pl-5 text-muted-strong`}>{rank}</td>
      <th scope="row" className={`${cell} text-left font-bold text-ink`}>
        <Link
          to="/products/$productId"
          params={{ productId: product.productId }}
          className={`rounded-sm hover:text-link hover:underline ${focusRing}`}
        >
          {product.productName}
        </Link>
      </th>
      <td className={cell}>
        <div className="flex items-center gap-2.5">
          <span className="w-10 text-right font-mono tabular-nums">{product.units}</span>
          <span className="h-2 flex-1 rounded-full bg-divider" aria-hidden="true">
            <span
              className="block h-2 rounded-full bg-muted"
              style={{ width: `${barPercent}%` }}
            />
          </span>
        </div>
      </td>
      {product.perDay === null ? (
        <>
          <td className={`${cell} text-right whitespace-nowrap text-muted-strong`}>Too new</td>
          <td className={`${numberCell} text-muted-strong`}>—</td>
        </>
      ) : (
        <>
          <td className={numberCell}>{formatPerDay(product.perDay)}</td>
          <td className={numberCell}>{formatPer30Days(product.perDay)}</td>
        </>
      )}
      <td className={numberCell}>{formatCents(product.revenueCents)}</td>
      <td className={`${numberCell} ${isLoss ? "text-loss" : ""}`}>
        {formatProfit(product.grossProfitCents)}
      </td>
      <td className={`${numberCell} ${isLoss ? "text-loss" : ""}`}>
        {margin === null ? "—" : formatMargin(margin)}
      </td>
      <td className={`${numberCell} pr-5`}>{product.machineCount}</td>
    </tr>
  );
}
