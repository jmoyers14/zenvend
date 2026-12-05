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
  PlanogramSlot,
  ProductPurchaseLine,
  ProductRepository,
  PurchaseRepository,
  Visit,
  VisitLine,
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

/** Cost uses the same domain functions as pricing so the two screens agree. */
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
    const slotsByMachine = new Map<string, { machine: Machine; slots: PlanogramSlot[] }>();
    for (const { machine, slot } of sellingSlots) {
      const entry = slotsByMachine.get(machine.id) ?? { machine, slots: [] };
      entry.slots.push(slot);
      slotsByMachine.set(machine.id, entry);
    }
    const machinesHoldingProduct = [...slotsByMachine.values()].filter(({ slots }) =>
      slots.some((slot) => slot.productId === productId),
    );

    return machinesHoldingProduct
      .map(({ machine, slots }) => {
        const latestVisit = latestVisitByMachine.get(machine.id) ?? null;
        const countedBySlotCode = new Map(
          (latestVisit?.lines ?? [])
            .filter((line) => line.productId === productId)
            .map((line) => [line.slotCode, line]),
        );
        const productSlots = slots
          .filter((slot) => slot.productId === productId)
          .filter(
            (slot, index, own) => own.findIndex((other) => other.slotCode === slot.slotCode) === index,
          )
          .map((slot) =>
            this.slotFor({
              slot,
              isShared: slots.some(
                (other) => other.slotCode === slot.slotCode && other.productId !== productId,
              ),
              countedLine: countedBySlotCode.get(slot.slotCode) ?? null,
              replacementCost,
            }),
          );
        const counted = productSlots.flatMap((slot) =>
          slot.unitsLeft === null ? [] : [slot.unitsLeft],
        );
        return {
          machineId: machine.id,
          machineName: machine.name,
          locationId: machine.locationId,
          locationName: locationNameById.get(machine.locationId) ?? null,
          lastVisitAt: latestVisit?.countedAt ?? null,
          unitsLeft: counted.length > 0 ? counted.reduce((sum, units) => sum + units, 0) : null,
          slots: productSlots,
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
    slot,
    isShared,
    countedLine,
    replacementCost,
  }: {
    slot: PlanogramSlot;
    isShared: boolean;
    countedLine: VisitLine | null;
    replacementCost: ReplacementCost | undefined;
  }): ProductSlot {
    return {
      slotCode: slot.slotCode,
      priceCents: slot.priceCents,
      marginFraction: replacementCost ? marginFractionAtPrice(slot.priceCents, replacementCost) : null,
      isUnderTargetMarkup: replacementCost
        ? isUnderTargetMarkup(slot.priceCents, replacementCost)
        : false,
      isShared,
      unitsLeft: countedLine ? levelAfter(countedLine) : null,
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
