import { inject, injectable } from "tsyringe";
import { LOGGER_TOKEN, type Logger } from "../../logging/Logger.ts";
import type { Email, EmailSender } from "./EmailSender.ts";

/** Logs each email, without its address, instead of sending it. */
@injectable()
export class LogEmailSender implements EmailSender {
  constructor(
    @inject(LOGGER_TOKEN)
    private readonly logger: Logger,
  ) {}

  async send({ subject, text }: Email): Promise<void> {
    this.logger.info({ subject, text }, "email logged, not sent");
  }
}
