import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { EmailRejectedError } from "./EmailSender.ts";
import { ResendEmailSender } from "./ResendEmailSender.ts";

const EMAIL = {
  from: "Zenvend <sales@zenvend.app>",
  to: "member@example.com",
  subject: "$3.50 · Trail mix",
  text: "Trail mix",
  idempotencyKey: "sendSaleEmail:org_1:cantaloupe:1:user_1",
};

const originalFetch = globalThis.fetch;
let requests: { url: string; options: RequestInit }[];

const replyWith = (status: number, body: unknown) => {
  globalThis.fetch = (async (url: string, options: RequestInit) => {
    requests.push({ url, options });
    return Response.json(body, { status });
  }) as unknown as typeof fetch;
};

const send = () => new ResendEmailSender({ resendApiKey: "re_test" }).send(EMAIL);

const failureOf = async (sending: Promise<void>): Promise<Error> => {
  try {
    await sending;
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected the send to fail");
};

beforeEach(() => {
  requests = [];
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("ResendEmailSender", () => {
  it("posts the email with the key, the idempotency key and the User-Agent Resend requires", async () => {
    replyWith(200, { id: "email_1" });

    await send();

    expect(requests).toHaveLength(1);
    const { url, options } = requests[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.method).toBe("POST");
    const headers = new Headers(options.headers);
    expect(headers.get("authorization")).toBe("Bearer re_test");
    expect(headers.get("idempotency-key")).toBe(EMAIL.idempotencyKey);
    expect(headers.get("user-agent")).toBeTruthy();
    const { idempotencyKey: _, ...message } = EMAIL;
    expect(JSON.parse(String(options.body))).toEqual(message);
  });

  it.each([
    [400, "validation_error"],
    [422, "missing_required_field"],
    [409, "invalid_idempotent_request"],
  ])("rejects the email for good on %i %s", async (status, name) => {
    replyWith(status, { name, message: "no" });

    const error = await failureOf(send());

    expect(error).toBeInstanceOf(EmailRejectedError);
    expect(error.message).toContain(name);
  });

  it.each([
    [401, "missing_api_key"],
    [403, "validation_error"],
    [409, "concurrent_idempotent_requests"],
    [429, "rate_limit_exceeded"],
    [429, "daily_quota_exceeded"],
    [500, "application_error"],
    [503, "service_unavailable"],
  ])("fails in a way worth retrying on %i %s", async (status, name) => {
    replyWith(status, { name, message: "later" });

    const error = await failureOf(send());

    expect(error).not.toBeInstanceOf(EmailRejectedError);
    expect(error.message).toContain(name);
  });

  it("keeps addresses out of the error, which is saved on the job", async () => {
    replyWith(400, { name: "validation_error", message: "Invalid `to`: member@example.com" });

    const error = await failureOf(send());

    expect(error.message).toContain("Invalid `to`");
    expect(error.message).not.toContain("example.com");
  });
});
