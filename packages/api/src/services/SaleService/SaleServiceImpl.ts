import { inject, injectable } from "tsyringe";
import {
  FAILED_SALE_REPOSITORY_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  PLANOGRAM_REPOSITORY_TOKEN,
  SALE_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  FailedSaleRepository,
  Machine,
  MachineRepository,
  Planogram,
  PlanogramRepository,
  SaleRepository,
  SoldItem,
} from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import type {
  ReportedPrice,
  ReportedSlotCode,
  SaleService,
  SalesNeedingAttention,
} from "./SaleService.ts";

/**
 * A code means the slot it is mapped to, or else the slot with the same number
 * once leading zeros are gone. Worked out on read, so fixing a mapping also
 * fixes past sales.
 */
@injectable()
export class SaleServiceImpl implements SaleService {
  constructor(
    @inject(SALE_REPOSITORY_TOKEN)
    private readonly sales: SaleRepository,
    @inject(FAILED_SALE_REPOSITORY_TOKEN)
    private readonly failedSales: FailedSaleRepository,
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: MachineRepository,
    @inject(PLANOGRAM_REPOSITORY_TOKEN)
    private readonly planograms: PlanogramRepository,
  ) {}

  async listReportedSlotCodes(orgId: string, machineId: string): Promise<ReportedSlotCode[]> {
    const machine = await this.machines.findById(orgId, machineId);
    if (!machine) {
      throw new ServiceError("NOT_FOUND", "Machine not found");
    }
    if (!machine.cardReader) {
      return [];
    }
    const [soldItems, planograms] = await Promise.all([
      this.sales.findSoldItems(orgId, { cardReader: machine.cardReader, machineId }),
      this.planograms.findByMachine(orgId, machineId),
    ]);

    const itemsByCode = new Map<string, SoldItem[]>();
    for (const item of soldItems) {
      const items = itemsByCode.get(item.reportedSlotCode);
      if (items) {
        items.push(item);
      } else {
        itemsByCode.set(item.reportedSlotCode, [item]);
      }
    }
    return [...itemsByCode]
      .map(([reportedSlotCode, items]) => {
        const automaticSlotCode = automaticSlotCodeFor(reportedSlotCode, machine);
        const slotCode = mappedSlotCodeFor(reportedSlotCode, machine) ?? automaticSlotCode;
        const prices = buildPrices({ items, slotCode, planograms });
        return { reportedSlotCode, slotCode, automaticSlotCode, prices };
      })
      .sort((a, b) => a.reportedSlotCode.localeCompare(b.reportedSlotCode));
  }

  async getNeedingAttention(orgId: string): Promise<SalesNeedingAttention> {
    const [unattached, failedSaleCount] = await Promise.all([
      this.sales.countUnattached(orgId),
      this.failedSales.countUnresolved(orgId),
    ]);
    return { unattached, failedSaleCount };
  }
}

const mappedSlotCodeFor = (reportedSlotCode: string, machine: Machine): string | null =>
  machine.slotCodeMappings.find((mapping) => mapping.reportedSlotCode === reportedSlotCode)?.slotCode ?? null;

const automaticSlotCodeFor = (reportedSlotCode: string, machine: Machine): string | null => {
  const withoutZeros = reportedSlotCode.replace(/^0+/, "");
  return machine.slots.flat().find((slotCode) => slotCode === withoutZeros) ?? null;
};

/** `items` and `planograms` are newest first. */
const buildPrices = ({
  items,
  slotCode,
  planograms,
}: {
  items: SoldItem[];
  slotCode: string | null;
  planograms: Planogram[];
}): ReportedPrice[] => {
  const byPrices = new Map<string, ReportedPrice>();
  for (const { priceCents, soldAt } of items) {
    const planogram = planograms.find(({ effectiveFrom }) => effectiveFrom <= soldAt);
    // Every product in a mixed slot shares the slot's price.
    const slotPriceCents = planogram?.slots.find((slot) => slot.slotCode === slotCode)?.priceCents ?? null;
    const key = `${priceCents}/${slotPriceCents}`;
    const seen = byPrices.get(key);
    if (seen) {
      seen.unitsSold += 1;
      continue;
    }
    byPrices.set(key, {
      priceCents,
      slotPriceCents,
      isDifferent: slotPriceCents !== null && slotPriceCents !== priceCents,
      unitsSold: 1,
      lastSoldAt: soldAt,
    });
  }
  return [...byPrices.values()];
};
