import { inject, injectable } from "tsyringe";
import {
  buildCostBasis,
  buildReplacementCosts,
  isUnderTargetMarkup,
  levelAfter,
  marginFractionAtPrice,
  type ReplacementCost,
  replacementCostCentsForDisplay,
  suggestedPriceCentsFor,
  unitCostCentsForDisplay,
} from "@zenvend/domain";
import {
  LOCATION_REPOSITORY_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  PACK_REPOSITORY_TOKEN,
  PLANOGRAM_REPOSITORY_TOKEN,
  PRODUCT_REPOSITORY_TOKEN,
  PURCHASE_REPOSITORY_TOKEN,
  VISIT_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  Location,
  LocationRepository,
  Machine,
  MachineRepository,
  Pack,
  PackRepository,
  PlanogramRepository,
  ProductPurchaseLine,
  ProductRepository,
  PurchaseRepository,
  Visit,
  VisitRepository,
} from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import { buildSellingSlots, type SellingSlot } from "../sellingSlots.ts";
import type {
  ProductCost,
  ProductDetail,
  ProductDetailService,
  ProductMachine,
  ProductPurchase,
  ProductSlot,
} from "./ProductDetailService.ts";

/**
 * Seven parallel reads, then pure assembly. Cost uses the same domain functions
 * as pricing, fed only this product's lines, so the two screens agree.
 */
@injectable()
export class ProductDetailServiceImpl implements ProductDetailService {
  constructor(
    @inject(PRODUCT_REPOSITORY_TOKEN)
    private readonly products: ProductRepository,
    @inject(PURCHASE_REPOSITORY_TOKEN)
    private readonly purchases: PurchaseRepository,
    @inject(PLANOGRAM_REPOSITORY_TOKEN)
    private readonly planograms: PlanogramRepository,
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: MachineRepository,
    @inject(LOCATION_REPOSITORY_TOKEN)
    private readonly locations: LocationRepository,
    @inject(VISIT_REPOSITORY_TOKEN)
    private readonly visits: VisitRepository,
    @inject(PACK_REPOSITORY_TOKEN)
    private readonly packs: PackRepository,
  ) {}

  async get(orgId: string, productId: string): Promise<ProductDetail> {
    const [product, purchaseLines, planograms, machines, locations, latestVisits, packs] =
      await Promise.all([
        this.products.findById(orgId, productId),
        this.purchases.findLinesByProduct(orgId, productId),
        this.planograms.findCurrentByOrg(orgId),
        this.machines.findByOrg(orgId),
        this.locations.findByOrg(orgId),
        this.visits.findLatestByOrg(orgId),
        this.packs.findByOrg(orgId),
      ]);
    if (!product) {
      throw new ServiceError("NOT_FOUND", "No such product");
    }

    const replacementCost = buildReplacementCosts(purchaseLines).get(productId);
    const sellingSlots = buildSellingSlots(planograms, machines);

    return {
      product,
      cost: this.costFor(productId, purchaseLines, replacementCost),
      machines: this.machinesFor({
        productId,
        sellingSlots,
        replacementCost,
        locations,
        latestVisits,
      }),
      purchases: this.purchasesFor(purchaseLines, packs),
    };
  }

  private costFor(
    productId: string,
    lines: readonly ProductPurchaseLine[],
    replacementCost: ReplacementCost | undefined,
  ): ProductCost {
    const basis = buildCostBasis(lines).get(productId);
    return {
      lastPurchase: replacementCost
        ? { ...replacementCost, unitCostCents: replacementCostCentsForDisplay(replacementCost) }
        : null,
      averageUnitCostCents: basis ? unitCostCentsForDisplay(basis) : null,
      suggestedPriceCents: replacementCost ? suggestedPriceCentsFor(replacementCost) : null,
    };
  }

