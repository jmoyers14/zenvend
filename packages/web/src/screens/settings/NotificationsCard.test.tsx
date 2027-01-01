import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

/** Mounts the real card over a stand-in API. */

let wantsSaleEmails: boolean;
let failingPath: string | null;
let sentInputs: unknown[];

const fakeFetch = async (url: string | URL | Request, options?: RequestInit): Promise<Response> => {
  const path = new URL(String(url)).pathname.slice(1);
  if (path === failingPath) {
    const data = { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 };
    return Response.json([{ error: { message: "The database went away", code: -32603, data } }]);
  }
  if (path === "notificationSettings.update") {
    const input = JSON.parse(String(options?.body))[0];
    sentInputs.push(input);
    wantsSaleEmails = input.wantsSaleEmails;
  }
  return Response.json([{ result: { data: { wantsSaleEmails } } }]);
};

describe("NotificationsCard", () => {
  const replacedGlobals = new Map<string, PropertyDescriptor | undefined>();
  const replaceGlobal = (name: string, value: unknown) => {
    replacedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  let unmount = () => {};

  // Imported after the globals: React looks for a browser as it loads.
  const loadModules = async () => {
    const [React, { createRoot }, { QueryClientProvider }, { NotificationsCard }, { queryClient }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("@tanstack/react-query"),
      import("./NotificationsCard.tsx"),
      import("../../trpc.ts"),
    ]);
    return { React, createRoot, QueryClientProvider, NotificationsCard, queryClient };
  };
  let modules: Awaited<ReturnType<typeof loadModules>>;

  beforeAll(async () => {
    const browser = new Window({ url: "http://localhost/" });
    replaceGlobal("window", browser);
    replaceGlobal("document", browser.document);
    replaceGlobal("fetch", fakeFetch);
    replaceGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    Object.assign(browser, { fetch: fakeFetch });
    modules = await loadModules();
  });
  afterAll(() => {
    for (const [name, descriptor] of replacedGlobals) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  beforeEach(() => {
    wantsSaleEmails = false;
    failingPath = null;
    sentInputs = [];
    const { React, createRoot, QueryClientProvider, NotificationsCard, queryClient } = modules;
    queryClient.setDefaultOptions({ queries: { retry: false } });
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    unmount = () => root.unmount();
    root.render(
      React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(NotificationsCard)),
    );
  });
  afterEach(() => {
    unmount();
    modules.queryClient.clear();
    modules.queryClient.setDefaultOptions({});
    document.body.innerHTML = "";
  });

  const waitUntil = async (isReady: () => boolean) => {
    const deadline = Date.now() + 2_000;
    while (!isReady()) {
      if (Date.now() > deadline) {
        throw new Error(`Timed out. On screen: ${document.body.textContent}`);
      }
      await Bun.sleep(5);
    }
  };
  const saleEmailsSwitch = () => document.querySelector<HTMLInputElement>('input[role="switch"]');
  const isReady = () => saleEmailsSwitch()?.disabled === false;

  test("turns sale emails on, then off again", async () => {
    await waitUntil(isReady);
    expect(saleEmailsSwitch()?.checked).toBe(false);

    saleEmailsSwitch()?.click();
    await waitUntil(() => isReady() && saleEmailsSwitch()?.checked === true);
    saleEmailsSwitch()?.click();
    await waitUntil(() => isReady() && saleEmailsSwitch()?.checked === false);

    expect(sentInputs).toEqual([{ wantsSaleEmails: true }, { wantsSaleEmails: false }]);
  });

  test("says so and goes back to the saved choice when the change isn't saved", async () => {
    await waitUntil(isReady);
    failingPath = "notificationSettings.update";

    saleEmailsSwitch()?.click();
    await waitUntil(() => document.body.textContent?.includes("The database went away") === true);

    expect(saleEmailsSwitch()?.checked).toBe(false);
  });
});
