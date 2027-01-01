import { z } from "zod";
import { orgProtectedProcedure, router } from "../trpc.ts";

/** The caller's own settings in their active org. */
export const notificationSettingsRouter = router({
  get: orgProtectedProcedure.query(({ ctx }) =>
    ctx.services.notificationSettingsService.get(ctx.auth.orgId, ctx.auth.userId),
  ),

  update: orgProtectedProcedure
    .input(z.object({ wantsSaleEmails: z.boolean() }))
    .mutation(({ ctx, input }) =>
      ctx.services.notificationSettingsService.update(ctx.auth.orgId, ctx.auth.userId, input),
    ),
});
