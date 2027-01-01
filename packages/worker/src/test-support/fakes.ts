import type {
  CardReader,
  Email,
  EmailSender,
  FailedSale,
  FailedSaleInput,
  FailedSaleRepository,
  Job,
  JobInput,
  JobRepository,
  JobStatus,
  LogFn,
  Logger,
  Machine,
  MachineRepository,
  Organization,
  OrganizationInput,
  OrganizationMembership,
  OrganizationMembershipInput,
  OrganizationMembershipRepository,
  OrganizationRepository,
  Planogram,
  PlanogramRepository,
  Product,
  ProductRepository,
  RecordedWebhookEvent,
  Sale,
  SaleInput,
  SaleRepository,
  SaleSource,
  SalesConnection,
  SalesConnectionInput,
  SalesConnectionRepository,
  TaskQueue,
  TaskRequest,
  UnattachedSales,
  User,
  UserInput,
  UserRepository,
  VerifiedWebhook,
  WebhookEvent,
  WebhookEventInput,
  WebhookEventRepository,
  WebhookSource,
  WebhookVerifier,
} from "@zenvend/platform";

/**
 * Hand-written in-memory fakes for the ports the worker depends on, matching the
 * house convention (see packages/api/src/services/test-support/fakes.ts): real
 * classes implementing the port, not mock()/spy objects, so a port change is a
 * compile error rather than a silently stale double.
 *
 * Each records what it was asked to do, because most of what's worth asserting
 * about ingestion is *ordering* and *absence* — "the job row was written before
 * the task", "nothing was persisted at all".
 */

const TIMESTAMP = "2026-01-01T00:00:00.000Z";

/** A logger that satisfies the port and does nothing. */
export const noopLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  child: () => noopLogger,
};

/** A verifier that accepts everything, returning a fixed verified event. */
export class FakeWebhookVerifier implements WebhookVerifier {
  constructor(private readonly result: VerifiedWebhook | null) {}

  async verify(): Promise<VerifiedWebhook | null> {
    return this.result;
  }
}

export class FakeWebhookEventRepository implements WebhookEventRepository {
  public recorded: WebhookEventInput[] = [];
  private readonly byKey = new Map<string, WebhookEvent>();

  /** Pre-load an event so a handler can resolve it without an ingest run. */
  seed(event: WebhookEvent): void {
    this.byKey.set(`${event.source}:${event.sourceEventId}`, event);
  }

  async record(input: WebhookEventInput): Promise<RecordedWebhookEvent> {
    this.recorded.push(input);
    const key = `${input.source}:${input.sourceEventId}`;
    const existing = this.byKey.get(key);
    if (existing) {
      // $setOnInsert semantics: the stored payload stays the first one we saw.
      return { event: existing, alreadySeen: true };
    }
    const event: WebhookEvent = {
      id: `evt_${this.byKey.size + 1}`,
      receivedAt: TIMESTAMP,
      ...input,
    };
    this.byKey.set(key, event);
    return { event, alreadySeen: false };
  }

  async findBySourceEventId(
    source: WebhookSource,
    sourceEventId: string,
  ): Promise<WebhookEvent | null> {
    return this.byKey.get(`${source}:${sourceEventId}`) ?? null;
  }
}

/** A WebhookEventRepository that only ever resolves the one event under test. */
export const eventsReturning = (
  found: WebhookEvent | null,
): WebhookEventRepository => ({
  record: async () => {
    throw new Error("record must not be called from a handler");
  },
  findBySourceEventId: async () => found,
});

export class FakeJobRepository implements JobRepository {
  /** Lifecycle transitions in order, for asserting what the runner did. */
  public calls: string[] = [];
  private readonly byKey = new Map<string, Job>();
  private nextId = 1;

  seed(job: Job): void {
    this.byKey.set(`${job.jobType}:${job.dedupKey}`, job);
  }

  async enqueuePending(input: JobInput): Promise<Job> {
    this.calls.push("enqueuePending");
    const key = `${input.jobType}:${input.dedupKey}`;
    const existing = this.byKey.get(key);
    if (existing) {
      // $setOnInsert: a redelivery must find the row exactly as it left it —
      // never reset back to pending.
      return existing;
    }
    const job: Job = {
      id: `job_${this.nextId++}`,
      result: null,
      status: "pending",
      attempts: 0,
      lastError: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      ...input,
    };
    this.byKey.set(key, job);
    return job;
  }

