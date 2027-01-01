import "reflect-metadata"; // MUST be imported before any decorated class is used
import { container as rootContainer, instanceCachingFactory } from "tsyringe";
import { registerServerCore } from "@zenvend/platform/server";
import {
  SERVER_CONFIG_TOKEN,
  loadServerConfig,
} from "../config/serverConfig.ts";
import {
  MOBILE_CONFIG_TOKEN,
  loadMobileConfig,
} from "../config/mobileConfig.ts";
import { MCP_CONFIG_TOKEN, loadMcpConfig } from "../config/mcpConfig.ts";
import {
  AUTH_SERVICE_TOKEN,
  ADDRESS_SERVICE_TOKEN,
  LOCATION_SERVICE_TOKEN,
  MACHINE_SERVICE_TOKEN,
  MACHINE_TEMPLATE_SERVICE_TOKEN,
  PRODUCT_SERVICE_TOKEN,
  CATEGORY_SERVICE_TOKEN,
  PRICING_SERVICE_TOKEN,
  PRODUCT_DETAIL_SERVICE_TOKEN,
  PRODUCT_DATA_SERVICE_TOKEN,
  BARCODE_RESOLVER_SERVICE_TOKEN,
  PLANOGRAM_SERVICE_TOKEN,
  PURCHASE_SERVICE_TOKEN,
  VISIT_SERVICE_TOKEN,
  SALE_SERVICE_TOKEN,
  PNL_SERVICE_TOKEN,
  PRODUCT_PERFORMANCE_SERVICE_TOKEN,
  INVENTORY_SERVICE_TOKEN,
  STORAGE_COUNT_SERVICE_TOKEN,
  INVENTORY_REPORT_SERVICE_TOKEN,
  PACK_SERVICE_TOKEN,
  NOTIFICATION_SETTINGS_SERVICE_TOKEN,
  MOBILE_CLIENT_SUPPORT_SERVICE_TOKEN,
} from "./tokens.ts";
import { AuthServiceImpl } from "./AuthService/AuthServiceImpl.ts";
import { AddressServiceImpl } from "./AddressService/AddressServiceImpl.ts";
import { LocationServiceImpl } from "./LocationService/LocationServiceImpl.ts";
import { MachineServiceImpl } from "./MachineService/MachineServiceImpl.ts";
import { MachineTemplateServiceImpl } from "./MachineTemplateService/MachineTemplateServiceImpl.ts";
import { CategoryServiceImpl } from "./CategoryService/CategoryServiceImpl.ts";
import { ProductServiceImpl } from "./ProductService/ProductServiceImpl.ts";
import { PricingServiceImpl } from "./PricingService/PricingServiceImpl.ts";
import { ProductDetailServiceImpl } from "./ProductDetailService/ProductDetailServiceImpl.ts";
import { ProductDataServiceImpl } from "./ProductDataService/ProductDataServiceImpl.ts";
import { BarcodeResolverServiceImpl } from "./BarcodeResolverService/BarcodeResolverServiceImpl.ts";
import { PlanogramServiceImpl } from "./PlanogramService/PlanogramServiceImpl.ts";
import { PurchaseServiceImpl } from "./PurchaseService/PurchaseServiceImpl.ts";
import { VisitServiceImpl } from "./VisitService/VisitServiceImpl.ts";
import { SaleServiceImpl } from "./SaleService/SaleServiceImpl.ts";
import { PnlServiceImpl } from "./PnlService/PnlServiceImpl.ts";
import { ProductPerformanceServiceImpl } from "./ProductPerformanceService/ProductPerformanceServiceImpl.ts";
import { InventoryServiceImpl } from "./InventoryService/InventoryServiceImpl.ts";
import { StorageCountServiceImpl } from "./StorageCountService/StorageCountServiceImpl.ts";
import { InventoryReportServiceImpl } from "./InventoryReportService/InventoryReportServiceImpl.ts";
import { PackServiceImpl } from "./PackService/PackServiceImpl.ts";
import { NotificationSettingsServiceImpl } from "./NotificationSettingsService/NotificationSettingsServiceImpl.ts";
import { MobileClientSupportServiceImpl } from "./MobileClientSupportService/MobileClientSupportServiceImpl.ts";

