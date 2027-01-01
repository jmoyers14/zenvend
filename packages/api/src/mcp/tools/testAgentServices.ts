import type { BarcodeResolution } from "../../services/BarcodeResolverService/BarcodeResolverService.ts";
import type { Location } from "../../services/LocationService/LocationService.ts";
import type { Machine } from "../../services/MachineService/MachineService.ts";
import type { Product } from "../../services/ProductService/ProductService.ts";
import type {
  Purchase,
  PurchaseListPage,
} from "../../services/PurchaseService/PurchaseService.ts";
import type {
  ExpiringReport,
  Visit,
  VisitRange,
} from "../../services/VisitService/VisitService.ts";
import type { MachinePnl } from "../../services/PnlService/PnlService.ts";
import type { InventoryValue } from "../../services/InventoryService/InventoryService.ts";
import type {
  InventoryReport,
  InventoryReportDrift,
  InventoryReportReview,
} from "../../services/InventoryReportService/InventoryReportService.ts";
import type { AgentServices } from "./AgentTool.ts";

/** Anything a tool must never reach. Calling one is a test failure, loudly. */
const unused = (name: string) => (): never => {
  throw new Error(`${name} is not available to agent read tools`);
};

export interface AgentWorld {
  machines: Machine[];
  locations: Location[];
  products: Product[];
  visits: Visit[];
  latestVisits: Visit[];
  purchases: Purchase[];
  pnl: MachinePnl | null;
  expiring: ExpiringReport | null;
  barcode: BarcodeResolution | null;
  /** Every range `pnlService.byMachine` was asked for, pushed as it is called. */
  pnlRanges: VisitRange[];
  inventory: InventoryValue | null;
  /** Every day `inventoryService.value` was asked for. */
  inventoryDays: string[];
  /** The report for the day asked, if any. */
  inventoryReport: InventoryReport | null;
  /** What `review` says changed since the report finished; `inventory` is its live value. */
  inventoryDrift: InventoryReportDrift | null;
}

/** The repositories' inclusive `$gte`/`$lte` on an instant, minus Mongo. */
export const isInRange = (at: string, range: VisitRange): boolean => {
  const instant = Date.parse(at);
  const isAfterStart = !range.from || instant >= Date.parse(range.from);
  const isBeforeEnd = !range.to || instant <= Date.parse(range.to);
  return isAfterStart && isBeforeEnd;
};

/**
 * Service-level stubs, not repository fakes: a read tool's job is choosing what
 * to ask for and how to narrate the answer, so a test that controls the service
 * return exercises exactly that and nothing else.
 */
