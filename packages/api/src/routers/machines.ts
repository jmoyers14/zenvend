import { z } from "zod";
import { orgProtectedProcedure, router } from "../trpc.ts";
import { ANALYTICS_EVENTS } from "../analytics/events.ts";
import { machineDto } from "../schemas/index.ts";
import { instant, objectId } from "./validators.ts";

const cardReaderInput = z.object({
  provider: z.enum(["nayax", "cantaloupe"]),
  deviceId: z.string().trim().min(1),
});

const machineInput = z.object({
  locationId: objectId(),
  name: z.string().min(1),
  kind: z.enum(["snack", "drink", "combo"]),
  make: z.string().nullable().default(null),
  model: z.string().nullable().default(null),
  serial: z.string().nullable().default(null),
  tagCode: z.string().nullable().default(null),
  // Layout lineage — the template this face came from, or was saved off.
  templateId: objectId().nullable().default(null),
  // One array per shelf, slot codes in walking order.
  slots: z.array(z.array(z.string().min(1))).default([]),
  cardReader: cardReaderInput.nullable().default(null),
  active: z.boolean().default(true),
});

export const machinesRouter = router({
  list: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/machines",
        tags: ["machines"],
        protect: true,
        operationId: "listMachines",
        summary: "Every machine in the organization",
        errorResponses: {
          401: "Authorization not provided",
          403: "Insufficient access",
          426: "This build is below the supported floor; the client must update.",
          500: "Internal server error",
        },
      },
    })
    .input(z.void())
    .output(z.array(machineDto))
    .query(({ ctx }) => ctx.services.machineService.list(ctx.auth.orgId)),

  get: orgProtectedProcedure
    .input(z.object({ id: objectId() }))
    .query(({ ctx, input }) =>
      ctx.services.machineService.get(ctx.auth.orgId, input.id),
    ),

  // QR-sticker lookup: the phone scans a tag and lands on the machine.
  getByTagCode: orgProtectedProcedure
    .input(z.object({ tagCode: z.string().min(1) }))
    .query(({ ctx, input }) =>
      ctx.services.machineService.getByTagCode(ctx.auth.orgId, input.tagCode),
    ),

  create: orgProtectedProcedure
    .input(machineInput)
    .mutation(async ({ ctx, input }) => {
      const machine = await ctx.services.machineService.create(
        ctx.auth.orgId,
        input,
      );
      ctx.analytics.capture({
        event: ANALYTICS_EVENTS.MACHINE_CREATED,
        distinctId: ctx.auth.userId,
        groupId: ctx.auth.orgId,
        properties: { machineId: machine.id, kind: machine.kind },
      });
      return machine;
    }),

  update: orgProtectedProcedure
    .input(machineInput.extend({ id: objectId() }))
    .mutation(({ ctx, input }) => {
      const { id, ...data } = input;
      return ctx.services.machineService.update(ctx.auth.orgId, id, data);
    }),

  linkCardReader: orgProtectedProcedure
    .input(z.object({ id: objectId(), cardReader: cardReaderInput, linkedAt: instant() }))
    .mutation(({ ctx, input }) => {
      const { id, ...link } = input;
      return ctx.services.machineService.linkCardReader(ctx.auth.orgId, id, link);
    }),

  unfinishedCardReaderLinks: orgProtectedProcedure.query(({ ctx }) =>
    ctx.services.machineService.listUnfinishedCardReaderLinks(ctx.auth.orgId),
  ),

  finishCardReaderLink: orgProtectedProcedure
    .input(z.object({ id: objectId() }))
    .mutation(({ ctx, input }) =>
      ctx.services.machineService.finishCardReaderLink(ctx.auth.orgId, input.id),
    ),

  setSlotCodeMappings: orgProtectedProcedure
    .input(
      z.object({
        id: objectId(),
        slotCodeMappings: z.array(
          z.object({ reportedSlotCode: z.string().min(1), slotCode: z.string().trim().min(1) }),
        ),
      }),
    )
    .mutation(({ ctx, input }) =>
      ctx.services.machineService.setSlotCodeMappings(ctx.auth.orgId, input.id, input.slotCodeMappings),
    ),

  remove: orgProtectedProcedure
    .input(z.object({ id: objectId() }))
    .mutation(({ ctx, input }) =>
      ctx.services.machineService.remove(ctx.auth.orgId, input.id),
    ),
});
