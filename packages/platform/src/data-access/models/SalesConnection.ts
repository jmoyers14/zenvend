import { Schema, model } from "mongoose";

/** A login a sales provider uses to post one org's sales. It can't sign in or read anything. */
const salesConnectionSchema = new Schema(
  {
    orgId: { type: String, required: true },
    provider: { type: String, enum: ["cantaloupe"], required: true },
    username: { type: String, required: true },
    passwordHash: { type: String, required: true },
    disabledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Unique across all orgs: the username alone decides whose sales these are.
salesConnectionSchema.index({ username: 1 }, { unique: true });

export const SalesConnectionModel = model("SalesConnection", salesConnectionSchema);
