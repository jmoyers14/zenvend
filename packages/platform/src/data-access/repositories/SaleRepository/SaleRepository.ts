import type { CardReader } from "../MachineRepository/types.ts";
import type { Sale, SaleInput, SaleSource, SoldItem, UnattachedSales } from "./types.ts";

export * from "./types.ts";

/** Sales reported by card readers. Org-scoped. */
export interface SaleRepository {
  /**
   * Saves a sale once per transaction id. A repeat changes nothing, even one
   * arriving at the same time: the first copy wins.
   */
  record(orgId: string, input: SaleInput): Promise<{ alreadySaved: boolean }>;
  findByTransaction(
    orgId: string,
    transaction: { source: SaleSource; transactionId: string },
  ): Promise<Sale | null>;
  /** Gives one sale a machine, unless it already has one. */
  attachOne(
    orgId: string,
    sale: { source: SaleSource; transactionId: string; machineId: string },
  ): Promise<void>;
  /** Moves every sale the card reader made at or after `soldFrom` to the machine, whichever machine had it. */
  attachAllFromReader(
    orgId: string,
    attachment: { cardReader: CardReader; machineId: string; soldFrom: string },
  ): Promise<void>;
  /** Takes the card reader's sales in [soldFrom, soldBefore) off the machine, leaving them unattached. */
  detachAllFromReader(
    orgId: string,
    detachment: { cardReader: CardReader; machineId: string; soldFrom: string; soldBefore: string },
  ): Promise<void>;
  /** Takes every sale off the machine, whichever card reader reported it, leaving them unattached. */
  detachAllFromMachine(orgId: string, machineId: string): Promise<void>;
  /** Every transaction that belongs to the machine, whichever card reader reported it, newest first. */
  findByMachine(orgId: string, machineId: string): Promise<Sale[]>;
  /** Every unit the card reader sold on the machine, newest first. Only `"sale"` counts. */
  findSoldItems(
    orgId: string,
    query: { cardReader: CardReader; machineId: string },
  ): Promise<SoldItem[]>;
  /** Card readers with sales that belong to no machine, most sales first. Only `"sale"` counts. */
  countUnattached(orgId: string): Promise<UnattachedSales[]>;
}
