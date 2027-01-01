import type { CardReader } from "../MachineRepository/types.ts";

/** The provider of the card reader that reported the sale. */
export type SaleSource = CardReader["provider"];

/** Only `"sale"` counts as units sold; `"other"` is a transaction type we don't recognize. */
export type SaleKind = "sale" | "other";

export type SaleIssue = "quantity-mismatch";

/** One unit sold. */
export interface SaleItem {
  /** The code the card reader sent, exactly as sent. Not a planogram slotCode. */
  reportedSlotCode: string;
  priceCents: number;
}

/** One sale as a card reader reported it. */
export interface SaleInput {
  source: SaleSource;
  /** The provider's own id, unique per org and source. */
  transactionId: string;
  /** The card reader's serial. */
  deviceId: string;
  /** Null when no machine is linked to the reader. */
  machineId: string | null;
  soldAt: string;
  kind: SaleKind;
  /** As sent, for troubleshooting only. */
  sourceTypeCode: string;
  /** Null when the type code is unknown. */
  paymentMethod: "cash" | "card" | null;
  items: SaleItem[];
  surchargeCents: number;
  /** As sent, surcharge included. */
  totalCents: number;
  issues: SaleIssue[];
}

/** A sale as saved. Its `machineId` can change after it's recorded, as card readers are linked. */
export type Sale = SaleInput;

/** One unit of a `"sale"`, with when it sold. */
export interface SoldItem extends SaleItem {
  soldAt: string;
}

/** How many of a card reader's sales belong to no machine. */
export interface UnattachedSales {
  cardReader: CardReader;
  saleCount: number;
}
