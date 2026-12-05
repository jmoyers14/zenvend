import { z } from "zod";
import type { ProductDetail } from "../services/ProductDetailService/ProductDetailService.ts";
import type { Assert, Equal } from "./exactly.ts";
import { productDto } from "./product.ts";
import { lastPurchase } from "./productPricing.ts";

const cents = z.number().int();

const productCost = z.object({
  lastPurchase: lastPurchase
    .nullable()
    .describe("The latest purchase line. Null when the product has never been bought: no cost yet, never $0."),
  averageUnitCostCents: cents
    .nullable()
    .describe("All-time weighted-average unit cost, display only. Null with no cost yet."),
  suggestedPriceCents: cents
    .nullable()
    .describe("2.25x the last price paid, up to the next quarter. Null with no cost yet or a free product."),
});

const productSlot = z.object({
  slotCode: z.string(),
  priceCents: cents,
  marginFraction: z
    .number()
    .nullable()
    .describe("Gross margin at this price over the last price paid, as a fraction. Null with no cost yet."),
  isUnderTargetMarkup: z.boolean(),
  isShared: z
    .boolean()
    .describe("Another product is in this slot too. unitsLeft is still only this product's."),
  unitsLeft: z
    .number()
    .int()
    .nullable()
    .describe("Units of this product left when the machine's last visit walked away. Null when that visit did not count it here, never 0."),
});

const productMachine = z.object({
  machineId: z.string(),
  machineName: z.string(),
  locationId: z.string(),
  locationName: z.string().nullable().describe("Null when the machine's location has been deleted."),
  lastVisitAt: z
    .string()
    .meta({ format: "date-time" })
    .nullable()
    .describe("When the machine was last counted. Null when it has never been visited."),
  unitsLeft: z
    .number()
    .int()
    .nullable()
    .describe("Summed over the slots counted at the last visit. Null when none was counted."),
  slots: z.array(productSlot).describe("Slots holding the product in the current planogram."),
});

const productPurchase = z.object({
  purchaseId: z.string(),
  purchasedAt: z.string().meta({ format: "date-time" }),
  vendor: z.string(),
  units: z.number().int().describe("This product's units in the purchase, loose and from packs."),
  totalCostCents: cents,
  unitCostCents: cents
    .nullable()
    .describe("Display only: total ÷ units, rounded. Null when units is 0."),
  packNames: z.array(z.string()).describe("Packs the units came in. Empty when bought loose."),
});

export const productDetailDto = z
  .object({
    product: productDto,
    cost: productCost,
    machines: z
      .array(productMachine)
      .describe("Active machines whose current planogram holds the product, by machine name."),
    purchases: z
      .array(productPurchase)
      .describe("Every purchase that included the product, newest first."),
  })
  .meta({ id: "ProductDetail" });

export type ProductDetailDtoMatches = Assert<
  Equal<z.infer<typeof productDetailDto>, ProductDetail>
>;
