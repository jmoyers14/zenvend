import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import type { CalendarDate } from "@zenvend/domain";
import { StorageCountModel } from "../../models/StorageCount.ts";
import { toId } from "../../utils/ids.ts";
import type {
  StorageCount,
  StorageCountInput,
  StorageCountRepository,
  StorageCountStatus,
  StorageCountUpdate,
} from "./StorageCountRepository.ts";

type StorageCountDoc = {
  _id: Types.ObjectId;
  countedOn: string;
  status: StorageCountStatus;
  lines: { productId: Types.ObjectId; units: number }[];
  notes?: string | null;
  clientRequestId: string;
  createdAt: Date;
  updatedAt: Date;
};

const NEWEST_DAY_FIRST = { countedOn: -1, _id: -1 } as const;

@injectable()
export class StorageCountRepositoryImpl implements StorageCountRepository {
  async findByOrg(orgId: string): Promise<StorageCount[]> {
    const docs = await StorageCountModel.find({ orgId, deletedAt: null })
      .sort(NEWEST_DAY_FIRST)
      .lean<StorageCountDoc[]>();
    return docs.map(toStorageCount);
  }

  async findById(orgId: string, id: string): Promise<StorageCount | null> {
    const doc = await StorageCountModel.findOne({ _id: id, orgId, deletedAt: null }).lean<StorageCountDoc | null>();
    return doc ? toStorageCount(doc) : null;
  }

  async findByDay(orgId: string, countedOn: CalendarDate): Promise<StorageCount | null> {
    const doc = await StorageCountModel.findOne({ orgId, countedOn, deletedAt: null }).lean<StorageCountDoc | null>();
    return doc ? toStorageCount(doc) : null;
  }

  async findLatestOnOrBefore(
    orgId: string,
    day: CalendarDate,
    options: { status?: StorageCountStatus } = {},
  ): Promise<StorageCount | null> {
    // "YYYY-MM-DD" sorts as a date, so the string comparison is a date comparison.
    const doc = await StorageCountModel.findOne({
      orgId,
      deletedAt: null,
      countedOn: { $lte: day },
      ...(options.status ? { status: options.status } : {}),
    })
      .sort(NEWEST_DAY_FIRST)
      .lean<StorageCountDoc | null>();
    return doc ? toStorageCount(doc) : null;
  }

  async findByClientRequestId(orgId: string, clientRequestId: string): Promise<StorageCount | null> {
    const doc = await StorageCountModel.findOne({ orgId, clientRequestId }).lean<StorageCountDoc | null>();
    return doc ? toStorageCount(doc) : null;
  }

  async create(orgId: string, data: StorageCountInput): Promise<StorageCount> {
    const doc = await StorageCountModel.create({ orgId, ...data });
    return toStorageCount(doc.toObject() as StorageCountDoc);
  }

  async update(orgId: string, id: string, data: StorageCountUpdate): Promise<StorageCount | null> {
    const doc = await StorageCountModel.findOneAndUpdate({ _id: id, orgId, deletedAt: null }, data, {
      returnDocument: "after",
    }).lean<StorageCountDoc | null>();
    return doc ? toStorageCount(doc) : null;
  }

  async markComplete(orgId: string, id: string): Promise<StorageCount | null> {
    const doc = await StorageCountModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null },
      { status: "complete" },
      { returnDocument: "after" },
    ).lean<StorageCountDoc | null>();
    return doc ? toStorageCount(doc) : null;
  }

  async softDelete(orgId: string, id: string): Promise<void> {
    await StorageCountModel.updateOne({ _id: id, orgId, deletedAt: null }, { deletedAt: new Date() });
  }
}

function toStorageCount(doc: StorageCountDoc): StorageCount {
  return {
    id: toId(doc._id),
    countedOn: doc.countedOn,
    status: doc.status,
    lines: doc.lines.map((line) => ({ productId: toId(line.productId), units: line.units })),
    notes: doc.notes ?? null,
    clientRequestId: doc.clientRequestId,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
