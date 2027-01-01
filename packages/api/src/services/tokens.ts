/**
 * Dependency-injection tokens for this entrypoint's services. Side-effect-free
 * so a consumer can import a token without triggering DI registration. Infra
 * services first, then one per entity.
 */
export const AUTH_SERVICE_TOKEN = "AuthService";
export const ADDRESS_SERVICE_TOKEN = "AddressService";
export const LOCATION_SERVICE_TOKEN = "LocationService";
export const MACHINE_SERVICE_TOKEN = "MachineService";
export const MACHINE_TEMPLATE_SERVICE_TOKEN = "MachineTemplateService";
export const PRODUCT_SERVICE_TOKEN = "ProductService";
export const CATEGORY_SERVICE_TOKEN = "CategoryService";
export const PRICING_SERVICE_TOKEN = "PricingService";
export const PRODUCT_DETAIL_SERVICE_TOKEN = "ProductDetailService";
export const PRODUCT_DATA_SERVICE_TOKEN = "ProductDataService";
export const BARCODE_RESOLVER_SERVICE_TOKEN = "BarcodeResolverService";
export const PLANOGRAM_SERVICE_TOKEN = "PlanogramService";
export const PURCHASE_SERVICE_TOKEN = "PurchaseService";
export const VISIT_SERVICE_TOKEN = "VisitService";
export const SALE_SERVICE_TOKEN = "SaleService";
export const PNL_SERVICE_TOKEN = "PnlService";
export const PRODUCT_PERFORMANCE_SERVICE_TOKEN = "ProductPerformanceService";
export const INVENTORY_SERVICE_TOKEN = "InventoryService";
export const STORAGE_COUNT_SERVICE_TOKEN = "StorageCountService";
export const INVENTORY_REPORT_SERVICE_TOKEN = "InventoryReportService";
export const PACK_SERVICE_TOKEN = "PackService";
export const NOTIFICATION_SETTINGS_SERVICE_TOKEN = "NotificationSettingsService";
export const MOBILE_CLIENT_SUPPORT_SERVICE_TOKEN = "MobileClientSupportService";
