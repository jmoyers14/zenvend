import { z } from "zod";
import { inventoryValueDto } from "../schemas/index.ts";
import { orgProtectedProcedure, router } from "../trpc.ts";
import { calendarDate } from "./validators.ts";

export const inventoryRouter = router({
  value: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/inventory/value",
        tags: ["inventory"],
        protect: true,
        operationId: "getInventoryValue",
        summary: "What stock was worth at cost at the end of a day",
        description:
          "Each machine as its last visit on or before the day left it, plus storage, at the average cost the P&L uses. The figure moves as purchases are logged.",
        errorResponses: {
          400: "Invalid date, or a day that hasn't happened yet",
          401: "Authorization not provided",
          403: "Insufficient access",
          426: "This build is below the supported floor; the client must update.",
          500: "Internal server error",
        },
      },
    })
    .input(
      z.object({
        asOf: calendarDate().describe("A San Diego calendar day, YYYY-MM-DD, inclusive to its end."),
      }),
    )
    .output(inventoryValueDto)
    .query(({ ctx, input }) => ctx.services.inventoryService.value(ctx.auth.orgId, input.asOf)),
});
