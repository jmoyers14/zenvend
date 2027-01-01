import type { CostBasisLine, ReplacementCostLine } from "@zenvend/domain";
import type {
  CardReader,
  UnfinishedCardReaderLink,
  Category,
  CategoryInput,
  CategoryRepository,
  Location,
  LocationInput,
  LocationRepository,
  Machine,
  MachineInput,
  MachineRepository,
  MachineWrite,
  MachineTemplate,
  MachineTemplateInput,
  MachineTemplateRepository,
  OrganizationMembership,
  OrganizationMembershipRepository,
  Planogram,
  PlanogramInput,
  PlanogramRepository,
  Product,
  ProductInput,
  ProductRepository,
  Purchase,
  PurchaseDateRange,
  ProductPurchaseLine,
  PurchaseInput,
  PurchaseListQuery,
  PurchasePage,
  PurchaseRepository,
  PurchaseSummary,
  PurchaseUpdate,
  Pack,
  PackInput,
  PackRepository,
  LastVisitWithUncountedLines,
  StorageCount,
  StorageCountInput,
  StorageCountRepository,
  StorageCountStatus,
  StorageCountUpdate,
  FailedSale,
  FailedSaleInput,
  FailedSaleRepository,
  Sale,
  SaleInput,
  SaleRepository,
  SaleSource,
  SlotCodeMapping,
  SoldItem,
  UnattachedSales,
  Visit,
  VisitInput,
  VisitListFilter,
  VisitRange,
  VisitRepository,
  InventoryReport,
  InventoryReportInput,
  InventoryReportRepository,
  InventoryReportSnapshot,
} from "@zenvend/platform";
import type { ProductDraft } from "../ProductService/ProductService.ts";

/**
 * In-memory fakes of the repository ports, for service unit tests. They honor
 * the same contracts the Mongoose impls do (org scoping, soft-delete filtering)
 * with plain arrays, so service rules are tested without a database.
 */

let nextId = 1;
// ObjectId-shaped: the purchase cursor validates 24 hex characters before it
// will touch Mongo, so a bare "1" would be rejected. Zero-padded decimal also
// sorts lexicographically the way it sorts numerically — the property the
// keyset tiebreaker relies on.
/**
 * The unique index IS the idempotency guarantee, so the fakes raise the same
 * E11000 the services' create/catch/re-read path exists to handle.
 */
const rejectDuplicateRequestId = (
  rows: Array<{ orgId: string; clientRequestId: string }>,
  orgId: string,
  clientRequestId: string,
): void => {
  const clash = rows.find(
    (row) => row.orgId === orgId && row.clientRequestId === clientRequestId,
  );
  if (clash) {
    throw Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
  }
};

const newId = (): string => String(nextId++).padStart(24, "0");
const now = (): string => new Date().toISOString();

type Stored<T> = T & { orgId: string; deleted: boolean };

export class FakeLocationRepository implements LocationRepository {
  rows: Stored<Location>[] = [];

