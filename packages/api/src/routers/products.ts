import { CATEGORY_GROUPS } from "@zenvend/platform";
import { z } from "zod";
import { orgProtectedProcedure, router } from "../trpc.ts";
import { ANALYTICS_EVENTS } from "../analytics/events.ts";
import { productDetailDto, productDto, productPricingDto } from "../schemas/index.ts";
import { objectId } from "./validators.ts";

const productInput = z.object({
  name: z.string().min(1),
  barcodes: z.array(z.string().min(1)).default([]),
  category: z.string().min(1),
  categoryGroup: z
    .enum(CATEGORY_GROUPS)
    .optional()
    .describe("The group for a category this name creates. Defaults to other; ignored for an existing category."),
  taxClass: z.string().nullable().default(null),
  imageUrl: z.url().nullable().default(null),
  defaultPriceCents: z.number().int().min(0),
  active: z.boolean().default(true),
  tracksExpiration: z.boolean().default(true),
});

export const productsRouter = router({
  list: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/products",
        tags: ["products"],
        protect: true,
        operationId: "listProducts",
        summary: "Every product in the organization",
        errorResponses: {
          401: "Authorization not provided",
          403: "Insufficient access",
          426: "This build is below the supported floor; the client must update.",
          500: "Internal server error",
        },
      },
    })
    .input(z.void())
    .output(z.array(productDto))
    .query(({ ctx }) => ctx.services.productService.list(ctx.auth.orgId)),

  // Join to `list` on productId. Not folded into `list`: productDto is pinned to `Product`.
  pricing: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/products/pricing",
        tags: ["products"],
        protect: true,
        operationId: "listProductPricing",
        summary: "What each product costs and what each machine charges for it",
        errorResponses: {
          401: "Authorization not provided",
          403: "Insufficient access",
          426: "This build is below the supported floor; the client must update.",
          500: "Internal server error",
        },
      },
    })
    .input(z.void())
    .output(z.array(productPricingDto))
    .query(({ ctx }) => ctx.services.pricingService.list(ctx.auth.orgId)),

  detail: orgProtectedProcedure
    .meta({
      openapi: {
        method: "GET",
        path: "/products/{id}/detail",
        tags: ["products"],
        protect: true,
        operationId: "getProductDetail",
        summary: "One product's cost, the machines it is in with units left, and every purchase of it",
        errorResponses: {
          400: "Invalid input data",
          401: "Authorization not provided",
          403: "Insufficient access",
          404: "No such product",
          426: "This build is below the supported floor; the client must update.",
          500: "Internal server error",
        },
      },
    })
    .input(z.object({ id: objectId() }))
    .output(productDetailDto)
    .query(({ ctx, input }) => ctx.services.productDetailService.get(ctx.auth.orgId, input.id)),

  get: orgProtectedProcedure
    .input(z.object({ id: objectId() }))
    .query(({ ctx, input }) =>
      ctx.services.productService.get(ctx.auth.orgId, input.id),
    ),

  create: orgProtectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: "/products",
        tags: ["products"],
        protect: true,
        operationId: "createProduct",
        summary: "Create a sellable unit",
        errorResponses: {
          400: "Invalid input data",
          401: "Authorization not provided",
          403: "Insufficient access",
          409: "The barcode already belongs to another record",
          426: "This build is below the supported floor; the client must update.",
          500: "Internal server error",
        },
      },
    })
    .input(productInput)
    .output(productDto)
    .mutation(async ({ ctx, input }) => {
      const product = await ctx.services.productService.create(
        ctx.auth.orgId,
        input,
      );
      ctx.analytics.capture({
        event: ANALYTICS_EVENTS.PRODUCT_CREATED,
        distinctId: ctx.auth.userId,
        groupId: ctx.auth.orgId,
        properties: { productId: product.id, category: product.category },
      });
      return product;
    }),

  update: orgProtectedProcedure
    .input(productInput.extend({ id: objectId() }))
    .mutation(({ ctx, input }) => {
      const { id, ...data } = input;
      return ctx.services.productService.update(ctx.auth.orgId, id, data);
    }),

  remove: orgProtectedProcedure
    .input(z.object({ id: objectId() }))
    .mutation(({ ctx, input }) =>
      ctx.services.productService.remove(ctx.auth.orgId, input.id),
    ),

  attachBarcode: orgProtectedProcedure
    .meta({
      openapi: {
        method: "PUT",
        path: "/products/{id}/barcode",
        tags: ["products"],
        protect: true,
        operationId: "attachProductBarcode",
        summary: "Attach a scanned unit barcode to an existing product",
        errorResponses: {
          400: "Invalid input data",
          401: "Authorization not provided",
          403: "Insufficient access",
          404: "No such product",
          409: "The barcode already belongs to another record",
          426: "This build is below the supported floor; the client must update.",
          500: "Internal server error",
        },
      },
    })
    .input(z.object({ id: objectId(), code: z.string().min(1) }))
    .output(productDto)
    .mutation(({ ctx, input }) =>
      ctx.services.productService.attachBarcode(ctx.auth.orgId, input.id, input.code),
    ),
});
