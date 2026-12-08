import { z } from "zod";
import type { InventoryValue } from "../services/InventoryService/InventoryService.ts";
import type { Assert, Equal } from "./exactly.ts";

const cents = z.number().int();
const isoInstant = z.string().meta({ format: "date-time" });
export const calendarDay = z.string().describe("A business calendar day, YYYY-MM-DD.");

export const inventoryLine = z.object({
  productId: z.string(),
  productName: z.string(),
  units: z.number().int(),
  unitCostCents: z
    .number()
    .nullable()
    .describe("Average cost per unit that priced the line, unrounded (cents, may be fractional). Null when unknown."),
  valueCents: cents
    .nullable()
    .describe("Units at the average cost the P&L uses. Null when the product has no purchase cost: unknown, never $0."),
});

const inventorySource = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("visit"), visitId: z.string(), countedAt: isoInstant }),
    z.object({ kind: z.literal("storageCount"), storageCountId: z.string(), countedOn: calendarDay }),
  ]);

export const inventoryPlace = z.object({
  kind: z.enum(["machine", "storage"]),
  machineId: z.string().nullable(),
  name: z.string(),
  locationName: z
    .string()
    .nullable()
    .describe("Where the machine stood at the visit used. Null for storage."),
  isActive: z
    .boolean()
    .nullable()
    .describe("Null for storage. An inactive machine's stock still counts."),
  source: inventorySource
    .nullable()
    .describe("What the units were read from. Null when nothing was counted by the as-of date."),
  units: z.number().int(),
  valueCents: cents.describe("Excludes lines with no cost."),
  noCostUnits: z.number().int(),
  lines: z.array(inventoryLine),
});

export const inventoryWarning = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("uncounted-slot"),
        machineId: z.string(),
        slotCode: z.string(),
        productId: z.string(),
        productName: z.string(),
        units: z.number().int(),
        countedVisitId: z.string(),
        countedAt: isoInstant,
      })
      .describe("The previous visit left these units and the last visit has no line for them. Not in the total."),
    z
      .object({
        kind: z.literal("negative-level"),
        machineId: z.string(),
        slotCode: z.string(),
        productId: z.string(),
        productName: z.string(),
        units: z.number().int(),
        visitId: z.string(),
      })
      .describe("More was pulled than was there. The line is left out of the total."),
  ])
  .meta({ id: "InventoryWarning" });

export const inventoryValueDto = z
  .object({
    asOf: z.string().describe("The business calendar day, YYYY-MM-DD, inclusive to its end."),
    asOfEnd: isoInstant.describe("The last instant of asOf in San Diego time."),
    totals: z.object({ valueCents: cents, units: z.number().int(), noCostUnits: z.number().int() }),
    places: z.array(inventoryPlace).describe("Machines by name then location, storage last."),
    warnings: z.array(inventoryWarning),
    unusedStorageDraft: z
      .object({ storageCountId: z.string(), countedOn: calendarDay })
      .nullable()
      .describe("A draft count on or before asOf, newer than any count used. Not in the value until it's complete."),
  })
  .meta({ id: "InventoryValue" });

export type InventoryValueDtoMatches = Assert<
  Equal<z.infer<typeof inventoryValueDto>, InventoryValue>
>;
