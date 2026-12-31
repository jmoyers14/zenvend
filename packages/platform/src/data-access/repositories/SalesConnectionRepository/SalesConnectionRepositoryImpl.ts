import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import { SalesConnectionModel } from "../../models/SalesConnection.ts";
import { toId } from "../../utils/ids.ts";
import type {
  SalesConnection,
  SalesConnectionInput,
  SalesConnectionRepository,
} from "./SalesConnectionRepository.ts";

type SalesConnectionDoc = {
  _id: Types.ObjectId;
  orgId: string;
  provider: SalesConnection["provider"];
  username: string;
  passwordHash: string;
  disabledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

@injectable()
export class SalesConnectionRepositoryImpl implements SalesConnectionRepository {
  async create(orgId: string, input: SalesConnectionInput): Promise<SalesConnection> {
    const doc = await SalesConnectionModel.create({ orgId, ...input });
    return toSalesConnection(doc.toObject() as SalesConnectionDoc);
  }

  async findByUsername(username: string): Promise<SalesConnection | null> {
    const doc = await SalesConnectionModel.findOne({ username }).lean<SalesConnectionDoc | null>();
    return doc ? toSalesConnection(doc) : null;
  }
}

function toSalesConnection(doc: SalesConnectionDoc): SalesConnection {
  return {
    id: toId(doc._id),
    orgId: doc.orgId,
    provider: doc.provider,
    username: doc.username,
    passwordHash: doc.passwordHash,
    disabledAt: doc.disabledAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
