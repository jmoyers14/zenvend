import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import { MachineModel } from "../../models/Machine.ts";
import { toId } from "../../utils/ids.ts";
import type {
  CardReader,
  Machine,
  MachineRepository,
  MachineWrite,
  SlotCodeMapping,
  UnfinishedCardReaderLink,
} from "./MachineRepository.ts";

type MachineDoc = {
  _id: Types.ObjectId;
  locationId: Types.ObjectId;
  name: string;
  kind: "snack" | "drink" | "combo";
  make?: string | null;
  model?: string | null;
  serial?: string | null;
  tagCode?: string | null;
  templateId?: Types.ObjectId | null;
  slots?: string[][];
  cardReader?: CardReader | null;
  cardReaderLinkedAt?: Date | null;
  slotCodeMappings?: SlotCodeMapping[];
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type UnfinishedLinkDoc = {
  _id: Types.ObjectId;
  cardReader: CardReader;
  cardReaderLinkedAt: Date;
  unfinishedCardReaderLink: { attemptId: string; previouslyLinkedAt: Date | null };
};

@injectable()
export class MachineRepositoryImpl implements MachineRepository {
  async findByOrg(orgId: string): Promise<Machine[]> {
    const docs = await MachineModel.find({ orgId, deletedAt: null })
      .sort({ name: 1 })
      .lean<MachineDoc[]>();
    return docs.map(toMachine);
  }

  async findById(orgId: string, id: string): Promise<Machine | null> {
    const doc = await MachineModel.findOne({
      _id: id,
      orgId,
      deletedAt: null,
    }).lean<MachineDoc | null>();
    return doc ? toMachine(doc) : null;
  }

  async findByIdIncludingDeleted(
    orgId: string,
    id: string,
  ): Promise<Machine | null> {
    const doc = await MachineModel.findOne({
      _id: id,
      orgId,
    }).lean<MachineDoc | null>();
    return doc ? toMachine(doc) : null;
  }

  async findByTagCode(orgId: string, tagCode: string): Promise<Machine | null> {
    const doc = await MachineModel.findOne({
      orgId,
      tagCode,
      deletedAt: null,
    }).lean<MachineDoc | null>();
    return doc ? toMachine(doc) : null;
  }

  async findByCardReader(orgId: string, cardReader: CardReader): Promise<Machine | null> {
    const doc = await MachineModel.findOne({
      orgId,
      ...cardReaderFilter(cardReader),
      deletedAt: null,
    }).lean<MachineDoc | null>();
    return doc ? toMachine(doc) : null;
  }

  async countByLocation(orgId: string, locationId: string): Promise<number> {
    return MachineModel.countDocuments({ orgId, locationId, deletedAt: null });
  }

  async create(orgId: string, data: MachineWrite): Promise<Machine> {
    const doc = await MachineModel.create({ orgId, ...data });
    return toMachine(doc.toObject() as unknown as MachineDoc);
  }

  async update(
    orgId: string,
    id: string,
    data: MachineWrite,
    { currentCardReader }: { currentCardReader: CardReader | null },
  ): Promise<Machine | null> {
    const doc = await MachineModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null, ...cardReaderFilter(currentCardReader) },
      data,
      { returnDocument: "after" },
    ).lean<MachineDoc | null>();
    return doc ? toMachine(doc) : null;
  }

  async linkCardReader(
    orgId: string,
    { machineId, cardReader, linkedAt, attemptId }: Omit<UnfinishedCardReaderLink, "previouslyLinkedAt">,
  ): Promise<{ machine: Machine; link: UnfinishedCardReaderLink } | null> {
    const hasSameReader = {
      $and: [
        { $eq: ["$cardReader.provider", { $literal: cardReader.provider }] },
        { $eq: ["$cardReader.deviceId", { $literal: cardReader.deviceId }] },
      ],
    };
    const doc = await MachineModel.findOneAndUpdate(
      { _id: machineId, orgId, deletedAt: null },
      [
        {
          $set: {
            cardReader: { $literal: { provider: cardReader.provider, deviceId: cardReader.deviceId } },
            cardReaderLinkedAt: new Date(linkedAt),
            unfinishedCardReaderLink: {
              attemptId: { $literal: attemptId },
              previouslyLinkedAt: {
                $cond: [
                  hasSameReader,
                  // $min skips a date that's null or missing.
                  { $min: ["$cardReaderLinkedAt", "$unfinishedCardReaderLink.previouslyLinkedAt"] },
                  null,
                ],
              },
            },
          },
        },
      ],
      { returnDocument: "after", updatePipeline: true },
    ).lean<(MachineDoc & UnfinishedLinkDoc) | null>();
    return doc ? { machine: toMachine(doc), link: toUnfinishedLink(doc) } : null;
  }

  async findUnfinishedCardReaderLinks(orgId: string): Promise<UnfinishedCardReaderLink[]> {
    const docs = await MachineModel.find({
      orgId,
      deletedAt: null,
      "unfinishedCardReaderLink.attemptId": { $type: "string" },
    })
      .select({ cardReader: 1, cardReaderLinkedAt: 1, unfinishedCardReaderLink: 1 })
      .lean<UnfinishedLinkDoc[]>();
    return docs.map(toUnfinishedLink);
  }

  async finishCardReaderLink(
    orgId: string,
    { machineId, attemptId }: { machineId: string; attemptId: string },
  ): Promise<boolean> {
    const result = await MachineModel.updateOne(
      { _id: machineId, orgId, deletedAt: null, "unfinishedCardReaderLink.attemptId": attemptId },
      { unfinishedCardReaderLink: null },
    );
    return result.matchedCount > 0;
  }

  async reopenCardReaderLink(
    orgId: string,
    { machineId, cardReader, linkedAt, attemptId, previouslyLinkedAt }: UnfinishedCardReaderLink,
  ): Promise<UnfinishedCardReaderLink | null> {
    const doc = await MachineModel.findOneAndUpdate(
      {
        _id: machineId,
        orgId,
        deletedAt: null,
        ...cardReaderFilter(cardReader),
        cardReaderLinkedAt: new Date(linkedAt),
      },
      [
        {
          $set: {
            unfinishedCardReaderLink: {
              attemptId: { $literal: attemptId },
              previouslyLinkedAt: {
                $min: [
                  "$unfinishedCardReaderLink.previouslyLinkedAt",
                  previouslyLinkedAt && new Date(previouslyLinkedAt),
                ],
              },
            },
          },
        },
      ],
      { returnDocument: "after", updatePipeline: true },
    ).lean<UnfinishedLinkDoc | null>();
    return doc ? toUnfinishedLink(doc) : null;
  }

  async removeCardReader(
    orgId: string,
    cardReader: CardReader,
    { exceptMachineId }: { exceptMachineId: string },
  ): Promise<void> {
    await MachineModel.updateMany(
      { orgId, ...cardReaderFilter(cardReader), _id: { $ne: exceptMachineId }, deletedAt: null },
      { cardReader: null, cardReaderLinkedAt: null, unfinishedCardReaderLink: null },
    );
  }

  async setSlotCodeMappings(
    orgId: string,
    id: string,
    slotCodeMappings: SlotCodeMapping[],
  ): Promise<Machine | null> {
    const doc = await MachineModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null },
      { slotCodeMappings },
      { returnDocument: "after" },
    ).lean<MachineDoc | null>();
    return doc ? toMachine(doc) : null;
  }

  async softDelete(orgId: string, id: string): Promise<void> {
    await MachineModel.updateOne(
      { _id: id, orgId, deletedAt: null },
      { deletedAt: new Date() },
    );
  }
}

