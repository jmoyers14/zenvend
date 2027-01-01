import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { ApiMachine } from "../../apiTypes.ts";

/**
 * Mounts the real form over a stand-in API, for what only shows once the
 * cached machine, the refetch and the draft meet.
 */

const DEC_1 = "2026-12-01T18:00:00.000Z";
const READER = { provider: "cantaloupe", deviceId: "READER-1" } as const;
const MAPPINGS = [{ reportedSlotCode: "0005", slotCode: "A2" }];

const machine = (over: Partial<ApiMachine>): ApiMachine => ({
  id: "machine-a",
  locationId: "location-1",
  name: "Machine A",
  kind: "snack",
  make: null,
  model: null,
  serial: null,
  tagCode: null,
  templateId: null,
  slots: [["A1", "A2"]],
  cardReader: null,
  cardReaderLinkedAt: null,
  slotCodeMappings: [],
  active: true,
  createdAt: DEC_1,
  updatedAt: DEC_1,
  ...over,
});
const linkedMachine = machine({ cardReader: READER, cardReaderLinkedAt: DEC_1, slotCodeMappings: MAPPINGS });

/** What the stand-in API holds, and what the form sent it. */
let savedMachine: ApiMachine;
let isLinkUnfinished: boolean;
let mutations: { path: string; input: Record<string, unknown> }[];
let failingPath: string | null;

const answer = (path: string, input: Record<string, unknown>) => {
  if (path === "machines.get") {
    return { result: { data: savedMachine } };
  }
  if (path === "machines.list") {
    return { result: { data: [savedMachine] } };
  }
  if (path === "machines.unfinishedCardReaderLinks") {
    const { id: machineId, cardReader, cardReaderLinkedAt: linkedAt } = savedMachine;
    return { result: { data: isLinkUnfinished ? [{ machineId, cardReader, linkedAt }] : [] } };
  }
  if (path === "sales.needingAttention") {
    return { result: { data: { unattached: [{ cardReader: READER, saleCount: 3 }], failedSaleCount: 0 } } };
  }
  if (path === "planograms.getCurrent") {
    return { result: { data: null } };
  }
  if (!/\.(update|linkCardReader|finishCardReaderLink|setSlotCodeMappings)$/.test(path)) {
    return { result: { data: [] } };
  }
  mutations.push({ path, input });
  if (path === "machines.finishCardReaderLink" && path !== failingPath) {
    isLinkUnfinished = false;
  }
  return path === failingPath
    ? { error: { message: "The database went away", code: -32603, data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 } } }
    : { result: { data: savedMachine } };
};

const fakeFetch = async (url: string | URL | Request, options?: RequestInit): Promise<Response> => {
  const { pathname, searchParams } = new URL(String(url));
  const inputs = JSON.parse(options?.body ? String(options.body) : (searchParams.get("input") ?? "{}"));
  const answers = pathname.slice(1).split(",").map((path, index) => answer(path, inputs[index] ?? {}));
  return Response.json(answers);
};

