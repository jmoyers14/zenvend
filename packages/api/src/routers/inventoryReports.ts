import { z } from "zod";
import { inventoryReportDto, inventoryReportReviewDto } from "../schemas/index.ts";
import { orgProtectedProcedure, router } from "../trpc.ts";
import { calendarDate, objectId } from "./validators.ts";

export const inventoryReportStartInput = z.object({
  asOf: calendarDate().describe("The business calendar day the report values stock at the end of, YYYY-MM-DD."),
  // Minted by the client once per new report, so a retried start can't make a second one.
  clientRequestId: z.string().min(8).max(64),
});

export const inventoryReportStorageCountInput = z.object({
  id: objectId(),
  storageCountId: objectId(),
});

const byId = z.object({ id: objectId() });

const readErrors = {
  400: "Invalid input data",
  401: "Authorization not provided",
  403: "Insufficient access",
  404: "No such inventory report",
  426: "This build is below the supported floor; the client must update.",
  500: "Internal server error",
};

export const inventoryReportsRouter = router({
  list: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/inventory/reports",
        tags: ["inventory"],
        protect: true,
        operationId: "listInventoryReports",
        summary: "Every inventory report, newest day first",
        errorResponses: readErrors,
      },
    })
    .input(z.void())
    .output(z.array(inventoryReportDto))
    .query(({ ctx }) => ctx.services.inventoryReportService.list(ctx.auth.orgId)),

  get: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/inventory/reports/{id}",
        tags: ["inventory"],
        protect: true,
        operationId: "getInventoryReport",
        summary: "One inventory report; a finished one carries its frozen figures",
        errorResponses: readErrors,
      },
    })
    .input(byId)
    .output(inventoryReportDto)
    .query(({ ctx, input }) => ctx.services.inventoryReportService.get(ctx.auth.orgId, input.id)),

  review: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/inventory/reports/{id}/review",
        tags: ["inventory"],
        protect: true,
        operationId: "reviewInventoryReport",
        summary: "Live figures for a report, and for a finished one, how they differ from what it froze",
        errorResponses: readErrors,
      },
    })
    .input(byId)
    .output(inventoryReportReviewDto)
    .query(({ ctx, input }) => ctx.services.inventoryReportService.review(ctx.auth.orgId, input.id)),

  start: orgProtectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/inventory/reports",
        tags: ["inventory"],
        protect: true,
        operationId: "startInventoryReport",
        summary: "Start a draft inventory report, or open the day's report if it has one",
        errorResponses: { ...readErrors, 400: "Invalid input, or a day that hasn't happened yet" },
      },
    })
    .input(inventoryReportStartInput)
    .output(inventoryReportDto)
    .mutation(({ ctx, input }) => ctx.services.inventoryReportService.start(ctx.auth.orgId, input)),

  setStorageCount: orgProtectedProcedure
    .meta({
      openapi: {
        method: "PUT",
        path: "/inventory/reports/{id}/storage-count",
        tags: ["inventory"],
        protect: true,
        operationId: "setInventoryReportStorageCount",
        summary: "Choose the storage count a draft report values storage from",
        errorResponses: {
          ...readErrors,
          400: "Invalid input, or a count dated after the report's day",
          404: "No such inventory report or storage count",
          409: "The report is finished",
        },
      },
    })
    .input(inventoryReportStorageCountInput)
    .output(inventoryReportDto)
    .mutation(({ ctx, input }) =>
      ctx.services.inventoryReportService.setStorageCount(ctx.auth.orgId, input.id, input.storageCountId),
    ),

  finish: orgProtectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/inventory/reports/{id}/finish",
        tags: ["inventory"],
        protect: true,
        operationId: "finishInventoryReport",
        summary: "Freeze a report's figures",
        errorResponses: {
          ...readErrors,
          409: "Already finished, or the storage count is missing or still a draft",
        },
      },
    })
    .input(byId)
    .output(inventoryReportDto)
    .mutation(({ ctx, input }) => ctx.services.inventoryReportService.finish(ctx.auth.orgId, input.id)),

  reopen: orgProtectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/inventory/reports/{id}/reopen",
        tags: ["inventory"],
        protect: true,
        operationId: "reopenInventoryReport",
        summary: "Make a finished report a draft again, clearing its frozen figures",
        errorResponses: { ...readErrors, 409: "The report isn't finished" },
      },
    })
    .input(byId)
    .output(inventoryReportDto)
    .mutation(({ ctx, input }) => ctx.services.inventoryReportService.reopen(ctx.auth.orgId, input.id)),

  remove: orgProtectedProcedure
    .input(byId)
    .mutation(({ ctx, input }) => ctx.services.inventoryReportService.remove(ctx.auth.orgId, input.id)),
});
