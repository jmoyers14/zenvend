import { z } from "zod";
import { orgProtectedProcedure, router } from "../trpc.ts";
import { instant, objectId } from "./validators.ts";

/** No `from` is all time. The client computes the bounds, so "this month" is
 *  the operator's month. */
export const productPerformanceByProductInput = z
  .object({
    from: instant().optional(),
    to: instant(),
    machineIds: z.array(objectId()).optional(),
  })
  .refine(
    (query) => query.from === undefined || Date.parse(query.from) <= Date.parse(query.to),
    { message: "to must not be before from" },
  );

export const productPerformanceRouter = router({
  byProduct: orgProtectedProcedure
    .input(productPerformanceByProductInput)
    .query(({ ctx, input }) =>
      ctx.services.productPerformanceService.report(ctx.auth.orgId, input),
    ),
});
