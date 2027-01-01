import { inject, injectable } from "tsyringe";
import {
  type Email,
  EMAIL_SENDER_TOKEN,
  EmailRejectedError,
  type EmailSender,
  type Job,
  MACHINE_REPOSITORY_TOKEN,
  type MachineRepository,
  ORGANIZATION_MEMBERSHIP_REPOSITORY_TOKEN,
  type OrganizationMembershipRepository,
  PLANOGRAM_REPOSITORY_TOKEN,
  type PlanogramRepository,
  PRODUCT_REPOSITORY_TOKEN,
  type ProductRepository,
  type Sale,
  SALE_REPOSITORY_TOKEN,
  type SaleRepository,
  USER_REPOSITORY_TOKEN,
  type UserRepository,
} from "@zenvend/platform";
import type { JobHandler } from "../../JobHandler.ts";
import { PoisonJobError } from "../../PoisonJobError.ts";
import { buildSaleEmail } from "./buildSaleEmail.ts";
import { saleEmailPayloadSchema } from "./saleEmailPayload.ts";

const FROM = "Zenvend <sales@zenvend.app>";

/**
 * Emails one member about one sale. Everything is read when it runs, so a
 * member who has since turned emails off or left gets nothing.
 *
 * Idempotent through the email's key: a retry after a send that went through
 * delivers nothing more.
 */
@injectable()
export class SendSaleEmailHandler implements JobHandler {
  constructor(
    @inject(SALE_REPOSITORY_TOKEN)
    private readonly sales: SaleRepository,
    @inject(ORGANIZATION_MEMBERSHIP_REPOSITORY_TOKEN)
    private readonly memberships: OrganizationMembershipRepository,
    @inject(USER_REPOSITORY_TOKEN)
    private readonly users: UserRepository,
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: Pick<MachineRepository, "findByIdIncludingDeleted">,
    @inject(PLANOGRAM_REPOSITORY_TOKEN)
    private readonly planograms: Pick<PlanogramRepository, "findByMachine">,
    @inject(PRODUCT_REPOSITORY_TOKEN)
    private readonly products: Pick<ProductRepository, "findByIdsIncludingDeleted">,
    @inject(EMAIL_SENDER_TOKEN)
    private readonly emails: EmailSender,
  ) {}

  async handle(job: Job): Promise<{ status: "sent" | "no-longer-wanted" }> {
    const payload = saleEmailPayloadSchema.safeParse(job.payload);
    if (!payload.success) {
      throw new PoisonJobError("unreadable payload");
    }
    const { orgId, source, transactionId, authUserId } = payload.data;

    const sale = await this.sales.findByTransaction(orgId, { source, transactionId });
    if (!sale) {
      throw new PoisonJobError("sale missing");
    }
    const membership = await this.memberships.findByOrgAndUser(orgId, authUserId);
    if (!membership?.wantsSaleEmails) {
      return { status: "no-longer-wanted" };
    }
    const user = await this.users.findByAuthId(authUserId);
    if (!user?.email) {
      throw new PoisonJobError("member has no email address");
    }

    const message = await this.buildMessage(orgId, sale);
    await this.send({
      ...message,
      from: FROM,
      to: user.email,
      idempotencyKey: `${job.jobType}:${job.dedupKey}`,
    });
    return { status: "sent" };
  }

  private async buildMessage(orgId: string, sale: Sale): Promise<Pick<Email, "subject" | "text">> {
    const machine = sale.machineId ? await this.machines.findByIdIncludingDeleted(orgId, sale.machineId) : null;
    const planograms = machine ? await this.planograms.findByMachine(orgId, machine.id) : [];
    const productIds = new Set(planograms.flatMap(({ slots }) => slots.map(({ productId }) => productId)));
    const products = await this.products.findByIdsIncludingDeleted(orgId, [...productIds]);
    const productNameById = new Map(products.map(({ id, name }) => [id, name]));
    return buildSaleEmail({ sale, machine, planograms, productNameById });
  }

  private async send(email: Email): Promise<void> {
    try {
      await this.emails.send(email);
    } catch (error) {
      if (error instanceof EmailRejectedError) {
        throw new PoisonJobError(error.message);
      }
      throw error;
    }
  }
}
