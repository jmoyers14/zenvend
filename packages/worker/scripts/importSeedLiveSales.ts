/**
 * Saves the sales in a "Transaction Line Item Export" CSV from Seed Live, for
 * ones its deliveries missed. A sale already saved is left alone, unless it has no
 * machine and can get one. Nobody is emailed.
 *
 *   MONGODB_URI=... bun scripts/importSeedLiveSales.ts <orgId> <file.csv> [--allow-remote] [--apply]
 *
 * Dry run unless --apply. Without MONGODB_URI, Bun reads it from packages/worker/.env.
 */
import { parseArgs } from "node:util";
import { container } from "../src/container.ts";
import { type ReaderPreview, SaleImporter } from "../src/ingest/seedLive/fileImport/SaleImporter.ts";
import {
  type ExportedTransaction,
  translateLineItemExport,
  UnexpectedColumnsError,
} from "../src/ingest/seedLive/fileImport/lineItemExport.ts";
import { assertWritable, connectForOrg, fail, orgIdFrom } from "./orgDatabase.ts";

const UNATTACHED_REASONS = {
  "no-reader-linked": "no machine is linked to this reader",
  "sold-before-link": "sold before the reader's link date",
};

const FAILED_SALE_NOTES = {
  "to-keep": " (will be kept as a failed sale)",
  "already-kept": " (already kept as a failed sale)",
  none: "",
};

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "allow-remote": { type: "boolean", default: false },
    apply: { type: "boolean", default: false },
  },
});

const readExport = (csv: string): ExportedTransaction[] => {
  try {
    return translateLineItemExport(csv);
  } catch (error) {
    if (error instanceof UnexpectedColumnsError) {
      return fail(error.message);
    }
    throw error;
  }
};

const printReader = ({ deviceId, newSales, alreadySavedCount, savedToAttachCount, unreadable }: ReaderPreview): void => {
  const unreadableRowCount = unreadable.reduce((sum, { lineNumbers }) => sum + lineNumbers.length, 0);
  const mismatched = newSales.filter(({ sale }) => sale.issues.includes("quantity-mismatch"));

  console.log(`\nreader ${deviceId ?? "unknown"}`);
  console.log(`  sales to add     ${newSales.length}`);
  console.log(`  already saved    ${alreadySavedCount}`);
  if (savedToAttachCount > 0) {
    console.log(`    without a machine, to attach  ${savedToAttachCount}`);
  }
  console.log(`  unreadable rows  ${unreadableRowCount}`);
  for (const { lineNumbers, reason, failedSale } of unreadable) {
    console.log(`    line ${lineNumbers.join(", ")}: ${reason}${FAILED_SALE_NOTES[failedSale]}`);
  }
  if (mismatched.length > 0) {
    console.log(`  to add with a quantity that differs from its items  ${mismatched.length}`);
    for (const { sale } of mismatched) {
      console.log(`    ${sale.transactionId}`);
    }
  }
  const unattached = newSales.flatMap(({ sale, attachment }) =>
    attachment.machineId === null ? [{ sale, reason: attachment.reason }] : [],
  );
  console.log(`  to add without a machine  ${unattached.length}`);
  for (const { sale, reason } of unattached) {
    console.log(`    ${sale.transactionId}  sold ${sale.soldAt}: ${UNATTACHED_REASONS[reason]}`);
  }
};

const [orgIdArgument, path, ...extra] = positionals;
const orgId = orgIdFrom(orgIdArgument);
if (!path || extra.length > 0) {
  fail("pass one CSV file after the org id");
}
const file = Bun.file(path);
if (!(await file.exists())) {
  fail("there is no file at that path");
}
const transactions = readExport(await file.text());

const database = await connectForOrg(orgId);
const importer = container.resolve(SaleImporter);
const readers = await importer.preview(orgId, transactions);
readers.forEach(printReader);

if (!options.apply) {
  console.log("\nDry run: nothing written. Pass --apply to add the sales.");
  process.exit(0);
}
assertWritable(database, { isRemoteAllowed: options["allow-remote"] });

const { addedCount, keptCount, attachedCount } = await importer.save(orgId, transactions);
console.log(`\nAdded ${addedCount} ${addedCount === 1 ? "sale" : "sales"}.`);
console.log(`Kept ${keptCount} unreadable ${keptCount === 1 ? "transaction as a failed sale" : "transactions as failed sales"}.`);
console.log(`Attached ${attachedCount} already saved ${attachedCount === 1 ? "sale" : "sales"} to a machine.`);
process.exit(0);
