# Visit save: worked payloads

What a client sends to save a visit, what the server checks, and what ends up
stored: the visit, and (when the layout changed) the next planogram version.

Read `visit-layout-changes.md` for the verbs and `visit-calculations.md` for
what the sales math does with the stored lines. This doc is only the save.

## Two lists, one save

A visit submission carries two lists side by side, both built by the client
from what the operator did:

- **`lines`**: what happened to the stock. One line per product per slot:
  `remaining` (counted before anything was touched), `removed` +
  `removedReason`, `added`, `priceCents`.
- **`layoutChanges`**: what the slots look like afterwards, as ordered edits to
  the current planogram: `remove`, `add`, `move`, `set-price`.

They are separate because the lines can't say everything: `remaining: 0`
doesn't say whether a product sold out and stays or was taken out. See "Why
the changes aren't worked out from the lines" after the examples.

```mermaid
flowchart TD
    Sub["POST /api/v1/visits<br/>lines + layoutChanges + planogramId"]
    Lines["validate lines<br/>(reason required when removed > 0)"]
    Any{"any layoutChanges?"}
    Check["layoutChangeLineMismatch<br/>changes agree with lines?"]
    Apply["slotsAfterChanges<br/>current planogram's slots, in order"]
    Plan["planograms.create<br/>effectiveFrom = countedAt"]
    Visit["visits.create<br/>the validated lines"]
    Undo["planograms.softDelete"]

    Sub --> Lines --> Any
    Any -->|"no"| Visit
    Any -->|"yes"| Check
    Check -->|"mismatch: 400"| Reject["nothing saved"]
    Check -->|"ok"| Apply
    Apply -->|"violation: 400"| Reject
    Apply -->|"slots"| Plan --> Visit
    Visit -->|"visit fails"| Undo
```

**The change list is not stored.** The visit keeps its lines; the change shows
up as the difference between two planogram versions. The visit's
`planogramId` is the version it was *started from*, kept as provenance.

**The planogram is guarded.** Layout changes apply only to the planogram the
visit was started from. If another version became current since, the save is
a 409 ("The planogram changed after this visit was started").

## The machine in every example

Current planogram **P1**, effective 2026-11-24. B2 exists on the machine but
has nothing assigned. Product ids are shortened to names; real ones are
ObjectIds.

| Slot | Product | Price |
|---|---|---|
| A1 | cheetos | $1.50 |
| A2 | doritos (front) | $1.50 |
| A2 | funyuns (behind) | $1.50 |
| B1 | coke | $1.50 |
| B2 | — | — |

Every payload below also carries `machineId`, `locationId`,
`planogramId: "P1"`, `countedAt: "2026-12-01T17:20:00Z"` and a
`clientRequestId`; they're left out to keep the examples short. Only the lines
that matter are shown; a real visit has a line for every product it counted.

---

## 1. Top up: no layout change

Cheetos counted 4, loaded 6.

```json
{
  "lines": [
    { "slotCode": "A1", "productId": "cheetos", "remaining": 4, "added": 6, "removed": 0, "removedReason": null, "priceCents": 150 }
  ],
  "layoutChanges": []
}
```

- **Planogram:** none written. P1 stays current.
- **Stored visit:** the line as sent, plus `recordedByUserId` from the session.

## 2. Sold out, stays: no layout change

Doritos counted 0, and stays a Doritos spot. Loading it or not makes no
difference to the planogram.

```json
{
  "lines": [
    { "slotCode": "A2", "productId": "doritos", "remaining": 0, "added": 5, "removed": 0, "removedReason": null, "priceCents": 150 }
  ],
  "layoutChanges": []
}
```

- **Planogram:** none written. "Sold out is not removed."

## 3. Sold out, taken out

Doritos counted 0, and the operator takes it out of A2. Funyuns stay.

```json
{
  "lines": [
    { "slotCode": "A2", "productId": "doritos", "remaining": 0, "added": 0, "removed": 0, "removedReason": null, "priceCents": 150 },
    { "slotCode": "A2", "productId": "funyuns", "remaining": 3, "added": 4, "removed": 0, "removedReason": null, "priceCents": 150 }
  ],
  "layoutChanges": [
    { "kind": "remove", "slotCode": "A2", "productId": "doritos" }
  ]
}
```

- **Check:** the outgoing line exists, loads nothing, and removes everything
  counted (0 of 0). With nothing counted, no reason is needed.
- **Planogram P2**, effective 2026-12-01 17:20:

  | Slot | Product | Price |
  |---|---|---|
  | A1 | cheetos | $1.50 |
  | A2 | funyuns | $1.50 |
  | B1 | coke | $1.50 |

- **Stored visit:** both lines. The Doritos `remaining: 0` line closes its last
  sales period, so every unit since the previous visit counts as sold.

