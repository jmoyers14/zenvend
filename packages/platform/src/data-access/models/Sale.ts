import { Schema, model } from "mongoose";

const { ObjectId } = Schema.Types;

const saleItemSchema = new Schema(
  {
    // The card reader's code, exactly as sent. Not a planogram slotCode.
    reportedSlotCode: { type: String, required: true },
    priceCents: { type: Number, required: true },
  },
  { _id: false },
);

/** One sale a card reader reported. Never holds card numbers or card ids. */
const saleSchema = new Schema(
  {
    orgId: { type: String, required: true },
    source: { type: String, enum: ["nayax", "cantaloupe"], required: true },
    transactionId: { type: String, required: true },
    deviceId: { type: String, required: true },
    machineId: { type: ObjectId, ref: "Machine", default: null },
    soldAt: { type: Date, required: true },
    kind: { type: String, enum: ["sale", "other"], required: true },
    // As sent, for troubleshooting only.
    sourceTypeCode: { type: String, required: true },
    paymentMethod: { type: String, enum: ["cash", "card", null], default: null },
    items: { type: [saleItemSchema], required: true },
    surchargeCents: { type: Number, default: 0 },
    totalCents: { type: Number, required: true },
    issues: { type: [String], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

saleSchema.index({ orgId: 1, source: 1, transactionId: 1 }, { unique: true });
saleSchema.index({ orgId: 1, machineId: 1, soldAt: 1 });
saleSchema.index({ orgId: 1, deviceId: 1, machineId: 1 });

export const SaleModel = model("Sale", saleSchema);