const cardReaderFilter = (cardReader: CardReader | null) =>
  cardReader
    ? {
        "cardReader.provider": cardReader.provider,
        "cardReader.deviceId": cardReader.deviceId,
      }
    : { cardReader: null };

const toUnfinishedLink = (doc: UnfinishedLinkDoc): UnfinishedCardReaderLink => ({
  machineId: toId(doc._id),
  cardReader: { provider: doc.cardReader.provider, deviceId: doc.cardReader.deviceId },
  linkedAt: doc.cardReaderLinkedAt.toISOString(),
  attemptId: doc.unfinishedCardReaderLink.attemptId,
  previouslyLinkedAt: doc.unfinishedCardReaderLink.previouslyLinkedAt?.toISOString() ?? null,
});

function toMachine(doc: MachineDoc): Machine {
  return {
    id: toId(doc._id),
    locationId: toId(doc.locationId),
    name: doc.name,
    kind: doc.kind,
    make: doc.make ?? null,
    model: doc.model ?? null,
    serial: doc.serial ?? null,
    tagCode: doc.tagCode ?? null,
    templateId: toId(doc.templateId),
    slots: (doc.slots ?? []).map((shelf) => [...shelf]),
    cardReader: doc.cardReader
      ? { provider: doc.cardReader.provider, deviceId: doc.cardReader.deviceId }
      : null,
    cardReaderLinkedAt: doc.cardReaderLinkedAt?.toISOString() ?? null,
    slotCodeMappings: (doc.slotCodeMappings ?? []).map(({ reportedSlotCode, slotCode }) => ({
      reportedSlotCode,
      slotCode,
    })),
    active: doc.active,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
