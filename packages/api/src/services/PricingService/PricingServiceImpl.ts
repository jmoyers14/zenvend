import { inject, injectable } from "tsyringe";
import {
  buildCostBasis,
  buildReplacementCosts,
  isUnderTargetMarkup,
  marginFractionAtPrice,
  type ReplacementCost,
  replacementCostCentsForDisplay,
  suggestedPriceCentsFor,
  type UnitCost,
  unitCostCentsForDisplay,
} from "@zenvend/domain";
import {
  MACHINE_REPOSITORY_TOKEN,
  PLANOGRAM_REPOSITORY_TOKEN,
  PRODUCT_REPOSITORY_TOKEN,
  PURCHASE_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  Machine,
  MachineRepository,
  Planogram,
  PlanogramRepository,
  ProductRepository,
  PurchaseRepository,
} from "@zenvend/platform";
import type {
  LastPurchase,
  MachinePrice,
  PriceRange,
  PricingService,
  ProductPricing,
} from "./PricingService.ts";

/** The slots in one machine that charge one price for a product. */
interface PriceGroup {
  readonly machineId: string;
  readonly machineName: string;
  readonly priceCents: number;
  readonly slotCodes: string[];
}

/**
 * Four reads whatever the catalog size, then pure assembly. The current
 * planogram is `findCurrentByOrg`'s, the same selection product removal uses.
 */
@injectable()
export class PricingServiceImpl implements PricingService {
  constructor(
    @inject(PRODUCT_REPOSITORY_TOKEN)
    private readonly products: ProductRepository,
    @inject(PURCHASE_REPOSITORY_TOKEN)
    private readonly purchases: PurchaseRepository,
    @inject(PLANOGRAM_REPOSITORY_TOKEN)
    private readonly planograms: PlanogramRepository,
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: MachineRepository,
  ) {}

  async list(orgId: string): Promise<ProductPricing[]> {
    const [products, purchaseLines, planograms, machines] = await Promise.all([
      this.products.findByOrg(orgId),
      this.purchases.findReplacementCostLines(orgId),
      this.planograms.findCurrentByOrg(orgId),
      this.machines.findByOrg(orgId),
    ]);

    // Purchase lines arrive with packs already expanded, so a pack-only purchase needs nothing special.
    const replacementCosts = buildReplacementCosts(purchaseLines);
    const costBasis = buildCostBasis(purchaseLines);
    const priceGroups = this.buildPriceGroups(planograms, machines);

    return products.map((product) =>
      this.pricingFor({
        productId: product.id,
        cost: replacementCosts.get(product.id),
        basis: costBasis.get(product.id),
        groups: priceGroups.get(product.id) ?? [],
      }),
    );
  }

  /**
   * Price groups by product, sorted by machine name. A product in two slots of
   * one machine at two prices gets two groups; a mixed slot prices every
   * product in it. A retired machine's prices aren't what anything sells for,
   * and `findByOrg` already drops deleted ones.
   */
  private buildPriceGroups(
    planograms: readonly Planogram[],
    machines: readonly Machine[],
  ): Map<string, PriceGroup[]> {
    const sellingById = new Map(
      machines.filter((machine) => machine.active).map((machine) => [machine.id, machine]),
    );
    // productId → (machineId + price) → group
    const groups = new Map<string, Map<string, PriceGroup>>();

    for (const planogram of planograms) {
      const machine = sellingById.get(planogram.machineId);
      if (!machine) {
        continue;
      }
      for (const slot of planogram.slots) {
        const forProduct = groups.get(slot.productId) ?? new Map<string, PriceGroup>();
        const key = `${machine.id}\u0000${slot.priceCents}`;
        const group = forProduct.get(key) ?? {
          machineId: machine.id,
          machineName: machine.name,
          priceCents: slot.priceCents,
          slotCodes: [],
        };
        if (!group.slotCodes.includes(slot.slotCode)) {
          group.slotCodes.push(slot.slotCode);
        }
        forProduct.set(key, group);
        groups.set(slot.productId, forProduct);
      }
    }

    const byProduct = new Map<string, PriceGroup[]>();
    for (const [productId, forProduct] of groups) {
      const sorted = [...forProduct.values()].sort(
        (a, b) =>
          a.machineName.localeCompare(b.machineName) ||
          a.machineId.localeCompare(b.machineId) ||
          a.priceCents - b.priceCents,
      );
      byProduct.set(productId, sorted);
    }
    return byProduct;
  }

  private pricingFor({
    productId,
    cost,
    basis,
    groups,
  }: {
    productId: string;
    cost: ReplacementCost | undefined;
    basis: UnitCost | undefined;
    groups: readonly PriceGroup[];
  }): ProductPricing {
    return {
      productId,
      lastPurchase: this.lastPurchaseFor(cost),
      averageUnitCostCents: basis ? unitCostCentsForDisplay(basis) : null,
      suggestedPriceCents: cost ? suggestedPriceCentsFor(cost) : null,
      priceRange: this.priceRangeFor(groups),
      machinePrices: groups.map((group) => this.machinePriceFor(group, cost)),
    };
  }

  private lastPurchaseFor(cost: ReplacementCost | undefined): LastPurchase | null {
    if (!cost) {
      return null;
    }
    return { ...cost, unitCostCents: replacementCostCentsForDisplay(cost) };
  }

  /** Null when the product is in no machine. */
  private priceRangeFor(groups: readonly PriceGroup[]): PriceRange | null {
    if (groups.length === 0) {
      return null;
    }
    const prices = groups.map((group) => group.priceCents);
    return {
      minPriceCents: Math.min(...prices),
      maxPriceCents: Math.max(...prices),
      machineCount: new Set(groups.map((group) => group.machineId)).size,
    };
  }

  private machinePriceFor(group: PriceGroup, cost: ReplacementCost | undefined): MachinePrice {
    return {
      ...group,
      marginFraction: cost ? marginFractionAtPrice(group.priceCents, cost) : null,
      isUnderTargetMarkup: cost ? isUnderTargetMarkup(group.priceCents, cost) : false,
    };
  }
}
