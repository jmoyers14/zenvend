# Data model

Every persisted collection, from the Mongoose schemas in
`packages/platform/src/data-access/models/`. Read from `main` at 0.18.1.

## Overview: collections and references

A line is drawn wherever one document holds another's id.
`(embedded)` means the id sits inside a subdocument array, not on the
top-level document.

```mermaid
erDiagram
    Location ||--o{ Machine : "Machine.locationId"
    MachineTemplate |o--o{ Machine : "Machine.templateId (lineage)"
    Machine ||--o{ Planogram : "Planogram.machineId"
    Machine ||--o{ Visit : "Visit.machineId"
    Location ||--o{ Visit : "Visit.locationId (snapshot)"
    Planogram |o--o{ Visit : "Visit.planogramId (provenance)"
    Product }o--o{ Planogram : "slots[].productId (embedded)"
    Product }o--o{ Visit : "lines[].productId (embedded)"
    Product }o--o{ Purchase : "lines[].productId (embedded)"
    Pack }o--o{ Purchase : "lines[].packId (embedded, provenance)"
    Product }o--o{ Pack : "contents[].productId (embedded)"
    Machine |o--o{ Sale : "Sale.machineId (nullable)"
    User ||--o{ Visit : "recordedByUserId = User.authUserId"
    Organization ||--o{ OrganizationMembership : "orgId"
    User ||--o{ OrganizationMembership : "authUserId"
    WebhookEvent ||--o{ Job : "dedupKey = source:sourceEventId"
    Sale ||--o{ Job : "dedupKey = orgId:source:transactionId:authUserId"
```

The four lines from `Organization` or `User` join on Clerk's string ids
(`org_…`, `user_…`), not on `_id`, so `$lookup` against `_id` can't follow
them. The two lines to `Job` are only a naming convention: the job's `dedupKey`
is built from the event's or the sale's key, and no field stores an `_id`. All other lines are real `ObjectId` refs.

Tenancy isn't drawn. Every business collection carries `orgId` as a plain
string equal to `Organization.orgId`, so including it would add a line from
`Organization` to ten boxes. `FailedSale` and `SalesConnection` hold no other
document's id, so they appear only under "Card reader sales". `Job.orgId` is nullable, and `User` and
`WebhookEvent` have no `orgId` at all.

## Catalog: products and packs

```mermaid
erDiagram
    Product {
        ObjectId _id PK
        string orgId "tenant"
        string name
        string_array barcodes "unit GTIN-14s"
        string category
        string taxClass "nullable"
        string imageUrl "nullable"
        number defaultPriceCents "suggestion only"
        boolean active
        boolean tracksExpiration
        date deletedAt "soft delete"
        date createdAt
        date updatedAt
    }
    Pack {
        ObjectId _id PK
        string orgId "tenant"
        string name
        string_array barcodes "case GTIN-14s"
        boolean active
        date deletedAt "soft delete"
        date createdAt
        date updatedAt
    }
    PackContent {
        ObjectId productId FK
        number units
    }
    Pack ||--|{ PackContent : "embeds contents[]"
    PackContent }o--|| Product : "productId"
```

A pack is a way of *buying* products and is never sold. Its `contents[]` tell a
purchase how to split a case into sellable units. `Product` stores no unit
cost: weighted-average cost is computed from purchase lines at read time.
`defaultPriceCents` is only a suggestion (the MCP tools show it as one). The
price actually charged lives on each machine's planogram slot.

Barcodes are unique per org across **both** collections: a code can't be one of
a product's `barcodes` and also a pack's case barcode. Both collections have a
non-unique `{orgId, barcodes}` multikey index for lookups; only the services
enforce uniqueness (`ensureBarcodeIsFree`; see the index table below).

## Machines: locations, templates, machines, planograms

