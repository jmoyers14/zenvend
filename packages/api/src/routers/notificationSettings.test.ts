import { beforeEach, describe, expect, it } from "bun:test";
import type { Context } from "../context.ts";
import { NotificationSettingsServiceImpl } from "../services/NotificationSettingsService/NotificationSettingsServiceImpl.ts";
import { FakeOrganizationMembershipRepository } from "../services/test-support/fakes.ts";
import { notificationSettingsRouter } from "./notificationSettings.ts";

let memberships: FakeOrganizationMembershipRepository;

const callerFor = (userId: string, orgId: string | null) =>
  notificationSettingsRouter.createCaller({
    auth: { userId, orgId, orgRole: "org:member", orgSlug: null },
    services: { notificationSettingsService: new NotificationSettingsServiceImpl(memberships) },
  } as unknown as Context);

beforeEach(() => {
  memberships = new FakeOrganizationMembershipRepository();
  memberships.seed("org_1", "user_1");
  memberships.seed("org_1", "user_2");
  memberships.seed("org_2", "user_1");
});

describe("notificationSettings", () => {
  it("turns sale emails on for the caller in their current org only", async () => {
    const caller = callerFor("user_1", "org_1");
    expect(await caller.get()).toEqual({ wantsSaleEmails: false });

    expect(await caller.update({ wantsSaleEmails: true })).toEqual({ wantsSaleEmails: true });

    expect(await caller.get()).toEqual({ wantsSaleEmails: true });
    expect(await callerFor("user_2", "org_1").get()).toEqual({ wantsSaleEmails: false });
    expect(await callerFor("user_1", "org_2").get()).toEqual({ wantsSaleEmails: false });
  });

  it("can't change another member's, even when the input names them", async () => {
    const input = { wantsSaleEmails: true, authUserId: "user_2", userId: "user_2", orgId: "org_2" };

    await callerFor("user_1", "org_1").update(input);

    expect(await callerFor("user_2", "org_1").get()).toEqual({ wantsSaleEmails: false });
    expect(await callerFor("user_1", "org_2").get()).toEqual({ wantsSaleEmails: false });
  });

  it("is off for someone with no membership saved, and says so rather than pretending to save", async () => {
    const caller = callerFor("user_9", "org_1");

    expect(await caller.get()).toEqual({ wantsSaleEmails: false });
    await expect(caller.update({ wantsSaleEmails: true })).rejects.toThrow("your membership");
  });

  it("refuses a caller with no active org", async () => {
    await expect(callerFor("user_1", null).get()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
