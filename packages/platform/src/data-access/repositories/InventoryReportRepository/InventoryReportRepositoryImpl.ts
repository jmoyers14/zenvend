import { injectable } from "tsyringe";
import type { Types } from "mongoose";
import type { CalendarDate } from "@zenvend/domain";
import { InventoryReportModel } from "../../models/InventoryReport.ts";
import { toId } from "../../utils/ids.ts";
import type {
  InventoryReport,
  InventoryReportInput,
  InventoryReportPlace,
  InventoryReportRepository,
  InventoryReportSnapshot,
  InventoryReportStatus,
  InventoryReportWarning,
} from "./InventoryReportRepository.ts";

type LineDoc = {
  productId: Types.ObjectId;
  productName: string;
  units: number;
  unitCostCents: number | null;
  valueCents: number | null;
};

type SourceDoc = {
  kind: "visit" | "storageCount";
  visitId: Types.ObjectId | null;
  countedAt: string | null;
  storageCountId: Types.ObjectId | null;
  countedOn: string | null;
};

type PlaceDoc = Omit<InventoryReportPlace, "machineId" | "source" | "lines"> & {
  machineId: Types.ObjectId | null;
  source: SourceDoc | null;
  lines: LineDoc[];
};

type WarningDoc = {
  kind: InventoryReportWarning["kind"];
  machineId: Types.ObjectId;
  slotCode: string;
  productId: Types.ObjectId;
  productName: string;
  units: number;
  countedVisitId: Types.ObjectId | null;
  countedAt: string | null;
  visitId: Types.ObjectId | null;
};

type SnapshotDoc = {
  asOf: string;
  finishedAt: Date;
  totals: InventoryReportSnapshot["totals"];
  places: PlaceDoc[];
  warnings: WarningDoc[];
};

type InventoryReportDoc = {
  _id: Types.ObjectId;
  asOf: string;
  status: InventoryReportStatus;
  storageCountId: Types.ObjectId | null;
  snapshot: SnapshotDoc | null;
  clientRequestId: string;
  createdAt: Date;
  updatedAt: Date;
};

const NEWEST_DAY_FIRST = { asOf: -1, _id: -1 } as const;
const AFTER = { returnDocument: "after" } as const;

@injectable()
export class InventoryReportRepositoryImpl implements InventoryReportRepository {
  async findByOrg(orgId: string): Promise<InventoryReport[]> {
    const docs = await InventoryReportModel.find({ orgId, deletedAt: null })
      .sort(NEWEST_DAY_FIRST)
      .lean<InventoryReportDoc[]>();
    return docs.map(toInventoryReport);
  }

  async findById(orgId: string, id: string): Promise<InventoryReport | null> {
    const doc = await InventoryReportModel.findOne({ _id: id, orgId, deletedAt: null }).lean<InventoryReportDoc | null>();
    return doc ? toInventoryReport(doc) : null;
  }

  async findByAsOf(orgId: string, asOf: CalendarDate): Promise<InventoryReport | null> {
    const doc = await InventoryReportModel.findOne({ orgId, asOf, deletedAt: null }).lean<InventoryReportDoc | null>();
    return doc ? toInventoryReport(doc) : null;
  }

  async findByClientRequestId(orgId: string, clientRequestId: string): Promise<InventoryReport | null> {
    const doc = await InventoryReportModel.findOne({ orgId, clientRequestId }).lean<InventoryReportDoc | null>();
    return doc ? toInventoryReport(doc) : null;
  }

  async create(orgId: string, data: InventoryReportInput): Promise<InventoryReport> {
    const doc = await InventoryReportModel.create({ orgId, ...data, status: "draft", snapshot: null });
    return toInventoryReport(doc.toObject() as InventoryReportDoc);
  }

