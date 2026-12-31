import { Schema, model } from "mongoose";

/** A reported row that couldn't be read, kept so it can be retried after a parser fix. */
const failedSaleSchema = new Schema(
  {
    orgId: { type: String, required: true },
    source: { type: String, enum: ["nayax", "cantaloupe"], required: true },
    reason: { type: String, required: true },
    // Already stripped of card data by the source's translator.
    cells: { type: [String], required: true },
    // A hash of `cells`: a unique index on the array itself would index each cell.
    cellsHash: { type: String, required: true },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: "receivedAt", updatedAt: false } },
);

failedSaleSchema.index({ orgId: 1, source: 1, cellsHash: 1 }, { unique: true });

export const FailedSaleModel = model("FailedSale", failedSaleSchema);
