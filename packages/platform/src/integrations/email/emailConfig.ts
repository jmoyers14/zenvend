import { z } from "zod";
import { parseConfig } from "../../config/parseConfig.ts";

export interface EmailConfig {
  /** Null when no key is set: emails are logged instead of sent. */
  resendApiKey: string | null;
}

export const EMAIL_CONFIG_TOKEN = "EmailConfig";

const schema = z.object({
  resendApiKey: z.string().min(1).nullable(),
});

export function loadEmailConfig(): EmailConfig {
  return parseConfig("email", schema, {
    // Trimmed because a secret saved with a trailing newline isn't a valid header.
    resendApiKey: process.env.RESEND_API_KEY?.trim() || null,
  });
}
