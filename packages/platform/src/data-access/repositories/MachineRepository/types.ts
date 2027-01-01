/** A card reader's identity: a device id means nothing without its provider. */
export interface CardReader {
  provider: "nayax" | "cantaloupe";
  deviceId: string;
}

/** Sends a card reader's code to a slot it doesn't match by number. */
export interface SlotCodeMapping {
  /** The code exactly as the card reader sends it. */
  reportedSlotCode: string;
  /** The planogram's slot. */
  slotCode: string;
}

/**
 * Machine entity — plain data, free of Mongoose types.
 */
export interface Machine {
  id: string;
  /** Where the machine sits NOW. Visits record their own locationId, so moving
   * a machine doesn't rewrite history. */
  locationId: string;
  name: string;
  kind: "snack" | "drink" | "combo";
  make: string | null;
  model: string | null;
  serial: string | null;
  /** What the QR/NFC sticker encodes — unique per org when set. */
  tagCode: string | null;
  /**
   * Layout lineage: the template this machine's face came from, or the one
   * saved off it. Provenance only — `slots` below is the machine's own
   * snapshot and is never resolved through the template.
   */
  templateId: string | null;
  /** The machine face: one array per shelf, slot codes in walking order. */
  slots: string[][];
  cardReader: CardReader | null;
  /** When the card reader went on this machine. Null with a reader means it
   * isn't linked yet, so no reported sale belongs to the machine. */
  cardReaderLinkedAt: string | null;
  slotCodeMappings: SlotCodeMapping[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** What a client saves. The link date and mappings have their own writes, so
 * a client that doesn't know about them can't erase them. */
export type MachineInput = Omit<
  Machine,
  "id" | "cardReaderLinkedAt" | "slotCodeMappings" | "createdAt" | "updatedAt"
>;

/** A card reader link that is saved, but whose sales may not all have been moved. */
export interface UnfinishedCardReaderLink {
  /** New on every save, so finishing an older link can't finish a newer one. */
  attemptId: string;
  machineId: string;
  cardReader: CardReader;
  linkedAt: string;
  /** When the reader was linked to this same machine before, if it was. The
   * machine may still hold sales from then on that the new date lets go of. */
  previouslyLinkedAt: string | null;
}

/** The link fields are given only when the card reader changes. */
export type MachineWrite = MachineInput &
  Partial<Pick<Machine, "cardReaderLinkedAt">> & {
    unfinishedCardReaderLink?: Pick<UnfinishedCardReaderLink, "attemptId"> | null;
  };
