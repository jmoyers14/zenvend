import { createHash } from "node:crypto";
import { injectable } from "tsyringe";
import { FailedSaleModel } from "../../models/FailedSale.ts";
import { isDuplicateKey } from "../../utils/duplicateKey.ts";
import type { FailedSaleInput, FailedSaleRepository } from "./FailedSaleRepository.ts";

@injectable()
export class FailedSaleRepositoryImpl implements FailedSaleRepository {
  async record(orgId: string, input: FailedSaleInput): Promise<void> {
    const { source, reason, cells } = input;
    const cellsHash = createHash("sha256").update(JSON.stringify(cells)).digest("hex");
    try {
      await FailedSaleModel.updateOne(
        { orgId, source, cellsHash },
        { $setOnInsert: { reason, cells } },
        { upsert: true },
      );
    } catch (error) {
      if (!isDuplicateKey(error)) {
        throw error;
      }
    }
  }

  async countUnresolved(orgId: string): Promise<number> {
    return FailedSaleModel.countDocuments({ orgId, resolvedAt: null });
  }
}