// This entrypoint's composition root. Registrations go on a *child* container
// rather than tsyringe's global one so two entrypoints in the same process (or
// test run) can't see each other's bindings — the API's request-scoped services
// and a future worker's job handlers stay disjoint.
const container = rootContainer.createChildContainer();

// Wire the shared backend (config slices, integration adapters) into the
// container, then register this entrypoint's request-scoped services on top.
// registerSingleton: one shared instance for the process.
registerServerCore(container);

// Server config is this entrypoint's own concern (port + web origin), so it's
// registered here, not in the shared core. Lazy so it's validated only when
// the booting server resolves it.
container.register(SERVER_CONFIG_TOKEN, {
  useFactory: instanceCachingFactory(() => loadServerConfig()),
});

container.register(MOBILE_CONFIG_TOKEN, {
  useFactory: instanceCachingFactory(() => loadMobileConfig()),
});

container.register(MCP_CONFIG_TOKEN, {
  useFactory: instanceCachingFactory(() => loadMcpConfig()),
});

container.registerSingleton(AUTH_SERVICE_TOKEN, AuthServiceImpl);
container.registerSingleton(
  MOBILE_CLIENT_SUPPORT_SERVICE_TOKEN,
  MobileClientSupportServiceImpl,
);
container.registerSingleton(ADDRESS_SERVICE_TOKEN, AddressServiceImpl);
container.registerSingleton(LOCATION_SERVICE_TOKEN, LocationServiceImpl);
container.registerSingleton(MACHINE_SERVICE_TOKEN, MachineServiceImpl);
container.registerSingleton(
  MACHINE_TEMPLATE_SERVICE_TOKEN,
  MachineTemplateServiceImpl,
);
container.registerSingleton(CATEGORY_SERVICE_TOKEN, CategoryServiceImpl);
container.registerSingleton(PRODUCT_SERVICE_TOKEN, ProductServiceImpl);
container.registerSingleton(PRICING_SERVICE_TOKEN, PricingServiceImpl);
container.registerSingleton(PRODUCT_DETAIL_SERVICE_TOKEN, ProductDetailServiceImpl);
container.registerSingleton(PRODUCT_DATA_SERVICE_TOKEN, ProductDataServiceImpl);
container.registerSingleton(
  BARCODE_RESOLVER_SERVICE_TOKEN,
  BarcodeResolverServiceImpl,
);
container.registerSingleton(PLANOGRAM_SERVICE_TOKEN, PlanogramServiceImpl);
container.registerSingleton(PURCHASE_SERVICE_TOKEN, PurchaseServiceImpl);
container.registerSingleton(VISIT_SERVICE_TOKEN, VisitServiceImpl);
container.registerSingleton(SALE_SERVICE_TOKEN, SaleServiceImpl);
container.registerSingleton(PNL_SERVICE_TOKEN, PnlServiceImpl);
container.registerSingleton(PRODUCT_PERFORMANCE_SERVICE_TOKEN, ProductPerformanceServiceImpl);
container.registerSingleton(INVENTORY_SERVICE_TOKEN, InventoryServiceImpl);
container.registerSingleton(STORAGE_COUNT_SERVICE_TOKEN, StorageCountServiceImpl);
container.registerSingleton(INVENTORY_REPORT_SERVICE_TOKEN, InventoryReportServiceImpl);
container.registerSingleton(PACK_SERVICE_TOKEN, PackServiceImpl);
container.registerSingleton(NOTIFICATION_SETTINGS_SERVICE_TOKEN, NotificationSettingsServiceImpl);

export { container };
export * from "./tokens.ts";
