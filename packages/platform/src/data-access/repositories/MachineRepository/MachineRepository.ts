import type {
  CardReader,
  Machine,
  MachineWrite,
  SlotCodeMapping,
  UnfinishedCardReaderLink,
} from "./types.ts";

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
  /**
   * Saves the link as unfinished. `previouslyLinkedAt` comes from the link it
   * replaces, read in the same write so a link saved just before isn't missed.
   */
  linkCardReader(
    orgId: string,
    link: Omit<UnfinishedCardReaderLink, "previouslyLinkedAt">,
  ): Promise<{ machine: Machine; link: UnfinishedCardReaderLink } | null>;
  findUnfinishedCardReaderLinks(orgId: string): Promise<UnfinishedCardReaderLink[]>;
  /** Marks the link finished. False when that attempt is no longer the machine's latest. */
  finishCardReaderLink(
    orgId: string,
    attempt: { machineId: string; attemptId: string },
  ): Promise<boolean>;
  /**
   * Marks a link unfinished again, keeping the earlier `previouslyLinkedAt` if
   * it still is. Null when the machine no longer has that reader since that date.
   */
  reopenCardReaderLink(
    orgId: string,
    link: UnfinishedCardReaderLink,
  ): Promise<UnfinishedCardReaderLink | null>;
  /** Takes the card reader, and everything about its link, off any other machine. */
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
