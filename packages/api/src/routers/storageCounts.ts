import { z } from "zod";
import { storageCountDto } from "../schemas/index.ts";
import { orgProtectedProcedure, router } from "../trpc.ts";
import { calendarDate, objectId } from "./validators.ts";

const UPGRADE_REQUIRED = "This build is below the supported floor; the client must update.";

export const storageCountInput = z.object({
  countedOn: calendarDate().describe("The business calendar day counted, YYYY-MM-DD."),
  // A product left out was left blank: it counts as 0 once the count is complete.
  lines: z
    .array(z.object({ productId: objectId(), units: z.number().int().min(0) }))
    .default([]),
  notes: z.string().nullable().default(null),
  // Minted by the client once per new count, so a retried create can't make a second one.
  clientRequestId: z.string().min(8).max(64),
});

export const storageCountEditInput = storageCountInput
  .omit({ clientRequestId: true })
  .extend({ id: objectId() });

export const storageCountsRouter = router({
  list: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/storage-counts",
        tags: ["storage-counts"],
        protect: true,
        operationId: "listStorageCounts",
        summary: "Every storage count, newest day first",
        errorResponses: {
          401: "Authorization not provided",
          403: "Insufficient access",
          426: UPGRADE_REQUIRED,
          500: "Internal server error",
        },
      },
    })
    .input(z.void())
    .output(z.array(storageCountDto))
    .query(({ ctx }) => ctx.services.storageCountService.list(ctx.auth.orgId)),

  get: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/storage-counts/{id}",
        tags: ["storage-counts"],
        protect: true,
        operationId: "getStorageCount",
        summary: "One storage count",
        errorResponses: {
          400: "Invalid input data",
          401: "Authorization not provided",
          403: "Insufficient access",
          404: "No such storage count",
          426: UPGRADE_REQUIRED,
          500: "Internal server error",
        },
      },
    })
    .input(z.object({ id: objectId() }))
    .output(storageCountDto)
    .query(({ ctx, input }) => ctx.services.storageCountService.get(ctx.auth.orgId, input.id)),

  create: orgProtectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/storage-counts",
        tags: ["storage-counts"],
        protect: true,
        operationId: "createStorageCount",
        summary: "Start a draft storage count, or open the day's count if it has one",
        errorResponses: {
          400: "Invalid input, or a day that hasn't happened yet",
          401: "Authorization not provided",
          403: "Insufficient access",
          426: UPGRADE_REQUIRED,
          500: "Internal server error",
        },
      },
    })
    .input(storageCountInput)
    .output(storageCountDto)
    .mutation(({ ctx, input }) => ctx.services.storageCountService.create(ctx.auth.orgId, input)),

  update: orgProtectedProcedure
    .meta({
      openapi: {
        method: "PUT",
        path: "/storage-counts/{id}",
        tags: ["storage-counts"],
        protect: true,
        operationId: "updateStorageCount",
        summary: "Replace a storage count's day, lines and notes, keeping its status",
        errorResponses: {
          400: "Invalid input, or a day that hasn't happened yet",
          401: "Authorization not provided",
          403: "Insufficient access",
          404: "No such storage count",
          409: "Another storage count already has that day",
          426: UPGRADE_REQUIRED,
          500: "Internal server error",
        },
      },
    })
    .input(storageCountEditInput)
    .output(storageCountDto)
    .mutation(({ ctx, input }) => {
      const { id, ...edit } = input;
      return ctx.services.storageCountService.update(ctx.auth.orgId, id, edit);
    }),

  complete: orgProtectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/storage-counts/{id}/complete",
        tags: ["storage-counts"],
        protect: true,
        operationId: "completeStorageCount",
        summary: "Mark a storage count complete, so values use it",
        errorResponses: {
          400: "Invalid input data",
          401: "Authorization not provided",
          403: "Insufficient access",
          404: "No such storage count",
          426: UPGRADE_REQUIRED,
          500: "Internal server error",
        },
      },
    })
    .input(z.object({ id: objectId() }))
    .output(storageCountDto)
    .mutation(({ ctx, input }) => ctx.services.storageCountService.complete(ctx.auth.orgId, input.id)),

  remove: orgProtectedProcedure
    .input(z.object({ id: objectId() }))
    .mutation(({ ctx, input }) => ctx.services.storageCountService.remove(ctx.auth.orgId, input.id)),
});