  seed(orgId: string, input: LocationInput): Location {
    const row: Stored<Location> = {
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  async findByOrg(orgId: string): Promise<Location[]> {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }
  async findById(orgId: string, id: string): Promise<Location | null> {
    return (
      this.rows.find((r) => r.orgId === orgId && r.id === id && !r.deleted) ??
      null
    );
  }
  async findByIdIncludingDeleted(
    orgId: string,
    id: string,
  ): Promise<Location | null> {
    return this.rows.find((r) => r.orgId === orgId && r.id === id) ?? null;
  }
  async create(orgId: string, data: LocationInput): Promise<Location> {
    return this.seed(orgId, data);
  }
  async update(
    orgId: string,
    id: string,
    data: LocationInput,
  ): Promise<Location | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    Object.assign(row, data, { updatedAt: now() });
    return row;
  }
  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

/** Stored beside the machine, and never part of it as read. */
interface UnfinishedLinkField {
  unfinishedCardReaderLink?:
    | (Pick<UnfinishedCardReaderLink, "attemptId"> & Partial<UnfinishedCardReaderLink>)
    | null;
}

const earliestDate = (dates: (string | null | undefined)[]): string | null =>
  dates.filter((date) => typeof date === "string").sort()[0] ?? null;

const isSameReader = (a: CardReader | null, b: CardReader | null): boolean =>
  a?.provider === b?.provider && a?.deviceId === b?.deviceId;

export class FakeMachineRepository implements MachineRepository {
  rows: (Stored<Machine> & UnfinishedLinkField)[] = [];

  seed(
    orgId: string,
    input: MachineWrite & Partial<Pick<Machine, "slotCodeMappings">>,
  ): Machine {
    const row: Stored<Machine> = {
      cardReaderLinkedAt: null,
      slotCodeMappings: [],
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  async findByOrg(orgId: string): Promise<Machine[]> {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }
  async findById(orgId: string, id: string): Promise<Machine | null> {
    return (
      this.rows.find((r) => r.orgId === orgId && r.id === id && !r.deleted) ??
      null
    );
  }
  async findByIdIncludingDeleted(
    orgId: string,
    id: string,
  ): Promise<Machine | null> {
    return this.rows.find((r) => r.orgId === orgId && r.id === id) ?? null;
  }
  async findByTagCode(orgId: string, tagCode: string): Promise<Machine | null> {
    return (
      this.rows.find(
        (r) => r.orgId === orgId && r.tagCode === tagCode && !r.deleted,
      ) ?? null
    );
  }
  async countByLocation(orgId: string, locationId: string): Promise<number> {
    return this.rows.filter(
      (r) => r.orgId === orgId && r.locationId === locationId && !r.deleted,
    ).length;
  }
  async findByCardReader(orgId: string, cardReader: CardReader): Promise<Machine | null> {
    return (
      this.rows.find((r) => r.orgId === orgId && !r.deleted && isSameReader(r.cardReader, cardReader)) ??
      null
    );
  }
  async create(orgId: string, data: MachineWrite): Promise<Machine> {
    await this.rejectSharedReader(orgId, data.cardReader);
    return this.seed(orgId, data);
  }
  async update(
    orgId: string,
    id: string,
    data: MachineWrite,
    { currentCardReader }: { currentCardReader: CardReader | null },
  ): Promise<Machine | null> {
    const row = await this.findById(orgId, id);
    if (!row || !isSameReader(row.cardReader, currentCardReader)) {
      return null;
    }
    return this.write(orgId, id, data);
  }
  async linkCardReader(
    orgId: string,
    link: Omit<UnfinishedCardReaderLink, "previouslyLinkedAt">,
  ): Promise<{ machine: Machine; link: UnfinishedCardReaderLink } | null> {
    const { machineId, cardReader, linkedAt, attemptId } = link;
    const replaced = this.rows.find((r) => r.orgId === orgId && r.id === machineId && !r.deleted);
    const replacedDates = isSameReader(replaced?.cardReader ?? null, cardReader)
      ? [replaced?.cardReaderLinkedAt, replaced?.unfinishedCardReaderLink?.previouslyLinkedAt]
      : [];
    const previouslyLinkedAt = earliestDate(replacedDates);
    const machine = await this.write(orgId, machineId, {
      cardReader,
      cardReaderLinkedAt: new Date(linkedAt).toISOString(),
      unfinishedCardReaderLink: { attemptId, previouslyLinkedAt },
    });
    return machine && { machine, link: { ...link, previouslyLinkedAt } };
  }
  async findUnfinishedCardReaderLinks(orgId: string): Promise<UnfinishedCardReaderLink[]> {
    return this.rows.flatMap((row) => {
      const { id: machineId, cardReader, cardReaderLinkedAt: linkedAt, unfinishedCardReaderLink } = row;
      return row.orgId === orgId && !row.deleted && cardReader && linkedAt && unfinishedCardReaderLink
        ? [{ machineId, cardReader, linkedAt, previouslyLinkedAt: null, ...unfinishedCardReaderLink }]
        : [];
    });
  }
  async finishCardReaderLink(
    orgId: string,
    { machineId, attemptId }: { machineId: string; attemptId: string },
  ): Promise<boolean> {
    const links = await this.findUnfinishedCardReaderLinks(orgId);
    if (!links.some((link) => link.machineId === machineId && link.attemptId === attemptId)) {
      return false;
    }
    await this.write(orgId, machineId, { unfinishedCardReaderLink: null });
    return true;
  }
  async reopenCardReaderLink(
    orgId: string,
    link: UnfinishedCardReaderLink,
  ): Promise<UnfinishedCardReaderLink | null> {
    const { machineId, cardReader, linkedAt, attemptId } = link;
    const row = this.rows.find((r) => r.orgId === orgId && r.id === machineId && !r.deleted);
    if (!row || !isSameReader(row.cardReader, cardReader) || row.cardReaderLinkedAt !== linkedAt) {
      return null;
    }
    const previouslyLinkedAt = earliestDate([
      row.unfinishedCardReaderLink?.previouslyLinkedAt,
      link.previouslyLinkedAt,
    ]);
    await this.write(orgId, machineId, { unfinishedCardReaderLink: { attemptId, previouslyLinkedAt } });
    return { ...link, previouslyLinkedAt };
  }
  async removeCardReader(
    orgId: string,
    cardReader: CardReader,
    { exceptMachineId }: { exceptMachineId: string },
  ): Promise<void> {
    const holder = await this.findByCardReader(orgId, cardReader);
    if (holder && holder.id !== exceptMachineId) {
      await this.write(orgId, holder.id, {
        cardReader: null,
        cardReaderLinkedAt: null,
        unfinishedCardReaderLink: null,
      });
    }
  }
  async setSlotCodeMappings(
    orgId: string,
    id: string,
    slotCodeMappings: SlotCodeMapping[],
  ): Promise<Machine | null> {
    return this.write(orgId, id, { slotCodeMappings });
  }
  private async write(orgId: string, id: string, data: Partial<Machine> & UnfinishedLinkField): Promise<Machine | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    await this.rejectSharedReader(orgId, data.cardReader ?? null, { exceptMachineId: id });
    Object.assign(row, data, { updatedAt: now() });
    return row;
  }
  /** The unique index on the card reader. */
  private async rejectSharedReader(
    orgId: string,
    cardReader: CardReader | null,
    { exceptMachineId }: { exceptMachineId?: string } = {},
  ): Promise<void> {
    const holder = cardReader && (await this.findByCardReader(orgId, cardReader));
    if (holder && holder.id !== exceptMachineId) {
      throw Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
    }
  }
  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

export class FakeMachineTemplateRepository implements MachineTemplateRepository {
  rows: Stored<MachineTemplate>[] = [];

  seed(orgId: string, input: MachineTemplateInput): MachineTemplate {
    const row: Stored<MachineTemplate> = {
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  async findByOrg(orgId: string): Promise<MachineTemplate[]> {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }
  async findById(orgId: string, id: string): Promise<MachineTemplate | null> {
    return (
      this.rows.find((r) => r.orgId === orgId && r.id === id && !r.deleted) ??
      null
    );
  }
  async create(
    orgId: string,
    data: MachineTemplateInput,
  ): Promise<MachineTemplate> {
    return this.seed(orgId, data);
  }
  async update(
    orgId: string,
    id: string,
    data: MachineTemplateInput,
  ): Promise<MachineTemplate | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    Object.assign(row, data, { updatedAt: now() });
    return row;
  }
  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

export class FakeCategoryRepository implements CategoryRepository {
  rows: Stored<Category>[] = [];

  async findByOrg(orgId: string): Promise<Category[]> {
    return this.rows.filter((r) => r.orgId === orgId);
  }

  async findOrCreate(orgId: string, input: CategoryInput): Promise<Category> {
    const key = input.name.trim().toLowerCase();
    const existing = this.rows.find(
      (r) => r.orgId === orgId && r.name.toLowerCase() === key,
    );
    if (existing) {
      return existing;
    }
    const row: Stored<Category> = {
      name: input.name.trim(),
      group: input.group,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  nameOf(orgId: string, id: string): string {
    return this.rows.find((r) => r.orgId === orgId && r.id === id)?.name ?? "";
  }
}

/**
 * Stores products as read, with the category by name. Writes look the name up
 * in `categories`, as the real repository does.
 */
export class FakeProductRepository implements ProductRepository {
  rows: Stored<Product>[] = [];

  constructor(readonly categories = new FakeCategoryRepository()) {}

  seed(orgId: string, draft: ProductDraft): Product {
    const { categoryGroup, ...product } = draft;
    const row: Stored<Product> = {
      ...product,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  async findByOrg(orgId: string): Promise<Product[]> {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }
  async findById(orgId: string, id: string): Promise<Product | null> {
    return (
      this.rows.find((r) => r.orgId === orgId && r.id === id && !r.deleted) ??
      null
    );
  }
  async findByBarcode(orgId: string, gtin14: string): Promise<Product | null> {
    return (
      this.rows.find(
        (r) => r.orgId === orgId && r.barcodes.includes(gtin14) && !r.deleted,
      ) ?? null
    );
  }
  async findExistingIds(orgId: string, ids: string[]): Promise<Set<string>> {
    const existing = this.rows
      .filter((r) => r.orgId === orgId && !r.deleted && ids.includes(r.id))
      .map((r) => r.id);
    return new Set(existing);
  }
  async findExistingIdsIncludingDeleted(
    orgId: string,
    ids: string[],
  ): Promise<Set<string>> {
    const existing = this.rows
      .filter((r) => r.orgId === orgId && ids.includes(r.id))
      .map((r) => r.id);
    return new Set(existing);
  }
  /** Soft-delete state is deliberately ignored, as in the real repository. */
  async findByIdsIncludingDeleted(
    orgId: string,
    ids: string[],
  ): Promise<Product[]> {
    return this.rows.filter((r) => r.orgId === orgId && ids.includes(r.id));
  }
  async create(orgId: string, data: ProductInput): Promise<Product> {
    return this.seed(orgId, this.toDraft(orgId, data));
  }
  async update(
    orgId: string,
    id: string,
    data: ProductInput,
  ): Promise<Product | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    Object.assign(row, this.toDraft(orgId, data), { updatedAt: now() });
    return row;
  }
  private toDraft(orgId: string, data: ProductInput): ProductDraft {
    const { categoryId, ...product } = data;
    return { ...product, category: this.categories.nameOf(orgId, categoryId) };
  }
  async attachBarcode(
    orgId: string,
    id: string,
    gtin14: string,
  ): Promise<Product | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    if (!row.barcodes.includes(gtin14)) {
      row.barcodes = [...row.barcodes, gtin14];
    }
    row.updatedAt = now();
    return row;
  }
  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

export class FakePlanogramRepository implements PlanogramRepository {
  rows: Stored<Planogram>[] = [];

  seed(orgId: string, input: PlanogramInput): Planogram {
    const row: Stored<Planogram> = {
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  async findByMachine(orgId: string, machineId: string): Promise<Planogram[]> {
    return this.rows
      .filter(
        (r) => r.orgId === orgId && r.machineId === machineId && !r.deleted,
      )
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  }
  async findCurrentByMachine(
    orgId: string,
    machineId: string,
  ): Promise<Planogram | null> {
    const versions = await this.findByMachine(orgId, machineId);
    return versions[0] ?? null;
  }
  async findCurrentByOrg(orgId: string): Promise<Planogram[]> {
    const byMachine = new Map<string, Planogram>();
    for (const row of this.rows) {
      if (row.orgId !== orgId || row.deleted) {
        continue;
      }
      const current = byMachine.get(row.machineId);
      if (!current || row.effectiveFrom > current.effectiveFrom) {
        byMachine.set(row.machineId, row);
      }
    }
    return [...byMachine.values()];
  }
  async countByMachine(orgId: string, machineId: string): Promise<number> {
    return (await this.findByMachine(orgId, machineId)).length;
  }
  async create(orgId: string, data: PlanogramInput): Promise<Planogram> {
    return this.seed(orgId, data);
  }
  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

/**
 * Descending (purchasedAt, id) — the same total order the real compound index
 * gives. ISO-Z strings and zero-padded ids both compare correctly as strings.
 */
const byNewestThenId = (a: Purchase, b: Purchase): number =>
  b.purchasedAt.localeCompare(a.purchasedAt) || b.id.localeCompare(a.id);

export class FakeStorageCountRepository implements StorageCountRepository {
  rows: Stored<StorageCount>[] = [];

  seed(orgId: string, input: StorageCountInput): StorageCount {
    rejectDuplicateRequestId(this.rows, orgId, input.clientRequestId);
    this.rejectSecondCountOn(orgId, input.countedOn, null);
    const row: Stored<StorageCount> = {
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  /** Mirrors the partial unique index: one live count per org and day. */
  private rejectSecondCountOn(orgId: string, countedOn: string, exceptId: string | null): void {
    if (this.live(orgId).some((r) => r.countedOn === countedOn && r.id !== exceptId)) {
      throw Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
    }
  }

  private live(orgId: string): Stored<StorageCount>[] {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }

  private newestDayFirst(rows: Stored<StorageCount>[]): Stored<StorageCount>[] {
    return [...rows].sort((a, b) => b.countedOn.localeCompare(a.countedOn) || b.id.localeCompare(a.id));
  }

  async findByOrg(orgId: string): Promise<StorageCount[]> {
    return this.newestDayFirst(this.live(orgId));
  }

  async findById(orgId: string, id: string): Promise<StorageCount | null> {
    return this.live(orgId).find((r) => r.id === id) ?? null;
  }

  async findByDay(orgId: string, countedOn: string): Promise<StorageCount | null> {
    return this.live(orgId).find((r) => r.countedOn === countedOn) ?? null;
  }

  async findLatestOnOrBefore(
    orgId: string,
    day: string,
    options: { status?: StorageCountStatus } = {},
  ): Promise<StorageCount | null> {
    const matching = this.live(orgId)
      .filter((r) => r.countedOn <= day)
      .filter((r) => (options.status ? r.status === options.status : true));
    return this.newestDayFirst(matching)[0] ?? null;
  }

  async findByClientRequestId(orgId: string, clientRequestId: string): Promise<StorageCount | null> {
    return this.rows.find((r) => r.orgId === orgId && r.clientRequestId === clientRequestId) ?? null;
  }

  async create(orgId: string, data: StorageCountInput): Promise<StorageCount> {
    return this.seed(orgId, data);
  }

  async update(orgId: string, id: string, data: StorageCountUpdate): Promise<StorageCount | null> {
    const row = this.live(orgId).find((r) => r.id === id);
    if (!row) {
      return null;
    }
    this.rejectSecondCountOn(orgId, data.countedOn, id);
    Object.assign(row, data, { updatedAt: now() });
    return row;
  }

  async markComplete(orgId: string, id: string): Promise<StorageCount | null> {
    const row = this.live(orgId).find((r) => r.id === id);
    if (!row) {
      return null;
    }
    Object.assign(row, { status: "complete", updatedAt: now() });
    return row;
  }

  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.live(orgId).find((r) => r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

export class FakePurchaseRepository implements PurchaseRepository {
  rows: Stored<Purchase>[] = [];

  seed(orgId: string, input: PurchaseInput): Purchase {
    rejectDuplicateRequestId(this.rows, orgId, input.clientRequestId);
    const row: Stored<Purchase> = {
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  /** Mirrors purchaseRangeFilter: live rows in the org, inclusive bounds. */
  private inRange(orgId: string, range: PurchaseDateRange): Stored<Purchase>[] {
    return this.rows
      .filter((r) => r.orgId === orgId && !r.deleted)
      .filter((r) => (range.from ? r.purchasedAt >= range.from : true))
      .filter((r) => (range.to ? r.purchasedAt <= range.to : true));
  }

  async findPageByOrg(
    orgId: string,
    query: PurchaseListQuery,
  ): Promise<PurchasePage> {
    const cursor = query.cursor;
    const matching = this.inRange(orgId, query)
      // Strictly past the cursor position, mirroring the $or in
      // purchaseListFilter — including the equality-plus-id branch, so page
      // boundaries inside a shared purchasedAt are observable in tests.
      .filter((r) =>
        cursor
          ? r.purchasedAt < cursor.purchasedAt ||
            (r.purchasedAt === cursor.purchasedAt && r.id < cursor.id)
          : true,
      )
      .sort(byNewestThenId);
    return {
      items: matching.slice(0, query.limit),
      hasMore: matching.length > query.limit,
    };
  }
  async findSummaryByOrg(
    orgId: string,
    range: PurchaseDateRange,
  ): Promise<PurchaseSummary> {
    const matching = this.inRange(orgId, range);
    const spentCents = matching
      .flatMap((r) => r.lines)
      .reduce((sum, line) => sum + line.totalCostCents, 0);
    return { spentCents, count: matching.length };
  }
  async findById(orgId: string, id: string): Promise<Purchase | null> {
    return (
      this.rows.find((r) => r.orgId === orgId && r.id === id && !r.deleted) ??
      null
    );
  }
  async findCostBasisLines(orgId: string): Promise<CostBasisLine[]> {
    return this.rows
      .filter((r) => r.orgId === orgId && !r.deleted)
      .flatMap((r) =>
        r.lines.map((line) => ({
          productId: line.productId,
          units: line.units,
          totalCostCents: line.totalCostCents,
        })),
      );
  }
  async findReplacementCostLines(orgId: string): Promise<ReplacementCostLine[]> {
    return this.rows
      .filter((r) => r.orgId === orgId && !r.deleted)
      .flatMap((r) =>
        r.lines.map((line) => ({
          productId: line.productId,
          purchaseId: r.id,
          units: line.units,
          totalCostCents: line.totalCostCents,
          purchasedAt: r.purchasedAt,
          vendor: r.vendor,
        })),
      );
  }
  async findLinesByProduct(
    orgId: string,
    productId: string,
  ): Promise<ProductPurchaseLine[]> {
    return this.rows
      .filter((r) => r.orgId === orgId && !r.deleted)
      .sort(byNewestThenId)
      .flatMap((r) =>
        r.lines
          .filter((line) => line.productId === productId)
          .map((line) => ({
            productId,
            purchaseId: r.id,
            purchasedAt: r.purchasedAt,
            vendor: r.vendor,
            units: line.units,
            totalCostCents: line.totalCostCents,
            packId: line.packId,
          })),
      );
  }
  async findByClientRequestId(
    orgId: string,
    clientRequestId: string,
  ): Promise<Purchase | null> {
    return (
      this.rows.find(
        (r) => r.orgId === orgId && r.clientRequestId === clientRequestId,
      ) ?? null
    );
  }
  async create(orgId: string, data: PurchaseInput): Promise<Purchase> {
    return this.seed(orgId, data);
  }
  async update(
    orgId: string,
    id: string,
    data: PurchaseUpdate,
  ): Promise<Purchase | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    Object.assign(row, data, { updatedAt: now() });
    return row;
  }
  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

/** Minimal valid inputs, spread-overridable per test. */
export const locationInput = (over: Partial<LocationInput> = {}): LocationInput => ({
  name: "Break Room A",
  address: { line1: null, city: null, state: null, zip: null, geo: null },
  contact: { name: null, phone: null, email: null },
  commission: { type: "none" },
  notes: null,
  active: true,
  ...over,
});

export const machineInput = (over: Partial<MachineInput> = {}): MachineInput => ({
  locationId: "loc-1",
  name: "Snack machine",
  kind: "snack",
  make: null,
  model: null,
  serial: null,
  tagCode: null,
  templateId: null,
  slots: [["A1", "A2"]],
  cardReader: null,
  active: true,
  ...over,
});

export const machineTemplateInput = (
  over: Partial<MachineTemplateInput> = {},
): MachineTemplateInput => ({
  name: "Snack — 2 shelves",
  kind: "snack",
  make: null,
  model: null,
  slots: [["A1", "A2"]],
  ...over,
});

export const productInput = (over: Partial<ProductDraft> = {}): ProductDraft => ({
  name: "Doritos Nacho",
  barcodes: [],
  category: "chips",
  imageUrl: null,
  taxClass: null,
  defaultPriceCents: 175,
  active: true,
  tracksExpiration: true,
  ...over,
});

export class FakePackRepository implements PackRepository {
  rows: Stored<Pack>[] = [];

  seed(orgId: string, input: PackInput): Pack {
    const row: Stored<Pack> = {
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  async findByOrg(orgId: string): Promise<Pack[]> {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }
  async findById(orgId: string, id: string): Promise<Pack | null> {
    return (
      this.rows.find((r) => r.orgId === orgId && r.id === id && !r.deleted) ??
      null
    );
  }
  async findByBarcode(orgId: string, gtin14: string): Promise<Pack | null> {
    return (
      this.rows.find(
        (r) => r.orgId === orgId && r.barcodes.includes(gtin14) && !r.deleted,
      ) ?? null
    );
  }
  async countByProduct(orgId: string, productId: string): Promise<number> {
    return this.rows.filter(
      (r) =>
        r.orgId === orgId &&
        !r.deleted &&
        r.contents.some((content) => content.productId === productId),
    ).length;
  }
  async create(orgId: string, data: PackInput): Promise<Pack> {
    return this.seed(orgId, data);
  }
  async update(orgId: string, id: string, data: PackInput): Promise<Pack | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    Object.assign(row, data, { updatedAt: now() });
    return row;
  }
  async attachBarcode(
    orgId: string,
    id: string,
    gtin14: string,
  ): Promise<Pack | null> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.id === id && !r.deleted,
    );
    if (!row) {
      return null;
    }
    if (!row.barcodes.includes(gtin14)) {
      row.barcodes = [...row.barcodes, gtin14];
    }
    row.updatedAt = now();
    return row;
  }
  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

/**
 * Total order by (countedAt, createdAt, id) ascending — what the real compound
 * index gives. Compared as INSTANTS: the contract accepts any ISO-8601 offset,
 * and "02:00-08:00" sorts before "09:00+00:00" while falling an hour after it.
 */
const byVisitOrder = (a: Visit, b: Visit): number =>
  Date.parse(a.countedAt) - Date.parse(b.countedAt) ||
  Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
  a.id.localeCompare(b.id);

export class FakeVisitRepository implements VisitRepository {
  rows: Stored<Visit>[] = [];

  seed(orgId: string, input: VisitInput): Visit {
    rejectDuplicateRequestId(this.rows, orgId, input.clientRequestId);
    const row: Stored<Visit> = {
      ...input,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  private live(orgId: string): Stored<Visit>[] {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }

  async findByOrg(orgId: string, filter: VisitListFilter = {}): Promise<Visit[]> {
    const matching = this.live(orgId)
      .filter((r) => (filter.machineId ? r.machineId === filter.machineId : true))
      .filter((r) =>
        filter.from ? Date.parse(r.countedAt) >= Date.parse(filter.from) : true,
      )
      .filter((r) =>
        filter.to ? Date.parse(r.countedAt) <= Date.parse(filter.to) : true,
      )
      .sort((a, b) => byVisitOrder(b, a));
    return filter.limit ? matching.slice(0, filter.limit) : matching;
  }

  async findByMachineAscending(
    orgId: string,
    machineId: string,
    range: VisitRange = {},
  ): Promise<Visit[]> {
    const ofMachine = this.live(orgId)
      .filter((r) => r.machineId === machineId)
      .sort(byVisitOrder);
    const window = ofMachine
      .filter((r) =>
        range.from ? Date.parse(r.countedAt) >= Date.parse(range.from) : true,
      )
      .filter((r) =>
        range.to ? Date.parse(r.countedAt) <= Date.parse(range.to) : true,
      );

    if (!range.from) {
      return window;
    }
    // STRICTLY before, so a visit stamped exactly at `from` is not returned
    // twice and paired against itself for a zero-length interval.
    const predecessor = ofMachine
      .filter((r) => Date.parse(r.countedAt) < Date.parse(range.from as string))
      .at(-1);
    return predecessor ? [predecessor, ...window] : window;
  }

  async findLatestByOrg(orgId: string): Promise<Visit[]> {
    const byMachine = new Map<string, Visit>();
    for (const row of this.live(orgId).sort(byVisitOrder)) {
      byMachine.set(row.machineId, row);
    }
    return [...byMachine.values()];
  }

  async findLastVisitWithUncountedLines(
    orgId: string,
    countedAtOrBefore: string,
  ): Promise<LastVisitWithUncountedLines[]> {
    const byMachine = new Map<string, Visit[]>();
    const counted = this.live(orgId)
      .filter((r) => Date.parse(r.countedAt) <= Date.parse(countedAtOrBefore))
      .sort(byVisitOrder);
    for (const row of counted) {
      byMachine.set(row.machineId, [...(byMachine.get(row.machineId) ?? []), row]);
    }
    return [...byMachine.values()].map((ofMachine) => {
      const latest = ofMachine[ofMachine.length - 1];
      // Oldest first, so a later visit's line overwrites an earlier one's.
      const newestByKey = new Map<string, { visit: Visit; line: Visit["lines"][number] }>();
      for (const visit of ofMachine) {
        for (const line of visit.lines) {
          newestByKey.set(`${line.slotCode}|${line.productId}`, { visit, line });
        }
      }
      return {
        latest,
        uncountedLines: [...newestByKey.values()]
          .filter(({ visit }) => visit.id !== latest.id)
          .map(({ visit, line }) => ({ visitId: visit.id, countedAt: visit.countedAt, line })),
      };
    });
  }

  async findLatestByMachine(
    orgId: string,
    machineId: string,
  ): Promise<Visit | null> {
    return (
      this.live(orgId)
        .filter((r) => r.machineId === machineId)
        .sort(byVisitOrder)
        .at(-1) ?? null
    );
  }

  async findById(orgId: string, id: string): Promise<Visit | null> {
    return this.live(orgId).find((r) => r.id === id) ?? null;
  }

  async findByClientRequestId(
    orgId: string,
    clientRequestId: string,
  ): Promise<Visit | null> {
    // Soft-deleted rows included, matching the real read: a retry whose visit
    // was since deleted must get it back, not create a second one.
    return (
      this.rows.find(
        (r) => r.orgId === orgId && r.clientRequestId === clientRequestId,
      ) ?? null
    );
  }

  async create(orgId: string, data: VisitInput): Promise<Visit> {
    return this.seed(orgId, data);
  }

  async softDelete(orgId: string, id: string): Promise<void> {
    const row = this.rows.find((r) => r.orgId === orgId && r.id === id);
    if (row) {
      row.deleted = true;
    }
  }
}

export const visitInput = (over: Partial<VisitInput> = {}): VisitInput => ({
  machineId: "mach-1",
  locationId: "loc-1",
  planogramId: null,
  countedAt: "2026-09-20T17:00:00.000Z",
  recordedByUserId: "user_1",
  lines: [
    {
      slotCode: "A1",
      productId: "prod-1",
      remaining: 4,
      added: 6,
      removed: 0,
      removedReason: null,
      priceCents: 175,
      par: 10,
      bestBy: null,
    },
  ],
  notes: null,
  clientRequestId: "req_1",
  ...over,
});

export class FakeInventoryReportRepository implements InventoryReportRepository {
  rows: Stored<InventoryReport>[] = [];

  /** Mirrors the partial unique index (one live report per day) and the request-id index. */
  async create(orgId: string, data: InventoryReportInput): Promise<InventoryReport> {
    rejectDuplicateRequestId(this.rows, orgId, data.clientRequestId);
    if (this.live(orgId).some((r) => r.asOf === data.asOf)) {
      throw Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
    }
    const row: Stored<InventoryReport> = {
      ...data,
      status: "draft",
      snapshot: null,
      id: newId(),
      createdAt: now(),
      updatedAt: now(),
      orgId,
      deleted: false,
    };
    this.rows.push(row);
    return row;
  }

  private live(orgId: string): Stored<InventoryReport>[] {
    return this.rows.filter((r) => r.orgId === orgId && !r.deleted);
  }

  private liveWithStatus(orgId: string, id: string, status: InventoryReport["status"]) {
    return this.live(orgId).find((r) => r.id === id && r.status === status) ?? null;
  }

  async findByOrg(orgId: string): Promise<InventoryReport[]> {
    return [...this.live(orgId)].sort((a, b) => b.asOf.localeCompare(a.asOf) || b.id.localeCompare(a.id));
  }

  async findById(orgId: string, id: string): Promise<InventoryReport | null> {
    return this.live(orgId).find((r) => r.id === id) ?? null;
  }

  async findByAsOf(orgId: string, asOf: string): Promise<InventoryReport | null> {
    return this.live(orgId).find((r) => r.asOf === asOf) ?? null;
  }

  async findByClientRequestId(orgId: string, clientRequestId: string): Promise<InventoryReport | null> {
    return this.rows.find((r) => r.orgId === orgId && r.clientRequestId === clientRequestId) ?? null;
  }

  async setStorageCount(orgId: string, id: string, storageCountId: string): Promise<InventoryReport | null> {
    const row = this.liveWithStatus(orgId, id, "draft");
    return row ? Object.assign(row, { storageCountId, updatedAt: now() }) : null;
  }

  async markFinished(orgId: string, id: string, snapshot: InventoryReportSnapshot): Promise<InventoryReport | null> {
    const row = this.liveWithStatus(orgId, id, "draft");
    // A copy, as a database would hold: later changes to the caller's objects can't reach it.
    const stored = structuredClone(snapshot);
    return row ? Object.assign(row, { status: "finished", snapshot: stored, updatedAt: now() }) : null;
  }

  async markDraft(orgId: string, id: string): Promise<InventoryReport | null> {
    const row = this.liveWithStatus(orgId, id, "finished");
    return row ? Object.assign(row, { status: "draft", snapshot: null, updatedAt: now() }) : null;
  }

  async softDelete(orgId: string, id: string): Promise<boolean> {
    const row = this.liveWithStatus(orgId, id, "draft");
    if (!row) {
      return false;
    }
    row.deleted = true;
    return true;
  }
}

export class FakeSaleRepository implements SaleRepository {
  rows: Array<SaleInput & { orgId: string }> = [];

  async record(orgId: string, input: SaleInput): Promise<{ alreadySaved: boolean }> {
    const alreadySaved = this.rows.some(
      (row) =>
        row.orgId === orgId && row.source === input.source && row.transactionId === input.transactionId,
    );
    if (!alreadySaved) {
      this.rows.push({ orgId, ...input });
    }
    return { alreadySaved };
  }
  async findByTransaction(
    orgId: string,
    { source, transactionId }: { source: SaleSource; transactionId: string },
  ): Promise<Sale | null> {
    return (
      this.rows.find(
        (row) => row.orgId === orgId && row.source === source && row.transactionId === transactionId,
      ) ?? null
    );
  }
  async attachOne(
    orgId: string,
    { source, transactionId, machineId }: { source: SaleSource; transactionId: string; machineId: string },
  ): Promise<void> {
    const row = this.rows.find(
      (r) => r.orgId === orgId && r.source === source && r.transactionId === transactionId,
    );
    if (row) {
      row.machineId ??= machineId;
    }
  }
  async attachAllFromReader(
    orgId: string,
    { cardReader, machineId, soldFrom }: { cardReader: CardReader; machineId: string; soldFrom: string },
  ): Promise<void> {
    for (const row of this.reportedBy(orgId, cardReader)) {
      if (row.soldAt >= soldFrom) {
        row.machineId = machineId;
      }
    }
  }
  async detachAllFromReader(
    orgId: string,
    {
      cardReader,
      machineId,
      soldFrom,
      soldBefore,
    }: { cardReader: CardReader; machineId: string; soldFrom: string; soldBefore: string },
  ): Promise<void> {
    for (const row of this.reportedBy(orgId, cardReader)) {
      if (row.machineId === machineId && row.soldAt >= soldFrom && row.soldAt < soldBefore) {
        row.machineId = null;
      }
    }
  }
  async detachAllFromMachine(orgId: string, machineId: string): Promise<void> {
    for (const row of this.rows) {
      if (row.orgId === orgId && row.machineId === machineId) {
        row.machineId = null;
      }
    }
  }
  async findByMachine(orgId: string, machineId: string): Promise<Sale[]> {
    return this.rows
      .filter((row) => row.orgId === orgId && row.machineId === machineId)
      .sort((a, b) => b.soldAt.localeCompare(a.soldAt));
  }
  async findSoldItems(
    orgId: string,
    { cardReader, machineId }: { cardReader: CardReader; machineId: string },
  ): Promise<SoldItem[]> {
    return this.reportedBy(orgId, cardReader)
      .filter((row) => row.machineId === machineId && row.kind === "sale")
      .sort((a, b) => b.soldAt.localeCompare(a.soldAt))
      .flatMap(({ soldAt, items }) => items.map((item) => ({ ...item, soldAt })));
  }
  async countUnattached(orgId: string): Promise<UnattachedSales[]> {
    const byReader = new Map<string, UnattachedSales>();
    for (const { source, deviceId, ...row } of this.rows) {
      if (row.orgId !== orgId || row.machineId || row.kind !== "sale") {
        continue;
      }
      const key = `${source}/${deviceId}`;
      const counted = byReader.get(key) ?? { cardReader: { provider: source, deviceId }, saleCount: 0 };
      byReader.set(key, { ...counted, saleCount: counted.saleCount + 1 });
    }
    return [...byReader.values()].sort((a, b) => b.saleCount - a.saleCount);
  }

  private reportedBy(orgId: string, { provider, deviceId }: CardReader) {
    return this.rows.filter(
      (row) => row.orgId === orgId && row.source === provider && row.deviceId === deviceId,
    );
  }
}

export class FakeFailedSaleRepository implements FailedSaleRepository {
  rows: Array<FailedSaleInput & { orgId: string }> = [];

  async record(orgId: string, input: FailedSaleInput): Promise<void> {
    this.rows.push({ orgId, ...input });
  }
  async countUnresolved(orgId: string): Promise<number> {
    return this.rows.filter((row) => row.orgId === orgId).length;
  }
  async findUnresolved(): Promise<FailedSale[]> {
    throw new Error("the api never retries failed sales");
  }
  async markResolved(): Promise<void> {
    throw new Error("the api never resolves failed sales");
  }
}

export class FakeOrganizationMembershipRepository
  implements Pick<OrganizationMembershipRepository, "findByOrgAndUser" | "setWantsSaleEmails">
{
  private readonly rows: OrganizationMembership[] = [];

  /** Adds a current member, with sale emails off. */
  seed(orgId: string, authUserId: string): void {
    const joinedAt = "2026-12-01T00:00:00.000Z";
    this.rows.push({
      id: `membership_${this.rows.length + 1}`,
      orgId,
      authUserId,
      role: "org:member",
      wantsSaleEmails: false,
      createdAt: joinedAt,
      updatedAt: joinedAt,
    });
  }
  async findByOrgAndUser(orgId: string, authUserId: string): Promise<OrganizationMembership | null> {
    return this.rows.find((row) => row.orgId === orgId && row.authUserId === authUserId) ?? null;
  }
  async setWantsSaleEmails(
    orgId: string,
    authUserId: string,
    { wantsSaleEmails }: { wantsSaleEmails: boolean },
  ): Promise<OrganizationMembership | null> {
    const row = await this.findByOrgAndUser(orgId, authUserId);
    return row && Object.assign(row, { wantsSaleEmails });
  }
}

let nextTransactionId = 23466000001;

/** Code `0005`, sold for $3.50. */
export const saleInput = (over: Partial<SaleInput> = {}): SaleInput => ({
  source: "cantaloupe",
  transactionId: String(nextTransactionId++),
  deviceId: "VK000000001",
  machineId: null,
  soldAt: "2026-12-30T19:33:49.000Z",
  kind: "sale",
  sourceTypeCode: "R",
  paymentMethod: "card",
  items: [{ reportedSlotCode: "0005", priceCents: 350 }],
  surchargeCents: 10,
  totalCents: 360,
  issues: [],
  ...over,
});
