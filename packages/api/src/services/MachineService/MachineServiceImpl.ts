import { randomUUID } from "node:crypto";
import { inject, injectable } from "tsyringe";
import { normalizeSlots } from "@zenvend/domain";
import {
  LOCATION_REPOSITORY_TOKEN,
  MACHINE_REPOSITORY_TOKEN,
  MACHINE_TEMPLATE_REPOSITORY_TOKEN,
  PLANOGRAM_REPOSITORY_TOKEN,
  SALE_REPOSITORY_TOKEN,
} from "@zenvend/platform";
import type {
  CardReader,
  LocationRepository,
  Machine,
  MachineInput,
  MachineRepository,
  MachineTemplateRepository,
  MachineWrite,
  PlanogramRepository,
  SaleRepository,
  SlotCodeMapping,
  UnfinishedCardReaderLink,
} from "@zenvend/platform";
import { isDuplicateKey, ServiceError } from "../errors.ts";
import type { MachineService } from "./MachineService.ts";

/** Where a card reader is, and since when. */
interface CardReaderLink {
  machineId: string;
  linkedAt: string;
}

const isSameReader = (a: CardReader | null, b: CardReader | null): boolean =>
  a?.provider === b?.provider && a?.deviceId === b?.deviceId;

const linkOf = (machine: Machine | null, cardReader: CardReader): CardReaderLink | null =>
  machine?.cardReaderLinkedAt && isSameReader(machine.cardReader, cardReader)
    ? { machineId: machine.id, linkedAt: machine.cardReaderLinkedAt }
    : null;

const buildLink = ({
  cardReader,
  linkedAt,
}: {
  cardReader: CardReader;
  linkedAt: string;
}): Omit<UnfinishedCardReaderLink, "machineId"> => ({
  cardReader,
  linkedAt,
  attemptId: randomUUID(),
  previouslyLinkedAt: null,
});

const earliestOf = (a: string | null, b: string | null): string | null => (a && b ? (a < b ? a : b) : (a ?? b));

/**
 * Machine business rules: the referenced location must exist, slot codes are
 * normalized (uppercased, trimmed) and must be unique within the machine, the
 * QR tagCode must be unique within the org, a card reader is on one machine at
 * a time, and a machine with planogram history can't be removed — it would
 * orphan the versions visits point at.
 *
 * `templateId` is layout lineage, checked only on create: templates are
 * soft-deletable with no dependency check, so re-checking on every update would
 * make a machine unsavable the moment its template was deleted.
 */
@injectable()
export class MachineServiceImpl implements MachineService {
  constructor(
    @inject(MACHINE_REPOSITORY_TOKEN)
    private readonly machines: MachineRepository,
    @inject(LOCATION_REPOSITORY_TOKEN)
    private readonly locations: LocationRepository,
    @inject(PLANOGRAM_REPOSITORY_TOKEN)
    private readonly planograms: PlanogramRepository,
    @inject(MACHINE_TEMPLATE_REPOSITORY_TOKEN)
    private readonly templates: MachineTemplateRepository,
    @inject(SALE_REPOSITORY_TOKEN)
    private readonly sales: SaleRepository,
  ) {}

  list(orgId: string): Promise<Machine[]> {
    return this.machines.findByOrg(orgId);
  }

  get(orgId: string, id: string): Promise<Machine | null> {
    return this.machines.findById(orgId, id);
  }

  getByTagCode(orgId: string, tagCode: string): Promise<Machine | null> {
    return this.machines.findByTagCode(orgId, tagCode);
  }

  async create(orgId: string, input: MachineInput): Promise<Machine> {
    const data = await this.validate(orgId, input, null);
    if (!data.cardReader) {
      return this.machines.create(orgId, data);
    }
    await this.ensureReaderIsFree(orgId, data.cardReader);
    const link = buildLink({ cardReader: data.cardReader, linkedAt: new Date().toISOString() });
    const created = await this.saveWithReader(() =>
      this.machines.create(orgId, {
        ...data,
        cardReaderLinkedAt: link.linkedAt,
        unfinishedCardReaderLink: { attemptId: link.attemptId },
      }),
    );
    await this.moveSales(orgId, { ...link, machineId: created.id });
    return created;
  }

  async update(
    orgId: string,
    id: string,
    input: MachineInput,
  ): Promise<Machine> {
    const data = await this.validate(orgId, input, id);
    const current = await this.load(orgId, id);
    const currentCardReader = current.cardReader;
    if (isSameReader(currentCardReader, data.cardReader)) {
      return this.write(orgId, id, data, { currentCardReader });
    }

    if (data.cardReader) {
      await this.ensureReaderIsFree(orgId, data.cardReader);
    }
    await this.finishLinksOf(orgId, { machineId: id, cardReader: data.cardReader });
    const link = data.cardReader && buildLink({ cardReader: data.cardReader, linkedAt: new Date().toISOString() });
    const updated = await this.write(
      orgId,
      id,
      {
        ...data,
        cardReaderLinkedAt: link?.linkedAt ?? null,
        unfinishedCardReaderLink: link && { attemptId: link.attemptId },
      },
      { currentCardReader },
    );
    if (link) {
      await this.moveSales(orgId, { ...link, machineId: id });
    }
    return updated;
  }