describe("MachineFormScreen", () => {
  const replacedGlobals = new Map<string, PropertyDescriptor | undefined>();
  const replaceGlobal = (name: string, value: unknown) => {
    replacedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  let unmount = () => {};

  // Imported after the globals: React and the router look for a browser as they load.
  const loadModules = async () => {
    const [React, { createRoot }, query, router, { MachineFormScreen }, { MachinesScreen }, { queryClient, trpc }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("@tanstack/react-query"),
      import("@tanstack/react-router"),
      import("./MachineFormScreen.tsx"),
      import("./MachinesScreen.tsx"),
      import("../../trpc.ts"),
    ]);
    return { React, createRoot, query, router, MachineFormScreen, MachinesScreen, queryClient, trpc };
  };
  let modules: Awaited<ReturnType<typeof loadModules>>;

  beforeAll(async () => {
    const browser = new Window({ url: "http://localhost/" });
    replaceGlobal("window", browser);
    replaceGlobal("document", browser.document);
    replaceGlobal("fetch", fakeFetch);
    replaceGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    // tRPC takes the window's fetch; the router calls the global scrollTo.
    Object.assign(browser, { fetch: fakeFetch });
    replaceGlobal("scrollTo", () => {});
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
    mutations = [];
    failingPath = null;
    isLinkUnfinished = false;
    savedMachine = linkedMachine;
  });
  afterEach(() => {
    unmount();
    modules.queryClient.clear();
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

  const open = async (path: "/edit" | "/machines") => {
    const { React, createRoot, query, router, MachineFormScreen, MachinesScreen, queryClient, trpc } = modules;
    const rootRoute = router.createRootRoute();
    const routes = [
      router.createRoute({
        getParentRoute: () => rootRoute,
        path: "/edit",
        component: () => React.createElement(MachineFormScreen, { machineId: "machine-a" }),
      }),
      router.createRoute({ getParentRoute: () => rootRoute, path: "/machines", component: MachinesScreen }),
    ];
    const testRouter = router.createRouter({
      routeTree: rootRoute.addChildren(routes),
      history: router.createMemoryHistory({ initialEntries: [path] }),
    });
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    unmount = () => root.unmount();
    root.render(
      React.createElement(
        query.QueryClientProvider,
        { client: queryClient },
        React.createElement(router.RouterProvider, { router: testRouter as never }),
      ),
    );
    // That query starts only once the machine is on screen, so nothing fetching isn't enough.
    const linksKey = trpc.machines.unfinishedCardReaderLinks.queryKey();
    await waitUntil(() => queryClient.getQueryData(linksKey) !== undefined && queryClient.isFetching() === 0);
    await waitUntil(() => isOnScreen(UNFINISHED) === isLinkUnfinished);
  };
  const openForm = () => open("/edit");

  const fieldLabeled = (label: string): HTMLInputElement => {
    const found = [...document.querySelectorAll("label")].find(({ textContent }) => textContent?.startsWith(label));
    return document.getElementById(found?.htmlFor ?? "") as HTMLInputElement;
  };
  const type = async (label: string, value: string) => {
    const input = fieldLabeled(label);
    // Past React's own setter, which would hide the change from it.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, value);
    for (const name of ["input", "change"]) {
      input.dispatchEvent(new window.Event(name, { bubbles: true }));
    }
    await waitUntil(() => fieldLabeled(label).value === value);
    await Bun.sleep(5);
  };
  const save = async () => {
    const sentBefore = mutations.length;
    document.querySelector("form")?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await waitUntil(() => mutations.length > sentBefore && modules.queryClient.isMutating() === 0);
  };
  const UNFINISHED = "hasn't finished moving";
  const isOnScreen = (text: string) => document.body.textContent?.includes(text) ?? false;
  const finishLink = async () => {
    const sentBefore = mutations.length;
    const button = [...document.querySelectorAll("button")].find(({ textContent }) => textContent === "Finish");
    button?.click();
    await waitUntil(() => mutations.length > sentBefore && modules.queryClient.isMutating() === 0);
  };
  const sentPaths = () => mutations.map(({ path }) => path);

  test("a form opened from a stale copy doesn't take its reader back", async () => {
    const { queryClient, trpc } = modules;
    queryClient.setQueryData(trpc.machines.get.queryKey({ id: "machine-a" }), linkedMachine);
    savedMachine = machine({});
    await openForm();

    await type("Name", "Renamed");
    await save();

    expect(sentPaths()).toEqual(["machines.update"]);
    // The server refuses it, naming the machine that has the reader now.
    expect(mutations[0]?.input).toMatchObject({ name: "Renamed", cardReader: READER });
  });

  test("a form left open doesn't undo a newer date or newer mappings", async () => {
    const { queryClient } = modules;
    await openForm();
    savedMachine = {
      ...linkedMachine,
      cardReaderLinkedAt: "2026-12-20T18:00:00.000Z",
      slotCodeMappings: [{ reportedSlotCode: "0005", slotCode: "A1" }],
    };
    await queryClient.invalidateQueries();

    await type("Name", "Renamed");
    await save();

    expect(sentPaths()).toEqual(["machines.update"]);
  });

  test("saving again after a link failed partway sends the link again", async () => {
    await openForm();
    await type("On this machine since", "2026-12-20T10:00");
    failingPath = "machines.linkCardReader";
    await save();
    // The date was saved before the sales failed to move.
    const linkedAt = String(mutations[0]?.input.linkedAt);
    savedMachine = { ...linkedMachine, cardReaderLinkedAt: linkedAt };
    await modules.queryClient.invalidateQueries();

    failingPath = null;
    await save();

    expect(sentPaths()).toEqual(["machines.linkCardReader", "machines.linkCardReader", "machines.update"]);
    expect(mutations[1]?.input).toEqual(mutations[0]?.input);
  });

  test("going back to the old date after a link failed partway sends the old date", async () => {
    await openForm();
    const oldDate = fieldLabeled("On this machine since").value;
    await type("On this machine since", "2026-12-20T10:00");
    failingPath = "machines.linkCardReader";
    await save();

    failingPath = null;
    await type("On this machine since", oldDate);
    await save();

    expect(mutations[1]).toMatchObject({ path: "machines.linkCardReader", input: { linkedAt: DEC_1 } });
  });

  test("a link that failed partway still shows as unfinished when the page is reopened, until it's finished", async () => {
    isLinkUnfinished = true;
    await openForm();
    expect(isOnScreen(UNFINISHED)).toBe(true);

    await finishLink();
    await waitUntil(() => !isOnScreen(UNFINISHED));

    expect(mutations).toEqual([{ path: "machines.finishCardReaderLink", input: { id: "machine-a" } }]);
  });

  test("a link that can't be finished says why and stays unfinished", async () => {
    isLinkUnfinished = true;
    failingPath = "machines.finishCardReaderLink";
    await openForm();

    await finishLink();
    await waitUntil(() => isOnScreen("The database went away"));

    expect(isOnScreen(UNFINISHED)).toBe(true);
  });

  test("the machines list shows an unfinished link instead of calling its sales too early", async () => {
    isLinkUnfinished = true;
    await open("/machines");
    expect(isOnScreen(UNFINISHED)).toBe(true);
    expect(isOnScreen("from before it went on")).toBe(false);

    await finishLink();

    await waitUntil(() => !isOnScreen(UNFINISHED) && isOnScreen("from before it went on"));
  });

  test("a finished link shows no warning", async () => {
    await openForm();

    expect(isOnScreen(UNFINISHED)).toBe(false);
  });
});
