import "reflect-metadata"; // MUST be imported before any decorated class is used
import { instanceCachingFactory, type DependencyContainer } from "tsyringe";
import { APP_CONFIG_TOKEN, type AppConfig } from "./config/appConfig.ts";
import { EMAIL_CONFIG_TOKEN, type EmailConfig, loadEmailConfig } from "./integrations/email/emailConfig.ts";
import { LogEmailSender } from "./integrations/email/LogEmailSender.ts";
import { ResendEmailSender } from "./integrations/email/ResendEmailSender.ts";
import { EMAIL_SENDER_TOKEN } from "./integrations/tokens.ts";
import { LOGGER_TOKEN, type Logger } from "./logging/Logger.ts";

/**
 * Registers the email sender: Resend when deployed with a key, otherwise one
 * that only logs. A missing key is a warning rather than a failed start, because
 * the worker that sends emails also receives sales.
 *
 * Call AFTER registerServerCore: the choice reads AppConfig.
 */
export function registerEmailSender(container: DependencyContainer): void {
  container.register(EMAIL_CONFIG_TOKEN, {
    useFactory: instanceCachingFactory(() => loadEmailConfig()),
  });

  container.register(EMAIL_SENDER_TOKEN, {
    useFactory: instanceCachingFactory((dependencyContainer) => {
      const { environment } = dependencyContainer.resolve<AppConfig>(APP_CONFIG_TOKEN);
      if (environment === "local") {
        return dependencyContainer.resolve(LogEmailSender);
      }
      const { resendApiKey } = dependencyContainer.resolve<EmailConfig>(EMAIL_CONFIG_TOKEN);
      if (!resendApiKey) {
        dependencyContainer.resolve<Logger>(LOGGER_TOKEN).warn("RESEND_API_KEY isn't set; emails are only logged");
        return dependencyContainer.resolve(LogEmailSender);
      }
      return dependencyContainer.resolve(ResendEmailSender);
    }),
  });
}
