import { Schema, model } from "mongoose";

const { ObjectId, Mixed } = Schema.Types;

const reportLineSchema = new Schema(
  {
    productId: { type: ObjectId, ref: "Product", required: true },
    productName: { type: String, required: true },
    units: { type: Number, required: true },
    unitCostCents: { type: Number, default: null },
    valueCents: { type: Number, default: null },
  },
  { _id: false },
);

// One shape for both source kinds; the unused pair stays null.
const reportSourceSchema = new Schema(
  {
    kind: { type: String, enum: ["visit", "storageCount"], required: true },
    visitId: { type: ObjectId, ref: "Visit", default: null },
    countedAt: { type: String, default: null },
    storageCountId: { type: ObjectId, ref: "StorageCount", default: null },
    countedOn: { type: String, default: null },
  },
  { _id: false },
);

const reportPlaceSchema = new Schema(
  {
    kind: { type: String, enum: ["machine", "storage"], required: true },
    machineId: { type: ObjectId, ref: "Machine", default: null },
    name: { type: String, required: true },
    locationName: { type: String, default: null },
    isActive: { type: Boolean, default: null },
    source: { type: reportSourceSchema, default: null },
    units: { type: Number, required: true },
    valueCents: { type: Number, required: true },
    noCostUnits: { type: Number, required: true },
    lines: { type: [reportLineSchema], required: true },
  },
  { _id: false },
);

const reportWarningSchema = new Schema(
  {
    kind: { type: String, enum: ["uncounted-slot", "negative-level"], required: true },
    machineId: { type: ObjectId, ref: "Machine", required: true },
    slotCode: { type: String, required: true },
    productId: { type: ObjectId, ref: "Product", required: true },
    productName: { type: String, required: true },
    units: { type: Number, required: true },
    countedVisitId: { type: ObjectId, ref: "Visit", default: null },
    countedAt: { type: String, default: null },
    visitId: { type: ObjectId, ref: "Visit", default: null },
  },
  { _id: false },
);

/** The figures Finish froze. Null while the report is a draft. */
const reportSnapshotSchema = new Schema(
  {
    asOf: { type: String, required: true },
    finishedAt: { type: Date, required: true },
    totals: { type: Mixed, required: true },
    places: { type: [reportPlaceSchema], required: true },
    warnings: { type: [reportWarningSchema], required: true },
  },
  { _id: false },
);

const inventoryReportSchema = new Schema(
  {
    orgId: { type: String, required: true },
    // A business calendar day, "YYYY-MM-DD".
    asOf: { type: String, required: true },
    status: { type: String, enum: ["draft", "finished"], required: true },
    storageCountId: { type: ObjectId, ref: "StorageCount", default: null },
    snapshot: { type: reportSnapshotSchema, default: null },
    clientRequestId: { type: String, required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// One live report per day; a deleted report frees its day. `$type: "null"`
// because a partial index can't filter on `deletedAt: null` directly.
inventoryReportSchema.index(
  { orgId: 1, asOf: -1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: "null" } } },
);
inventoryReportSchema.index({ orgId: 1, clientRequestId: 1 }, { unique: true });

export const InventoryReportModel = model("InventoryReport", inventoryReportSchema);