  async setStorageCount(orgId: string, id: string, storageCountId: string): Promise<InventoryReport | null> {
    const doc = await InventoryReportModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null, status: "draft" },
      { storageCountId },
      AFTER,
    ).lean<InventoryReportDoc | null>();
    return doc ? toInventoryReport(doc) : null;
  }

  async markFinished(orgId: string, id: string, snapshot: InventoryReportSnapshot): Promise<InventoryReport | null> {
    const doc = await InventoryReportModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null, status: "draft" },
      { status: "finished", snapshot: toSnapshotDoc(snapshot) },
      AFTER,
    ).lean<InventoryReportDoc | null>();
    return doc ? toInventoryReport(doc) : null;
  }

  async markDraft(orgId: string, id: string): Promise<InventoryReport | null> {
    const doc = await InventoryReportModel.findOneAndUpdate(
      { _id: id, orgId, deletedAt: null, status: "finished" },
      { status: "draft", snapshot: null },
      AFTER,
    ).lean<InventoryReportDoc | null>();
    return doc ? toInventoryReport(doc) : null;
  }

  async softDelete(orgId: string, id: string): Promise<boolean> {
    const result = await InventoryReportModel.updateOne(
      { _id: id, orgId, deletedAt: null, status: "draft" },
      { deletedAt: new Date() },
    );
    return result.modifiedCount === 1;
  }
}

// Mongoose casts the id strings to ObjectIds on write, so the snapshot goes in as the domain shape.
function toSnapshotDoc(snapshot: InventoryReportSnapshot) {
  return {
    ...snapshot,
    finishedAt: new Date(snapshot.finishedAt),
    places: snapshot.places.map((place) => ({
      ...place,
      source: place.source && {
        kind: place.source.kind,
        visitId: place.source.kind === "visit" ? place.source.visitId : null,
        countedAt: place.source.kind === "visit" ? place.source.countedAt : null,
        storageCountId: place.source.kind === "storageCount" ? place.source.storageCountId : null,
        countedOn: place.source.kind === "storageCount" ? place.source.countedOn : null,
      },
    })),
  };
}

function toInventoryReport(doc: InventoryReportDoc): InventoryReport {
  return {
    id: toId(doc._id),
    asOf: doc.asOf,
    status: doc.status,
    storageCountId: toId(doc.storageCountId),
    snapshot: doc.snapshot ? toSnapshot(doc.snapshot) : null,
    clientRequestId: doc.clientRequestId,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toSnapshot(doc: SnapshotDoc): InventoryReportSnapshot {
  return {
    asOf: doc.asOf,
    finishedAt: doc.finishedAt.toISOString(),
    totals: { valueCents: doc.totals.valueCents, units: doc.totals.units, noCostUnits: doc.totals.noCostUnits },
    places: doc.places.map((place) => ({
      kind: place.kind,
      machineId: toId(place.machineId),
      name: place.name,
      locationName: place.locationName ?? null,
      isActive: place.isActive ?? null,
      source: place.source ? toSource(place.source) : null,
      units: place.units,
      valueCents: place.valueCents,
      noCostUnits: place.noCostUnits,
      lines: place.lines.map((line) => ({
        productId: toId(line.productId),
        productName: line.productName,
        units: line.units,
        unitCostCents: line.unitCostCents ?? null,
        valueCents: line.valueCents ?? null,
      })),
    })),
    warnings: doc.warnings.map(toWarning),
  };
}

function toSource(doc: SourceDoc): InventoryReportPlace["source"] {
  if (doc.kind === "visit") {
    return { kind: "visit", visitId: toId(doc.visitId) ?? "", countedAt: doc.countedAt ?? "" };
  }
  return { kind: "storageCount", storageCountId: toId(doc.storageCountId) ?? "", countedOn: doc.countedOn ?? "" };
}

function toWarning(doc: WarningDoc): InventoryReportWarning {
  const shared = {
    machineId: toId(doc.machineId),
    slotCode: doc.slotCode,
    productId: toId(doc.productId),
    productName: doc.productName,
    units: doc.units,
  };
  if (doc.kind === "uncounted-slot") {
    return { kind: "uncounted-slot", ...shared, countedVisitId: toId(doc.countedVisitId) ?? "", countedAt: doc.countedAt ?? "" };
  }
  return { kind: "negative-level", ...shared, visitId: toId(doc.visitId) ?? "" };
}
