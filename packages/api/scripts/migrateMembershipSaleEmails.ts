/**
 * Sets `wantsSaleEmails` to false on every membership saved before the field
 * became required. Reads already treat a missing field as false, so this can
 * run before or after a deploy.
 *
 * Run: MONGODB_URI=... bun scripts/migrateMembershipSaleEmails.ts
 * Idempotent: only touches documents that still lack the field.
 */
import mongoose from "mongoose";

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("Set MONGODB_URI");
  process.exit(1);
}

await mongoose.connect(uri);
const memberships = mongoose.connection.db!.collection("organizationmemberships");

const result = await memberships.updateMany(
  { wantsSaleEmails: { $exists: false } },
  { $set: { wantsSaleEmails: false } },
);
console.log(`backfilled ${result.modifiedCount} membership(s)`);

await mongoose.disconnect();