  async linkCardReader(
    orgId: string,
    id: string,
    link: { cardReader: CardReader; linkedAt: string },
  ): Promise<Machine> {
    if (Date.parse(link.linkedAt) > Date.now()) {
      throw new ServiceError("BAD_REQUEST", "A card reader can't be linked from a time that hasn't happened yet");
    }
    const current = await this.load(orgId, id);
    const cardReader = { ...link.cardReader, deviceId: link.cardReader.deviceId.trim() };
    const previousLink = linkOf(current, cardReader);
    const newLink: UnfinishedCardReaderLink = {
      ...buildLink({ cardReader, linkedAt: new Date(link.linkedAt).toISOString() }),
      machineId: id,
      previouslyLinkedAt: previousLink?.linkedAt ?? null,
    };

    await this.finishLinksOf(orgId, { machineId: id, cardReader });
    await this.machines.removeCardReader(orgId, cardReader, { exceptMachineId: id });
    const linked = await this.saveWithReader(() => this.machines.linkCardReader(orgId, newLink));
    if (!linked) {
      throw new ServiceError("NOT_FOUND", "Machine not found");
    }
    await this.moveSales(orgId, newLink);
    return linked;
  }

  listUnfinishedCardReaderLinks(orgId: string): Promise<UnfinishedCardReaderLink[]> {
    return this.machines.findUnfinishedCardReaderLinks(orgId);
  }

  finishCardReaderLink(orgId: string, machineId: string): Promise<void> {
    return this.finishLinksOf(orgId, { machineId, cardReader: null });
  }

  async setSlotCodeMappings(
    orgId: string,
    id: string,
    slotCodeMappings: SlotCodeMapping[],
  ): Promise<Machine> {
    const machine = await this.load(orgId, id);
    const mappings = slotCodeMappings.map(({ reportedSlotCode, slotCode }) => ({
      reportedSlotCode,
      slotCode: slotCode.trim().toUpperCase(),
    }));

    const reportedSlotCodes = mappings.map(({ reportedSlotCode }) => reportedSlotCode);
    const repeated = reportedSlotCodes.find((code, index) => reportedSlotCodes.indexOf(code) !== index);
    if (repeated) {
      throw new ServiceError("BAD_REQUEST", `Code ${repeated} is mapped twice`);
    }
    // A mapping already saved may point at a slot the layout has since dropped.
    const allowedSlotCodes = new Set([
      ...machine.slots.flat(),
      ...machine.slotCodeMappings.map(({ slotCode }) => slotCode),
    ]);
    const unknown = mappings.find(({ slotCode }) => !allowedSlotCodes.has(slotCode));
    if (unknown) {
      throw new ServiceError("BAD_REQUEST", `Machine has no slot ${unknown.slotCode}`);
    }

    const updated = await this.machines.setSlotCodeMappings(orgId, id, mappings);
    if (!updated) {
      throw new ServiceError("NOT_FOUND", "Machine not found");
    }
    return updated;
  }

  async remove(orgId: string, id: string): Promise<void> {
    const planogramCount = await this.planograms.countByMachine(orgId, id);
    if (planogramCount > 0) {
      throw new ServiceError(
        "CONFLICT",
        "Machine has planogram history; deactivate it instead of removing it",
      );
    }
    await this.machines.softDelete(orgId, id);
    // Kept on a deleted machine, its sales would be on no screen at all.
    await this.sales.detachAllFromMachine(orgId, id);
  }

  private async load(orgId: string, id: string): Promise<Machine> {
    const machine = await this.machines.findById(orgId, id);
    if (!machine) {
      throw new ServiceError("NOT_FOUND", "Machine not found");
    }
    return machine;
  }

  private async write(
    orgId: string,
    id: string,
    data: MachineWrite,
    options: { currentCardReader: CardReader | null },
  ): Promise<Machine> {
    const updated = await this.saveWithReader(() => this.machines.update(orgId, id, data, options));
    if (!updated) {
      throw new ServiceError("CONFLICT", "This machine changed while you were saving. Reload it and try again.");
    }
    return updated;
  }