export const buildTestAgentServices = (
  world: Partial<AgentWorld> = {},
): AgentServices => {
  const machines = world.machines ?? [];
  const visits = world.visits ?? [];

  return {
    machineService: {
      list: async () => machines,
      get: async (_orgId, id) => machines.find((each) => each.id === id) ?? null,
      getByTagCode: async (_orgId, tagCode) =>
        machines.find((each) => each.tagCode === tagCode) ?? null,
      create: unused("machineService.create"),
      update: unused("machineService.update"),
      remove: unused("machineService.remove"),
      linkCardReader: unused("machineService.linkCardReader"),
      listUnfinishedCardReaderLinks: unused("machineService.listUnfinishedCardReaderLinks"),
      finishCardReaderLink: unused("machineService.finishCardReaderLink"),
      setSlotCodeMappings: unused("machineService.setSlotCodeMappings"),
    },
    locationService: {
      list: async () => world.locations ?? [],
      get: async (_orgId, id) =>
        (world.locations ?? []).find((each) => each.id === id) ?? null,
      create: unused("locationService.create"),
      update: unused("locationService.update"),
      remove: unused("locationService.remove"),
    },
    productService: {
      list: async () => world.products ?? [],
      get: async (_orgId, id) =>
        (world.products ?? []).find((each) => each.id === id) ?? null,
      create: unused("productService.create"),
      update: unused("productService.update"),
      remove: unused("productService.remove"),
      attachBarcode: unused("productService.attachBarcode"),
    },
    purchaseService: {
      list: async (_orgId, options): Promise<PurchaseListPage> => ({
        items: (world.purchases ?? []).filter((purchase) =>
          isInRange(purchase.purchasedAt, options),
        ),
        nextCursor: null,
      }),
      get: async (_orgId, id) =>
        (world.purchases ?? []).find((each) => each.id === id) ?? null,
      summary: unused("purchaseService.summary"),
      create: unused("purchaseService.create"),
      update: unused("purchaseService.update"),
      remove: unused("purchaseService.remove"),
    },
    visitService: {
      list: async (_orgId, filter) => {
        const onMachine =
          filter.machineId === undefined || filter.machineId === null
            ? visits
            : visits.filter((visit) => visit.machineId === filter.machineId);
        const matching = onMachine.filter((visit) =>
          isInRange(visit.countedAt, filter),
        );
        return matching.slice(0, filter.limit ?? matching.length);
      },
      listLatestByOrg: async () => world.latestVisits ?? [],
      get: async (_orgId, id) => visits.find((each) => each.id === id) ?? null,
      create: unused("visitService.create"),
      remove: unused("visitService.remove"),
      expiringSoon: async (): Promise<ExpiringReport> => {
        if (world.expiring === null || world.expiring === undefined) {
          throw new Error("this test did not stub an expiry report");
        }
        return world.expiring;
      },
    },
    pnlService: {
      byMachine: async (_orgId, _machineId, range = {}): Promise<MachinePnl> => {
        world.pnlRanges?.push(range);
        if (world.pnl === null || world.pnl === undefined) {
          throw new Error("this test did not stub a P&L");
        }
        return world.pnl;
      },
      sheet: unused("pnlService.sheet"),
    },
    inventoryService: {
      value: async (_orgId, asOf): Promise<InventoryValue> => {
        world.inventoryDays?.push(asOf);
        if (world.inventory === null || world.inventory === undefined) {
          throw new Error("this test did not stub an inventory value");
        }
        return { ...world.inventory, asOf };
      },
    },
    inventoryReportService: {
      list: unused("inventoryReportService.list"),
      get: unused("inventoryReportService.get"),
      findByAsOf: async (_orgId, asOf) =>
        world.inventoryReport?.asOf === asOf ? world.inventoryReport : null,
      review: async (_orgId, id): Promise<InventoryReportReview> => {
        if (world.inventoryReport?.id !== id || !world.inventory) {
          throw new Error("this test did not stub a report review");
        }
        return { value: world.inventory, storageCount: null, drift: world.inventoryDrift ?? null };
      },
      start: unused("inventoryReportService.start"),
      setStorageCount: unused("inventoryReportService.setStorageCount"),
      finish: unused("inventoryReportService.finish"),
      reopen: unused("inventoryReportService.reopen"),
      remove: unused("inventoryReportService.remove"),
    },
    barcodeResolverService: {
      resolve: async (): Promise<BarcodeResolution> => {
        if (world.barcode === null || world.barcode === undefined) {
          throw new Error("this test did not stub a barcode resolution");
        }
        return world.barcode;
      },
    },
  };
};

export const testMachine = (over: Partial<Machine> = {}): Machine => ({
  id: "machine_1",
  locationId: "location_1",
  name: "Lobby Snack",
  kind: "snack",
  make: null,
  model: null,
  serial: null,
  tagCode: null,
  templateId: null,
  slots: [["A1", "A2"]],
  cardReader: null,
  cardReaderLinkedAt: null,
  slotCodeMappings: [],
  active: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

export const testProduct = (over: Partial<Product> = {}): Product => ({
  id: "product_1",
  name: "Doritos Nacho",
  barcodes: [],
  category: "chips",
  taxClass: null,
  imageUrl: null,
  defaultPriceCents: 150,
  active: true,
  tracksExpiration: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

export const testLocation = (over: Partial<Location> = {}): Location => ({
  id: "location_1",
  name: "Front Office",
  address: { line1: null, city: null, state: null, zip: null, geo: null },
  contact: { name: null, phone: null, email: null },
  commission: { type: "none" },
  notes: null,
  active: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});