  async markRunning(id: string): Promise<Job | null> {
    this.calls.push("markRunning");
    return this.mutate(id, (job) => ({
      ...job,
      status: "running",
      attempts: job.attempts + 1,
    }));
  }

  async markSucceeded(id: string, result?: unknown): Promise<Job | null> {
    this.calls.push("markSucceeded");
    return this.mutate(id, (job) => ({
      ...job,
      status: "succeeded",
      result: result ?? null,
      lastError: null,
    }));
  }

  async markFailed(id: string, error: string): Promise<Job | null> {
    this.calls.push("markFailed");
    return this.mutate(id, (job) => ({
      ...job,
      status: "failed",
      lastError: error,
    }));
  }

  async findByKey(jobType: string, dedupKey: string): Promise<Job | null> {
    return this.byKey.get(`${jobType}:${dedupKey}`) ?? null;
  }

  async findForOrg(orgId: string, id: string): Promise<Job | null> {
    const job = this.find(id);
    return job?.orgId === orgId ? job : null;
  }

  async findByStatus(status: JobStatus, limit: number): Promise<Job[]> {
    return [...this.byKey.values()]
      .filter((job) => job.status === status)
      .slice(0, limit);
  }

  private find(id: string): Job | null {
    return [...this.byKey.values()].find((job) => job.id === id) ?? null;
  }

  private mutate(id: string, change: (job: Job) => Job): Job | null {
    for (const [key, job] of this.byKey) {
      if (job.id === id) {
        const next = change(job);
        this.byKey.set(key, next);
        return next;
      }
    }
    return null;
  }
}

export class FakeTaskQueue implements TaskQueue {
  public enqueued: TaskRequest[] = [];

  async enqueue(request: TaskRequest): Promise<void> {
    this.enqueued.push(request);
  }
}

export class FakeUserRepository implements UserRepository {
  public upserts: UserInput[] = [];
  public deleted: string[] = [];
  /** By auth user id. */
  public emails: Record<string, string | null> = {};

  async upsertByAuthId(input: UserInput): Promise<User> {
    this.upserts.push(input);
    return {
      id: "user_1",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      ...input,
    };
  }

  async findByAuthId(authUserId: string): Promise<User | null> {
    const email = this.emails[authUserId];
    if (email === undefined) {
      return null;
    }
    return {
      id: "user_1",
      authUserId,
      email,
      firstName: null,
      lastName: null,
      imageUrl: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
    };
  }

  async deleteByAuthId(authUserId: string): Promise<void> {
    this.deleted.push(authUserId);
  }
}

export class FakeOrganizationRepository implements OrganizationRepository {
  public upserts: OrganizationInput[] = [];
  public softDeleted: string[] = [];

  async upsertByOrgId(input: OrganizationInput): Promise<Organization> {
    this.upserts.push(input);
    return {
      id: "organization_1",
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      ...input,
    };
  }

  async findByOrgId(): Promise<Organization | null> {
    return null;
  }

  async softDeleteByOrgId(orgId: string): Promise<void> {
    this.softDeleted.push(orgId);
  }
}

export class FakeOrganizationMembershipRepository
  implements OrganizationMembershipRepository
{
  public upserts: OrganizationMembershipInput[] = [];
  public softDeleted: Array<{ orgId: string; authUserId: string }> = [];
  private readonly rows: OrganizationMembership[] = [];

  /** Adds a current member. */
  seed(orgId: string, authUserId: string, { wantsSaleEmails }: { wantsSaleEmails: boolean }): void {
    this.rows.push({
      id: `membership_${this.rows.length + 1}`,
      orgId,
      authUserId,
      role: "org:member",
      wantsSaleEmails,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
    });
  }

  async findByOrgAndUser(orgId: string, authUserId: string): Promise<OrganizationMembership | null> {
    return this.rows.find((row) => row.orgId === orgId && row.authUserId === authUserId) ?? null;
  }

  async findWantingSaleEmails(orgId: string): Promise<OrganizationMembership[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.wantsSaleEmails);
  }

  async setWantsSaleEmails(): Promise<never> {
    throw new Error("the worker never changes a member's choice");
  }

  async upsertByOrgAndUser(
    input: OrganizationMembershipInput,
  ): Promise<OrganizationMembership> {
    this.upserts.push(input);
    return {
      id: "membership_1",
      wantsSaleEmails: false,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      ...input,
    };
  }

  async findByOrg(): Promise<OrganizationMembership[]> {
    return [];
  }

  async findByUser(): Promise<OrganizationMembership[]> {
    return [];
  }

  async softDeleteByOrgAndUser(
    orgId: string,
    authUserId: string,
  ): Promise<void> {
    this.softDeleted.push({ orgId, authUserId });
  }
}

