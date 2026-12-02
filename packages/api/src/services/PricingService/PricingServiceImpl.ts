import { inject, injectable } from "tsyringe";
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
import type { PricingService } from "./PricingService.ts";
import { buildProductPricing, type PricedMachine, type ProductPricing } from "./productPricing.ts";

/**
 * Four reads whatever the catalog size; the rest is `buildProductPricing`. The
 * current planogram is `findCurrentByOrg`'s, the same selection product removal uses.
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
    return buildProductPricing({
      productIds: products.map((product) => product.id),
      purchaseLines,
      machines: buildPricedMachines(planograms, machines),
    });
  }
}

/** A retired machine's prices aren't what anything sells for; `findByOrg` already drops deleted ones. */
const buildPricedMachines = (
  planograms: readonly Planogram[],
  machines: readonly Machine[],
): PricedMachine[] => {
  const sellingById = new Map(
    machines.filter((machine) => machine.active).map((machine) => [machine.id, machine]),
  );
  return planograms.flatMap((planogram) => {
    const machine = sellingById.get(planogram.machineId);
    if (!machine) {
      return [];
    }
    return [{ machineId: machine.id, machineName: machine.name, slots: planogram.slots }];
  });
};
