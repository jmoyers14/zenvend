# Sales tab: design

Status: draft for Jeremy's review, 2026-12-16
Mockup: https://claude.ai/artifact/XzZeTY1xa7paf2UAmarW4q

## Why

Jeremy and his wife decide what to buy at Costco by feel: "we're running low on
Coke." That works for the obvious drinks and fails for candy and chips. The
Sales tab gives them hard numbers: what sells, how fast, and how many boxes or
cases of each pack that comes to in a month. It is the first of three steps;
the next two (a finished storage count, then a storage estimate with "days of
stock left") build on the per-product rate this tab computes.

## Goals

- A top-level **Sales** tab in the web nav, after Dashboard.
- Periods: All time (the default), last 30 days, this month, last month,
  custom.
- Filter by category or by group (drinks / snacks / other), and by machine.
- Totals: units sold, revenue, gross profit.
- Best sellers: units, per day, per 30 days, revenue, profit, margin, machines.
- Panels: sales by category; boxes or cases per 30 days by pack.
- No "stocked but not selling" list: most of the catalog sells slowly, so it
  would be noise. Add it later if it turns out to be needed.

## Non-goals

- No new stored data. Everything is computed on read from visits, purchases,
  products, categories and packs.
- No iOS screen, no MCP tool (a later card can expose the same service).
- No forecasting beyond "at this rate." No seasonality, no trend lines.
- No change to how the P&L computes sold units, revenue or COGS.

## Anti-goals

- **Sales must never disagree with the P&L.** For any window, the Sales tab's
  units, revenue and COGS totals equal the month P&L sheet's (and
  `business_pnl`'s) for the same window. Two screens with two answers for "how
  much did we sell" would make both untrustworthy.
- Never guess a sale. A slot-interval with no sold figure is left out, and the
  page says how many were left out and why.

## Data model

### What is stored today (unchanged)

A **visit** is one trip to one machine. Each **line** is one product in one
slot, as found and as left:

| Field | Meaning |
|---|---|
| `slotCode`, `productId` | Which slot, which product. A mixed slot has one line per product. |
| `remaining` | Units found in the slot on arrival. |
| `removed`, `removedReason` | Units pulled out (expired, damaged, destocked, ...). |
| `added` | Units loaded. |
| `priceCents` | The price the slot is set to as you leave it. |

Other inputs:

- **Purchase lines** (`productId`, `units`, cost): the cost basis.
- **Product** → `categoryId` → **Category** (`name`, `group`). Added in #119.
- **Pack**: `name`, `contents: [{ productId, units }]`. A way of buying.

### What is computed (new, not stored)

```ts
interface ProductSales {
  productId: string;
  productName: string;
  category: { id: string; name: string; group: CategoryGroup } | null;
  units: number;                // may be negative in principle, see below
  revenueCents: Cents;
  cogsCents: Cents | null;      // null when the product has no cost basis
  grossProfitCents: Cents | null;
  /** Sum of the rates of the machines still carrying it. See "Rate".
   *  Null when none of them has a measured interval. */
  perDay: number | null;
  machineCount: number;         // machines with a measured interval
}

interface SalesReport {
  from: string | null;          // null = all time
  to: string;
  products: ProductSales[];     // every product with a measured interval
  totals: { units: number; revenueCents: Cents;
            cogsCents: Cents | null; grossProfitCents: Cents | null };
  coverage: PnlCoverage;        // the existing type: measured vs. not, and why
}
```

Categories, the per-30-day figures and the pack panel are derived from
`products` (on the server or the client, builder's call). The category filter
is applied to `products` on the page. The machine filter is a query input
(see step 9).

## How the figures are computed

The worked examples use round, made-up numbers to show the arithmetic.

### 1. Units sold: the interval engine (existing)

Sales are measured between two consecutive visits to the same machine, per
(slot, product). This is `diffVisits` / `intervalsForMachine` in
`packages/domain/src/visits/sold.ts`, the same engine the P&L uses.

```
level left at visit A  = remaining − removed + added      (levelAfter)
sold over A → B        = level left at A − remaining found at B
```

Example: Kisco Break Room, slot B4, Coke. Nov 20: found 3, pulled 0, added 9,
so left at 12. Nov 27: found 4. Sold 12 − 4 = **8**.

An interval has **no sold figure** (status `unknown`) when:

- `first-visit`: the slot or product appears for the first time, so there is no
  "left at" to subtract from.
- `slot-not-counted`: the slot was skipped on the closing visit.
- `product-changed`: the slot now holds a different product; the old one's
  leftovers are unaccounted.

Unknown intervals add nothing to any figure and are reported in `coverage`.
Sold units are **not clamped**: a −2 (a miscount, or stock added outside a
visit) stays −2, so it nets out against the next interval instead of
overstating forever.

### 2. Which intervals belong to a period

An interval belongs to the period its **closing visit** falls in, exactly as
in `buildPeriodPnl`. So "December" includes a Nov 28 → Dec 5 interval in full.
This is what keeps Sales equal to the P&L. To get the first interval of a
window, the engine reads the last visit before `from` as a baseline and then
drops it (`findByMachineAscending` already returns it).

All time has no `from`, so it has no baseline: every machine's first visit is a
first-visit interval, unmeasured. The takeover opening counts (Rich2Snack,
Empire Vending) are first visits, so they are never booked as sales.

### 3. Revenue

`units × priceCents` of the **opening** visit's line: the price the slot was
selling at between the two visits, not today's price. Same as the P&L.

### 4. COGS and gross profit

`cogsForUnits(units, costBasis)` with the org's cost basis from
`buildCostBasis(purchaseLines)`, today the all-time weighted average cost per
unit. Sales reuses whatever the P&L uses; if the cost basis card changes it to
a moving average, Sales follows with no change here.

A product with no purchase history has `cogsCents: null`. As in `PnlTotals`,
the total COGS and gross profit are null if any product's is null; never a
partial sum. The page shows the totals as "—" with the product named.

### 5. Rolling up a product

For each product: sum units, revenue and COGS over every measured interval in
the window, across all slots and all machines. `machineCount` is the number of
distinct machines among those intervals.

### 6. Rate: per day and per 30 days

A product only has a sold figure between two visits to the same machine, so
each machine knows its own rate for exactly the days between its counts. The
business rate is the machines' rates added up.

```
machine rate  = machine's units ÷ machine's known days
per day       = sum of the machine rates
per 30 days   = per day × 30
```

A machine's **known days** are the length of the union of its measured
intervals' spans (`from` → `to`) for that product. Union, because two slots of
the same product in one machine are counted over the same visits.

Only machines that **still had the product at their last visit in the period**
are added. A machine that swapped the product out partway through still counts
toward units and revenue, but not toward the rate: the rate is how fast the
machines carrying it now go through it, which is what a purchase plan needs.

Example 1, one machine. Visits Nov 1, Nov 8, Nov 15; sold 6, then 8.
14 known days, 14 sold: 1 a day, 30 per 30 days.

Example 2, added partway through. First count Nov 15 (unmeasured), next visit
Nov 22, 7 sold. 7 known days: 1 a day. Dividing by the whole month would give
0.23 a day, which is why only known days count.

Example 3, two machines.

```
A visits: Nov 1 ──── Nov 8 ──── Nov 15     A: 14 sold / 14 days = 1 a day
B visits:      Nov 4 ──── Nov 11           B:  7 sold /  7 days = 1 a day
```

Per day = 1 + 1 = **2**, 60 per 30 days. Two rejected rules:

- Union across machines (Nov 1–15 = 14 days): 21 ÷ 14 = 1.5. It undercounts,
  because B was likely selling on Nov 1–4 and Nov 11–15 too, just unmeasured.
- Sum of days (14 + 7 = 21): 21 ÷ 21 = 1. That is the average per machine,
  not what the business goes through.

Example 4, swapped out. Machine C sold 5 over Nov 1–8, then the slot changed
to another product. C's 5 units count in units and revenue; C adds nothing to
the rate.

Because each machine's rate stands alone, the machine filter (step 9) is just
the sum over the selected machines.

### 7. Category and group totals

Group the products by `category.id`; sum units, revenue and profit. Groups
(drinks / snacks / other) sum their categories. A product with no category
(none after the 2026-12-16 migration, but possible for a soft-deleted one)
goes under "Uncategorized".

### 8. Boxes or cases per 30 days

For each active pack that contains at least one product sold in the window:

```
for each content line (productId, unitsPerBox):
  boxes for that product = product's per-30-days ÷ unitsPerBox
boxes per 30 days       = the largest of those
```

The largest, because the fastest-selling flavor decides when you buy the next
box. Example, Flamin Hot variety (12 Cheetos FH, 4 Fritos FH, 4 Doritos FH,
6 Limon, 4 Funyuns FH): Cheetos sells 10 per 30 days → 0.83 box; the others
are lower, so **0.83 box**. The panel also shows the slowest flavor, since its
leftovers pile up.

A product in several packs (Coke 35 and Coke 24) appears under each. The panel
lists packs bought in the last 90 days first.

### 9. Machine filter

Optional, one or more machines. When set, only those machines' intervals go
into steps 5–8, so units, revenue, the rate, `machineCount`, the totals, the
pack panel and `coverage` all describe just those machines. It is a query
input, so the server recomputes everything for the selection.

The machine list offers every machine with a visit in the period, deleted ones
included, grouped by location.

### 10. Coverage line

From `coverage`: "Based on N of M slot counts. Not measured: X first counts,
Y slots skipped, Z product changes." Drink machines that are never counted
(Green Horizons and Prographics) have no visits, so they simply don't appear.

## Where the code goes

- **`PnlService.productSales(orgId, range)`**, a new method. It loads visits
  per machine and the cost basis the same way `sheet` does, runs
  `buildPeriodPnl` per machine, and rolls the interval rows up by product.
  It lives on `PnlService` because it is a re-grouping of the same P&L rows;
  a separate service would need a copy of `buildPeriodPnl`.
- `range.from` optional (all time), and an optional `machineIds`. Without it,
  the machines are every machine with a visit in range, deleted ones included,
  like `sheet`. A machine id from another org is ignored (org scoping).
- The roll-up (step 5), the union of spans (step 6) and the pack rule (step 8)
  are pure functions in the service folder, tested directly with fakes.
- **tRPC:** a `sales` router with `sales.byProduct` (query). No OpenAPI route
  yet (no shipped client needs it).
- **Web:** `screens/sales/SalesScreen.tsx`, nav entry after Dashboard.

## Tests that prove it

- For a seeded month, `productSales` totals equal `sheet` totals (units,
  revenue, COGS). This is the anti-goal as a test.
- Unknown intervals add nothing and are counted in coverage.
- A negative interval nets against the next one.
- Revenue uses the opening visit's price after a price change.
- Rate: example 3 gives 2 a day; a machine that swapped the product out adds
  to units but not the rate; two slots in one machine count their days once;
  an interval opening before `from` counts in full.
- All time: first visits are unmeasured.
- Pack rule: the fastest flavor sets the box count.
- Machine filter: two machines selling the same product give the right units
  and rate for each alone and for both together.
- Org scoping on the query.

## Decided

- Machine filter: in (Jeremy, 2026-12-16).
- "Stocked but not selling": out for now (Jeremy, 2026-12-16).

## Open questions for Jeremy

1. **Pack rule.** Boxes per 30 days set by the fastest flavor (never run out),
   or by the total across flavors (average)? This spec picks the fastest.

## Left to the builder

Server vs. client derivation of the panels; how custom dates are picked; empty
and loading states; whether the table shows all products or the top N with
"Show all".
