/**
 * One-time migration (2026-11-29): Product.upc (one unit code) becomes
 * Product.barcodes (a list), so attaching a second code stops overwriting
 * the first.
 *
 * Two passes, so the old API keeps resolving codes until the new one is up:
 *   1. default: add each product's normalized upc to `barcodes`, keep `upc`.
 *   2. --drop-upc: also unset `upc` wherever its code is already in
 *      `barcodes`. Run after the deploy; it picks up any upc the old API
 *      wrote in between first.
 *
 * A upc that another live product or pack already claims is NOT copied: it
 * stays in `upc` and is listed, so a person picks the owner before --drop-upc.
 * When two products share a upc both are skipped, whatever order they load in.
 *
 * Run: MONGODB_URI=... bun scripts/migrateProductUpcsToBarcodes.ts [--drop-upc]
 * Idempotent: `$addToSet` can't add a code twice, and only documents that
 * still carry `upc` are visited.
 */
import mongoose from "mongoose";
import { normalizeGtin } from "@zenvend/domain";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("Set MONGODB_URI");
  process.exit(1);
}
const shouldDropUpc = process.argv.includes("--drop-upc");

await mongoose.connect(uri);
const db = mongoose.connection.db!;
const products = db.collection("products");
const packs = db.collection("packs");

const withUpc = await products
  .find(
    { upc: { $exists: true } },
    { projection: { orgId: 1, name: 1, upc: 1, barcodes: 1, deletedAt: 1 } },
  )
  .toArray();
const liveWithBarcodes = await products
  .find({ deletedAt: null, barcodes: { $exists: true, $ne: [] } }, { projection: { orgId: 1, name: 1, barcodes: 1 } })
  .toArray();
const livePacks = await packs
  .find({ deletedAt: null }, { projection: { orgId: 1, name: 1, barcodes: 1 } })
  .toArray();

const codeKey = (orgId: unknown, gtin14: string): string => `${String(orgId)}:${gtin14}`;
const upcCodeOf = (doc: { upc?: unknown }): string | null => {
  const raw = typeof doc.upc === "string" ? doc.upc.trim() : "";
  return raw === "" ? null : (normalizeGtin(raw)?.gtin14 ?? null);
};

// Every live product that holds a code already, or would after this pass.
const productClaims = new Map<string, Map<string, string>>();
const claimCode = (key: string, id: string, name: string) => {
  const claimants = productClaims.get(key) ?? new Map<string, string>();
  claimants.set(id, name);
  productClaims.set(key, claimants);
};
for (const doc of liveWithBarcodes) {
  for (const gtin14 of doc.barcodes as string[]) {
    claimCode(codeKey(doc.orgId, gtin14), String(doc._id), doc.name);
  }
}
for (const doc of withUpc) {
  const gtin14 = upcCodeOf(doc);
  if (gtin14 && doc.deletedAt == null) {
    claimCode(codeKey(doc.orgId, gtin14), String(doc._id), doc.name);
  }
}
const packNameByCode = new Map<string, string>();
for (const pack of livePacks) {
  for (const gtin14 of pack.barcodes as string[]) {
    packNameByCode.set(codeKey(pack.orgId, gtin14), pack.name);
  }
}

let copied = 0;
let dropped = 0;
let emptyCount = 0;
const invalid: string[] = [];
const conflicts: string[] = [];

for (const doc of withUpc) {
  const raw = typeof doc.upc === "string" ? doc.upc.trim() : "";
  if (raw === "") {
    emptyCount += 1;
    if (shouldDropUpc) {
      const result = await products.updateOne({ _id: doc._id }, { $unset: { upc: "" } });
      dropped += result.modifiedCount;
    }
    continue;
  }

  const gtin14 = upcCodeOf(doc);
  if (!gtin14) {
    // Left in place, upc and all, for a person to fix.
    invalid.push(`${doc.name} (${doc._id}): ${raw}`);
    continue;
  }

  // A deleted product never blocks a code, so it can't be blocked either.
  if (doc.deletedAt == null) {
    const key = codeKey(doc.orgId, gtin14);
    const packName = packNameByCode.get(key);
    const otherProducts = [...(productClaims.get(key) ?? new Map<string, string>())]
      .filter(([id]) => id !== String(doc._id))
      .map(([, name]) => `"${name}"`);
    const holders = [
      ...(packName ? [`pack "${packName}"`] : []),
      ...otherProducts,
    ];
    if (holders.length > 0) {
      conflicts.push(`${doc.name} (${doc._id}): ${gtin14} is also on ${holders.join(", ")}`);
      continue;
    }
  }

  const wasMissing = !Array.isArray(doc.barcodes) || !doc.barcodes.includes(gtin14);
  await products.updateOne(
    { _id: doc._id },
    { $addToSet: { barcodes: gtin14 }, ...(shouldDropUpc ? { $unset: { upc: "" } } : {}) },
  );
  copied += wasMissing ? 1 : 0;
  dropped += shouldDropUpc ? 1 : 0;
}

// Products that never had a upc still need the field, so every document reads
// the same way in the shell as it does through the repository.
const filled = await products.updateMany(
  { barcodes: { $exists: false } },
  { $set: { barcodes: [] } },
);

console.log(`products with a upc field: ${withUpc.length} (${emptyCount} empty)`);
console.log(`copied ${copied} upc(s) into barcodes`);
console.log(`gave ${filled.modifiedCount} product(s) an empty barcodes list`);
console.log(shouldDropUpc ? `dropped upc from ${dropped} product(s)` : "kept upc (pass --drop-upc after the deploy)");
if (invalid.length > 0) {
  console.log(`\n${invalid.length} upc(s) aren't valid barcodes; left as they are:`);
  for (const line of invalid) {
    console.log(`  ${line}`);
  }
}
if (conflicts.length > 0) {
  console.log(
    `\n${conflicts.length} upc(s) are claimed by another product or pack; NOT copied, upc kept. Pick one owner, then re-run:`,
  );
  for (const line of conflicts) {
    console.log(`  ${line}`);
  }
}

await mongoose.disconnect();
