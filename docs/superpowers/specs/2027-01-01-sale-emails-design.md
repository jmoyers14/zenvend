# Sale emails: design

Status: approved by Jeremy, 2027-01-01

## Why

Card reader sales now reach Zenvend within seconds. Sales are slow enough that
hearing about each one is fun rather than annoying, so each sale sends an email
to the members who ask for it. Nothing needs to be done with the email.

## Goals

- A member who turned sale emails on gets one email per new sale.
- The email says what sold, where, for how much and how it was paid.
- A slow or broken email service never delays, changes or loses a sale.

## Non-goals

- No iPhone notifications yet. They come next, once visit tracking in the app is done.
- No daily summary, quiet hours or grouping.
- No actions, such as "this slot is nearly empty".
- No list of notifications in the app, and no notification system. See
  [When to build more](#when-to-build-more).

## Anti-goals

- **Never let email affect a sale.** Seed Live gets the same reply whether or not
  emails work.
- **Never present a guess.** A mixed slot lists its products; it doesn't pick one.
- **Never include card data.** Zenvend doesn't store any, so none can be sent.
- **Never cross businesses.** Only members of the sale's org can hear about it.

## Approaches

| | For | Against |
|---|---|---|
| **Email through Resend (chosen)** | Free at this volume, sends from our own domain, no new app to install | A new vendor, DNS records and a key |
| Slack or Discord channel | Less to build | Nobody here uses either |
| iPhone push | The best place for this | The app isn't ready for everyone yet |
| Google Cloud | One vendor | It has no email service and points to outside ones |

**Jobs or a notification system?** Jobs. There is one kind of message on one
channel, and the jobs setup already retries, prevents duplicates and records what
happened.

## Flow

```text
Seed Live ── sale ──> worker /ingest/seed-live
  save the Sale and attach its machine
  if it's new, for each member who should hear about it:
    1. save a sendSaleEmail Job            status: pending
    2. put a task on send-sale-email-queue carries only the job's key
  reply "saved"

Cloud Tasks ──> worker /tasks/sendSaleEmail
  JobRunner marks the job running
  the handler loads the sale, writes the message, sends it through Resend
  JobRunner marks the job succeeded or failed
```

The job is saved before its task, as for every other job, because the task is only
a pointer to it.

## Who gets an email

`OrganizationMembership.wantsSaleEmails`, false by default. Each member changes
only their own, in a Notifications card at the top of Settings. It belongs to the
membership, so someone in two businesses chooses for each.

- Syncing memberships from Clerk must leave the switch alone. Today's upsert sets
  only `role` and `deletedAt`, so it does. Removing a member turns the switch off,
  so they don't start getting emails again if they're added back.
- The address is the one they sign in with, `User.email`.
- One small function decides who should hear about a sale. It is separate from the
  code that saves sales, so new rules and channels have one place to go.

## What the email says

From `sales@zenvend.app`. Times are Pacific, using `BUSINESS_TIME_ZONE`.

| Case | Subject | Body |
|---|---|---|
| One product in the slot | `$3.50 · Alani Nu Pink Slush` | Product, machine and slot, payment, time |
| Several products in the slot | `$1.50 · Famous Amos, OREO minis or Chips Ahoy minis` | The same |
| Several items in one sale | `$5.00 · 3 items` | Each item and its price |
| Price differs from Zenvend | The usual subject | Adds `Zenvend has $3.00 for this slot.` |
| Slot unknown | `$3.50 · Break Room` (the machine) | The code the reader sent |
| Reader not linked | `$3.50 · Unlinked reader <serial>` | The code the reader sent |

- The slot, products and price come from the planogram in effect when the item sold,
  the same rule the machine form uses.
- Amounts are item prices. A card surcharge, if any, is its own line in the body.
- The footer says why they got it and links to Settings.

## When no email is sent

| Case | Why |
|---|---|
| The sale was already saved | Seed Live may send one twice |
| It sold more than 24 hours ago | A late backlog shouldn't flood anyone |
| It came from the import script | That loads past sales |
| `kind` is `"other"` | Refunds and types we don't recognize aren't sales |
| The row couldn't be read | It's kept as a `FailedSale` |
| The member has since turned emails off, or left | The handler checks again before sending |

## When something fails

| Failure | What happens |
|---|---|
| Saving the job or adding its task fails | It's logged, and Seed Live still gets `200 saved`. That email is lost; a job that was saved stays `pending` as a record |
| Resend is down or over its limit | The handler throws, and the queue retries for up to an hour. Each member has their own job, so one retry never emails another member twice |
| Resend rejects the address, or the member has none | `PoisonJobError`: the job is marked failed and not retried |
| The email was sent but the job wasn't marked | The retry sends Resend the same idempotency key, so it isn't delivered twice |
| No Resend key is set | The worker starts, logs a warning and only logs emails. Receiving sales matters more than sending them |

Resend's free plan allows 100 emails a day and 3,000 a month: about 50 sales a day
with two members.

## Changes by package

**`platform`**
- `OrganizationMembership.wantsSaleEmails`, and repository methods to set it and to
  find an org's members who want sale emails.
- `EmailSender`, an interface with two versions: Resend, and one that only logs,
  for local work and tests.
- The `sendSaleEmail` job type and its queue name, `send-sale-email-queue`.

**`domain`**
- The rule that matches a reported code to a slot, and finds the slot's price when
  it sold, moves here from `SaleServiceImpl`. `api` and `worker` must agree on it.

**`worker`**
- After saving a new sale, one job per member. `dedupKey` is the org, source,
  transaction and member. The payload has ids only, never an email address.
- The `sendSaleEmail` handler.

**`api` and `web`**
- Read and change your own switch. The org and member come from the session, never
  from input.
- The Notifications card in Settings.

## Tests that prove it

- A new sale makes one job per opted-in member of its org, and none for other orgs.
- Each row under "When no email is sent" sends nothing.
- A failing job save, queue or email service leaves the sale saved and the reply `200`.
- A Clerk membership sync leaves the switch as it was.
- A member can't change another member's switch.
- Each row under "What the email says" produces that message.

## Setup, before the release that ships this

1. Jeremy creates a Resend account and adds `zenvend.app` as a sending domain.
2. Jeremy adds the DNS records Resend gives, beside the existing ones.
3. Jeremy creates a key that can only send email and saves it in Secret Manager.
   It never goes in chat or the repo.
4. `send-sale-email-queue` is created in Cloud Tasks, with retries stopping after an
   hour. The existing queues allow 100 attempts, which suits account syncing but not
   a "just sold" email.
5. The worker gets the key from Secret Manager. No new service is deployed.

## When to build more

Adding iPhone push means a second job type and a second sender; who hears about a
sale and what happened stay the same. Build a real notification system, with jobs
still doing the sending, once one of these is wanted:

- a list of notifications in the app, read and unread
- several kinds of notification across several channels
- grouping or quiet hours
