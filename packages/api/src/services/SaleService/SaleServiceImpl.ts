import { inject, injectable } from "tsyringe";
import { automaticSlotCodeFor, levelAfter, slotCodeFor, slotWhenSold } from "@zenvend/domain";
import {
  FAILED_SALE_REPOSITORY_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  PLANOGRAM_REPOSITORY_TOKEN,
  SALE_REPOSITORY_TOKEN,
  VISIT_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  FailedSaleRepository,
  Machine,
  MachineRepository,
  Planogram,
  PlanogramRepository,
  Sale,
  SaleRepository,
  SoldItem,
  Visit,
  VisitRepository,
} from "@zenvend/platform";
import { ServiceError } from "../errors.ts";
import type {
  ExpectedSlot,
  ExpectedStock,
  MissingSales,
  ReportedPrice,
  ReportedSlotCode,
  SaleService,
  SalesNeedingAttention,
} from "./SaleService.ts";

/** Slots are worked out on read, so fixing a mapping also fixes past sales. */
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
    @inject(VISIT_REPOSITORY_TOKEN)
    private readonly visits: VisitRepository,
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
        const slotCode = slotCodeFor(reportedSlotCode, machine);
        const prices = buildPrices({ items, slotCode, planograms });
        return { reportedSlotCode, slotCode, automaticSlotCode, prices };
      })
      .sort((a, b) => a.reportedSlotCode.localeCompare(b.reportedSlotCode));
  }

  async getExpectedStock(orgId: string, machineId: string): Promise<ExpectedStock | null> {
    const machine = await this.machines.findById(orgId, machineId);
    if (!machine) {
      throw new ServiceError("NOT_FOUND", "Machine not found");
    }
    const { cardReader, cardReaderLinkedAt } = machine;
    if (!cardReader || !cardReaderLinkedAt) {
      return null;
    }
    const [transactions, visits, planograms] = await Promise.all([
      this.sales.findByMachine(orgId, machineId),
      this.visits.findByMachineAscending(orgId, machineId),
      this.planograms.findByMachine(orgId, machineId),
    ]);

    const sales = transactions.filter(({ kind }) => kind === "sale");
    // An earlier reader's sales still left this machine, but say nothing about what this one has reported.
    const isFromThisReader = ({ source, deviceId }: Sale) =>
      source === cardReader.provider && deviceId === cardReader.deviceId;
    const fromThisReader = sales.filter(isFromThisReader);
    const coverage: Coverage = {
      firstSoldAt: fromThisReader.at(-1)?.soldAt ?? null,
      earlierReaderLastSoldAt: sales.find((sale) => !isFromThisReader(sale))?.soldAt ?? null,
    };
    const latestVisitAt = visits.at(-1)?.countedAt ?? null;
    const salesSinceVisit = sales.filter(({ soldAt }) => isSoldAfter({ soldAt, countedAt: latestVisitAt }));
    const { itemsBySlot, unmatchedItems } = matchToSlots(sales.flatMap(soldItemsOf), machine);
    const slots = machine.slots.flat().map((slotCode) =>
      buildExpectedSlot({
        slotCode,
        items: itemsBySlot.get(slotCode) ?? [],
        visits,
        planograms,
        coverage,
      }),
    );
    // A sale without a slot may belong to any of them, so it stays visible back to the oldest count.
    const [oldestCountAt = latestVisitAt] = slots.flatMap(({ lastCount }) => lastCount?.countedAt ?? []).sort();
    const isSinceOldestCount = ({ soldAt }: { soldAt: string }) =>
      isSoldAfter({ soldAt, countedAt: oldestCountAt });

    return {
      cardReader,
      latestVisitAt,
      lastSoldAt: fromThisReader[0]?.soldAt ?? null,
      cashCents: totalCentsPaidBy("cash", salesSinceVisit),
      cardCents: totalCentsPaidBy("card", salesSinceVisit),
      missingSales: missingSalesSince({ countedAt: latestVisitAt, coverage }),
      unmatchedCodes: buildUnmatchedCodes(unmatchedItems.filter(isSinceOldestCount)),
      unrecognizedCount: transactions.filter(({ kind }) => kind !== "sale").filter(isSinceOldestCount).length,
      slots: coverage.firstSoldAt === null ? [] : slots,
    };
  }

  async getNeedingAttention(orgId: string): Promise<SalesNeedingAttention> {
    const [unattached, failedSaleCount] = await Promise.all([
      this.sales.countUnattached(orgId),
      this.failedSales.countUnresolved(orgId),
    ]);
    return { unattached, failedSaleCount };
  }
}

/** Everything is after a visit that never happened. */
const isSoldAfter = ({ soldAt, countedAt }: { soldAt: string; countedAt: string | null }): boolean =>
  countedAt === null || soldAt > countedAt;

/** What the machine's sales say about when its readers were reporting. */
interface Coverage {
  /** The current reader's first sale. */
  firstSoldAt: string | null;
  earlierReaderLastSoldAt: string | null;
}

