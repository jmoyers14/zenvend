# Product performance tab: design

Status: draft for Jeremy's review, 2026-12-16
Mockup: https://claude.ai/artifact/XzZeTY1xa7paf2UAmarW4q

## Why

Jeremy and his wife decide what to buy at Costco by feel: "we're running low on
Coke." That works for the obvious drinks and fails for candy and chips. The
Product performance tab gives them hard numbers: what sells, how fast, and how many boxes or
cases of each pack that comes to in a month. It is the first of three steps;
the next two (a finished storage count, then a storage estimate with "days of
stock left") build on the per-product rate this tab computes.

## Goals

- A top-level **Performance** tab in the web nav, after Dashboard (page title
  "Product performance").
- Periods: All time (the default), last 30 days, this month, last month,
  custom.
- Filter by category or by group (drinks / snacks / other), and by machine.
- Totals: units sold, revenue, gross profit.
- Best sellers: units, per day, per 30 days, revenue, profit, margin, machines.
- Panels: units and revenue by category; boxes or cases per 30 days by pack.
- No "stocked but not selling" list: most of the catalog sells slowly, so it
  would be noise. Add it later if it turns out to be needed.

## Non-goals

- No new stored data. Everything is computed on read from visits, purchases,
  products, categories and packs.
- No iOS screen, no MCP tool (a later card can expose the same service).
- No forecasting beyond "at this rate." No seasonality, no trend lines.
- No change to how the P&L computes sold units, revenue or COGS.

## Anti-goals

- **Product performance must never disagree with the P&L.** For any window, the tab's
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
interface ProductPerformance {
  productId: string;
  productName: string;
  category: { id: string; name: string; group: CategoryGroup } | null;
  units: number;                // may be negative in principle, see below
  revenueCents: Cents;
  cogsCents: Cents | null;      // null when the product has no cost basis
  grossProfitCents: Cents | null;
  /** Sum of the rates of the machines that count. See "Rate".
   *  Null ("too new to tell") when none counts. */
  perDay: number | null;
  machineCount: number;         // machines with a measured interval
}

interface ProductPerformanceReport {
  from: string | null;          // null = all time
  to: string;
  products: ProductPerformance[];     // every product with a measured interval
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

The worked examples use made-up numbers on real machine names to show the
arithmetic. They are not this business's actual sales.

### 1. Units sold: the interval engine (existing)

Units sold are measured between two consecutive visits to the same machine, per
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
This is what keeps this tab equal to the P&L. To get the first interval of a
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
unit. This tab reuses whatever the P&L uses; if the cost basis card changes it to
a moving average, this tab follows with no change here.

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
business rate is the rates of the machines that carry the product, added up.

#### The formula

For one product `p`, a period ending at `T` (and starting at `F`, unless it is
all time), and the selected machines (all of them by default):

```
For each machine m, each slot s holding p, each pair of consecutive visits (a, b):

  left(a)          = remaining(a) − removed(a) + added(a)
  sold(a → b)      = left(a) − remaining(b)
  span(a → b)      = countedAt(b) − countedAt(a), in days

For each machine m:

  measured(m)      = the intervals a → b of p in m where
                       • both visits have a line for p in slot s, and
                       • countedAt(b) falls in the period (after F, up to T)
  units(m)         = Σ sold(a → b)                over measured(m)
  knownDays(m)     = length of the union of the spans [countedAt(a), countedAt(b)]
                       over measured(m)
  rate(m)          = units(m) ÷ knownDays(m)
  carrying(m)      = p still has a slot in m's layout after m's last visit up to T
  counts(m)        = carrying(m) and knownDays(m) ≥ 7

For the product:

  units(p)         = Σ units(m)                   over all selected machines
  perDay(p)        = Σ rate(m)                    over selected machines with counts(m)
                     (null, shown as "too new to tell", when no machine counts)
  per30Days(p)     = perDay(p) × 30
```

#### Where each variable comes from

| Variable | Source |
|---|---|
| `remaining(a)` | Visit `a`'s line for (slot `s`, product `p`): `remaining`, what was found on arrival. |
| `removed(a)` | The same line's `removed`, what was pulled (expired, damaged, destocked, ...). |
| `added(a)` | The same line's `added`, what was loaded. |
| `left(a)` | Computed: `levelAfter(line)` in `packages/domain/src/visits/sold.ts`. |
| `remaining(b)` | The next visit to the same machine, its line for the same (slot, product). |
| `countedAt(a)`, `countedAt(b)` | The two visits' `countedAt` timestamps. Days are exact elapsed time (ms ÷ 86,400,000), not calendar days. |
| "both visits have a line" | `diffVisits` marks the interval `unknown` otherwise (first count, slot skipped, product changed); unknown intervals are not in `measured(m)`. |
| `F`, `T` | The period picked on the page. All time has no `F`. |
| "m's layout after its last visit" | The machine's current planogram as of that visit: the slots and the product each holds. A sold-out slot still assigned to `p` counts; a slot changed to another product doesn't. |

`units(p)` counts every machine, carrying or not, so units and revenue never
lose a sale. Only the rate is limited to machines that carry the product.
Negative `sold` values are kept, as everywhere else.

#### Worked example: Reese's, all time, as of Dec 14

**Machine A, Kisco Break Room, slot C3.**

| Visit | Found | Pulled | Added | Left | Sold since last | Span |
|---|---|---|---|---|---|---|
| Nov 13 | 0 | 0 | 10 | 10 | (first count: not measured) | |
| Nov 20 | 6 | 0 | 4 | 10 | 10 − 6 = **4** | 7 days |
| Nov 27 | 3 | 1 | 8 | 10 | 10 − 3 = **7** | 7 days |
| Dec 4 | 5 | 0 | 5 | 10 | 10 − 5 = **5** | 7 days |

- units(A) = 4 + 7 + 5 = **16**
- knownDays(A) = Nov 13 → Dec 4 = **21**
- rate(A) = 16 ÷ 21 = **0.76 a day**
- carrying(A): C3 still holds Reese's after Dec 4. knownDays ≥ 7. **Counts.**

**Machine B, One Stop, slot A2.**

| Visit | Found | Pulled | Added | Left | Sold since last | Span |
|---|---|---|---|---|---|---|
| Nov 1 | 8 | 0 | 2 | 10 | (first count, takeover stock: not measured) | |
| Nov 15 | 7 | 0 | 3 | 10 | 10 − 7 = **3** | 14 days |
| Nov 29 | 8 | 8 (destocked) | 0 | 0 | 10 − 8 = **2** | 14 days |

On Nov 29 the slot was emptied and changed to Twix.

- units(B) = 3 + 2 = **5**
- knownDays(B) = 28, rate(B) = 0.18 a day
- carrying(B): A2 holds Twix now. **Doesn't count toward the rate.**

**Machine C, Prographics Snack, slot D1.** Reese's added Dec 10.

| Visit | Found | Pulled | Added | Left | Sold since last | Span |
|---|---|---|---|---|---|---|
| Dec 10 | 0 | 0 | 8 | 8 | (first count: not measured) | |
| Dec 12 | 3 | 0 | 5 | 8 | 8 − 3 = **5** | 2 days |

- units(C) = **5**
- knownDays(C) = 2, rate(C) = 2.5 a day
- carrying(C) yes, but knownDays < 7. **Doesn't count yet.** Two days of data
  would otherwise more than triple the rate.

**Reese's:**

- units = 16 + 5 + 5 = **26**
- perDay = rate(A) only = **0.76**
- per 30 days = 0.76 × 30 = **23**

Once C has a week of counts, its rate is added in.

#### Worked example: two slots of the same product in one machine

Coke in Kisco Residents, slots A1 and A2, both counted on Nov 13, 20 and 27.

| Interval | A1 sold | A2 sold |
|---|---|---|
| Nov 13 → 20 | 9 | 8 |
| Nov 20 → 27 | 11 | 10 |

- units = 38
- knownDays = the union of A1's and A2's spans = Nov 13 → 27 = **14**, not 28:
  both slots were on sale over the same days.
- rate = 38 ÷ 14 = **2.7 a day**

#### Worked example: two machines carrying it at the same time

```
A visits: Nov 1 ──── Nov 8 ──── Nov 15     A: 14 sold / 14 days = 1 a day
B visits:      Nov 4 ──── Nov 11           B:  7 sold /  7 days = 1 a day
```

Both still carry it. perDay = 1 + 1 = **2**, 60 per 30 days. Two rules this
spec rejects:

- Union across machines (Nov 1–15 = 14 days): 21 ÷ 14 = 1.5. It undercounts,
  because B was likely selling on Nov 1–4 and Nov 11–15 too, just unmeasured.
- Sum of days (14 + 7 = 21): 21 ÷ 21 = 1. That is the average per machine,
  not what the business goes through.

#### Worked example: moved from one machine to another

Jeremy's case. Reese's in A from Nov 1, sells 7 by Nov 8, taken out on Nov 8.
Put in B on Nov 8 (B's first count), sells 8 by Nov 15.

- A: units 7, but not carrying: no rate.
- B: units 8 over 7 known days = 1.14 a day, carrying, 7 days: counts.
- units = 15, perDay = **1.14**, not 2.14: the two stretches never overlapped,
  and only B sells Reese's now.

Had B's next count come on Nov 14 (6 known days), B would be too new and
Reese's would show "too new to tell" until B's next count.

#### Worked example: a period that isn't all time

Last 30 days, Nov 14 → Dec 14, machine A above. The Nov 13 → 20 interval closes
on Nov 20, inside the period, so it counts in full, including Nov 13 → 14
(section 2). units(A), knownDays(A) and rate(A) are the same as for all time.
A period's rate looks only at intervals that close inside it, so "last 30 days"
reflects recent selling and "all time" the whole history.

Because each machine's rate stands alone, the machine filter (step 9) is the
same sum over the selected machines.

#### One function owns the rule

Which machines count toward the rate is a business rule Jeremy expects to tune
(the 7 days, or what "still carries it" means). It lives in **one small pure
function**, with its threshold beside it, so changing the rule is a one-place
edit with one set of tests:

```ts
const MINIMUM_KNOWN_DAYS = 7;

/** Whether a machine's pace counts toward a product's rate. Its sales count
 *  in units and revenue regardless. */
const countsTowardRate = (machine: {
  isCarrying: boolean;
  knownDays: number;
}): boolean => machine.isCarrying && machine.knownDays >= MINIMUM_KNOWN_DAYS;
```

The rate itself (`perDay`) is computed by a second pure function that sums
`units ÷ knownDays` over the machines `countsTowardRate` accepts and returns
null when there are none. Nothing else repeats either check. Names are the
builder's to refine; the single place is not.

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

- **`ProductPerformanceService`**, its own service in
  `packages/api/src/services/ProductPerformanceService/`, not a method on
  `PnlService`: features get targeted services. It loads visits per machine
  and the cost basis the same way `PnlService.sheet` does, runs
  `buildPeriodPnl` per machine, and rolls the interval rows up by product.
- `buildPeriodPnl` and `coverageOf` move up to `services/` (logic several
  services share, per CLAUDE.md), so both services price intervals the same
  way and the totals can't drift. Small loaders (cost basis, machine and
  location names) are private copies in each service.
- `range.from` optional (all time), and an optional `machineIds`. Without it,
  the machines are every machine with a visit in range, deleted ones included,
  like `sheet`. A machine id from another org is ignored (org scoping).
- The roll-up (step 5), the rate rule (step 6) and the pack rule (step 8) are
  pure functions in the service folder, tested directly with fakes.
- **tRPC:** a `productPerformance` router with a `byProduct` query. No OpenAPI
  route yet (no shipped client needs it).
- **Web:** `screens/product-performance/`, nav entry "Performance" after
  Dashboard.

## Tests that prove it

- For a seeded month, the report's totals equal `sheet` totals (units,
  revenue, COGS). This is the anti-goal as a test.
- Unknown intervals add nothing and are counted in coverage.
- A negative interval nets against the next one.
- Revenue uses the opening visit's price after a price change.
- `countsTowardRate`: carrying with 7 days counts; 6 days doesn't; not
  carrying with 30 days doesn't.
- Rate: each worked example in section 6 is a test with the same numbers
  (Reese's 26 units at 0.76 a day; Coke two slots 2.7; two machines 2; moved
  1.14, and too new at 6 days; last 30 days unchanged for machine A).
- All time: first visits are unmeasured.
- Pack rule: the fastest flavor sets the box count.
- Machine filter: two machines selling the same product give the right units
  and rate for each alone and for both together.
- Org scoping on the query.

## Decided

- Name: "product performance", not "sales". "Sales" is kept for real
  transaction data (e.g. from card readers) ingested later; this feature works
  out units sold from counts (Jeremy, 2026-12-16).
- Its own service, not part of `PnlService` (Jeremy, 2026-12-16).
- Machine filter: in (Jeremy, 2026-12-16).
- "Stocked but not selling": out for now (Jeremy, 2026-12-16).
- Minimum known days: 7 before a machine's rate counts (Jeremy, 2026-12-16).
- Pack rule: boxes per 30 days set by the fastest flavor (Jeremy, 2026-12-16).
- A machine's pace counts toward the rate only if it still carries the product
  and has at least 7 known days; its sales always count in units and revenue
  (Jeremy, 2026-12-16).

## Left to the builder

Server vs. client derivation of the panels; how custom dates are picked; empty
and loading states; whether the table shows all products or the top N with
"Show all".
