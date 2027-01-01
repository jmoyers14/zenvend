/** What the scripts here share: one org, in a database they name before writing to it. */
import mongoose from "mongoose";
import { ORGANIZATION_REPOSITORY_TOKEN, type OrganizationRepository } from "@zenvend/platform";
import { connectDatabase, DATABASE_CONFIG_TOKEN, type DatabaseConfig } from "@zenvend/platform/server";
import { container } from "../src/container.ts";

const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

export interface OrgDatabase {
  orgId: string;
  isLocal: boolean;
  hasOrg: boolean;
}

export function fail(message: string): never {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

export function orgIdFrom(argument: string | undefined): string {
  return argument?.startsWith("org_") ? argument : fail("pass an org id first, like org_2abc");
}

/** Connects, then prints which database and org these are. */
export async function connectForOrg(orgId: string): Promise<OrgDatabase> {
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
    .findByOrgId(orgId);
  console.log(`org       ${orgId}  (${organization?.name ?? "NOT FOUND in this database"})`);
  return { orgId, isLocal, hasOrg: organization !== null };
}

/** Stops the script unless it may write to this org's data. */
export function assertWritable(
  { orgId, isLocal, hasOrg }: OrgDatabase,
  { isRemoteAllowed }: { isRemoteAllowed: boolean },
): void {
  if (!isLocal && !isRemoteAllowed) {
    fail("the database is not local; pass --allow-remote to write to it");
  }
  if (!hasOrg) {
    fail(`${orgId} is not in this database, so nobody could see its sales; check the id`);
  }
}
