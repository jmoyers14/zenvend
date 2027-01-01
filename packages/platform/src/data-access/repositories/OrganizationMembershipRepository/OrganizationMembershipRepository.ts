import type {
  OrganizationMembership,
  OrganizationMembershipInput,
} from "./types.ts";

export * from "./types.ts";

/**
 * Persistence boundary for the local membership mirror.
 *
 * The `organizationMembership.*` webhook handler writes who belongs; the app
 * writes only what a member chose for themselves. Not an authorization source:
 * see the model for why the session token's `orgRole` remains the one to check.
 */
export interface OrganizationMembershipRepository {
  /**
   * Creates or updates one membership. An upsert on (orgId, authUserId) because
   * created/updated can arrive out of order or be redelivered.
   */
  upsertByOrgAndUser(
    input: OrganizationMembershipInput,
  ): Promise<OrganizationMembership>;
  /** An org's current roster, for member lists. */
  findByOrg(orgId: string): Promise<OrganizationMembership[]>;
  /** Null when they aren't a member, or no longer are. */
  findByOrgAndUser(orgId: string, authUserId: string): Promise<OrganizationMembership | null>;
  /** An org's current members who turned sale emails on. */
  findWantingSaleEmails(orgId: string): Promise<OrganizationMembership[]>;
  /** Null, changing nothing, when they aren't a current member. */
  setWantsSaleEmails(
    orgId: string,
    authUserId: string,
    choice: { wantsSaleEmails: boolean },
  ): Promise<OrganizationMembership | null>;
  /** Every org one identity belongs to. */
  findByUser(authUserId: string): Promise<OrganizationMembership[]>;
  /**
   * Soft-deletes one membership, for `organizationMembership.deleted`. Soft so a
   * future sync pull can tell a client the membership went away. Turns sale
   * emails off, so adding the member back doesn't start them again.
   */
  softDeleteByOrgAndUser(orgId: string, authUserId: string): Promise<void>;
}
