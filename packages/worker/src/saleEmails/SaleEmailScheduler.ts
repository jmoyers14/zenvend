import { inject, injectable } from "tsyringe";
import {
  JOB_REPOSITORY_TOKEN,
  JOB_TYPES,
  type JobRepository,
  LOGGER_TOKEN,
  type Logger,
  ORGANIZATION_MEMBERSHIP_REPOSITORY_TOKEN,
  type OrganizationMembership,
  type OrganizationMembershipRepository,
  QUEUES,
  type Sale,
  TASK_QUEUE_TOKEN,
  type TaskQueue,
  taskName,
} from "@zenvend/platform";
import type { SaleEmailPayload } from "../jobs/handlers/sendSaleEmail/saleEmailPayload.ts";

const MAX_SALE_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_WAIT_MS = 5_000;

type NewSale = Pick<Sale, "source" | "transactionId" | "soldAt" | "kind">;

/**
 * Queues an email to each member who should hear about a new sale. It never
 * throws and never waits long, because no email may affect how a sale is
 * received.
 */
@injectable()
export class SaleEmailScheduler {
  constructor(
    @inject(ORGANIZATION_MEMBERSHIP_REPOSITORY_TOKEN)
    private readonly memberships: Pick<OrganizationMembershipRepository, "findWantingSaleEmails">,
    @inject(JOB_REPOSITORY_TOKEN)
    private readonly jobs: Pick<JobRepository, "enqueuePending">,
    @inject(TASK_QUEUE_TOKEN)
    private readonly queue: TaskQueue,
    @inject(LOGGER_TOKEN)
    private readonly logger: Logger,
  ) {}

  async scheduleAll(orgId: string, sales: NewSale[]): Promise<void> {
    const scheduling = Promise.all(sales.map((sale) => this.schedule(orgId, sale)));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        this.logger.error({ orgId }, "scheduling sale emails took too long; no longer waiting");
        resolve();
      }, MAX_WAIT_MS);
    });
    await Promise.race([scheduling, timeout]);
    clearTimeout(timer);
  }

  private async schedule(orgId: string, sale: NewSale): Promise<void> {
    try {
      const members = await this.membersToEmail(orgId, sale);
      await Promise.all(members.map((member) => this.scheduleOne(member, sale)));
    } catch (err) {
      this.logger.error({ err, orgId }, "failed to find who to email about a sale");
    }
  }

  /** Who should hear about a sale. */
  private async membersToEmail(orgId: string, { kind, soldAt }: NewSale): Promise<OrganizationMembership[]> {
    const isLate = Date.now() - Date.parse(soldAt) > MAX_SALE_AGE_MS;
    if (kind !== "sale" || isLate) {
      return [];
    }
    return this.memberships.findWantingSaleEmails(orgId);
  }

  private async scheduleOne(
    { orgId, authUserId }: OrganizationMembership,
    { source, transactionId }: NewSale,
  ): Promise<void> {
    const jobType = JOB_TYPES.SEND_SALE_EMAIL;
    const dedupKey = [orgId, source, transactionId, authUserId].join(":");
    const payload: SaleEmailPayload = { orgId, source, transactionId, authUserId };
    try {
      await this.jobs.enqueuePending({ jobType, dedupKey, orgId, payload });
      await this.queue.enqueue({
        queue: QUEUES.SALE_EMAIL,
        jobType,
        name: taskName(jobType, dedupKey, 0),
        payload: { dedupKey },
      });
    } catch (err) {
      this.logger.error({ err, orgId, authUserId }, "failed to queue a sale email");
    }
  }
}
