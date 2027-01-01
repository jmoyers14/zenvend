import type { SaleSource } from "../SaleRepository/types.ts";

/** A reported row that couldn't be read. */
export interface FailedSaleInput {
  source: SaleSource;
  /** Which rule the row broke. Never quotes the row. */
  reason: string;
  /** The row's cells in order, already stripped of card data. */
  cells: string[];
}

export interface FailedSale extends FailedSaleInput {
  id: string;
}
