import type { TaskAuthenticator } from "@zenvend/platform";
import type { ClerkIngestService } from "./ingest/clerk/ClerkIngestService.ts";
import type { SeedLiveIngestService } from "./ingest/seedLive/delivery/SeedLiveIngestService.ts";
import type { JobRunner } from "./jobs/runJob.ts";

/**
 * The collaborators the router delegates to. Injected rather than resolved
 * inside, so the routing itself stays a pure function of its dependencies and is
 * unit-testable with fakes, no container or port binding required.
 */
export interface RouterDeps {
  clerk: ClerkIngestService;
  seedLive: SeedLiveIngestService;
  runner: JobRunner;
  taskAuth: TaskAuthenticator;
}

const SEED_LIVE_PATH = /^\/ingest\/seed-live(\/[^/]+)?$/;

/**
 * Builds the worker's request handler. Four surfaces, different callers:
 *  - `GET  /health`        — Cloud Run's startup/liveness probe.
 *  - `POST /ingest/clerk`  — Clerk's webhook sender. Delegated to ClerkIngestService,
 *                            which verifies the signature before anything else.
 *  - `POST /ingest/seed-live[/<file name>]` — Seed Live's report transport, which
 *                            appends a file name to the URL it is given. Delegated
 *                            to SeedLiveIngestService, which checks the login first.
 *  - `POST /tasks/:type`   — Cloud Tasks delivering a job. Authenticated first
 *                            (the only guard on an otherwise-public endpoint),
 *                            then delegated to the JobRunner.
 *
 * The webhook source is in the path (`/ingest/clerk`), not sniffed from headers:
 * signature verification is per-source, so the source must be known before the
 * request is trusted. A second source adds a sibling path and its own verifier.
 */
export function createRequestHandler(
  deps: RouterDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    const { method } = request;

    if (method === "GET" && pathname === "/health") {
      return json({ status: "ok" }, 200);
    }

    if (method === "POST" && pathname === "/ingest/clerk") {
      const result = await deps.clerk.receive(request);
      return json(result.body, result.status);
    }

    if (method === "POST" && SEED_LIVE_PATH.test(pathname)) {
      const result = await deps.seedLive.receive(request);
      return json(result.body, result.status, result.headers);
    }

    if (method === "POST" && pathname.startsWith("/tasks/")) {
      const allowed = await deps.taskAuth.authenticate(request);
      if (!allowed) {
        return json({ error: "unauthorized" }, 403);
      }
      const jobType = pathname.slice("/tasks/".length);
      if (jobType.length === 0) {
        return json({ error: "Not found" }, 404);
      }
      const result = await deps.runner.run(jobType, request);
      return json(result.body, result.status);
    }

    return json({ error: "Not found" }, 404);
  };
}

const json = (body: unknown, status: number, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "content-type": "application/json" },
  });
