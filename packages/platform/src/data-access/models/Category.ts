import { Schema, model } from "mongoose";

export const CATEGORY_GROUPS = ["drinks", "snacks", "other"] as const;

/**
 * A product category, managed per org. `nameKey` is the name trimmed and
 * lowercased: it is what makes "Cookies" and "cookies " one category.
 */
const categorySchema = new Schema(
  {
    orgId: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    group: { type: String, enum: CATEGORY_GROUPS, required: true },
  },
  { timestamps: true },
);

categorySchema.index({ orgId: 1, nameKey: 1 }, { unique: true });

export const CategoryModel = model("Category", categorySchema);
