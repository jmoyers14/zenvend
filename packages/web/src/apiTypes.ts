import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@zenvend/api";

/**
 * The wire layer, named. These are what the API actually returns — derived
 * from the router, never hand-written, so a rename on the server breaks the
 * build here instead of silently drifting.
 *
 * The four layers, and which one to reach for:
 *
 *   Doc     `ProductDoc`   Mongoose shape. Private to its repository.
 *   Entity  `Product`      The platform's domain type. Server-side only.
 *   Wire    `ApiProduct`   What crosses the network. Derived, below.
 *   View    `CatalogItem`  UI-only shapes, reached through a builder.
 *
 * This file is type-only: `packages/web` depends on `@zenvend/api` for its
 * router type and nothing else, so none of this reaches the bundle.
 *
 * Scope: one type per endpoint output, and nothing else. A consumer that needs
 * only part of a record declares its own `Pick` next to the code that needs it
 * — that requirement belongs to the consumer, not to the wire, and collecting
 * them all here would turn this file into a junk drawer.
 */
type Outputs = inferRouterOutputs<AppRouter>;

export type ApiProduct = Outputs["products"]["list"][number];
export type ApiProductPricing = Outputs["products"]["pricing"][number];
export type ApiLastPurchase = NonNullable<ApiProductPricing["lastPurchase"]>;
export type ApiPriceRange = NonNullable<ApiProductPricing["priceRange"]>;
export type ApiProductDetail = Outputs["products"]["detail"];
export type ApiProductCost = ApiProductDetail["cost"];
export type ApiProductMachine = ApiProductDetail["machines"][number];
export type ApiProductSlot = ApiProductMachine["slots"][number];
export type ApiProductPurchase = ApiProductDetail["purchases"][number];
export type ApiCategory = Outputs["categories"]["list"][number];
export type ApiPack = Outputs["packs"]["list"][number];
export type ApiProductPerformanceReport = Outputs["productPerformance"]["byProduct"];
export type ApiProductPerformance = ApiProductPerformanceReport["products"][number];
export type ApiPackRate = ApiProductPerformanceReport["packs"][number];
export type ApiStorageCount = Outputs["storageCounts"]["get"];
export type ApiInventoryReport = Outputs["inventoryReports"]["get"];
export type ApiInventoryReportSnapshot = NonNullable<ApiInventoryReport["snapshot"]>;
export type ApiInventoryReportReview = Outputs["inventoryReports"]["review"];
export type ApiPackContent = ApiPack["contents"][number];
export type ApiPurchase = NonNullable<Outputs["purchases"]["get"]>;
export type ApiLocation = Outputs["locations"]["list"][number];
export type ApiMachine = Outputs["machines"]["list"][number];
export type ApiUnfinishedCardReaderLink =
  Outputs["machines"]["unfinishedCardReaderLinks"][number];
export type ApiReportedSlotCode = Outputs["sales"]["reportedSlotCodes"][number];
export type ApiExpectedStock = NonNullable<Outputs["sales"]["expectedStock"]>;
export type ApiExpectedSlot = ApiExpectedStock["slots"][number];
export type ApiMissingSales = NonNullable<ApiExpectedStock["missingSales"]>;
export type ApiUnattachedSales = Outputs["sales"]["needingAttention"]["unattached"][number];
export type ApiMachineTemplate = Outputs["machineTemplates"]["list"][number];
export type ApiBarcodeResolution = Outputs["barcodes"]["resolve"];
export type ApiCandidate = NonNullable<Outputs["candidates"]["byCode"]>;
export type ApiVisit = Outputs["visits"]["list"][number];
export type ApiVisitLine = ApiVisit["lines"][number];
export type ApiMachinePnl = Outputs["pnl"]["byMachine"];
export type ApiPnlSheet = Outputs["pnl"]["sheet"];
export type ApiPlanogram = NonNullable<Outputs["planograms"]["getCurrent"]>;

