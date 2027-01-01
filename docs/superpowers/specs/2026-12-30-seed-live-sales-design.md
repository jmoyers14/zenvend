# Seed Live sales import: design

Status: approved by Jeremy, 2026-12-31

## Why

Jeremy and his wife pack for a restock by feel. Zenvend knows what each machine
held after its last visit, but not what has sold since. The card readers do:
Cantaloupe's Seed Live portal lists each sale with its time, price and item
code, cash included.

This is the first of four projects:

1. **This one:** receive sales, and show expected stock and the gap against counts.
2. Pick list: what to bring, from expected stock.
3. Lighter counts, if the gap stays small.
4. Sold-out gaps: how long a slot sat empty.

## The rule everything follows

**Counts say what is in the machine. Reader sales say what has left since.**
They are stored separately and never added together. Comparing them is the point:

- counted sold = left after the previous visit − found at this visit (today's rule)
- reported sold = units Seed Live reported between those two visits
- gap = counted sold − reported sold

A positive gap means units left without a reported sale: theft, a miscount, or
sales the reader didn't report.

## Goals

- Each sale reaches Zenvend without anyone exporting a report, and is saved once.
- A reader is linked to a machine, and its item codes to that machine's slots.
- The machine page shows expected stock per slot since the last visit.
- Each visit shows the gap per slot.
- Sales that can't be matched are kept and visible.

## Non-goals

- No change to visits, P&L, product performance or inventory value.
- No pick list, sold-out report or change to how counting works.
- No iOS screen and no MCP tool.
- No Nayax, no DEX files, and no plugin system for sources.
- No fee, payout or refund accounting.

## Anti-goals

- **Never store card data.** Card numbers (even masked) and card ids are dropped
  while parsing. They never reach the database, logs or error reports.
- **Never present a guess as a sale.** An unmatched code, a wrong price or missing
  coverage is shown as such.
- **Never read silence as zero sales.** A reader that has stopped reporting looks
  the same as a slow machine, so the page always shows when the last sale arrived.

## What we know about Seed Live

Seen in the portal on 2026-12-30:

- Reports > Report Register can send a report by **HTTP POST** to a URL, with a
  username and password. It has a Test Transport button and an email address for
  delivery errors.
- **Single Transaction Data Export(CSV) with UTC** has batch type "Single
  Transaction". Its sample is one cash sale, with no header row:

  ```
  "VJ300320551",23466047620,"C","",1.50,"0140($1.50)",1.0,"12/30/2026","19:33:49",
  ```

  In order: device serial, transaction number, type code, masked card number,
  total, items, quantity, UTC date, UTC time, and an empty last column (probably
  the card id). The portal shows the same sale at 11:33 AM Pacific.
- Type codes seen: `C` cash, `R` card.
- A card surcharge appears as an extra item:
  `0005($3.50), Two-Tier Pricing($0.10)`. Seed Live counts that sale as 1 item.
- Seed Live warns that columns may be added to a report at any time.
- Three devices show sales. The earliest is 2026-12-29.

| Device | Machine | Codes seen |
|---|---|---|
| VJ300320461 | Kisco - Combo - Break Room | `0110` `0112` `0113` `0139`: slot and price all match |
| VJ300320551 | Kisco - Combo - Residents | `0140` `0141` `0146`: slot and price all match |
| VK100226336 | Foundation Building Materials - Drink | `0003` at $1.50 and `0005` at $3.50: slots 3 and 5 are both $2.00 |

Not known yet (see Rollout):

- whether sales are sent as they happen
- whether the body of a real sale is the bare CSV, and its content type
- which `reason` values and file names real deliveries have
- whether a failed delivery is retried, and how many failures disable a transport
- how one sale of several products looks

## Approaches

**A. Seed Live pushes to us. Chosen by Jeremy, 2026-12-30.** Uses the worker we
already run. The tradeoff is depending on their delivery.

**B. A cron logs in and pulls reports.** We'd control the timing, but we'd store
Jeremy's Seed Live password and drive a website built for people.

**C. Jeremy exports and uploads a file.** Nothing to maintain, but it's a chore
and only as fresh as the last upload. Kept as the repair path.

## Design

### Receiving a sale

`POST /ingest/seed-live` on `zenvend-worker`, beside `/ingest/clerk`:

1. Check the HTTP Basic login in constant time. Wrong or missing: 401, nothing saved.
2. Reject a body over 1 MB with 413.
3. If the query has `reason=TEST`, reply 200 and save nothing (see "The transport test").
4. Parse the CSV, dropping card fields before anything else sees the row.
5. Upsert each sale by transaction number.
6. Reply 200 only after the save. If the database is down, reply 500.

If the database is down, the login can't be checked, so that is a 500 too, never a 401.

**The URL.** Seed Live appends a file name to the URL it is given, and a `reason` to
the query. Configured with `.../ingest/seed-live`, it posted its test to
`/ingest/seed-live/testTransportFileName?reason=TEST` on 2026-12-31. So the route takes
the bare path or one more segment; anything deeper is a 404. The worker
doesn't log the file name, because we don't know what a real one contains. Cloud Run's
own request log does have it: that log records the full URL of every request, including
the raw `reason`, and worker code can't prevent it. If a real URL ever carries card data,
it needs a Cloud Logging exclusion for this path.

**The transport test.** Seed Live refuses to save a transport unless its test gets a
success reply. The test seen on 2026-12-31 had a 33-byte body, one line with one column,
and no content type that we logged. It sent the login as HTTP Basic on the first request.
A request with `reason=TEST` has its login and size checked like any other, then gets a
200. The log says a test arrived and how big it was, never what it said.

**Other reasons.** We don't know which values real deliveries send, so the worker logs
each delivery's `reason`, cut to 40 characters with anything but letters, spaces, `_` and `-`
replaced by `?`. Any value but exactly `TEST`, or none, is an ordinary delivery.

It doesn't use the `webhookevents` and Cloud Tasks steps that Clerk uses. Those
keep the raw body, which here has card data, and saving a sale is one small write
with no slow work to queue. Jeremy agreed on 2026-12-30.

**A row that can't be parsed** is kept as a failed sale (below), and never fails the
delivery on its own, because Seed Live can disable a transport that keeps failing.
The log gets the reason and column count, never the contents.

**The reply.** Apart from the transport test, the reply depends on whether we can still tell which sale a row is. A failed row
is identifiable exactly when its transaction number is kept, which takes at least nine
columns, a valid device serial, a valid transaction number and a type code of 1 to 10
letters. The type code is required because without it, the number could be a card id.
The report sends single transactions, so one odd sale may be a whole delivery:

- **200** if any row was saved as a sale, or any failed row is identifiable. A
  refund sent on its own is a 200. An empty body is too.
- **422** if there are rows and none meets that. The format has probably changed, and
  a 200 would lose every sale while Seed Live reported success. The 422 should show
  up in its failing transports and trigger its delivery-error email.

If only later columns change, Seed Live gets 200s and won't warn anyone. The same goes
for a one-word column added after the transaction number, which reads as a type code:
each row is kept, with its number intact. The failed
sales count on the machines list is what shows it, so until that ships, check
`FailedSale` by hand during the live test.

Parsing rules:

- Read columns by position. Require the first nine and ignore any after them.
- Split the items text into `code($price)` entries. `Two-Tier Pricing` is the
  surcharge. Every other entry is one unit.
- If the number of units differs from the quantity column, save the sale with the
  issue `quantity-mismatch`.
- Convert money to integer cents without floating-point arithmetic.

### Logins, one per org

Nothing in the worker is tied to one org. Each org has its own login in a
`SalesConnection` collection:

| Field | Notes |
|---|---|
| `orgId` | the Clerk org id, as everywhere else |
| `provider` | `"cantaloupe"` |
| `username` | generated; unique across all orgs |
| `passwordHash` | SHA-256; the password itself is never stored |
| `disabledAt` | null while active |

The worker finds the connection by username and takes the org from it, never from
the data sent. A login can only add sales to its own org. It isn't a Clerk user and
can't sign in or read anything.

A script in `packages/worker/scripts` creates a login for an org and prints the
password once. The password is 32 random bytes (base64url), never chosen by a
person, so a fast hash is safe. If people ever choose these passwords, switch to
Argon2. Hashes are compared in constant time, and an unknown or disabled username
does the same work and gets the same 401.

To replace a password: create a second login, switch Seed Live to it, confirm a sale
arrives, then disable the first. A settings screen waits until a second org needs one.

### Other sources later

Each source gets a translator that turns its format into a `Sale`. Only the
translator knows that format; saving, matching, expected stock and the gap don't.
Another source should need a translator and a way to receive its data. A total, such
as cash collected, isn't a `Sale` and doesn't belong here.

### Failed sales

Jeremy asked on 2026-12-30 that failures be kept and retried, not rebuilt by hand
from a Seed Live report. There are three kinds:

- **Unknown reader or code:** not a failure. The sale is saved, and is picked up
  when the reader is linked or the code is mapped.
- **Unreadable row:** kept in a `FailedSale` collection: `orgId`, `source`, `reason`,
  `cells`, `receivedAt`, `resolvedAt`. After a parser fix, a script retries the
  unresolved ones and stamps `resolvedAt`. The machines list shows how many are waiting.
- **Database down:** nothing can be saved, so the reply is 500 and we rely on Seed
  Live to resend. If the rollout test shows it doesn't, add one fallback: put the
  parsed, card-free sale on a Cloud Tasks queue, which retries until the database
  is back. That fallback must also solve checking the login without the database.
  Clerk's flow wouldn't cover this, because it writes to the database first.

`cells` must never hold card data, even if the columns have moved. The card number
and trailing columns are always dropped. Any other cell is kept only if it matches
what its column should look like; otherwise only its shape is kept ("10 digits").
The items text is kept, with anything resembling a card number removed. The same row
failing again doesn't add a second record.

### The `Sale` collection

| Field | Notes |
|---|---|
| `orgId` | tenant |
| `source` | the provider name used on `Machine.cardReader`: `"cantaloupe"` |
| `transactionId` | string; unique with `orgId` and `source` |
| `deviceId` | the reader's serial |
| `machineId` | nullable; see "Linking a reader" |
| `soldAt` | instant, from the UTC columns |
| `kind` | `"sale"` or `"other"`; set by the translator |
| `sourceTypeCode` | as sent, for troubleshooting only |
| `paymentMethod` | `"cash"`, `"card"`, or null for an unknown code |
| `items[]` | `{ reportedSlotCode, priceCents }`, one per unit |
| `surchargeCents` | default 0 |
| `totalCents` | as sent |
| `issues[]` | e.g. `quantity-mismatch` |
| `createdAt` | when we received it |

Indexes: unique `{orgId, source, transactionId}`, `{orgId, machineId, soldAt}` and
`{orgId, deviceId, machineId}`.

A repeated transaction changes nothing: the first copy wins.

Only `kind: "sale"` counts as units sold. For Cantaloupe that is `C` and `R`. Any
other code is saved as `"other"`, shown as unrecognized, and isn't counted until we
know what it means.

### Linking a reader to a machine

`Machine.cardReader` already stores a provider and device id, and the web machine
form edits it. A card reader, meaning its provider plus device id, can belong to only
one machine in an org at a time.

Linking asks one more thing: **when the reader went on this machine**. It is stored
as `Machine.cardReaderLinkedAt`, separate from `cardReader` so a client that doesn't
know about it can't erase it. If the device id changes any other way,
`cardReaderLinkedAt` becomes the time of that change.

- **Linking** assigns all of that reader's sales from that time on to the machine,
  even if they were on another machine. Earlier sales stay where they are.
- **Moving the date later on the same machine** leaves that reader's sales between the
  old date and the new one unattached: the old date was wrong, so they were never this
  machine's. Jeremy agreed on 2027-01-01.
- **Deleting a machine** leaves all its sales unattached, so they stay visible.
- **A new sale** goes to the reader's machine if `soldAt` is at or after
  `cardReaderLinkedAt`. Otherwise it is saved unattached.

Saving a link and moving its sales are separate writes, so a link is saved as
**unfinished** (`Machine.unfinishedCardReaderLink`) and marked finished once its sales have
moved. One that failed in between shows on the machines list and the machine's edit page,
with a button that finishes it. Linking, changing or removing the reader finishes it first.
It isn't one transaction, because a sale saved while an uncommitted link is in flight could
be missed by both: the worker wouldn't see the link, nor the link the sale.

So moving a reader keeps its old sales on the old machine, and a wrong machine or
date is fixed by linking again with the right one.

### Matching codes to slots

`slotCode` always means the planogram's slot. `reportedSlotCode` is the code the card
reader sent, kept exactly as sent. The slot is worked out on read, so fixing a mapping
also fixes past sales.

1. If the machine has a mapping for that code, use it.
2. Otherwise strip leading zeros and match a slot code: `0112` → `112`.
3. Otherwise the sale is unmatched.

Mappings live in a new `Machine.slotCodeMappings: { reportedSlotCode, slotCode }[]`. It
is separate from `cardReader`, and has its own mutation, so a client that saves a
machine without knowing about mappings can't erase them.

**Price check.** Rule 2 alone would be wrong for FBM: `0005` would match slot 5
and count a $3.50 sale as Dasani. So each matched sale's item price is compared
with the slot's price in the planogram in effect at `soldAt`. If they differ, the
slot shows "Price differs". The sale still counts, because an outdated Zenvend
price is just as likely as a wrong mapping.

### Expected stock

For each slot of a machine with a linked reader, starting from **the latest visit
that counted that slot**. Visits can skip slots, and a skipped slot is not zero.

- left = units after that visit, summed over the slot's products
- sold = counted units with `soldAt` after that visit's `countedAt`
- expected = left − sold

This is per **slot**. In a mixed slot the reader can't say which product sold, so
the row lists the products but shows one number. A negative result is shown, not
clamped, because it means a count, a mapping or a restock is wrong.

A slot whose count is older than the machine's latest visit shows its own date. A
slot never counted shows "Not counted". A linked reader with no sales yet shows
"No sales received yet" and no expected numbers.

A mixed slot is **partly counted** when that visit has no count for a product the
planogram had in the slot at the time. It shows left and sold but no expected number,
names the products without a count, and is listed with the slots that come first.

### The gap

For each slot and each pair of consecutive visits, reported sold covers `soldAt`
after the earlier `countedAt`, up to and including the later one. Counted sold
comes from the existing `diffVisits`, summed over the slot's products.

A product that arrived at the later visit doesn't blank the gap, though `diffVisits`
reports it as unknown (`first-visit`). It counts as arrived when the earlier visit
counted the slot without it and the later visit found 0 before restocking. If units
were found, it may have been missed earlier, so the gap is blank.

The gap is blank, with the reason shown, when:

- the slot wasn't counted at both visits
- any other product in the slot has an unknown counted figure
- the interval starts before the machine's first saved sale ("reader data starts Dec 29")
- the interval starts before `cardReaderLinkedAt`, so a reader swap never looks like theft
- the machine has no reader

Two limits are accepted for now. A skipped count blanks the intervals on both sides
of it; comparing across the skip belongs to the lighter-counts project. An outage
in the middle of an interval can't be detected and shows as a gap, which is why the
last sale time is always on the page.

Sales made during a visit can land on either side of `countedAt`, so a gap of one
that reverses at the next visit is expected noise.

### Screens (web)

**Machine page**, above the visit list:

```
Expected now · since Dec 28 visit
Reader VJ300320461 · last sale Dec 29, 6:04 pm · cash $0.00 · card $12.50

Slot  Product             Left  Sold  Expected
110   Cheetos (2 kinds)     4     1      3
112   Buldak Original       5     2      3
113   Doritos Flamin Hot    3     2      1
139   Snickers              3     1      2
```

- Every slot is listed; slots with sales or a warning come first.
- Cash and card totals make it easy to check against Seed Live.
- Because reader data starts after the Dec 28 visit, this first table also says
  "Sales before Dec 29 are missing".

**A past visit** gets three columns: counted sold, reported sold, gap.

**Machine form:** the reader field with its "on this machine since" date, plus the codes seen from that reader. Each
shows its price, the slot it matches and that slot's price, with a picker to
change the slot.

**Machines list:** a notice when there are unattached sales, naming the reader and
how many, with a link to choose its machine.

### Where the code goes

- `packages/platform`: the `Sale`, `FailedSale` and `SalesConnection` models and their
  repositories, `Machine.slotCodeMappings`,
  `Machine.cardReaderLinkedAt`.
- `packages/worker`: under `src/ingest/seedLive/`, the Cantaloupe translator and save, with
  a folder for each path: `delivery/` (login check and live deliveries), `fileImport/` and
  `retry/`. The route is in `src/routes.ts`, and the create-login, import and retry scripts
  are in `scripts/`.
- `packages/api`: a `SaleService` for matching, expected stock and the gap,
  with tRPC queries. Its doc comment says it covers reported sales only; the P&L's
  units sold come from counts. The linking and mapping mutations belong to `MachineService`.
- Nothing new in `packages/domain`, since only the api needs these rules.

### Repairing a missed delivery

A script in `packages/worker/scripts` imports a file exported from Seed Live and
saves it the same way. Transaction numbers match across reports, so overlap is
harmless. It also loads the sales from before the push was turned on.

It reads the "Transaction Line Item Export" as CSV: a header row, Pacific times, and one
row per item, so a card sale's surcharge is a second row with the same transaction
number. The steps are in `packages/worker/README.md`.

## Testing

- **Parser:** the real sample row; a card row with a surcharge; several items;
  extra columns; a bad row among good ones; a quantity mismatch.
- **Card data:** given a masked card number and card id, neither appears in the
  saved sale or any log call.
- **Failed sales:** a bad row is kept once and succeeds on retry after a fix; shifted
  columns never let a card number or card id into `cells`.
- **Route:** wrong login 401; repeat delivery saves once; database failure 500;
  one bad row 200; a lone refund 200; no identifiable row 422; a file name after the
  path; the transport test 200 with nothing saved.
- **Linking:** earlier sales stay put; linking again corrects a wrong machine or
  date; an old imported sale doesn't attach to the reader's new machine.
- **Orgs:** two orgs' logins, each saving only to its own; a disabled login 401; the
  password never stored or logged.
- **Matching:** zeros stripped; mapping wins; unmatched kept; FBM's `0005` flagged
  on price, then correct once mapped.
- **Expected stock and gap:** the Break Room table above; a mixed slot; a negative
  result; a sale exactly at `countedAt`; an interval before the first sale; a slot
  skipped at the latest visit; a product added at the later visit; a reader swap.
- **Unchanged:** P&L and inventory value give the same results with and without
  sales in the database.

Test rows use invented card numbers and ids.

## Rollout

1. Ship the receiver. Jeremy runs the create-login script and enters the login in
   Seed Live.
2. Use Test Transport, then one real sale, to settle the unknowns above. Until the
   format is confirmed, the worker logs only content type, size, column
   counts and the masked `reason`.
3. Register the report. Check a day of totals per device against Seed Live.
4. Ship linking, expected stock and the gap. Link the three readers, map FBM's
   codes at the machine, and import the earlier sales.
5. Compare for a few weeks before deciding anything about lighter counts.

If step 2 shows that pushes don't work or leave out cash, stop and return to the
approaches.

## Left to the builder

- Component structure, styling and exact wording, within `docs/design-system.md`.
- Query shapes and how many PRs. The receiver should be its own PR, because
  step 2 depends on it.
