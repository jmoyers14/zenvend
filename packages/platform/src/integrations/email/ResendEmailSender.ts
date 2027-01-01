import { inject, injectable } from "tsyringe";
import { EMAIL_CONFIG_TOKEN, type EmailConfig } from "./emailConfig.ts";
import { type Email, EmailRejectedError, type EmailSender } from "./EmailSender.ts";

const SEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;
const MAX_ERROR_LENGTH = 300;

/**
 * Resend adapter for the EmailSender port, and the only file that knows its API:
 * https://resend.com/docs/api-reference/emails/send-email
 */
@injectable()
export class ResendEmailSender implements EmailSender {
  constructor(
    @inject(EMAIL_CONFIG_TOKEN)
    private readonly config: EmailConfig,
  ) {}

  async send({ idempotencyKey, ...message }: Email): Promise<void> {
    const response = await fetch(SEND_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.config.resendApiKey}`,
        "content-type": "application/json",
        "idempotency-key": idempotencyKey,
        // Resend answers 403 to a request without one.
        "user-agent": "zenvend/1.0",
      },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) {
      return;
    }

    const body = await response.text();
    const reason = `Resend answered ${response.status}: ${withoutAddresses(body).slice(0, MAX_ERROR_LENGTH)}`;
    if (isRejection(response.status, body)) {
      throw new EmailRejectedError(reason);
    }
    throw new Error(reason);
  }
}

/**
 * 401 and 403 are about our key or domain, which someone can fix while the
 * queue retries. A 409 is final only when the key already sent another message.
 */
const isRejection = (status: number, body: string): boolean =>
  status === 400 || status === 422 || (status === 409 && body.includes("invalid_idempotent_request"));

const withoutAddresses = (text: string): string => text.replace(/[^\s"'<>(),:;`\\]+@[^\s"'<>(),:;`\\]+/g, "<address>");
