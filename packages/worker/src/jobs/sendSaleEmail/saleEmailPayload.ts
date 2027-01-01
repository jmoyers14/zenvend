import { z } from "zod";

/** What a `sendSaleEmail` job stores: ids only, never an address. */
export const saleEmailPayloadSchema = z.object({
  orgId: z.string().min(1),
  source: z.enum(["nayax", "cantaloupe"]),
  transactionId: z.string().min(1),
  authUserId: z.string().min(1),
});

export type SaleEmailPayload = z.infer<typeof saleEmailPayloadSchema>;
