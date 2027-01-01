/** What one member of one org chose to hear about. */
export interface NotificationSettings {
  wantsSaleEmails: boolean;
}

/** A member's own settings. Callers pass the session's org and user, never ones from input. */
export interface NotificationSettingsService {
  get(orgId: string, userId: string): Promise<NotificationSettings>;
  update(orgId: string, userId: string, settings: NotificationSettings): Promise<NotificationSettings>;
}
