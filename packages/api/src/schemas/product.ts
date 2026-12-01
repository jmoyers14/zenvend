import { z } from "zod";
import type { Product } from "@zenvend/platform";
import type { Assert, Equal } from "./exactly.ts";

export const productDto = z
  .object({
    id: z.string(),
    name: z.string(),
    /** Unit barcodes, normalized to GTIN-14. */
    barcodes: z
      .array(z.string())
      .describe("Unit barcodes (on the single item), normalized to GTIN-14."),
    category: z.string(),
    taxClass: z.string().nullable(),
    imageUrl: z.string().nullable(),
    defaultPriceCents: z.number().int(),
    active: z.boolean(),
    tracksExpiration: z.boolean(),
    createdAt: z.string().meta({ format: "date-time" }),
    updatedAt: z.string().meta({ format: "date-time" }),
  })
  .meta({ id: "Product" });

export type ProductDtoMatches = Assert<
  Equal<z.infer<typeof productDto>, Product>
>;
