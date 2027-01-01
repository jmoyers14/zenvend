import { z } from "zod";
import { orgProtectedProcedure, router } from "../trpc.ts";
import { objectId } from "./validators.ts";

/** Sales as card readers reported them. */
export const salesRouter = router({
  reportedSlotCodes: orgProtectedProcedure
    .input(z.object({ machineId: objectId() }))
    .query(({ ctx, input }) =>
      ctx.services.saleService.listReportedSlotCodes(ctx.auth.orgId, input.machineId),
    ),

  expectedStock: orgProtectedProcedure
    .input(z.object({ machineId: objectId() }))
    .query(({ ctx, input }) =>
      ctx.services.saleService.getExpectedStock(ctx.auth.orgId, input.machineId),
    ),

  needingAttention: orgProtectedProcedure.query(({ ctx }) =>
    ctx.services.saleService.getNeedingAttention(ctx.auth.orgId),
  ),
});