```mermaid
erDiagram
    Location {
        ObjectId _id PK
        string orgId "tenant"
        string name
        string notes "nullable"
        boolean active
        date deletedAt "soft delete"
    }
    LocationAddress {
        string line1
        string city
        string state
        string zip
    }
    GeoPoint {
        number lat
        number lng
    }
    LocationContact {
        string name
        string phone
        string email
    }
    Commission {
        string type "none | percent | flat"
        number percentBps "nullable"
        number flatCents "nullable"
        string basis "gross | net | null"
    }
    MachineTemplate {
        ObjectId _id PK
        string orgId "tenant"
        string name "unique per org, service-enforced"
        string kind "snack | drink | combo"
        string make
        string model
        string_grid slots "string[][] shelves of slot codes"
        date deletedAt "soft delete"
    }
    Machine {
        ObjectId _id PK
        string orgId "tenant"
        ObjectId locationId FK "where it is now"
        ObjectId templateId FK "nullable, lineage only"
        string name
        string kind "snack | drink | combo"
        string make
        string model
        string serial
        string tagCode "QR/NFC, unique per org, service-enforced"
        string_grid slots "string[][] own copy of the face"
        date cardReaderLinkedAt "nullable, when the reader went on"
        object unfinishedCardReaderLink "nullable, set until the link's sales are moved"
        boolean active
        date deletedAt "soft delete"
    }
    CardReader {
        string provider "nayax | cantaloupe"
        string deviceId
    }
    SlotCodeMapping {
        string reportedSlotCode "as the reader sends it"
        string slotCode
    }
    Planogram {
        ObjectId _id PK
        string orgId "tenant"
        ObjectId machineId FK
        date effectiveFrom "latest wins"
        date deletedAt "soft delete"
    }
    PlanogramSlot {
        string slotCode
        ObjectId productId FK
        number par "placeholder"
        number priceCents "what is charged"
    }
    Product {
        ObjectId _id PK
    }
    Location ||--|| LocationAddress : "embeds address"
    LocationAddress ||--o| GeoPoint : "embeds geo"
    Location ||--|| LocationContact : "embeds contact"
    Location ||--|| Commission : "embeds commission"
    Location ||--o{ Machine : "locationId"
    MachineTemplate |o--o{ Machine : "templateId"
    Machine ||--o| CardReader : "embeds cardReader"
    Machine ||--o{ SlotCodeMapping : "embeds slotCodeMappings[]"
    Machine ||--o{ Planogram : "machineId"
    Planogram ||--|{ PlanogramSlot : "embeds slots[]"
    PlanogramSlot }o--|| Product : "productId"
```

The machine's *face* (`slots: string[][]`, shelves of slot codes) and its
*contents* (planogram `slots[]`) are stored separately. A machine copies its
template's face when it is created and keeps that copy, so editing a template
never changes deployed machines. Planograms are versions: a layout change adds
a new document with a later `effectiveFrom`, and the current planogram is the
one with the latest date. No schema ties a `PlanogramSlot.slotCode` to a code
in `Machine.slots`; only the services check that.

Commission owed to a location isn't stored either. `@zenvend/domain` →
`pnl/pnl.ts` applies `Location.commission` when it builds the P&L.

## Visits

```mermaid
erDiagram
    Visit {
        ObjectId _id PK
        string orgId "tenant"
        ObjectId machineId FK
        ObjectId locationId FK "snapshot from the client"
        ObjectId planogramId FK "nullable, provenance only"
        date countedAt "orders everything"
        string recordedByUserId "Clerk user id, set server-side"
        string notes "nullable"
        string clientRequestId "idempotency key"
        date deletedAt "soft delete"
        date createdAt
        date updatedAt
    }
    VisitLine {
        string slotCode
        ObjectId productId FK
        number remaining "before refill, before removal"
        number added
        number removed "default 0"
        string removedReason "expired | damaged | recalled | destocked | transferred"
        number priceCents "snapshot"
        number par "nullable, never in P&L"
        string bestBy "YYYY-MM-DD, nullable"
    }
    Machine {
        ObjectId _id PK
    }
    Location {
        ObjectId _id PK
    }
    Planogram {
        ObjectId _id PK
    }
    Product {
        ObjectId _id PK
    }
    User {
        string authUserId UK
    }
    Visit ||--|{ VisitLine : "embeds lines[]"
    Machine ||--o{ Visit : "machineId"
    Location ||--o{ Visit : "locationId"
    Planogram |o--o{ Visit : "planogramId"
    VisitLine }o--|| Product : "productId"
    User ||--o{ Visit : "recordedByUserId"
```

A visit stores observations only. Sold units, revenue, COGS, profit and stock
levels are all computed at read time from the visits ordered by `countedAt`
(see `visit-calculations.md`). That's why a backdated visit or a late receipt
corrects history without a migration. Visits are append-only: there is no
update path, only create and soft delete, because editing one would silently
change the baseline for the next.

`locationId` and `priceCents` are copies taken at capture time, not lookups,
so moving a machine or repricing a slot doesn't change past visits.

## Purchases

