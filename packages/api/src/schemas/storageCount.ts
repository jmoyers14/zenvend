import { z } from "zod";
import type { StorageCount } from "@zenvend/platform";
import type { Assert, Equal } from "./exactly.ts";

export const storageCountDto = z
  .object({
    id: z.string(),
    countedOn: z.string().describe("The business calendar day counted, YYYY-MM-DD."),
    status: z
      .enum(["draft", "complete"])
      .describe("Only a complete count is used for a value; a draft is still being entered."),
    lines: z
      .array(z.object({ productId: z.string(), units: z.number().int() }))
      .describe("Units on the shelves per product. A product with no line was left blank, and counts as 0 once complete."),
    notes: z.string().nullable(),
    clientRequestId: z.string(),
    createdAt: z.string().meta({ format: "date-time" }),
    updatedAt: z.string().meta({ format: "date-time" }),
  })
  .meta({ id: "StorageCount" });

export type StorageCountDtoMatches = Assert<Equal<z.infer<typeof storageCountDto>, StorageCount>>;
