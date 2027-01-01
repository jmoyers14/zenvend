import { inject, injectable } from "tsyringe";
import { ORGANIZATION_MEMBERSHIP_REPOSITORY_TOKEN } from "@zenvend/platform";
import type { OrganizationMembershipRepository } from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import type { NotificationSettings, NotificationSettingsService } from "./NotificationSettingsService.ts";

@injectable()
export class NotificationSettingsServiceImpl implements NotificationSettingsService {
  constructor(
    @inject(ORGANIZATION_MEMBERSHIP_REPOSITORY_TOKEN)
    private readonly memberships: Pick<
      OrganizationMembershipRepository,
      "findByOrgAndUser" | "setWantsSaleEmails"
    >,
  ) {}

  async get(orgId: string, userId: string): Promise<NotificationSettings> {
    const membership = await this.memberships.findByOrgAndUser(orgId, userId);
    return { wantsSaleEmails: membership?.wantsSaleEmails ?? false };
  }

  async update(
    orgId: string,
    userId: string,
    { wantsSaleEmails }: NotificationSettings,
  ): Promise<NotificationSettings> {
    const membership = await this.memberships.setWantsSaleEmails(orgId, userId, { wantsSaleEmails });
    if (!membership) {
      // Memberships are copied from Clerk, so a new member's can be missing for a moment.
      throw new ServiceError("NOT_FOUND", "Zenvend doesn't have your membership in this business yet");
    }
    return { wantsSaleEmails: membership.wantsSaleEmails };
  }
}
