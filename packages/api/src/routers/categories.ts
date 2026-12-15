import { z } from "zod";
import { orgProtectedProcedure, router } from "../trpc.ts";

export const categoriesRouter = router({
  list: orgProtectedProcedure
    .input(z.void())
    .query(({ ctx }) => ctx.services.categoryService.list(ctx.auth.orgId)),
});
