import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import { SaleModel } from "../../models/Sale.ts";
import { isDuplicateKey } from "../../utils/duplicateKey.ts";
import { toId } from "../../utils/ids.ts";
import type { CardReader } from "../MachineRepository/types.ts";
import type {
  Sale,
  SaleInput,
  SaleItem,
  SaleRepository,
  SaleSource,
  SoldItem,
  UnattachedSales,
} from "./SaleRepository.ts";

type SaleDoc = Omit<Sale, "machineId" | "soldAt"> & {
  machineId: Types.ObjectId | null;
  soldAt: Date;
};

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

  async findByTransaction(
    orgId: string,
    { source, transactionId }: { source: SaleSource; transactionId: string },
  ): Promise<Sale | null> {
    const doc = await SaleModel.findOne({ orgId, source, transactionId }).lean<SaleDoc | null>();
    return doc ? toSale(doc) : null;
  }

  async attachOne(
    orgId: string,
    { source, transactionId, machineId }: { source: SaleSource; transactionId: string; machineId: string },
  ): Promise<void> {
    await SaleModel.updateOne({ orgId, source, transactionId, machineId: null }, { machineId });
  }

  async attachAllFromReader(
    orgId: string,
    { cardReader, machineId, soldFrom }: { cardReader: CardReader; machineId: string; soldFrom: string },
  ): Promise<void> {
    await SaleModel.updateMany(
      { orgId, ...reportedBy(cardReader), soldAt: { $gte: new Date(soldFrom) } },
      { machineId },
    );
  }

  async detachAllFromReader(
    orgId: string,
    {
      cardReader,
      machineId,
      soldFrom,
      soldBefore,
    }: { cardReader: CardReader; machineId: string; soldFrom: string; soldBefore: string },
  ): Promise<void> {
    await SaleModel.updateMany(
      {
        orgId,
        ...reportedBy(cardReader),
        machineId,
        soldAt: { $gte: new Date(soldFrom), $lt: new Date(soldBefore) },
      },
      { machineId: null },
    );
  }

  async detachAllFromMachine(orgId: string, machineId: string): Promise<void> {
    await SaleModel.updateMany({ orgId, machineId }, { machineId: null });
  }

  async findByMachine(orgId: string, machineId: string): Promise<Sale[]> {
    const docs = await SaleModel.find({ orgId, machineId }).sort({ soldAt: -1 }).lean<SaleDoc[]>();
    return docs.map(toSale);
  }

  async findSoldItems(
    orgId: string,
    { cardReader, machineId }: { cardReader: CardReader; machineId: string },
  ): Promise<SoldItem[]> {
    const docs = await SaleModel.find({ orgId, ...reportedBy(cardReader), machineId, kind: "sale" })
      .select({ soldAt: 1, items: 1 })
      .sort({ soldAt: -1 })
      .lean<{ soldAt: Date; items: SaleItem[] }[]>();
    return docs.flatMap(({ soldAt, items }) =>
      items.map(({ reportedSlotCode, priceCents }) => ({
        reportedSlotCode,
        priceCents,
        soldAt: soldAt.toISOString(),
      })),
    );
  }

  async countUnattached(orgId: string): Promise<UnattachedSales[]> {
    const groups = await SaleModel.aggregate<{
      _id: { source: SaleSource; deviceId: string };
      saleCount: number;
    }>([
      { $match: { orgId, machineId: null, kind: "sale" } },
      { $group: { _id: { source: "$source", deviceId: "$deviceId" }, saleCount: { $sum: 1 } } },
      { $sort: { saleCount: -1, "_id.deviceId": 1 } },
    ]);
    return groups.map(({ _id, saleCount }) => ({
      cardReader: { provider: _id.source, deviceId: _id.deviceId },
      saleCount,
    }));
  }
}

const toSale = (doc: SaleDoc): Sale => ({
  source: doc.source,
  transactionId: doc.transactionId,
  deviceId: doc.deviceId,
  machineId: toId(doc.machineId),
  soldAt: doc.soldAt.toISOString(),
  kind: doc.kind,
  sourceTypeCode: doc.sourceTypeCode,
  paymentMethod: doc.paymentMethod,
  items: doc.items.map(({ reportedSlotCode, priceCents }) => ({ reportedSlotCode, priceCents })),
  surchargeCents: doc.surchargeCents,
  totalCents: doc.totalCents,
  issues: doc.issues,
});

const reportedBy = ({ provider, deviceId }: CardReader) => ({ source: provider, deviceId });
