# Log Purchase — barcode flow

Followed from the barcode's point of view: every path ends with the scanned
code attached to exactly one record, and all of them rejoin the same "add a
line" flow.

Code: [`BarcodeResolverServiceImpl`](../../packages/api/src/services/BarcodeResolverService/BarcodeResolverServiceImpl.ts)
· [`BarcodeNotFoundPanel`](../../packages/web/src/screens/purchases/BarcodeNotFoundPanel.tsx)
· [`ProductServiceImpl`](../../packages/api/src/services/ProductService/ProductServiceImpl.ts)
· [`PackServiceImpl`](../../packages/api/src/services/PackService/PackServiceImpl.ts)

```mermaid
flowchart TD
    scan(["Scan barcode"])
    scan -->|"barcodes.resolve({ code })"| known{"Do we already<br/>know this code?"}

    known -->|"yes"| line(["Add the line to the purchase"])
    known -->|"no"| choice{"Add the code to an existing<br/>record, or create a new one?"}

    choice -->|"add to existing product"| attach["products.attachBarcode<br/>appends to barcodes[]"]
    choice -->|"add to existing case"| attachPack["packs.attachBarcode<br/>appends to barcodes[]"]
    choice -->|"create new"| kind{"A unit, or a case?"}

    kind -->|"unit"| newUnit["products.create<br/>barcodes = [scanned code]"]

    kind -->|"case"| inside{"What's inside the case?"}
    inside -->|"an existing unit product"| mkPack
    inside -->|"a new unit product"| newInner["products.create<br/>barcodes = [its own unit barcode],<br/><i>or [] — optional</i>"]
    newInner --> mkPack

    mkPack["packs.create<br/>barcodes = [scanned code]<br/>contents = [{ productId, units }]"]

    attach -->|"code now resolves"| line
    attachPack -->|"code now resolves"| line
    newUnit -->|"code now resolves"| line
    mkPack -->|"code now resolves"| line
```

## How a code resolves

`barcodes.resolve` normalizes the scan to GTIN-14 and tries what we already
know before asking anyone else:

1. own product barcodes — `ProductRepository.findByBarcode` matches any code in
   a product's `barcodes[]`;
2. own pack barcodes — `PackRepository.findByBarcode`;
3. the outside catalog — a `candidate`, offered as a prefilled new product;
4. otherwise `unknown`.

## Where the scanned code ends up

The branches differ only in **which record owns the scanned code** — that is
the whole decision:

| Branch | Owner of the scanned code | Next scan resolves as |
|---|---|---|
| already known | an existing product or pack | `product` / `pack` |
| add to existing product | joins that product's `barcodes[]` | `product` |
| add to existing case | joins that pack's `barcodes[]` | `pack` |
| create new → unit | the new product's `barcodes[]` | `product` |
| create new → case | the pack's `barcodes[]` | `pack` |

A product can carry several unit codes (different packaging, multipack
singles, regional codes). Attaching appends on the server with `$addToSet`, so
the product's other codes are never lost, and attaching a code it already has
does nothing.

## The case branch has two different codes

This is the easy one to get wrong. In the case branch the scanned code is the
**case** code and belongs to the pack. The inner unit product's barcode is a
*different* code — the one printed on the single item — and it is optional,
because you usually have the case in your hands and not the item.

- Scanned case code → `pack.barcodes[]`, always.
- Inner product's own unit barcode → `product.barcodes[]`, only if you happen to
  have it.
- Leave it out and nothing breaks: the next time you scan an actual item, that
  code resolves as `unknown` and the *add to existing* branch attaches it to
  this same product.

A code can only ever be owned once per org. Products and packs both reject a
code already on another product **or** used as a pack's case code, so the same
digits can never mean both a can and a case.

## Why "add to existing" matters

Products imported from a CSV arrive with no barcodes, as do inner unit
products created without their unit barcode. Without this branch, the first scan of
such an item forces a duplicate product — one holding the barcode, one holding
the history. The branch is what lets a scan *enrich* the catalog instead of
forking it.
