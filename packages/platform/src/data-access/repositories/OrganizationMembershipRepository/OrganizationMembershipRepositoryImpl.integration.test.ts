import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { OrganizationMembershipModel } from "../../models/OrganizationMembership.ts";
import { OrganizationMembershipRepositoryImpl } from "./OrganizationMembershipRepositoryImpl.ts";

/** Skipped by default; run it with `bun run test:integration`. */
const ENABLED = process.env.ZENVEND_INTEGRATION === "1";

const ORG = "org_1";
const USER = "user_1";

describe.skipIf(!ENABLED)("OrganizationMembershipRepositoryImpl against MongoDB", () => {
  let mongo: MongoMemoryServer;
  const repo = new OrganizationMembershipRepositoryImpl();

  const join = (orgId = ORG, authUserId = USER) =>
    repo.upsertByOrgAndUser({ orgId, authUserId, role: "org:member" });
  const usersWantingSaleEmails = async (orgId = ORG) => {
    const memberships = await repo.findWantingSaleEmails(orgId);
    return memberships.map(({ authUserId }) => authUserId);
  };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await OrganizationMembershipModel.syncIndexes();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  beforeEach(async () => {
    await OrganizationMembershipModel.deleteMany({});
  });

  it("starts a new member with sale emails off", async () => {
    expect((await join()).wantsSaleEmails).toBe(false);

    const stored = await OrganizationMembershipModel.collection.findOne({});
    expect(stored?.wantsSaleEmails).toBe(false);
  });

  it("changes one member in one org, and lists only them", async () => {
    await Promise.all([join(), join(ORG, "user_2"), join("org_2")]);

    const changed = await repo.setWantsSaleEmails(ORG, USER, { wantsSaleEmails: true });

    expect(changed).toMatchObject({ orgId: ORG, authUserId: USER, wantsSaleEmails: true });
    expect(await usersWantingSaleEmails()).toEqual([USER]);
    expect(await usersWantingSaleEmails("org_2")).toEqual([]);
  });

  it("leaves sale emails as they were when Clerk syncs the membership", async () => {
    await join();
    await repo.setWantsSaleEmails(ORG, USER, { wantsSaleEmails: true });

    const synced = await repo.upsertByOrgAndUser({ orgId: ORG, authUserId: USER, role: "org:admin" });

    expect(synced).toMatchObject({ role: "org:admin", wantsSaleEmails: true });
  });

  it("turns sale emails off when a member is removed, and leaves them off when they're added back", async () => {
    await join();
    await repo.setWantsSaleEmails(ORG, USER, { wantsSaleEmails: true });

    await repo.softDeleteByOrgAndUser(ORG, USER);
    expect(await usersWantingSaleEmails()).toEqual([]);
    expect(await repo.findByOrgAndUser(ORG, USER)).toBeNull();
    expect(await repo.setWantsSaleEmails(ORG, USER, { wantsSaleEmails: true })).toBeNull();

    expect((await join()).wantsSaleEmails).toBe(false);
  });

  it("reads a membership saved before sale emails existed as off", async () => {
    await OrganizationMembershipModel.collection.insertOne({
      orgId: ORG,
      authUserId: USER,
      role: "org:member",
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(await repo.findByOrgAndUser(ORG, USER)).toMatchObject({ wantsSaleEmails: false });
  });
});