  /** Two saves can both find the reader free; the unique index picks a winner. */
  private async saveWithReader<Saved>(save: () => Promise<Saved>): Promise<Saved> {
    try {
      return await save();
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ServiceError("CONFLICT", "This card reader was just put on another machine. Reload and try again.");
      }
      throw error;
    }
  }

  private async ensureReaderIsFree(orgId: string, cardReader: CardReader): Promise<void> {
    const holder = await this.machines.findByCardReader(orgId, cardReader);
    if (holder) {
      throw new ServiceError(
        "CONFLICT",
        `Card reader ${cardReader.deviceId} is already on machine "${holder.name}"`,
      );
    }
  }

  /**
   * Finishes what earlier links of this machine or card reader left undone.
   * Their machine is about to lose the link that says which sales to move.
   */
  private async finishLinksOf(
    orgId: string,
    { machineId, cardReader }: { machineId: string; cardReader: CardReader | null },
  ): Promise<void> {
    const unfinished = await this.machines.findUnfinishedCardReaderLinks(orgId);
    for (const link of unfinished) {
      if (link.machineId === machineId || isSameReader(link.cardReader, cardReader)) {
        await this.moveSales(orgId, link);
      }
    }
  }

  /** Puts the reader's sales where the link says, then marks it finished. Safe to repeat. */
  private async moveSales(orgId: string, link: UnfinishedCardReaderLink): Promise<void> {
    const { machineId, cardReader, linkedAt, previouslyLinkedAt, attemptId } = link;
    if (previouslyLinkedAt && previouslyLinkedAt < linkedAt) {
      await this.sales.detachAllFromReader(orgId, {
        cardReader,
        machineId,
        soldFrom: previouslyLinkedAt,
        soldBefore: linkedAt,
      });
    }
    await this.sales.attachAllFromReader(orgId, { cardReader, machineId, soldFrom: linkedAt });

    const isFinished = await this.machines.finishCardReaderLink(orgId, { machineId, attemptId });
    if (!isFinished) {
      await this.restoreLatestLink(orgId, link);
    }
  }

  /**
   * The reader was linked again while an older link moved its sales, which may
   * have undone some of the newer one's. Moves them again for the newer link,
   * so the last one always decides, whichever finishes first.
   */
  private async restoreLatestLink(orgId: string, olderLink: UnfinishedCardReaderLink): Promise<void> {
    const { cardReader } = olderLink;
    const holder = await this.machines.findByCardReader(orgId, cardReader);
    const latest = linkOf(holder, cardReader);
    if (!latest) {
      return;
    }
    const isSameMachine = latest.machineId === olderLink.machineId;
    if (isSameMachine && latest.linkedAt === olderLink.linkedAt) {
      return;
    }

    const unfinished = await this.machines.findUnfinishedCardReaderLinks(orgId);
    const latestAttempt = unfinished.find(({ machineId }) => machineId === latest.machineId);
    const reopened: UnfinishedCardReaderLink = {
      ...latest,
      cardReader,
      attemptId: randomUUID(),
      previouslyLinkedAt: earliestOf(
        latestAttempt?.previouslyLinkedAt ?? null,
        isSameMachine ? olderLink.linkedAt : null,
      ),
    };
    const isReopened = await this.machines.reopenCardReaderLink(orgId, reopened);
    if (!isReopened) {
      return this.restoreLatestLink(orgId, olderLink);
    }
    await this.moveSales(orgId, reopened);
  }

  private async validate(
    orgId: string,
    input: MachineInput,
    excludeId: string | null,
  ): Promise<MachineInput> {
    const location = await this.locations.findById(orgId, input.locationId);
    if (!location) {
      throw new ServiceError("BAD_REQUEST", "Location does not exist");
    }

    if (excludeId === null && input.templateId) {
      const template = await this.templates.findById(orgId, input.templateId);
      if (!template) {
        throw new ServiceError("BAD_REQUEST", "Machine template does not exist");
      }
    }

    const { slots, duplicates } = normalizeSlots(input.slots);
    if (duplicates.length > 0) {
      throw new ServiceError(
        "BAD_REQUEST",
        `Duplicate slot codes: ${duplicates.join(", ")}`,
      );
    }

    const clean = (value: string | null): string | null => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : null;
    };
    const tagCode = clean(input.tagCode);
    if (tagCode) {
      const existing = await this.machines.findByTagCode(orgId, tagCode);
      if (existing && existing.id !== excludeId) {
        throw new ServiceError(
          "CONFLICT",
          `Tag code ${tagCode} is already on machine "${existing.name}"`,
        );
      }
    }

    return {
      locationId: input.locationId,
      name: input.name.trim(),
      kind: input.kind,
      make: clean(input.make),
      model: clean(input.model),
      serial: clean(input.serial),
      tagCode,
      templateId: input.templateId,
      slots,
      cardReader: input.cardReader && {
        provider: input.cardReader.provider,
        deviceId: input.cardReader.deviceId.trim(),
      },
      active: input.active,
    };
  }
}
