import type { CardReader, Machine, MachineWrite, SlotCodeMapping } from "./types.ts";

export * from "./types.ts";

/**
 * Persistence boundary for machines. Org-scoped; deletes are soft and reads
 * exclude soft-deleted documents.
 */
export interface MachineRepository {
  findByOrg(orgId: string): Promise<Machine[]>;
  findById(orgId: string, id: string): Promise<Machine | null>;
  findByIdIncludingDeleted(orgId: string, id: string): Promise<Machine | null>;
  findByTagCode(orgId: string, tagCode: string): Promise<Machine | null>;
  findByCardReader(orgId: string, cardReader: CardReader): Promise<Machine | null>;
  countByLocation(orgId: string, locationId: string): Promise<number>;
  /** Throws a duplicate-key error if another machine has the card reader, as do `update` and `linkCardReader`. */
  create(orgId: string, data: MachineWrite): Promise<Machine>;
  /** Writes only while the machine still has `currentCardReader`; null otherwise, or when it's gone. */
  update(
    orgId: string,
    id: string,
    data: MachineWrite,
    options: { currentCardReader: CardReader | null },
  ): Promise<Machine | null>;
  linkCardReader(
    orgId: string,
    id: string,
    link: { cardReader: CardReader; linkedAt: string },
  ): Promise<Machine | null>;
  /** Takes the card reader, and its link date, off any other machine. */
  removeCardReader(
    orgId: string,
    cardReader: CardReader,
    options: { exceptMachineId: string },
  ): Promise<void>;
  /** Replaces the machine's mappings. */
  setSlotCodeMappings(
    orgId: string,
    id: string,
    slotCodeMappings: SlotCodeMapping[],
  ): Promise<Machine | null>;
  softDelete(orgId: string, id: string): Promise<void>;
}
