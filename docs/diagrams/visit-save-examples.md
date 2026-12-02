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

They are separate because the lines can't say it. `remaining: 0` doesn't say
whether a product sold out and stays or was taken out, and a `transferred`
pull doesn't say where it went. Only the operator knows.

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
