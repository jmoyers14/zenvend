/**
 * Creates the login Seed Live uses to post one org's sales, and prints the
 * password. Only its hash is stored, so it can't be shown again.
 *
 *   MONGODB_URI=... bun scripts/createSeedLiveLogin.ts <orgId> [--allow-remote] [--apply]
 *
 * Dry run unless --apply. Without MONGODB_URI, Bun reads it from packages/worker/.env.
 */
import { parseArgs } from "node:util";
import { SALES_CONNECTION_REPOSITORY_TOKEN, type SalesConnectionRepository } from "@zenvend/platform";
import { container } from "../src/container.ts";
import { buildLogin, hashPassword } from "../src/ingest/seedLive/delivery/login.ts";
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

if (!options.apply) {
  console.log("\nDry run: nothing written. Pass --apply to create the login.");
  process.exit(0);
}
assertWritable(database, { isRemoteAllowed: options["allow-remote"] });

const { username, password } = buildLogin();
await container
  .resolve<SalesConnectionRepository>(SALES_CONNECTION_REPOSITORY_TOKEN)
  .create(orgId, { provider: "cantaloupe", username, passwordHash: hashPassword(password) });

console.log("\nCreated. Copy the password now; it can't be shown again.\n");
console.log(`username  ${username}`);
console.log(`password  ${password}`);
process.exit(0);
