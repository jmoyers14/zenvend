/**
 * Saves the failed Seed Live sales that can be read after a parser fix, and marks
 * them resolved. The rest stay as they are, and nobody is emailed.
 *
 *   MONGODB_URI=... bun scripts/retryFailedSales.ts <orgId> [--allow-remote] [--apply]
 *
 * Dry run unless --apply. Without MONGODB_URI, Bun reads it from packages/worker/.env.
 */
import { parseArgs } from "node:util";
import { container } from "../src/container.ts";
import { FailedSaleRetrier } from "../src/ingest/seedLive/retry/FailedSaleRetrier.ts";
import { assertWritable, connectForOrg, fail, orgIdFrom } from "./orgDatabase.ts";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "allow-remote": { type: "boolean", default: false },
    apply: { type: "boolean", default: false },
  },
});

const [orgIdArgument, ...extra] = positionals;
const orgId = orgIdFrom(orgIdArgument);
if (extra.length > 0) {
  fail("pass only one org id");
}

const database = await connectForOrg(orgId);
const retrier = container.resolve(FailedSaleRetrier);
const retryable = await retrier.preview(orgId);

console.log(`\nreadable now      ${retryable.readable.length}`);
for (const { sale } of retryable.readable) {
  console.log(`  ${sale.transactionId}  sold ${sale.soldAt}`);
}
console.log(`still unreadable  ${retryable.unreadableReasons.length}`);
for (const reason of new Set(retryable.unreadableReasons)) {
  console.log(`  ${reason}  ${retryable.unreadableReasons.filter((other) => other === reason).length}`);
}

if (!options.apply) {
  console.log("\nDry run: nothing written. Pass --apply to save the readable ones.");
  process.exit(0);
}
assertWritable(database, { isRemoteAllowed: options["allow-remote"] });

const { addedCount } = await retrier.save(orgId, retryable);
console.log(`\nResolved ${retryable.readable.length}, adding ${addedCount} new ${addedCount === 1 ? "sale" : "sales"}.`);
process.exit(0);
