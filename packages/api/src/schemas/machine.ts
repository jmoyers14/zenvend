import { z } from "zod";
import type { Machine } from "@zenvend/platform";
import type { Assert, Equal } from "./exactly.ts";

export const machineDto = z
  .object({
    id: z.string(),
    locationId: z
      .string()
      .describe(
        "Where the machine sits NOW — visits record their own locationId.",
      ),
    name: z.string(),
    kind: z.enum(["snack", "drink", "combo"]),
    make: z.string().nullable(),
    model: z.string().nullable(),
    serial: z.string().nullable(),
    tagCode: z.string().nullable(),
    templateId: z.string().nullable(),
    /** One array per shelf, slot codes in walking order. */
    slots: z
      .array(z.array(z.string()))
      .describe("One array per shelf, slot codes in walking order."),
    cardReader: z
      .object({
        provider: z.enum(["nayax", "cantaloupe"]),
        deviceId: z.string(),
      })
      .nullable(),
    cardReaderLinkedAt: z
      .string()
      .meta({ format: "date-time" })
      .nullable()
      .describe("When the card reader went on this machine. Null until someone says."),
    slotCodeMappings: z
      .array(z.object({ reportedSlotCode: z.string(), slotCode: z.string() }))
      .describe("Card reader codes that don't match their slot by number."),
    active: z.boolean(),
    createdAt: z.string().meta({ format: "date-time" }),
    updatedAt: z.string().meta({ format: "date-time" }),
  })
  .meta({ id: "Machine" });

export type MachineDtoMatches = Assert<
  Equal<z.infer<typeof machineDto>, Machine>
>;