export class FakeSaleRepository implements SaleRepository {
  public saved: Array<SaleInput & { orgId: string }> = [];

  async record(orgId: string, input: SaleInput): Promise<{ alreadySaved: boolean }> {
    const alreadySaved = this.saved.some(
      (sale) =>
        sale.orgId === orgId && sale.source === input.source && sale.transactionId === input.transactionId,
    );
    if (!alreadySaved) {
      this.saved.push({ orgId, ...input });
    }
    return { alreadySaved };
  }

  async findByTransaction(
    orgId: string,
    { source, transactionId }: { source: SaleSource; transactionId: string },
  ): Promise<Sale | null> {
    return (
      this.saved.find(
        (sale) => sale.orgId === orgId && sale.source === source && sale.transactionId === transactionId,
      ) ?? null
    );
  }

  async attachOne(
    orgId: string,
    { source, transactionId, machineId }: { source: SaleSource; transactionId: string; machineId: string },
  ): Promise<void> {
    const sale = this.saved.find(
      (saved) => saved.orgId === orgId && saved.source === source && saved.transactionId === transactionId,
    );
    if (sale) {
      sale.machineId ??= machineId;
    }
  }

  async attachAllFromReader(): Promise<void> {
    throw new Error("the worker never attaches past sales");
  }

  async detachAllFromReader(): Promise<void> {
    throw new Error("the worker never detaches sales");
  }

  async detachAllFromMachine(): Promise<void> {
    throw new Error("the worker never detaches sales");
  }

  async findByMachine(): Promise<never[]> {
    return [];
  }

  async findSoldItems(): Promise<never[]> {
    return [];
  }

  async countUnattached(): Promise<UnattachedSales[]> {
    return [];
  }
}

export const buildMachine = (over: Partial<Machine> = {}): Machine => ({
  id: "machine_1",
  locationId: "location_1",
  name: "Break Room",
  kind: "combo",
  make: null,
  model: null,
  serial: null,
  tagCode: null,
  templateId: null,
  slots: [],
  cardReader: null,
  cardReaderLinkedAt: null,
  slotCodeMappings: [],
  active: true,
  createdAt: TIMESTAMP,
  updatedAt: TIMESTAMP,
  ...over,
});

export class FakeMachineRepository
  implements Pick<MachineRepository, "findByCardReader" | "findByIdIncludingDeleted">
{
  private readonly rows: Array<{ orgId: string; machine: Machine }> = [];

  /** Puts a card reader on a machine, taking it off any other. */
  link(
    orgId: string,
    { machineId, cardReader, linkedAt }: { machineId: string; cardReader: CardReader; linkedAt: string | null },
  ): void {
    const others = this.rows.filter((row) => row.orgId !== orgId || row.machine.cardReader?.deviceId !== cardReader.deviceId);
    this.rows.splice(0, this.rows.length, ...others, {
      orgId,
      machine: buildMachine({ id: machineId, cardReader, cardReaderLinkedAt: linkedAt }),
    });
  }

  async findByCardReader(orgId: string, { provider, deviceId }: CardReader): Promise<Machine | null> {
    const row = this.rows.find(
      ({ machine, ...saved }) =>
        saved.orgId === orgId &&
        machine.cardReader?.provider === provider &&
        machine.cardReader.deviceId === deviceId,
    );
    return row?.machine ?? null;
  }

  async findByIdIncludingDeleted(orgId: string, id: string): Promise<Machine | null> {
    return this.rows.find((row) => row.orgId === orgId && row.machine.id === id)?.machine ?? null;
  }

  /** Adds a machine as it is, card reader or not. */
  seed(orgId: string, machine: Machine): void {
    this.rows.push({ orgId, machine });
  }
}