The server has always accepted this. As of 2026-12-01 the web Restock screen
had no way to send it (card "Restock: a product counted at 0 can't be taken
out of its slot").

## 4. Taken out with stock left

3 Cheetos left, sent back to the van.

```json
{
  "lines": [
    { "slotCode": "A1", "productId": "cheetos", "remaining": 3, "added": 0, "removed": 3, "removedReason": "destocked", "priceCents": 150 }
  ],
  "layoutChanges": [
    { "kind": "remove", "slotCode": "A1", "productId": "cheetos" }
  ]
}
```

- **Planogram P2:** A1 has no entry. The slot is empty.
- `destocked` is returned to stock, not a loss. `expired`, `damaged` and
  `recalled` are written off at cost.

## 5. Replace

Cheetos out (3 back to the van), pretzels in.

```json
{
  "lines": [
    { "slotCode": "A1", "productId": "cheetos", "remaining": 3, "added": 0, "removed": 3, "removedReason": "destocked", "priceCents": 150 },
    { "slotCode": "A1", "productId": "pretzels", "remaining": 0, "added": 10, "removed": 0, "removedReason": null, "priceCents": 150 }
  ],
  "layoutChanges": [
    { "kind": "remove", "slotCode": "A1", "productId": "cheetos" },
    { "kind": "add", "slotCode": "A1", "productId": "pretzels" }
  ]
}
```

- **Check:** the added product needs a line.
- **Planogram P2:** A1 is pretzels at $1.50. An `add` takes the slot's price
  from P1, with the placeholder par of 10.

## 6. Move to an empty slot

Coke moves from B1 to B2: 4 moved plus 6 new.

```json
{
  "lines": [
    { "slotCode": "B1", "productId": "coke", "remaining": 4, "added": 0, "removed": 4, "removedReason": "transferred", "priceCents": 150 },
    { "slotCode": "B2", "productId": "coke", "remaining": 0, "added": 10, "removed": 0, "removedReason": null, "priceCents": 150 }
  ],
  "layoutChanges": [
    { "kind": "move", "productId": "coke", "fromSlotCode": "B1", "toSlotCode": "B2" }
  ]
}
```

- **Check:** the source line pulls everything with reason `transferred`, and
  the destination has a line.
- **Planogram P2:** B1 empty, B2 coke. A move takes the destination's P1
  price; B2 had none, so coke keeps its $1.50. A swap is two moves, so each
  product takes the other slot's old price.

## 7. Change a price

A2 goes to $1.75. Price belongs to the slot, so both products in it change.

```json
{
  "lines": [
    { "slotCode": "A2", "productId": "doritos", "remaining": 2, "added": 3, "removed": 0, "removedReason": null, "priceCents": 175 },
    { "slotCode": "A2", "productId": "funyuns", "remaining": 3, "added": 2, "removed": 0, "removedReason": null, "priceCents": 175 }
  ],
  "layoutChanges": [
    { "kind": "set-price", "slotCode": "A2", "priceCents": 175 }
  ]
}
```

- **Planogram P2:** A2's two entries at $1.75. A `set-price` wins over
  any price an add or move would have given.
- **Sales:** units sold since the last visit are valued at that visit's $1.50.
  $1.75 applies from now on (`visit-calculations.md`).

## 8. Rejected: leaves the slot but isn't emptied

Take out Cheetos but pull only 2 of the 3 counted.

```json
{
  "lines": [
    { "slotCode": "A1", "productId": "cheetos", "remaining": 3, "added": 0, "removed": 2, "removedReason": "destocked", "priceCents": 150 }
  ],
  "layoutChanges": [
    { "kind": "remove", "slotCode": "A1", "productId": "cheetos" }
  ]
}
```

- **400:** "Slot A1: product cheetos leaves the slot, so everything counted
  must be removed with a reason". Nothing is saved: no planogram, no visit.

The other mismatches are a change with no line for its product ("has no
count on this visit"), a move whose pull isn't `transferred`, and an outgoing
line that also loads units.

---

## Why the changes aren't worked out from the lines

Most of them could be. Assuming the visit has a line for every product in the
slot:

| Change | From the lines alone? | How |
|---|---|---|
| `add` | Yes | A line for a product the planogram doesn't have in that slot |
| `set-price` | Yes | Lines carry `priceCents` and a slot has one price; a different price means it changed |
| `move` | Mostly | A `transferred` pull plus a line for the same product in another slot. Ambiguous when one product goes to two slots, or "transferred" meant another machine or the van |
| `remove` | **No** | The same line means two different things |

**Remove is the gap.** Compare examples 2 and 3: Doritos' line is
`remaining 0, removed 0` in both, yet one keeps Doritos in A2 and the other
takes it out. Pulls have the same problem. On Nov 5, Green Horizons E6 had its
expired Kars pulled and was left empty but still a Kars slot; a line saying
`remaining 1, removed 1, expired` could equally mean "gone for good". Only the
operator knows, so the client has to say it.

### Inferring them would look like this (hypothetical)

```typescript
// Not in the codebase: what deriving changes from lines would need.
const inferredChanges = (lines: VisitLine[], current: Planogram): LayoutChange[] => {
  const changes: LayoutChange[] = [];
  for (const line of lines) {
    const isInPlanogram = current.slots.some(
      (slot) => slot.slotCode === line.slotCode && slot.productId === line.productId,
    );
    if (!isInPlanogram) {
      changes.push({ kind: "add", slotCode: line.slotCode, productId: line.productId });
    }
    // set-price: compare line.priceCents with the slot's price (works).
    // move: pair a "transferred" pull with a line for the same product
    //       elsewhere (works until one product goes to two slots).
    const isEmptied = line.removed === line.remaining;
    if (isEmptied) {
      // Sold out and still assigned, or taken out? The line can't tell.
    }
  }
  return changes;
};
```

It also only works when every visit has a line for every product. Today a
visit may skip slots, and a missing line means "not counted", not "removed".

### What the code does instead

**The client states each change** as it turns Restock actions into lines
(`packages/web/src/screens/visits/visitSubmission.ts`, abridged). Each action
produces its line and, when the slot changes, the matching change:

```typescript
if (action.kind === "added") {          // Add stock / Nothing changed: stays
  lines.push({ slotCode, productId, remaining, added, removed, removedReason, priceCents });
  continue;                             // no layout change
}
if (action.kind === "moved") {          // Move or Swap
  lines.push(departingLine(row, count, { reason: "transferred", priceCents }));
  moveChanges.push({ kind: "move", productId, fromSlotCode: slotCode, toSlotCode: action.toSlotCode });
  continue;
}
lines.push(departingLine(row, count, { reason: action.reason, priceCents }));   // Pull, take it out
removeChanges.push({ kind: "remove", slotCode, productId });

for (const arrival of restock.arrivals) {
  lines.push(arrivalLine);
  if (arrival.fromSlotCode === null) {  // new product, not the far end of a move
    newStockChanges.push({ kind: "add", slotCode: arrival.slotCode, productId: arrival.productId });
  }
}
// set-price changes come from the slot prices typed in Restock (buildPriceChanges).
```

**The server checks the two lists agree**
(`layoutChangeLineMismatch` in `packages/domain/src/machines/layoutChanges.ts`,
abridged). It doesn't infer anything; it rejects a change the lines
contradict:

```typescript
for (const change of changes) {
  if (isSetPriceChange(change)) continue;
  if (isAddChange(change)) {
    if (!lineBySlotProduct.has(slotProductKey(change))) return { kind: "missing-line", ... };
    continue;
  }
  // remove or move: the outgoing product's line
  const departing = lineBySlotProduct.get(slotProductKey({ slotCode, productId }));
  if (!departing) return { kind: "missing-line", ... };
  const isSoldOut = departing.remaining === 0;
  if (departing.removed !== departing.remaining) return { kind: "not-fully-removed", ... };
  if (!isSoldOut && departing.removedReason === null) return { kind: "not-fully-removed", ... };
  if (!isSoldOut && isMoveChange(change) && departing.removedReason !== "transferred") {
    return { kind: "move-not-transferred", ... };
  }
  if (departing.added !== 0) return { kind: "added-on-outgoing", ... };
  if (isMoveChange(change) && !lineBySlotProduct.has(/* destination */)) return { kind: "missing-line", ... };
}
```

So the lines say what happened to the stock, the changes say what the slots
look like afterwards, and the overlap between them is what the server checks.

### The simpler shape, if this keeps confusing

Drop `layoutChanges` and add one field per line, for example
`leavesSlot: true`, then infer add, move and set-price on the server. The
payload gets smaller, at a cost:

- Move pairing, swap order and which price a moved product takes become
  server rules nobody states, where today the client states them and the
  server only checks.
- Every visit would need a line for every product, which the API doesn't
  require now.
- The web and the phone both send the current shape, so both would migrate.

Not planned. It would be a design change on its own card. The related
"planograms derived from visits" idea, deferred for the same reason, is under
"Ideas not yet built" in `visit-layout-changes.md`.

## Where the code is

| Step | Code |
|---|---|
| Request shape | `packages/api/src/routers/visits.ts` (`visitLineInput`, `layoutChangeInput`) |
| Client building both lists | `packages/web/src/screens/visits/visitSubmission.ts` |
| Changes agree with lines | `layoutChangeLineMismatch` in `packages/domain/src/machines/layoutChanges.ts` |
| Applying changes to slots | `slotsAfterChanges`, same file |
| Planogram, then visit | `VisitServiceImpl.create` and `planogramAfter` |

## Related

| File | Shows |
|---|---|
| `visit-layout-changes.md` | The verbs, and which lines each change needs |
| `visit-calculations.md` | What the sales math does with the stored lines |
| `phone-sync.md` | How the phone sends the same submission through its outbox |
