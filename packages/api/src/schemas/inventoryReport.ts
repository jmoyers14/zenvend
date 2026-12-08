import { z } from "zod";
import type {
  InventoryReport,
  InventoryReportReview,
} from "../services/InventoryReportService/InventoryReportService.ts";
import type { Assert, Equal } from "./exactly.ts";
import { calendarDay, inventoryPlace, inventoryValueDto, inventoryWarning } from "./inventory.ts";
import { storageCountDto } from "./storageCount.ts";

const placeTotals = z.object({ units: z.number().int(), valueCents: z.number().int() });

const inventoryReportSnapshot = z
  .object({
    asOf: calendarDay,
    finishedAt: z.string().meta({ format: "date-time" }),
    totals: z.object({ valueCents: z.number().int(), units: z.number().int(), noCostUnits: z.number().int() }),
    places: z.array(inventoryPlace).describe("Machines by name then location, storage last, as valued at finish."),
    warnings: z.array(inventoryWarning),
  })
  .describe("The figures Finish froze, with each line's unit cost then. Later visits and purchases don't change it.");

export const inventoryReportDto = z
  .object({
    id: z.string(),
    asOf: calendarDay,
    status: z.enum(["draft", "finished"]).describe("A finished report's figures are frozen in `snapshot`."),
    storageCountId: z.string().nullable().describe("The storage count the report values storage from."),
    snapshot: inventoryReportSnapshot.nullable().describe("Null exactly while the report is a draft."),
    clientRequestId: z.string(),
    createdAt: z.string().meta({ format: "date-time" }),
    updatedAt: z.string().meta({ format: "date-time" }),
  })
  .meta({ id: "InventoryReport" });

export const inventoryReportReviewDto = z
  .object({
    value: inventoryValueDto.describe("Worked out now, for the report's day and storage count."),
    // Inlined rather than a $ref: a nullable $ref renders as anyOf, which the Swift generator can't map.
    storageCount: z
      .object(storageCountDto.shape)
      .nullable()
      .describe("The count the report uses, as it is now. Null when none is chosen or it was deleted."),
    drift: z
      .object({
        valueCents: z.number().int().describe("Live minus frozen."),
        units: z.number().int().describe("Live minus frozen."),
        changedPlaces: z.array(
          z.object({
            kind: z.enum(["machine", "storage"]),
            machineId: z.string().nullable(),
            name: z.string(),
            locationName: z.string().nullable(),
            change: z
              .enum(["count", "cost"])
              .describe("count: units, or the visit or count read from, changed. cost: only purchases moved the value."),
            frozen: placeTotals.nullable(),
            live: placeTotals.nullable(),
          }),
        ),
      })
      .nullable()
      .describe("How a finished report would come out now. Null for a draft. Never changes the report."),
  })
  .meta({ id: "InventoryReportReview" });

export type InventoryReportDtoMatches = Assert<Equal<z.infer<typeof inventoryReportDto>, InventoryReport>>;
export type InventoryReportReviewDtoMatches = Assert<
  Equal<z.infer<typeof inventoryReportReviewDto>, InventoryReportReview>
>;
