import { Schema, model } from "mongoose";

/**
 * A sellable item. Unit cost is NOT stored here — it's derived from
 * purchases as a weighted average, so a late-synced receipt corrects history.
 * `taxClass` feeds California's vending tax rules (CDTFA pub. 118) in reports.
 */
const productSchema = new Schema(
  {
    orgId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    // UNIT barcodes (on the single item), normalized to GTIN-14. One product
    // can ship under several; a code belongs to one product or pack per org.
    barcodes: { type: [String], default: [] },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    taxClass: { type: String, default: null, trim: true },
    // From the catalog lookup (or hand-set). Hotlinked for now.
    imageUrl: { type: String, default: null, trim: true },
    defaultPriceCents: { type: Number, required: true },
    active: { type: Boolean, default: true },
    /** False for gum, bulk candy and non-food — no useful printed date. */
    tracksExpiration: { type: Boolean, required: true, default: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

productSchema.index({ orgId: 1, createdAt: -1 });
productSchema.index({ orgId: 1, updatedAt: -1 });
// Barcode resolution at scan/entry time.
productSchema.index({ orgId: 1, barcodes: 1 });

export const ProductModel = model("Product", productSchema);
