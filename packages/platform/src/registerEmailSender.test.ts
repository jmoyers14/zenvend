import "reflect-metadata";
import { describe, expect, it } from "bun:test";
import { container } from "tsyringe";
import { APP_CONFIG_TOKEN, type Environment } from "./config/appConfig.ts";
import { EMAIL_CONFIG_TOKEN } from "./integrations/email/emailConfig.ts";
import { LogEmailSender } from "./integrations/email/LogEmailSender.ts";
import { ResendEmailSender } from "./integrations/email/ResendEmailSender.ts";
import { EMAIL_SENDER_TOKEN } from "./integrations/tokens.ts";
import { LOGGER_TOKEN, type Logger } from "./logging/Logger.ts";
import { registerEmailSender } from "./registerEmailSender.ts";

const resolveSender = (environment: Environment, resendApiKey: string | null) => {
  const warnings: string[] = [];
  const logger = { info: () => {}, warn: (message: string) => warnings.push(message) } as unknown as Logger;
  const scope = container.createChildContainer();
  registerEmailSender(scope);
  scope.register(APP_CONFIG_TOKEN, { useValue: { environment } });
  scope.register(LOGGER_TOKEN, { useValue: logger });
  scope.register(EMAIL_CONFIG_TOKEN, { useValue: { resendApiKey } });
  return { sender: scope.resolve(EMAIL_SENDER_TOKEN), warnings };
};

describe("registerEmailSender", () => {
  it("sends through Resend when deployed with a key", () => {
    const { sender, warnings } = resolveSender("production", "re_test");

    expect(sender).toBeInstanceOf(ResendEmailSender);
    expect(warnings).toEqual([]);
  });

  it("warns and only logs when deployed without a key", () => {
    const { sender, warnings } = resolveSender("production", null);

    expect(sender).toBeInstanceOf(LogEmailSender);
    expect(warnings).toHaveLength(1);
  });

  it("only logs locally, even with a key", () => {
    expect(resolveSender("local", "re_test").sender).toBeInstanceOf(LogEmailSender);
  });
});
