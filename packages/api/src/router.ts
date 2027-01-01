import { router } from "./trpc.ts";
import { addressRouter } from "./routers/address.ts";
import { authRouter } from "./routers/auth.ts";
import { barcodesRouter } from "./routers/barcodes.ts";
import { candidatesRouter } from "./routers/candidates.ts";
import { categoriesRouter } from "./routers/categories.ts";
import { inventoryRouter } from "./routers/inventory.ts";
import { storageCountsRouter } from "./routers/storageCounts.ts";
import { inventoryReportsRouter } from "./routers/inventoryReports.ts";
import { locationsRouter } from "./routers/locations.ts";
import { machinesRouter } from "./routers/machines.ts";
import { machineTemplatesRouter } from "./routers/machineTemplates.ts";
import { notificationSettingsRouter } from "./routers/notificationSettings.ts";
import { packsRouter } from "./routers/packs.ts";
import { planogramsRouter } from "./routers/planograms.ts";
import { pnlRouter } from "./routers/pnl.ts";
import { productsRouter } from "./routers/products.ts";
import { purchasesRouter } from "./routers/purchases.ts";
import { salesRouter } from "./routers/sales.ts";
import { productPerformanceRouter } from "./routers/productPerformance.ts";
import { systemRouter } from "./routers/system.ts";
import { visitsRouter } from "./routers/visits.ts";

export const appRouter = router({
  address: addressRouter,
  auth: authRouter,
  barcodes: barcodesRouter,
  candidates: candidatesRouter,
  categories: categoriesRouter,
  inventory: inventoryRouter,
  storageCounts: storageCountsRouter,
  inventoryReports: inventoryReportsRouter,
  locations: locationsRouter,
  machines: machinesRouter,
  machineTemplates: machineTemplatesRouter,
  notificationSettings: notificationSettingsRouter,
  packs: packsRouter,
  planograms: planogramsRouter,
  pnl: pnlRouter,
  products: productsRouter,
  purchases: purchasesRouter,
  sales: salesRouter,
  productPerformance: productPerformanceRouter,
  system: systemRouter,
  visits: visitsRouter,
});

export type AppRouter = typeof appRouter;
