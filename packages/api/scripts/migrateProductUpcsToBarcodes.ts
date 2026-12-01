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
 * Run: MONGODB_URI=... bun scripts/migrateProductUpcsToBarcodes.ts [--drop-upc]
 * Idempotent: `$addToSet` can't add a code twice, and the unset only matches
 * documents that still carry `upc`.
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
  .find({ upc: { $exists: true } }, { projection: { orgId: 1, name: 1, upc: 1 } })
  .toArray();

let copied = 0;
let dropped = 0;
let empty = 0;
const invalid: string[] = [];
const onPacks: string[] = [];

for (const doc of withUpc) {
  const raw = typeof doc.upc === "string" ? doc.upc.trim() : "";
  if (raw === "") {
    empty += 1;
    if (shouldDropUpc) {
      const result = await products.updateOne({ _id: doc._id }, { $unset: { upc: "" } });
      dropped += result.modifiedCount;
    }
    continue;
  }

  const gtin14 = normalizeGtin(raw)?.gtin14;
  if (!gtin14) {
    // Left in place, upc and all, for a person to fix.
    invalid.push(`${doc.name} (${doc._id}): ${raw}`);
    continue;
  }
  const pack = await packs.findOne({ orgId: doc.orgId, barcodes: gtin14, deletedAt: null });
  if (pack) {
    onPacks.push(`${doc.name} (${doc._id}): ${gtin14} is also on pack "${pack.name}"`);
  }

  const added = await products.updateOne({ _id: doc._id }, { $addToSet: { barcodes: gtin14 } });
  copied += added.modifiedCount;
  if (shouldDropUpc) {
    const result = await products.updateOne(
      { _id: doc._id, barcodes: gtin14 },
      { $unset: { upc: "" } },
    );
    dropped += result.modifiedCount;
  }
}

// Products that never had a upc still need the field, so every document reads
// the same way in the shell as it does through the repository.
const filled = await products.updateMany(
  { barcodes: { $exists: false } },
  { $set: { barcodes: [] } },
);

console.log(`products with a upc field: ${withUpc.length} (${empty} empty)`);
console.log(`copied ${copied} upc(s) into barcodes`);
console.log(`gave ${filled.modifiedCount} product(s) an empty barcodes list`);
console.log(shouldDropUpc ? `dropped upc from ${dropped} product(s)` : "kept upc (pass --drop-upc after the deploy)");
if (invalid.length > 0) {
  console.log(`\n${invalid.length} upc(s) aren't valid barcodes; left as they are:`);
  for (const line of invalid) {
    console.log(`  ${line}`);
  }
}
if (onPacks.length > 0) {
  console.log(`\n${onPacks.length} code(s) are on a product and a pack; copied, fix by hand:`);
  for (const line of onPacks) {
    console.log(`  ${line}`);
  }
}

await mongoose.disconnect();
