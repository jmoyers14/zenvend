import { z } from "zod";
import type { ProductPricing } from "../services/PricingService/PricingService.ts";
import type { Assert, Equal } from "./exactly.ts";

const cents = z.number().int();

const lastPurchaseDto = z
  .object({
    units: z.number().int(),
    totalCostCents: cents,
    unitCostCents: cents.describe("Display only: total ÷ units, rounded. Never multiply it by a count."),
    purchasedAt: z.string().meta({ format: "date-time" }),
    vendor: z.string(),
  })
  .readonly();

const priceRangeDto = z
  .object({
    minPriceCents: cents,
    maxPriceCents: cents,
    machineCount: z.number().int(),
  })
  .readonly();

const machinePriceDto = z
  .object({
    machineId: z.string(),
    machineName: z.string(),
    priceCents: cents,
    slotCodes: z.array(z.string()).readonly(),
    marginFraction: z
      .number()
      .nullable()
      .describe("Gross margin at this price over the last price paid, as a fraction. Null with no cost yet."),
    isUnderTargetMarkup: z.boolean(),
  })
  .readonly();

export const productPricingDto = z
  .object({
    productId: z.string(),
    lastPurchase: lastPurchaseDto
      .nullable()
      .describe("The latest purchase line. Null when the product has never been bought: no cost yet, never $0."),
    averageUnitCostCents: cents
      .nullable()
      .describe("All-time weighted-average unit cost, display only. Null with no cost yet."),
    suggestedPriceCents: cents
      .nullable()
      .describe("2.25x the last price paid, up to the next quarter. Null with no cost yet or a free product."),
    priceRange: priceRangeDto
      .nullable()
      .describe("Across active machines' current planograms. Null when the product is in no machine."),
    machinePrices: z
      .array(machinePriceDto)
      .readonly()
      .describe("One entry per machine and price, by machine name. Empty when the product is in no machine."),
  })
  .readonly()
  .meta({ id: "ProductPricing" });

export type ProductPricingDtoMatches = Assert<
  Equal<z.infer<typeof productPricingDto>, ProductPricing>
>;