```mermaid
erDiagram
    Purchase {
        ObjectId _id PK
        string orgId "tenant"
        date purchasedAt
        string vendor
        number receiptTotalCents "nullable, reconciliation anchor"
        string notes "nullable"
        string clientRequestId "idempotency key"
        date deletedAt "soft delete"
        date createdAt
        date updatedAt
    }
    PurchaseLine {
        ObjectId productId FK
        number units
        number totalCostCents "line total, not unit cost"
        ObjectId packId FK "nullable, provenance only"
    }
    Product {
        ObjectId _id PK
    }
    Pack {
        ObjectId _id PK
    }
    Purchase ||--|{ PurchaseLine : "embeds lines[]"
    PurchaseLine }o--|| Product : "productId"
    PurchaseLine }o--o| Pack : "packId"
```

Pack lines are expanded into per-product lines before they're stored, so
every line is already in sellable units. `packId` only records where a line
came from; the cost engine reads `units` and `totalCostCents` and never opens
the pack. Lines store the receipt's total rather than a unit cost, because
$14.99 / 30 doesn't divide evenly. `receiptTotalCents` lets reports flag a
purchase whose lines don't add up to the receipt.

## Card reader sales

```mermaid
erDiagram
    Sale {
        ObjectId _id PK
        string orgId "tenant"
        string source "nayax | cantaloupe"
        string transactionId "the provider's id"
        string deviceId "card reader serial"
        ObjectId machineId FK "nullable, unattached sale"
        date soldAt
        string kind "sale | other"
        string sourceTypeCode "as sent, troubleshooting only"
        string paymentMethod "cash | card | null"
        number surchargeCents "default 0"
        number totalCents "as sent"
        string_array issues "quantity-mismatch"
        date createdAt "when received"
    }
    SaleItem {
        string reportedSlotCode "as sent, not a planogram slotCode"
        number priceCents
    }
    FailedSale {
        ObjectId _id PK
        string orgId "tenant"
        string source "nayax | cantaloupe"
        string reason
        string_array cells "card data removed"
        string cellsHash "SHA-256 of cells"
        date receivedAt
        date resolvedAt "nullable"
    }
    SalesConnection {
        ObjectId _id PK
        string orgId "tenant"
        string provider "cantaloupe"
        string username
        string passwordHash "SHA-256"
        date disabledAt "null while active"
        date createdAt
        date updatedAt
    }
    Machine {
        ObjectId _id PK
    }
    Sale ||--o{ SaleItem : "embeds items[], one per unit"
    Machine |o--o{ Sale : "machineId"
```

A `Sale` is what a card reader reported. Visits count what is in the machine,
and the two are never added together. A row that can't be read becomes a
`FailedSale`. Card numbers and card ids are never stored in either.

`Sale.machineId` is the machine its card reader was linked to at `soldAt`
(`Machine.cardReaderLinkedAt`). Which slot a `reportedSlotCode` means is worked
out on read, from `Machine.slotCodeMappings` and then the number itself.

A `SalesConnection` is the login a provider posts with. Its `orgId` decides
whose sales they are; nothing in the posted data does.

## Indexes and uniqueness

| Rule | Enforced by |
|---|---|
| `Organization.orgId` is unique | Unique index |
| `User.authUserId` is unique | Unique index |
| One membership per `(orgId, authUserId)` | Unique index |
| One `WebhookEvent` per `(source, sourceEventId)` | Unique index |
| One `Job` per `(jobType, dedupKey)` | Unique index |
| One `Visit` per `(orgId, clientRequestId)` | Unique index |
| One `Purchase` per `(orgId, clientRequestId)` | Unique index |
| One `Sale` per `(orgId, source, transactionId)` | Unique index |
| One `FailedSale` per `(orgId, source, cellsHash)` | Unique index |
| A card reader (provider plus device id) is on one live `Machine` per org | Unique partial index |
| `SalesConnection.username` is unique across all orgs | Unique index |
| `Machine.tagCode` unique per org | `MachineService` only; `{orgId, tagCode}` index is not unique |
| `MachineTemplate.name` unique per org, case-insensitive | `MachineTemplateService` only; `{orgId, name}` index is not unique |
| Each `Product.barcodes` entry unique per org, and never a pack barcode | `ProductService` only (`ensureBarcodeIsFree`); `{orgId, barcodes}` multikey index is not unique |
| Each `Pack.barcodes` entry unique per org, and never a product barcode | `PackService` only; `{orgId, barcodes}` multikey index is not unique |
| Slot codes unique within a machine or template face | `MachineService` / `MachineTemplateService` (`normalizeSlots`) |

The service-enforced rules skip unique indexes on purpose: a unique index
would also count soft-deleted documents, so deleting a template would use up
its name for good. The cost is a race. Two writes at the same moment can both
pass the service check.
