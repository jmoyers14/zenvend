import { Schema, model } from "mongoose";

/**
 * What was on the storage shelves on one business day, in units. A snapshot:
 * movement tracking, when it comes, adds to the latest count rather than
 * replacing it.
 */
const storageCountLineSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    units: { type: Number, required: true },
  },
  { _id: false },
);

const storageCountSchema = new Schema(
  {
    orgId: { type: String, required: true },
    // A business calendar day, "YYYY-MM-DD": counts are dated with a date picker, not a clock.
    countedOn: { type: String, required: true },
    status: { type: String, enum: ["draft", "complete"], required: true },
    lines: { type: [storageCountLineSchema], required: true },
    notes: { type: String, default: null, trim: true },
    clientRequestId: { type: String, required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// One live count per day; a deleted count frees its day. `$type: "null"` because
// a partial index can't filter on `deletedAt: null` directly.
storageCountSchema.index(
  { orgId: 1, countedOn: -1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: "null" } } },
);
storageCountSchema.index({ orgId: 1, clientRequestId: 1 }, { unique: true });

export const StorageCountModel = model("StorageCount", storageCountSchema);