export class FakePlanogramRepository implements Pick<PlanogramRepository, "findByMachine"> {
  /** Newest first. */
  public rows: Array<Planogram & { orgId: string }> = [];

  async findByMachine(orgId: string, machineId: string): Promise<Planogram[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.machineId === machineId);
  }
}

export class FakeProductRepository implements Pick<ProductRepository, "findByIdsIncludingDeleted"> {
  public rows: Array<Product & { orgId: string }> = [];

  async findByIdsIncludingDeleted(orgId: string, ids: string[]): Promise<Product[]> {
    return this.rows.filter((row) => row.orgId === orgId && ids.includes(row.id));
  }
}

export class FakeEmailSender implements EmailSender {
  public sent: Email[] = [];

  async send(email: Email): Promise<void> {
    this.sent.push(email);
  }
}

export class FakeFailedSaleRepository implements FailedSaleRepository {
  public saved: Array<FailedSaleInput & { orgId: string }> = [];
  /** Ids are positions in `saved`. */
  public readonly resolvedIds = new Set<string>();

  async record(orgId: string, input: FailedSaleInput): Promise<void> {
    const cells = JSON.stringify(input.cells);
    if (!this.saved.some((row) => row.orgId === orgId && JSON.stringify(row.cells) === cells)) {
      this.saved.push({ orgId, ...input });
    }
  }

  async countUnresolved(orgId: string): Promise<number> {
    return this.rows().filter((row) => row.orgId === orgId && !this.resolvedIds.has(row.id)).length;
  }

  async findUnresolved(orgId: string, source: SaleSource): Promise<FailedSale[]> {
    return this.rows()
      .filter((row) => row.orgId === orgId && row.source === source && !this.resolvedIds.has(row.id))
      .map(({ id, source, reason, cells }) => ({ id, source, reason, cells }));
  }

  async markResolved(orgId: string, id: string): Promise<void> {
    if (this.rows().some((row) => row.orgId === orgId && row.id === id)) {
      this.resolvedIds.add(id);
    }
  }

  private rows(): Array<FailedSale & { orgId: string }> {
    return this.saved.map((row, index) => ({ ...row, id: String(index) }));
  }
}

export class FakeSalesConnectionRepository implements SalesConnectionRepository {
  public connections: SalesConnection[] = [];

  async create(orgId: string, input: SalesConnectionInput): Promise<SalesConnection> {
    const connection: SalesConnection = {
      id: `connection_${this.connections.length + 1}`,
      orgId,
      disabledAt: null,
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
      ...input,
    };
    this.connections.push(connection);
    return connection;
  }

  async findByUsername(username: string): Promise<SalesConnection | null> {
    return this.connections.find((connection) => connection.username === username) ?? null;
  }
}

/** Keeps every line, child bindings and error stacks included, as one searchable string. */
export class RecordingLogger implements Logger {
  public readonly lines: string[];
  private readonly bindings: Record<string, unknown>;

  constructor(lines: string[] = [], bindings: Record<string, unknown> = {}) {
    this.lines = lines;
    this.bindings = bindings;
  }

  debug = this.write("debug");
  info = this.write("info");
  warn = this.write("warn");
  error = this.write("error");
  fatal = this.write("fatal");

  child(bindings: Record<string, unknown>): Logger {
    return new RecordingLogger(this.lines, { ...this.bindings, ...bindings });
  }

  get text(): string {
    return this.lines.join("\n");
  }

  private write(level: string): LogFn {
    return (first: string | Record<string, unknown>, message?: string): void => {
      const isError = (value: unknown): value is Error => value instanceof Error;
      const line = { level, ...this.bindings, first, message };
      this.lines.push(
        JSON.stringify(line, (_key, value) =>
          isError(value) ? { ...value, message: value.message, stack: value.stack } : value,
        ),
      );
    };
  }
}
