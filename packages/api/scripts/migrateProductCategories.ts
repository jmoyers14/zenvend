/**
 * Free-text Product.category becomes a reference to a managed Category.
 *
 * Takes one business's approved mapping (see migrateProductCategories/plan.ts
 * for its shape): the target categories with their groups, old name → new
 * name, and per-product overrides. Creates, renames or regroups the
 * categories, sets every product's categoryId (soft-deleted products
 * included, since history still reads them), then removes categories that
 * aren't on the list, such as ones a save created before the migration ran.
 *
 * Dry run by default: prints every change and writes nothing. Refuses to
 * apply while any product is unmapped or the mapping names a category it
 * doesn't list. Run it after the deploy: until then the old API writes only
 * the free-text field. The free-text field is left in place.
 *
 * Run: MONGODB_URI=... bun scripts/migrateProductCategories.ts <mapping.json> [--apply]
 * Idempotent: a product whose category is on the list keeps it unless the
 * mapping names it by id.
 */
import { readFileSync } from "node:fs";
import mongoose from "mongoose";
import {
  buildCategoryPlan,
  categoryKeyFor,
  type CategoryMapping,
  type ExistingCategory,
  type ProductRow,
} from "./migrateProductCategories/plan.ts";

const uri = process.env.MONGODB_URI;
const mappingPath = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
if (!uri || !mappingPath) {
  console.error("Usage: MONGODB_URI=... bun scripts/migrateProductCategories.ts <mapping.json> [--apply]");
  process.exit(1);
}
const shouldApply = process.argv.includes("--apply");
const mapping = JSON.parse(readFileSync(mappingPath, "utf8")) as CategoryMapping;
const { orgId } = mapping;

await mongoose.connect(uri);
const db = mongoose.connection.db!;
const categories = db.collection("categories");
const products = db.collection("products");

const categoryDocs = await categories.find({ orgId }).toArray();
const existing: ExistingCategory[] = categoryDocs.map((doc) => ({
  id: doc._id.toHexString(),
  name: doc.name,
  group: doc.group,
}));
const productDocs = await products
  .find({ orgId }, { projection: { name: 1, category: 1, categoryId: 1 } })
  .sort({ name: 1 })
  .toArray();
const productRows: ProductRow[] = productDocs.map((doc) => ({
  id: doc._id.toHexString(),
  name: doc.name,
  legacyCategory: typeof doc.category === "string" ? doc.category : null,
  categoryId: doc.categoryId ? doc.categoryId.toHexString() : null,
}));

const plan = buildCategoryPlan(mapping, existing, productRows);

console.log(`${shouldApply ? "APPLYING" : "DRY RUN"} for ${orgId}: ${productRows.length} product(s)\n`);
console.log(
  `Categories (${plan.categoryChanges.length} change(s), ${plan.categoryRemovals.length} removal(s)):`,
);
for (const change of plan.categoryChanges) {
  console.log(
    change.previous === null
      ? `  + ${change.name} [${change.group}]`
      : `  ~ ${change.previous.name} [${change.previous.group}] -> ${change.name} [${change.group}]`,
  );
}
for (const removal of plan.categoryRemovals) {
  console.log(`  - ${removal.name} [${removal.group}]`);
}
console.log(`\nProducts (${plan.productMoves.length} move(s), ${plan.unchangedCount} unchanged):`);
for (const move of plan.productMoves) {
  console.log(`  ${move.productName} (${move.productId}): "${move.from}" -> "${move.to}"`);
}

if (plan.problems.length > 0) {
  console.log(`\n${plan.problems.length} problem(s); nothing written:`);
  for (const problem of plan.problems) {
    console.log(`  ${problem}`);
  }
  await mongoose.disconnect();
  process.exit(1);
}
if (!shouldApply) {
  console.log("\nNothing written. Re-run with --apply to write these changes.");
  await mongoose.disconnect();
  process.exit(0);
}

const now = new Date();
const categoryIdByKey = new Map(existing.map((category) => [categoryKeyFor(category.name), category.id]));
for (const change of plan.categoryChanges) {
  // Keyed like CategoryRepositoryImpl's upsert, so the unique index on
  // {orgId, nameKey} holds whichever writes a name first.
  const doc = await categories.findOneAndUpdate(
    { orgId, nameKey: categoryKeyFor(change.name) },
    {
      $setOnInsert: { createdAt: now },
      $set: { name: change.name, group: change.group, updatedAt: now },
    },
    { upsert: true, returnDocument: "after" },
  );
  categoryIdByKey.set(categoryKeyFor(change.name), doc!._id.toHexString());
}

let moved = 0;
for (const move of plan.productMoves) {
  const categoryId = categoryIdByKey.get(categoryKeyFor(move.to))!;
  const result = await products.updateOne(
    { _id: new mongoose.Types.ObjectId(move.productId), orgId },
    // updatedAt so phones pulling changes since their last sync see the new name.
    { $set: { categoryId: new mongoose.Types.ObjectId(categoryId), updatedAt: now } },
  );
  moved += result.modifiedCount;
}

let removed = 0;
for (const removal of plan.categoryRemovals) {
  const categoryId = new mongoose.Types.ObjectId(removal.id);
  // A product saved onto it since the plan was built keeps it alive.
  const productCount = await products.countDocuments({ orgId, categoryId });
  if (productCount > 0) {
    console.log(`  Kept ${removal.name}: ${productCount} product(s) still use it. Re-run to move them.`);
    continue;
  }
  const result = await categories.deleteOne({ _id: categoryId, orgId });
  removed += result.deletedCount;
}
console.log(
  `\nWrote ${plan.categoryChanges.length} categor(ies), moved ${moved} product(s), removed ${removed} categor(ies).`,
);

await mongoose.disconnect();
