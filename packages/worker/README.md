# @zenvend/worker

The third Cloud Run service: zenvend's background job-execution home.

It shares the whole backend — repositories, integration adapters, config — with
the api through `@zenvend/platform`, and adds only transport: running work off a
queue, plus the inbound endpoints that enqueue it.

## Surfaces

| Route | Caller | Guard |
|---|---|---|
| `GET /health` | Cloud Run probe | none |
| `POST /ingest/clerk` | Clerk's webhook sender | svix signature (`ClerkWebhookVerifier`) |
| `POST /ingest/seed-live`, `POST /ingest/seed-live/<file name>` | Seed Live's report transport (card reader sales, as CSV); it appends the file name to the URL it is given | HTTP Basic, one login per org (`SalesConnection`) |
| `POST /tasks/:jobType` | Cloud Tasks | OIDC token (`GoogleOidcTaskAuthenticator`) |

The service is deployed `--allow-unauthenticated` because Clerk cannot present a
Google credential, and Cloud Run IAM gates a whole service rather than a path.
All the guards therefore live in the app.

## Where code goes

The top level of `src` is only for how work arrives (`ingest/`) and runs (`jobs/`),
plus shared setup and test support. No top-level folder is named after a feature.

- **`ingest/`** has one folder per outside source, named after its route.
- **`jobs/`** has one folder per kind of job, holding everything about it, including
  any code that exists only to schedule it.

Only shared code sits directly in `ingest/` or `jobs/`.

Inside a source's folder, when work arrives by more than one path, each path has its
own folder and only shared code sits at the top. A path's folder may use the shared
files but never another path's folder. In `ingest/seedLive/`, the paths are `delivery/`
(what Seed Live posts), `fileImport/` (an exported file) and `retry/` (failed sales).

## The pipeline

```
Clerk ──POST──▶ /ingest/clerk
                 1. verify signature         bad ⇒ 400, nothing persisted
                 2. record raw event         (source, sourceEventId) unique
                 3. routeEvent(type)         no route ⇒ 200 "ignored"
                 4. jobs.enqueuePending      job row BEFORE the task
                 5. queue.enqueue            deterministic task name
                ◀───── 202 "queued"

Cloud Tasks ──POST──▶ /tasks/:jobType
                 OIDC guard ▶ JobRunner ▶ registry.get(jobType) ▶ handler
                ◀───── 200 (done/poison) or 500 (retry)
```

Four independent layers make a redelivery harmless: the unique index on
`webhookevents`, `$setOnInsert` on `jobs`, Cloud Tasks' task-name dedup, and the
runner's already-succeeded short-circuit. The handlers are idempotent on top of
all that, because the queue only promises at-least-once.

## Card reader sales

`/ingest/seed-live` saves each row straight to `sales`, without a webhook event
or a job, because the raw body has card data that must not be stored. A row it
can't read goes to `failedsales` with the card data removed.

A sale goes to the machine its card reader was linked to when it sold. With no such
link it is saved unattached, and linking the reader in the web app picks it up.

| Reply | When |
|---|---|
| 200 | the query has `reason=TEST`, which is Seed Live's transport test: nothing is saved, whatever the body |
| 200 | any row was saved as a sale, or any failed row still says which sale it is (a refund sent alone, for example): all nine columns, with a readable device id, transaction number and type code; also an empty body |
| 401 | the login is wrong, missing, unknown or disabled |
| 413 | the body is over 1 MB |
| 422 | there are rows but none meets that, which usually means the format changed; they are kept as failed sales |
| 500 | the database is down, even if only the login check needed it |

The log line for each delivery has the query's `reason`, cut to 40 characters with
anything but letters, spaces, `_` and `-` shown as `?`. The worker doesn't log the file name,
but Cloud Run's request log records the full URL, including the raw `reason`.

Enter the transport URL in Seed Live without a trailing slash
(`https://<worker host>/ingest/seed-live`). With one, the file name lands after a
double slash and the delivery is a 404.

Create a login with the script below. It names the database and writes nothing
until you add `--apply` (plus `--allow-remote` when the database isn't local).

```sh
MONGODB_URI=... bun scripts/createSeedLiveLogin.ts org_2abc
```

To replace a password, create a second login, switch Seed Live to it, wait for a
sale to arrive, then set `disabledAt` on the first in `salesconnections`.

### Importing missed sales

For sales from before the push was turned on, or deliveries that never arrived:

1. In Seed Live, export the **Transaction Line Item Export** as CSV. Don't open and
   save it in Excel, which drops leading zeros and shortens transaction numbers.
2. Link the readers to their machines first, with the right dates. A sale from before
   its reader's link date is saved without a machine.
3. Preview it. This writes nothing, and lists by reader what would be added, what is
   already saved, which lines can't be read and which sales would have no machine:

   ```sh
   MONGODB_URI=... bun scripts/importSeedLiveSales.ts org_2abc ~/Downloads/export.csv
   ```

4. Run it again with `--apply` (plus `--allow-remote` when the database isn't local).

Importing the same file twice is harmless. A sale that is already saved is never changed,
except that one without a machine gets its reader's, by the same link-date rule as a live
sale; the preview counts these. If an import stops partway, run it again. Nobody is
emailed. The file has card data, which the script never saves or
prints, so delete the file afterwards.

If one row of a sale can't be read, or its rows don't add up to its total, none of it is
saved. A refund is kept in `failedsales`, as a live one is. Any other unreadable line is
only listed: after a fix to `lineItemExport.ts`, import the file again.

The file's times are Pacific. In the hour that repeats when clocks go back, a sale gets
the earlier of its two possible times.

### Retrying failed sales

After a fix to `cantaloupeTranslator.ts`, this saves the failed sales it can now read and
sets their `resolvedAt`. The rest stay as they are, and nobody is emailed. It previews
first and takes the same flags:

```sh
MONGODB_URI=... bun scripts/retryFailedSales.ts org_2abc
```

### Sale emails

Each newly saved sale queues one `sendSaleEmail` job per member who turned sale
emails on in Settings. `SaleEmailScheduler` decides who that is, and never fails or
holds up a delivery: what goes wrong is logged, and Seed Live gets the same reply.
Nothing is queued for a repeat, a sale over 24 hours old, a transaction that isn't a
sale, or a row that couldn't be read.

The handler checks the member's choice again, writes the message and sends it through
Resend under the job's own idempotency key, which Resend remembers for 24 hours. An
email Resend rejects is poison; anything else is retried for up to an hour.
Locally, or without `RESEND_API_KEY`, emails are only logged. Setup is in
`DEPLOY.md`, under "Sale emails".

## When something breaks

`docs/runbooks/job-recovery.md` — triage queries, a symptom table, and the
replay procedure. Short version: handlers are idempotent and four dedup layers
mean replay converges rather than duplicates, so re-driving work is the safe
default.

## Not "the webhook service"

Webhook ingestion is the first workload here, not the only intended one. A
future Cantaloupe CSV import or a scheduled report rollup belongs here too, as a
new folder under `src/jobs/` plus a `JOB_TYPES` entry — no new package.

## Local development

`ENVIRONMENT=local` swaps Cloud Tasks for `InlineTaskQueue`, which POSTs tasks
straight back to `/tasks/*` over localhost — the same HTTP hop, so the route,
the runner, and the registry all run exactly as they will in production. It
provides no retries and refuses to start outside local for that reason.

```sh
bun run dev        # port 3211, beside the api's 3210
```

See `.env.example`. There is deliberately **no build script**: the Dockerfile
runs from TypeScript source (see the comment there for why bundling breaks).