const missingSalesSince = ({
  countedAt,
  coverage: { firstSoldAt, earlierReaderLastSoldAt },
}: {
  countedAt: string | null;
  coverage: Coverage;
}): MissingSales | null => {
  if (firstSoldAt === null || countedAt === null || firstSoldAt <= countedAt) {
    return null;
  }
  const hasEarlierReaderSales = earlierReaderLastSoldAt !== null && earlierReaderLastSoldAt > countedAt;
  return { before: firstSoldAt, isCertain: !hasEarlierReaderSales };
};

const soldItemsOf = ({ soldAt, items }: Sale): SoldItem[] => items.map((item) => ({ ...item, soldAt }));

const totalCentsPaidBy = (paymentMethod: "cash" | "card", sales: Sale[]): number =>
  sales
    .filter((sale) => sale.paymentMethod === paymentMethod)
    .reduce((total, { totalCents }) => total + totalCents, 0);

const matchToSlots = (
  items: SoldItem[],
  machine: Machine,
): { itemsBySlot: Map<string, SoldItem[]>; unmatchedItems: SoldItem[] } => {
  const itemsBySlot = new Map<string, SoldItem[]>(machine.slots.flat().map((slotCode) => [slotCode, []]));
  const unmatchedItems: SoldItem[] = [];
  for (const item of items) {
    const slotCode = slotCodeFor(item.reportedSlotCode, machine);
    // A mapping can outlive its slot, so a mapped code may still have nowhere to go.
    const slotItems = slotCode === null ? undefined : itemsBySlot.get(slotCode);
    (slotItems ?? unmatchedItems).push(item);
  }
  return { itemsBySlot, unmatchedItems };
};

const buildUnmatchedCodes = (items: SoldItem[]): ExpectedStock["unmatchedCodes"] => {
  const unitsByCode = new Map<string, number>();
  for (const { reportedSlotCode } of items) {
    unitsByCode.set(reportedSlotCode, (unitsByCode.get(reportedSlotCode) ?? 0) + 1);
  }
  return [...unitsByCode]
    .map(([reportedSlotCode, unitsSold]) => ({ reportedSlotCode, unitsSold }))
    .sort((a, b) => a.reportedSlotCode.localeCompare(b.reportedSlotCode));
};

const MINUTE_MS = 60_000;

/**
 * What the planogram put in the slot at the count. Visits are timed to the
 * minute, so a layout saved with one can start later in that same minute.
 */
const productIdsAtCount = ({
  slotCode,
  countedAt,
  planograms,
}: {
  slotCode: string;
  countedAt: string;
  planograms: Planogram[];
}): string[] => {
  const minuteStartMs = Math.floor(Date.parse(countedAt) / MINUTE_MS) * MINUTE_MS;
  const minuteEnd = new Date(minuteStartMs + MINUTE_MS - 1).toISOString();
  return slotWhenSold({ slotCode, soldAt: minuteEnd, planograms })?.productIds ?? [];
};

/** `items` and `planograms` are newest first, `visits` oldest first. */
const buildExpectedSlot = ({
  slotCode,
  items,
  visits,
  planograms,
  coverage,
}: {
  slotCode: string;
  items: SoldItem[];
  visits: Visit[];
  planograms: Planogram[];
  coverage: Coverage;
}): ExpectedSlot => {
  const visit = visits.filter(({ lines }) => lines.some((line) => line.slotCode === slotCode)).at(-1);
  const lines = visit?.lines.filter((line) => line.slotCode === slotCode) ?? [];
  const countedAt = visit?.countedAt ?? null;
  const unitsLeft = lines.reduce((total, line) => total + levelAfter(line), 0);
  const itemsSince = items.filter(({ soldAt }) => isSoldAfter({ soldAt, countedAt }));

  const uncountedProductIds =
    countedAt === null
      ? []
      : productIdsAtCount({ slotCode, countedAt, planograms }).filter(
          (productId) => !lines.some((line) => line.productId === productId),
        );
  const isFullyCounted = countedAt !== null && uncountedProductIds.length === 0;

  const stockedLines = lines.filter((line) => levelAfter(line) > 0);
  const plannedSlots = planograms[0]?.slots.filter((slot) => slot.slotCode === slotCode) ?? [];
  return {
    slotCode,
    productIds:
      stockedLines.length > 0
        ? [...stockedLines.map(({ productId }) => productId), ...uncountedProductIds]
        : plannedSlots.map(({ productId }) => productId),
    uncountedProductIds,
    lastCount: countedAt === null ? null : { countedAt, unitsLeft },
    unitsSold: itemsSince.length,
    expectedUnits: isFullyCounted ? unitsLeft - itemsSince.length : null,
    missingSales: missingSalesSince({ countedAt, coverage }),
    differentPrices: buildPrices({ items: itemsSince, slotCode, planograms }).filter(({ isDifferent }) => isDifferent),
  };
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
    const slot = slotCode === null ? null : slotWhenSold({ slotCode, soldAt, planograms });
    const slotPriceCents = slot?.priceCents ?? null;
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
