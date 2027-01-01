import { createHash } from "node:crypto";
import type { Types } from "mongoose";
import { injectable } from "tsyringe";
import { FailedSaleModel } from "../../models/FailedSale.ts";
import { isDuplicateKey } from "../../utils/duplicateKey.ts";
import { toId } from "../../utils/ids.ts";
import type { SaleSource } from "../SaleRepository/types.ts";
import type { FailedSale, FailedSaleInput, FailedSaleRepository } from "./FailedSaleRepository.ts";

type FailedSaleDoc = Omit<FailedSale, "id"> & { _id: Types.ObjectId };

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

  async findUnresolved(orgId: string, source: SaleSource): Promise<FailedSale[]> {
    const docs = await FailedSaleModel.find({ orgId, source, resolvedAt: null })
      .sort({ receivedAt: 1, _id: 1 })
      .lean<FailedSaleDoc[]>();
    return docs.map(({ _id, source, reason, cells }) => ({ id: toId(_id), source, reason, cells }));
  }

  async markResolved(orgId: string, id: string): Promise<void> {
    await FailedSaleModel.updateOne({ _id: id, orgId, resolvedAt: null }, { resolvedAt: new Date() });
  }
}
