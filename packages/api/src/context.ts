import type {
  AnalyticsClient,
  AppConfig,
  AuthIdentity,
  Logger,
} from "@zenvend/platform";
import type { AddressService } from "./services/AddressService/AddressService.ts";
import type { LocationService } from "./services/LocationService/LocationService.ts";
import type { MachineService } from "./services/MachineService/MachineService.ts";
import type { MachineTemplateService } from "./services/MachineTemplateService/MachineTemplateService.ts";
import type { CategoryService } from "./services/CategoryService/CategoryService.ts";
import type { ProductService } from "./services/ProductService/ProductService.ts";
import type { PricingService } from "./services/PricingService/PricingService.ts";
import type { ProductDetailService } from "./services/ProductDetailService/ProductDetailService.ts";
import type { ProductDataService } from "./services/ProductDataService/ProductDataService.ts";
import type { BarcodeResolverService } from "./services/BarcodeResolverService/BarcodeResolverService.ts";
import type { PlanogramService } from "./services/PlanogramService/PlanogramService.ts";
import type { PurchaseService } from "./services/PurchaseService/PurchaseService.ts";
import type { VisitService } from "./services/VisitService/VisitService.ts";
import type { SaleService } from "./services/SaleService/SaleService.ts";
import type { PnlService } from "./services/PnlService/PnlService.ts";
import type { ProductPerformanceService } from "./services/ProductPerformanceService/ProductPerformanceService.ts";
import type { InventoryService } from "./services/InventoryService/InventoryService.ts";
import type { StorageCountService } from "./services/StorageCountService/StorageCountService.ts";
import type { InventoryReportService } from "./services/InventoryReportService/InventoryReportService.ts";
import type { PackService } from "./services/PackService/PackService.ts";
import type { NotificationSettingsService } from "./services/NotificationSettingsService/NotificationSettingsService.ts";
import type { MobileClientSupportService } from "./services/MobileClientSupportService/MobileClientSupportService.ts";

/**
 * Authenticated principal for a request — the provider-neutral identity the
 * AuthClient returns after verifying a session token. `orgId`/`orgRole` are
 * populated only when the user has an active organization; zenvend maps the
 * Clerk organization onto the business, so orgId is the business boundary.
 */
export type AuthContext = AuthIdentity;

/**
 * Request context type. This module imports only service *interfaces* (no DI
 * container, decorators, or runtime globals) so the client can consume the
 * AppRouter type without pulling the server implementation into its compile.
 */
export interface Context {
  auth: AuthContext | null;
  /**
   * Product-analytics sink. Lives beside `services` rather than inside it
   * because capture is a cross-cutting side effect fired at the procedure
   * layer, not domain logic.
   */
  analytics: AnalyticsClient;
  /** Process-wide app identity (environment + build stamp). Read by the system router. */
  appConfig: AppConfig;
  /**
   * Request-scoped logger — the root logger with requestId/orgId/userId already
   * bound, so every line it writes correlates to this request. Typed as the
   * vendor-neutral Logger port, so the web client (which resolves this Context
   * via AppRouter) never sees pino.
   */
  log: Logger;
  services: {
    addressService: AddressService;
    locationService: LocationService;
    machineService: MachineService;
    machineTemplateService: MachineTemplateService;
    productService: ProductService;
    categoryService: CategoryService;
    pricingService: PricingService;
    productDetailService: ProductDetailService;
    productDataService: ProductDataService;
    barcodeResolverService: BarcodeResolverService;
    planogramService: PlanogramService;
    purchaseService: PurchaseService;
    visitService: VisitService;
    saleService: SaleService;
    pnlService: PnlService;
    productPerformanceService: ProductPerformanceService;
    inventoryService: InventoryService;
    storageCountService: StorageCountService;
    inventoryReportService: InventoryReportService;
    packService: PackService;
    notificationSettingsService: NotificationSettingsService;
    mobileClientSupportService: MobileClientSupportService;
  };
}
