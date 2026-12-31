/**
 * Creates the login Seed Live uses to post one org's sales, and prints the
 * password. Only its hash is stored, so it can't be shown again.
 *
 *   MONGODB_URI=... bun scripts/createSeedLiveLogin.ts <orgId> [--allow-remote] [--apply]
 *
 * Dry run unless --apply. Without MONGODB_URI, Bun reads it from packages/worker/.env.
 */
import { parseArgs } from "node:util";
import mongoose from "mongoose";
import {
  ORGANIZATION_REPOSITORY_TOKEN,
  SALES_CONNECTION_REPOSITORY_TOKEN,
  type OrganizationRepository,
  type SalesConnectionRepository,
} from "@zenvend/platform";
import { connectDatabase, DATABASE_CONFIG_TOKEN, type DatabaseConfig } from "@zenvend/platform/server";
import { container } from "../src/container.ts";
import { buildLogin, hashPassword } from "../src/ingest/seedLive/login.ts";

const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "allow-remote": { type: "boolean", default: false },
    apply: { type: "boolean", default: false },
  },
});

const fail = (message: string): never => {
  console.error(`\n✖ ${message}`);
  process.exit(1);
};

const [orgId, ...extra] = positionals;
if (!orgId?.startsWith("org_") || extra.length > 0) {
  fail("pass one org id, like org_2abc");
}

const { uri } = container.resolve<DatabaseConfig>(DATABASE_CONFIG_TOKEN);
// Printed instead of the URI, which holds credentials.
const { host, hostname } = new URL(uri.replace(/^mongodb(\+srv)?:/, "http:"));
const isLocal = LOCAL_HOSTNAMES.includes(hostname);

// Otherwise connecting creates every model's collection and indexes, even on a dry run.
mongoose.set("autoCreate", false);
mongoose.set("autoIndex", false);
await connectDatabase(uri);
// Asked of the connection, because a URI without a database name still writes to one.
console.log(`database  ${host}/${mongoose.connection.name}  (${isLocal ? "local" : "REMOTE"})`);
const organization = await container
  .resolve<OrganizationRepository>(ORGANIZATION_REPOSITORY_TOKEN)
  .findByOrgId(orgId!);
console.log(`org       ${orgId}  (${organization?.name ?? "NOT FOUND in this database"})`);

if (!options.apply) {
  console.log("\nDry run: nothing written. Pass --apply to create the login.");
  process.exit(0);
}
if (!isLocal && !options["allow-remote"]) {
  fail("the database is not local; pass --allow-remote to write to it");
}

if (!organization) {
  fail(`${orgId} is not in this database, so nobody could see its sales; check the id`);
}

const { username, password } = buildLogin();
await container
  .resolve<SalesConnectionRepository>(SALES_CONNECTION_REPOSITORY_TOKEN)
  .create(orgId!, { provider: "cantaloupe", username, passwordHash: hashPassword(password) });

console.log("\nCreated. Copy the password now; it can't be shown again.\n");
console.log(`username  ${username}`);
console.log(`password  ${password}`);
process.exit(0);