  private machinesFor({
    productId,
    sellingSlots,
    replacementCost,
    locations,
    latestVisits,
  }: {
    productId: string;
    sellingSlots: readonly SellingSlot[];
    replacementCost: ReplacementCost | undefined;
    locations: readonly Location[];
    latestVisits: readonly Visit[];
  }): ProductMachine[] {
    const locationNameById = new Map(locations.map((location) => [location.id, location.name]));
    const latestVisitByMachine = new Map(latestVisits.map((visit) => [visit.machineId, visit]));
    const holding = new Map<string, { machine: Machine; slotCodes: string[] }>();

    for (const { machine, slot } of sellingSlots) {
      if (slot.productId !== productId) {
        continue;
      }
      const entry = holding.get(machine.id) ?? { machine, slotCodes: [] };
      if (!entry.slotCodes.includes(slot.slotCode)) {
        entry.slotCodes.push(slot.slotCode);
      }
      holding.set(machine.id, entry);
    }

    return [...holding.values()]
      .map(({ machine, slotCodes }) => {
        const latestVisit = latestVisitByMachine.get(machine.id) ?? null;
        const machineSlots = sellingSlots.filter((selling) => selling.machine.id === machine.id);
        const slots = slotCodes.map((slotCode) =>
          this.slotFor({ productId, slotCode, machineSlots, latestVisit, replacementCost }),
        );
        const counted = slots.flatMap((slot) => (slot.unitsLeft === null ? [] : [slot.unitsLeft]));
        return {
          machineId: machine.id,
          machineName: machine.name,
          locationId: machine.locationId,
          locationName: locationNameById.get(machine.locationId) ?? null,
          lastVisitAt: latestVisit?.countedAt ?? null,
          unitsLeft: counted.length > 0 ? counted.reduce((sum, units) => sum + units, 0) : null,
          slots,
        };
      })
      .sort(
        (a, b) => a.machineName.localeCompare(b.machineName) || a.machineId.localeCompare(b.machineId),
      );
  }

  /**
   * Units left are the level the visit walked away from (`levelAfter`), not
   * `remaining`, which is the count before refilling. A slot the visit has no
   * line for is unknown, never zero.
   */
  private slotFor({
    productId,
    slotCode,
    machineSlots,
    latestVisit,
    replacementCost,
  }: {
    productId: string;
    slotCode: string;
    machineSlots: readonly SellingSlot[];
    latestVisit: Visit | null;
    replacementCost: ReplacementCost | undefined;
  }): ProductSlot {
    const inSlot = machineSlots.filter((selling) => selling.slot.slotCode === slotCode);
    const priceCents =
      inSlot.find((selling) => selling.slot.productId === productId)?.slot.priceCents ?? 0;
    const counted = latestVisit?.lines.find(
      (line) => line.slotCode === slotCode && line.productId === productId,
    );
    return {
      slotCode,
      priceCents,
      marginFraction: replacementCost ? marginFractionAtPrice(priceCents, replacementCost) : null,
      isUnderTargetMarkup: replacementCost ? isUnderTargetMarkup(priceCents, replacementCost) : false,
      isShared: inSlot.some((selling) => selling.slot.productId !== productId),
      unitsLeft: counted ? levelAfter(counted) : null,
    };
  }

  /** Lines arrive newest purchase first, so grouping in arrival order keeps that order. */
  private purchasesFor(
    lines: readonly ProductPurchaseLine[],
    packs: readonly Pack[],
  ): ProductPurchase[] {
    const packNameById = new Map(packs.map((pack) => [pack.id, pack.name]));
    const byPurchase = new Map<string, ProductPurchase>();

    for (const line of lines) {
      const entry = byPurchase.get(line.purchaseId) ?? {
        purchaseId: line.purchaseId,
        purchasedAt: line.purchasedAt,
        vendor: line.vendor,
        units: 0,
        totalCostCents: 0,
        unitCostCents: null,
        packNames: [],
      };
      entry.units += line.units;
      entry.totalCostCents += line.totalCostCents;
      const packName = line.packId ? packNameById.get(line.packId) : undefined;
      if (packName && !entry.packNames.includes(packName)) {
        entry.packNames.push(packName);
      }
      byPurchase.set(line.purchaseId, entry);
    }

    return [...byPurchase.values()].map((entry) => ({
      ...entry,
      unitCostCents: entry.units > 0 ? replacementCostCentsForDisplay(entry) : null,
    }));
  }
}
