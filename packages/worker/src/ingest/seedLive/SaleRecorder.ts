import { inject, injectable } from "tsyringe";
import {
  MACHINE_REPOSITORY_TOKEN,
  SALE_REPOSITORY_TOKEN,
  type MachineRepository,
  type SaleRepository,
} from "@zenvend/platform";
import type { ReportedSale } from "./cantaloupeTranslator.ts";

/** The machine a sale belongs to, or why it belongs to none. */
export type SaleAttachment =
  | { machineId: string }
  | { machineId: null; reason: "no-reader-linked" | "sold-before-link" };

/** Saves reported sales and finds their machines. It never emails anyone about them. */
@injectable()
export class SaleRecorder {
  constructor(
    @inject(SALE_REPOSITORY_TOKEN)
    private readonly sales: Pick<SaleRepository, "record" | "attachOne">,
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: Pick<MachineRepository, "findByCardReader">,
  ) {}

  /** Saves the sale once, belonging to no machine until `attach`. A repeat changes nothing. */
  async record(orgId: string, sale: ReportedSale): Promise<{ alreadySaved: boolean }> {
    return this.sales.record(orgId, { ...sale, machineId: null });
  }

  /**
   * Call after `record`. In that order, a link made at the same moment either
   * finds the sale or is found here. Call it for a repeat too, in case the first
   * stopped in between.
   */
  async attach(orgId: string, sale: ReportedSale): Promise<void> {
    const { source, transactionId } = sale;
    const { machineId } = await this.attachmentFor(orgId, sale);
    if (machineId) {
      await this.sales.attachOne(orgId, { source, transactionId, machineId });
    }
  }

  async attachmentFor(
    orgId: string,
    { source, deviceId, soldAt }: Pick<ReportedSale, "source" | "deviceId" | "soldAt">,
  ): Promise<SaleAttachment> {
    const machine = await this.machines.findByCardReader(orgId, { provider: source, deviceId });
    if (!machine?.cardReaderLinkedAt) {
      return { machineId: null, reason: "no-reader-linked" };
    }
    if (soldAt < machine.cardReaderLinkedAt) {
      return { machineId: null, reason: "sold-before-link" };
    }
    return { machineId: machine.id };
  }
}
