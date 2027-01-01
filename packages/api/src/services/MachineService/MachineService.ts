import type { CardReader, Machine, MachineInput, SlotCodeMapping } from "@zenvend/platform";

export type { CardReader, Machine, MachineInput, SlotCodeMapping };

export interface MachineService {
  list(orgId: string): Promise<Machine[]>;
  get(orgId: string, id: string): Promise<Machine | null>;
  getByTagCode(orgId: string, tagCode: string): Promise<Machine | null>;
  /** A card reader given here, or changed by `update`, is linked from that moment on. */
  create(orgId: string, input: MachineInput): Promise<Machine>;
  update(orgId: string, id: string, input: MachineInput): Promise<Machine>;
  /**
   * Puts a card reader on a machine since `linkedAt`, taking it off any other.
   * The reader's sales from then on become this machine's; earlier ones stay
   * where they are, except that moving the same link later lets go of the sales
   * in between. Linking again fixes a wrong machine or date.
   */
  linkCardReader(
    orgId: string,
    id: string,
    link: { cardReader: CardReader; linkedAt: string },
  ): Promise<Machine>;
  /** Replaces the machine's mappings from card reader codes to slots. */
  setSlotCodeMappings(
    orgId: string,
    id: string,
    slotCodeMappings: SlotCodeMapping[],
  ): Promise<Machine>;
  remove(orgId: string, id: string): Promise<void>;
}
