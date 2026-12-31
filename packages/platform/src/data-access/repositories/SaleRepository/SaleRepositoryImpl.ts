import { injectable } from "tsyringe";
import { SaleModel } from "../../models/Sale.ts";
import { isDuplicateKey } from "../../utils/duplicateKey.ts";
import type { SaleInput, SaleRepository } from "./SaleRepository.ts";

@injectable()
export class SaleRepositoryImpl implements SaleRepository {
  async record(orgId: string, input: SaleInput): Promise<{ alreadySaved: boolean }> {
    const { source, transactionId, soldAt, ...rest } = input;
    try {
      const result = await SaleModel.updateOne(
        { orgId, source, transactionId },
        { $setOnInsert: { ...rest, soldAt: new Date(soldAt) } },
        { upsert: true },
      );
      return { alreadySaved: result.upsertedCount === 0 };
    } catch (error) {
      if (!isDuplicateKey(error)) {
        throw error;
      }
      return { alreadySaved: true };
    }
  }
}
